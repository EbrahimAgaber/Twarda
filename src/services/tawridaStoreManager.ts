import type {
  B2BOrder,
  CartEntry,
  CreditAccount,
  CreditLedgerEntry,
  CustomerPortalLookup,
  DeliveryClaimReason,
  DriverAccessConfigDoc,
  DriverAccessStatus,
  DriverRunMetaDoc,
  DriverStopDoc,
  KitchenListLookupResponse,
  OrderStatus,
  PantryListItem,
  PaymentMethod,
  PaymentStatus,
  PublicVipLinkDoc,
  RestaurantKitchenList,
  StoreConfig,
  WholesaleProduct,
} from '../types/tawrida';
import { DEFAULT_STORE_CONFIG } from '../data/tawridaDefaults';
import {
  calculateAuthoritativeOrder,
  evaluateCutoffStatus,
  isValidDriverPin,
  normalizeArabicDigits,
  normalizePhoneKey,
  recalculateAdjustedOrder,
  sanitizeDiscountPercent,
  type AdjustedOrderItemInput,
} from '../utils/tawridaLogic';
import { computeRestaurantOrderHistory } from '../utils/kitchenListLogic';
import {
  detectDriverOrderPatch,
  driverStopToOrderView,
  generateOrderNumber,
  generateSecureToken,
  hashDriverRunKey,
  planCreditOrderReconciliations,
  publicStatusToOrderView,
  sanitizeDocId,
  sanitizePantryItems,
  sanitizeStoreConfigForFirestore,
} from '../utils/firestoreSanitizers';
import {
  auth,
  bulkDeleteProductsFromFirestore,
  bulkSyncProductsToFirestore,
  createOrderInFirestore,
  deleteProductFromFirestore,
  fetchDriverRunMetaFromFirestore,
  fetchKitchenPantryByHash,
  fetchKitchenPantryByPhone,
  fetchOrderStatusByToken,
  fetchVipLinkFromFirestore,
  getAdminDriverAccessDoc,
  isVerifiedOwnerAdmin,
  saveDriverAccessConfigInFirestore,
  submitCustomerClaimInFirestore,
  subscribeAdminCreditAccounts,
  subscribeAdminDriverAccess,
  subscribeAdminKitchenLists,
  subscribeAdminOrders,
  subscribeAdminProducts,
  subscribeDriverRunStops,
  subscribePublicProducts,
  subscribePublicStoreConfig,
  syncConfigToFirestore,
  syncCreditAccountToFirestore,
  syncDriverRunStopsToFirestore,
  syncKitchenListToFirestore,
  syncProductToFirestore,
  updateDriverStopInFirestore,
  updateOrderInFirestore,
  uploadCustomerReceiptInFirestore,
} from './tawridaFirebase';
import type { CreditEligibilityResponse } from './tawridaApi';

/**
 * TawridaStoreManager — Firestore-First Cloud Storage Engine
 *
 * 1. Cloud Firestore is the SINGLE authoritative source of truth for store configuration,
 *    wholesale catalog (+ confidential /productSecrets), orders (+ PII-free /orderStatus),
 *    credit accounts (+ /ledger + /vipLinks), and restaurant kitchen lists (+ /kitchenPantry).
 * 2. IndexedDB (`tawrida_catalog_idb`) and `localStorage` serve strictly as instant read-through
 *    offline caches and buyer device convenience (saved profile, cart, buyer order tracking tokens).
 * 3. NEVER falls back to ephemeral local server disk (`data/tawrida-db.json`) so browser refreshes
 *    or container restarts NEVER wipe or overwrite cloud data.
 * 4. Admin mutations write directly to Firestore and fail loudly if authentication or write fails.
 */

const IDB_NAME = 'tawrida_catalog_idb';
const IDB_VERSION = 1;
const IDB_STORE = 'catalog_cache';
const CONFIG_CACHE_KEY = 'tawrida_config_cache_v2';
const BUYER_ORDERS_KEY = 'tawrida_buyer_orders_v1';

function openTawridaIDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      return reject(new Error('IndexedDB unavailable'));
    }
    const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function formatUserFriendlySyncError(err: unknown, fallbackAr: string): Error {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (/permission-denied|Missing or insufficient permissions/i.test(raw)) {
    return new Error(
      'تعذر الحفظ في قاعدة البيانات السحابية (صلاحيات المالك غير مفعّلة). يرجى تسجيل الخروج والدخول مجدداً بحساب Google المعتمد للمالك.'
    );
  }
  if (/Owner Google authentication is required/i.test(raw)) {
    return new Error(
      'يجب تسجيل الدخول بحساب Google المعتمد للمالك لحفظ التغييرات بشكل دائم في السحابة.'
    );
  }
  if (/offline|unavailable|network/i.test(raw)) {
    return new Error('تعذر الاتصال بقاعدة البيانات السحابية. يرجى التحقق من الإنترنت والمحاولة مجدداً.');
  }
  return new Error(fallbackAr);
}

function readBuyerOrdersStorage(): B2BOrder[] {
  try {
    const raw = localStorage.getItem(BUYER_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as B2BOrder[]) : [];
  } catch {
    return [];
  }
}

function writeBuyerOrdersStorage(orders: B2BOrder[]): void {
  try {
    // Keep up to 60 recent buyer orders, stripping large base64 receipt thumbnails if quota tight
    const trimmed = orders.slice(0, 60);
    localStorage.setItem(BUYER_ORDERS_KEY, JSON.stringify(trimmed));
  } catch {
    try {
      const compact = orders.slice(0, 30).map((o) => ({
        ...o,
        bankReceiptUrl: o.bankReceiptUrl?.startsWith('data:') ? undefined : o.bankReceiptUrl,
        deliveryProofUrl: o.deliveryProofUrl?.startsWith('data:') ? undefined : o.deliveryProofUrl,
      }));
      localStorage.setItem(BUYER_ORDERS_KEY, JSON.stringify(compact));
    } catch {
      // ignore storage quota errors
    }
  }
}

export class TawridaStoreManager {
  static async readCachedProducts(): Promise<WholesaleProduct[]> {
    try {
      const db = await openTawridaIDB();
      return await new Promise((resolve) => {
        const tx = db.transaction([IDB_STORE], 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.get('products');
        req.onsuccess = () => {
          const list = req.result?.items;
          resolve(Array.isArray(list) ? (list as WholesaleProduct[]) : []);
        };
        req.onerror = () => resolve([]);
      });
    } catch {
      return [];
    }
  }

  static async writeCachedProducts(products: WholesaleProduct[]): Promise<void> {
    try {
      const db = await openTawridaIDB();
      await new Promise<void>((resolve) => {
        const tx = db.transaction([IDB_STORE], 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        const req = store.put({
          key: 'products',
          items: products,
          updatedAt: new Date().toISOString(),
        });
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
      });
    } catch {
      // ignore quota/private-mode errors
    }
  }

  static readCachedConfig(): StoreConfig {
    try {
      const raw = localStorage.getItem(CONFIG_CACHE_KEY);
      if (raw) {
        return sanitizeStoreConfigForFirestore({
          ...DEFAULT_STORE_CONFIG,
          ...(JSON.parse(raw) as Partial<StoreConfig>),
        });
      }
    } catch {
      // ignore
    }
    return DEFAULT_STORE_CONFIG;
  }

  static writeCachedConfig(config: StoreConfig): void {
    try {
      localStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(config));
    } catch {
      // ignore
    }
  }

  static saveBuyerOrderLocally(order: B2BOrder): void {
    const existing = readBuyerOrdersStorage();
    const next = [order, ...existing.filter((o) => o.id !== order.id && o.orderNumber !== order.orderNumber)];
    writeBuyerOrdersStorage(next);
  }

  static getBuyerOrdersLocally(phone?: string): B2BOrder[] {
    const all = readBuyerOrdersStorage();
    if (!phone) return all;
    const key = normalizePhoneKey(phone);
    if (!key) return [];
    return all.filter((o) => normalizePhoneKey(o.contactPhone) === key);
  }

  /**
   * Storefront live subscription (Firestore-First):
   * 1. Hydrates immediately from localStorage + IndexedDB for instant paint & offline resilience.
   * 2. Subscribes directly to Cloud Firestore (`config/store` + active `products`).
   *    Never calls `/api/tawrida/bootstrap`, eliminating split-brain resets on refresh.
   */
  static subscribeStorefront(callbacks: {
    onConfig: (config: StoreConfig) => void;
    onProducts: (products: WholesaleProduct[]) => void;
  }): () => void {
    let active = true;
    let receivedFirestoreProducts = false;

    // 1. Instant local read-through cache
    callbacks.onConfig(this.readCachedConfig());
    void this.readCachedProducts().then((cached) => {
      if (active && cached.length > 0 && !receivedFirestoreProducts) {
        callbacks.onProducts(cached);
      }
    });

    // 2. Real-time Firestore listeners (sole cloud source of truth)
    const unsubConfig = subscribePublicStoreConfig((cloudConfig) => {
      if (!active || !cloudConfig) return;
      const merged = sanitizeStoreConfigForFirestore({
        ...DEFAULT_STORE_CONFIG,
        ...cloudConfig,
      });
      this.writeCachedConfig(merged);
      callbacks.onConfig(merged);
    });

    const unsubProducts = subscribePublicProducts((cloudProducts) => {
      if (!active) return;
      receivedFirestoreProducts = true;
      void this.writeCachedProducts(cloudProducts);
      callbacks.onProducts(cloudProducts);
    });

    return () => {
      active = false;
      unsubConfig();
      unsubProducts();
    };
  }

  /**
   * Owner Admin real-time subscriptions (100% Firestore-First):
   * Streams config, products (+ productSecrets), orders (+ customer orderStatus claims/receipts),
   * creditAccounts (+ ledger), and kitchenLists directly from Cloud Firestore.
   * Automatically reconciles any new `monthly_tab` orders into the restaurant's credit ledger
   * idempotently (`led_ord_${order.id}`).
   */
  static subscribeAdminPortal(callbacks: {
    onConfig: (config: StoreConfig) => void;
    onProducts: (products: WholesaleProduct[]) => void;
    onOrders: (orders: B2BOrder[]) => void;
    onCreditAccounts: (accounts: CreditAccount[]) => void;
    onKitchenLists?: (lists: Record<string, RestaurantKitchenList>) => void;
    onDriverAccessStatus?: (status: DriverAccessStatus) => void;
    onNewOrderArrived?: (order: B2BOrder) => void;
    onLoaded?: () => void;
    onError?: (message: string) => void;
  }): () => void {
    let active = true;
    const seenOrderIds = new Set<string>();
    const reconcilingLedgerIds = new Set<string>();
    const reconcilingDriverOrderIds = new Set<string>();
    let initialOrdersLoaded = false;
    let loadedConfig = false;
    let loadedProducts = false;
    let loadedOrders = false;
    let notifiedLoaded = false;

    let latestConfig: StoreConfig = this.readCachedConfig();
    let latestOrders: B2BOrder[] = [];
    let latestAccounts: CreditAccount[] = [];
    let activeDriverAccess: DriverAccessConfigDoc | null = null;
    let unsubDriverStops: (() => void) | null = null;
    let lastDriverSyncFingerprint = '';

    const checkLoaded = () => {
      if (!active || notifiedLoaded) return;
      if (loadedConfig && loadedProducts && loadedOrders) {
        notifiedLoaded = true;
        callbacks.onLoaded?.();
      }
    };

    // Fallback load timeout so UI never stays stuck on spinner if Firestore is slow/offline
    const loadGuardTimer = window.setTimeout(() => {
      if (active && !notifiedLoaded) {
        notifiedLoaded = true;
        callbacks.onLoaded?.();
      }
    }, 6000);

    // Hydrate cached config immediately for instant render
    callbacks.onConfig(this.readCachedConfig());

    if (!isVerifiedOwnerAdmin(auth.currentUser)) {
      window.clearTimeout(loadGuardTimer);
      callbacks.onError?.(
        'يجب تسجيل الدخول بحساب Google المعتمد للمالك لعرض وحفظ بيانات المتجر السحابية.'
      );
      callbacks.onLoaded?.();
      return () => {
        active = false;
      };
    }

    const reconcilePendingCreditOrders = () => {
      if (!active || latestOrders.length === 0 || latestAccounts.length === 0) return;
      const plans = planCreditOrderReconciliations(
        latestOrders,
        latestAccounts,
        reconcilingLedgerIds
      );
      for (const plan of plans) {
        for (const entry of plan.newEntries) {
          reconcilingLedgerIds.add(entry.id);
        }
        void syncCreditAccountToFirestore(plan.account, {
          newLedgerEntries: plan.newEntries,
        }).catch((err) => {
          for (const entry of plan.newEntries) {
            reconcilingLedgerIds.delete(entry.id);
          }
          console.warn('Credit reconciliation notice:', err);
        });
      }
    };

    const pushOrdersToActiveDriverRun = () => {
      if (!active || !activeDriverAccess?.enabled || !activeDriverAccess.runKey) return;
      const runKey = activeDriverAccess.runKey;
      const activeOrders = latestOrders.filter((o) => o.status !== 'cancelled');
      const fingerprint = `${runKey}|${latestConfig.storeNameAr}|${latestConfig.cityAr}|${activeOrders
        .map((o) => `${o.id}:${o.status}:${o.paymentStatus}:${o.updatedAt}:${o.grandTotal}`)
        .join(',')}`;
      if (fingerprint === lastDriverSyncFingerprint) return;
      lastDriverSyncFingerprint = fingerprint;
      void syncDriverRunStopsToFirestore(runKey, latestConfig, latestOrders, true).catch((err) => {
        lastDriverSyncFingerprint = '';
        console.warn('Driver run sync notice:', err);
      });
    };

    const reconcileDriverStopsIntoOrders = (stops: DriverStopDoc[]) => {
      if (!active || latestOrders.length === 0 || stops.length === 0) return;
      const orderById = new Map(latestOrders.map((o) => [o.id, o]));
      for (const stop of stops) {
        const order = orderById.get(stop.id);
        if (!order || reconcilingDriverOrderIds.has(order.id)) continue;
        const patch = detectDriverOrderPatch(order, stop);
        if (!patch) continue;

        reconcilingDriverOrderIds.add(order.id);
        const nowIso = new Date().toISOString();
        const updatedOrder: B2BOrder = {
          ...order,
          ...(patch.status ? { status: patch.status } : {}),
          ...(patch.paymentStatus ? { paymentStatus: patch.paymentStatus } : {}),
          ...(patch.deliveredAt ? { deliveredAt: patch.deliveredAt } : {}),
          ...(patch.deliveryProofUrl ? { deliveryProofUrl: patch.deliveryProofUrl } : {}),
          updatedAt: nowIso,
        };
        void updateOrderInFirestore(updatedOrder)
          .catch((err) => console.warn('Driver stop reconciliation notice:', err))
          .finally(() => {
            reconcilingDriverOrderIds.delete(order.id);
          });
      }
    };

    const handleOrdersSnapshot = (nextOrders: B2BOrder[]) => {
      if (!active) return;
      if (initialOrdersLoaded && callbacks.onNewOrderArrived) {
        for (const order of nextOrders) {
          if (!seenOrderIds.has(order.id) && order.status === 'new') {
            callbacks.onNewOrderArrived(order);
          }
        }
      }
      nextOrders.forEach((o) => seenOrderIds.add(o.id));
      initialOrdersLoaded = true;
      latestOrders = nextOrders;
      callbacks.onOrders(nextOrders);
      loadedOrders = true;
      checkLoaded();
      reconcilePendingCreditOrders();
      pushOrdersToActiveDriverRun();
    };

    const unsubs: Array<() => void> = [];

    unsubs.push(
      subscribePublicStoreConfig(
        (cfg) => {
          if (!active) return;
          const merged = sanitizeStoreConfigForFirestore({
            ...DEFAULT_STORE_CONFIG,
            ...(cfg || {}),
          });
          latestConfig = merged;
          this.writeCachedConfig(merged);
          callbacks.onConfig(merged);
          loadedConfig = true;
          checkLoaded();
          pushOrdersToActiveDriverRun();
        },
        (err) => {
          if (!active) return;
          loadedConfig = true;
          checkLoaded();
          callbacks.onError?.(
            formatUserFriendlySyncError(err, 'تعذر تحميل إعدادات المتجر من السحابة.').message
          );
        }
      )
    );

    unsubs.push(
      subscribeAdminProducts(
        (cloudProducts) => {
          if (!active) return;
          void this.writeCachedProducts(cloudProducts.filter((p) => p.active));
          callbacks.onProducts(cloudProducts);
          loadedProducts = true;
          checkLoaded();
        },
        (err) => {
          if (!active) return;
          loadedProducts = true;
          checkLoaded();
          callbacks.onError?.(
            formatUserFriendlySyncError(err, 'تعذر تحميل الكتالوج من السحابة.').message
          );
        }
      )
    );

    unsubs.push(
      subscribeAdminOrders(
        (cloudOrders) => {
          handleOrdersSnapshot(cloudOrders);
        },
        (err) => {
          if (!active) return;
          loadedOrders = true;
          checkLoaded();
          callbacks.onError?.(
            formatUserFriendlySyncError(err, 'تعذر تحميل الطلبات من السحابة.').message
          );
        }
      )
    );

    unsubs.push(
      subscribeAdminCreditAccounts(
        (cloudAccounts) => {
          if (!active) return;
          latestAccounts = cloudAccounts;
          callbacks.onCreditAccounts(cloudAccounts);
          reconcilePendingCreditOrders();
        },
        (err) => {
          if (!active) return;
          callbacks.onError?.(
            formatUserFriendlySyncError(err, 'تعذر تحميل حسابات الآجل من السحابة.').message
          );
        }
      )
    );

    unsubs.push(
      subscribeAdminKitchenLists(
        (lists) => {
          if (!active) return;
          callbacks.onKitchenLists?.(lists);
        },
        () => {
          // non-fatal if empty
        }
      )
    );

    unsubs.push(
      subscribeAdminDriverAccess(
        (driverDoc) => {
          if (!active) return;
          const prevRunKey = activeDriverAccess?.runKey;
          activeDriverAccess = driverDoc;
          const status: DriverAccessStatus = {
            enabled: Boolean(driverDoc?.enabled && driverDoc.shareToken && driverDoc.runKey),
            hasPin: Boolean(driverDoc?.hasPin),
            ...(driverDoc?.enabled && driverDoc.shareToken
              ? { sharePath: `/driver?token=${encodeURIComponent(driverDoc.shareToken)}` }
              : {}),
            ...(driverDoc?.updatedAt ? { updatedAt: driverDoc.updatedAt } : {}),
          };
          callbacks.onDriverAccessStatus?.(status);

          const nextRunKey = driverDoc?.enabled ? driverDoc.runKey : undefined;
          if (nextRunKey !== prevRunKey) {
            unsubDriverStops?.();
            unsubDriverStops = null;
            if (nextRunKey) {
              unsubDriverStops = subscribeDriverRunStops(nextRunKey, (stops) => {
                reconcileDriverStopsIntoOrders(stops);
              });
              pushOrdersToActiveDriverRun();
            }
          }
        },
        () => {
          // non-fatal if not configured yet
        }
      )
    );

    return () => {
      active = false;
      window.clearTimeout(loadGuardTimer);
      unsubDriverStops?.();
      unsubs.forEach((u) => u());
    };
  }

  // =========================================================================
  // AUTHORITATIVE ADMIN MUTATIONS (Direct to Cloud Firestore, Fail Loudly)
  // =========================================================================

  static async saveConfig(nextConfig: StoreConfig): Promise<StoreConfig> {
    try {
      const saved = await syncConfigToFirestore({
        ...nextConfig,
        updatedAt: new Date().toISOString(),
      });
      this.writeCachedConfig(saved);
      return saved;
    } catch (err) {
      throw formatUserFriendlySyncError(
        err,
        'تعذر حفظ إعدادات المتجر في السحابة. يرجى إعادة المحاولة.'
      );
    }
  }

  static async saveProduct(
    product: WholesaleProduct,
    currentProducts: WholesaleProduct[]
  ): Promise<WholesaleProduct[]> {
    const clean: WholesaleProduct = {
      ...product,
      id: sanitizeDocId(product.id || product.sku || '', 'prod'),
      updatedAt: new Date().toISOString(),
    };

    try {
      const savedProduct = await syncProductToFirestore(clean);
      const updatedList: WholesaleProduct[] = [
        savedProduct,
        ...currentProducts.filter((p) => p.id !== savedProduct.id),
      ];
      await this.writeCachedProducts(updatedList.filter((p) => p.active));
      return updatedList;
    } catch (err) {
      throw formatUserFriendlySyncError(
        err,
        'تعذر حفظ الصنف في قاعدة البيانات السحابية.'
      );
    }
  }

  static async bulkImportProducts(
    imported: WholesaleProduct[],
    currentProducts: WholesaleProduct[],
    mode: 'merge' | 'replace' = 'merge'
  ): Promise<WholesaleProduct[]> {
    if (imported.length === 0) return currentProducts;

    const nowIso = new Date().toISOString();
    const prepared = imported.map((item) => ({
      ...item,
      id: sanitizeDocId(item.id || item.sku || '', 'prod'),
      updatedAt: item.updatedAt || nowIso,
    }));

    try {
      const savedBatch = await bulkSyncProductsToFirestore(prepared);
      const keepIds = new Set(savedBatch.map((p) => p.id));

      if (mode === 'replace') {
        const removedIds = currentProducts
          .filter((p) => !keepIds.has(p.id))
          .map((p) => p.id);
        if (removedIds.length > 0) {
          await bulkDeleteProductsFromFirestore(removedIds);
        }
      }

      const map = new Map(
        (mode === 'replace' ? [] : currentProducts).map((p) => [p.id, p])
      );
      for (const item of savedBatch) {
        map.set(item.id, item);
      }
      const updatedList = Array.from(map.values());
      await this.writeCachedProducts(updatedList.filter((p) => p.active));
      return updatedList;
    } catch (err) {
      throw formatUserFriendlySyncError(
        err,
        'تعذر استيراد الأصناف إلى قاعدة البيانات السحابية.'
      );
    }
  }

  static async deleteProduct(
    productId: string,
    currentProducts: WholesaleProduct[]
  ): Promise<WholesaleProduct[]> {
    try {
      await deleteProductFromFirestore(productId);
      const updatedList = currentProducts.filter((p) => p.id !== productId);
      await this.writeCachedProducts(updatedList.filter((p) => p.active));
      return updatedList;
    } catch (err) {
      throw formatUserFriendlySyncError(
        err,
        'تعذر حذف الصنف من قاعدة البيانات السحابية.'
      );
    }
  }

  static async bulkDeleteProducts(
    productIds: string[],
    currentProducts: WholesaleProduct[]
  ): Promise<WholesaleProduct[]> {
    const uniqueIds = Array.from(
      new Set(productIds.map((id) => (typeof id === 'string' ? id.trim() : '')).filter(Boolean))
    );
    if (uniqueIds.length === 0) return currentProducts;

    try {
      await bulkDeleteProductsFromFirestore(uniqueIds);
      const idSet = new Set(uniqueIds);
      const updatedList = currentProducts.filter((p) => !idSet.has(p.id));
      await this.writeCachedProducts(updatedList.filter((p) => p.active));
      return updatedList;
    } catch (err) {
      throw formatUserFriendlySyncError(
        err,
        'تعذر حذف الأصناف المحددة من قاعدة البيانات السحابية.'
      );
    }
  }

  static async updateOrder(
    orderId: string,
    patch: {
      status?: OrderStatus;
      paymentStatus?: PaymentStatus;
      deliveryProofUrl?: string | null;
      resolveClaim?: { resolutionNote?: string };
    },
    currentOrders: B2BOrder[],
    context?: {
      creditAccounts?: CreditAccount[];
    }
  ): Promise<B2BOrder[]> {
    const existing = currentOrders.find((o) => o.id === orderId);
    if (!existing) return currentOrders;

    const now = new Date().toISOString();
    const clearDeliveryProof = patch.deliveryProofUrl === null || patch.deliveryProofUrl === '';

    const updatedOrder: B2BOrder = {
      ...existing,
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.paymentStatus ? { paymentStatus: patch.paymentStatus } : {}),
      ...(clearDeliveryProof
        ? { deliveryProofUrl: undefined }
        : patch.deliveryProofUrl
          ? { deliveryProofUrl: patch.deliveryProofUrl }
          : {}),
      ...(patch.status === 'delivered' && !existing.deliveredAt ? { deliveredAt: now } : {}),
      ...(patch.resolveClaim && existing.deliveryClaim
        ? {
            deliveryClaim: {
              ...existing.deliveryClaim,
              status: 'resolved',
              resolvedAt: now,
              resolutionNote: (patch.resolveClaim.resolutionNote || '').trim(),
            },
          }
        : {}),
      updatedAt: now,
    };

    // If cancelling a previously non-cancelled monthly_tab order, credit back the restaurant's tab
    let updatedCreditAccount: { account: CreditAccount; ledgerEntry?: CreditLedgerEntry } | undefined;
    if (
      patch.status === 'cancelled' &&
      existing.status !== 'cancelled' &&
      existing.paymentMethod === 'monthly_tab' &&
      existing.creditAccountId &&
      context?.creditAccounts
    ) {
      const account = context.creditAccounts.find((a) => a.id === existing.creditAccountId);
      if (account && account.currentBalance > 0) {
        const refund = Math.min(account.currentBalance, Math.round(existing.grandTotal * 100) / 100);
        if (refund > 0) {
          const nextBalance = Math.max(0, Math.round((account.currentBalance - refund) * 100) / 100);
          const refundEntry: CreditLedgerEntry = {
            id: `led_cancel_${existing.id}`,
            accountId: account.id,
            type: 'payment',
            amount: refund,
            balanceAfter: nextBalance,
            orderId: existing.id,
            note: `إلغاء طلب آجل #${existing.orderNumber}`,
            createdAt: now,
          };
          updatedCreditAccount = {
            account: {
              ...account,
              currentBalance: nextBalance,
              updatedAt: now,
            },
            ledgerEntry: refundEntry,
          };
        }
      }
    }

    try {
      await updateOrderInFirestore(updatedOrder, {
        clearDeliveryProof,
        updatedCreditAccount,
      });
      return currentOrders.map((o) => (o.id === orderId ? updatedOrder : o));
    } catch (err) {
      throw formatUserFriendlySyncError(
        err,
        'تعذر تحديث حالة الطلب في قاعدة البيانات السحابية.'
      );
    }
  }

  static async adjustOrderItems(
    orderId: string,
    payload: { items: AdjustedOrderItemInput[]; adjustmentNote?: string },
    currentOrders: B2BOrder[],
    currentProducts: WholesaleProduct[],
    currentCreditAccounts: CreditAccount[],
    config: StoreConfig
  ): Promise<{
    order: B2BOrder;
    orders: B2BOrder[];
    products: WholesaleProduct[];
    creditAccounts: CreditAccount[];
  }> {
    const existing = currentOrders.find((o) => o.id === orderId);
    if (!existing) {
      throw new Error('الطلب غير موجود.');
    }

    const recalc = recalculateAdjustedOrder(
      existing,
      payload.items,
      config,
      payload.adjustmentNote
    );
    if (!recalc.valid || !recalc.updatedOrder) {
      throw new Error(recalc.errorAr || recalc.errorEn || 'تعذر تعديل أصناف الطلب.');
    }

    const nowIso = new Date().toISOString();
    const updatedOrder = recalc.updatedOrder;

    // Compute product stock updates for any returned/deducted quantities
    const productMap = new Map(currentProducts.map((p) => [p.id, p]));
    const modifiedProducts: WholesaleProduct[] = [];
    for (const deltaEntry of recalc.stockDeltas) {
      const prod = productMap.get(deltaEntry.productId);
      if (!prod) continue;
      const nextStock = Math.max(0, Math.round((prod.stockQuantity + deltaEntry.delta) * 1000) / 1000);
      const nextProd: WholesaleProduct = {
        ...prod,
        stockQuantity: nextStock,
        inStock: nextStock > 0,
        updatedAt: nowIso,
      };
      productMap.set(prod.id, nextProd);
      modifiedProducts.push(nextProd);
    }

    // Compute monthly-tab credit ledger adjustment if order total changed
    let updatedCreditAccounts = currentCreditAccounts;
    let updatedCreditPayload: { account: CreditAccount; ledgerEntry?: CreditLedgerEntry } | undefined;

    if (
      existing.paymentMethod === 'monthly_tab' &&
      existing.creditAccountId &&
      Math.abs(recalc.creditDelta) >= 0.01
    ) {
      const account = currentCreditAccounts.find((a) => a.id === existing.creditAccountId);
      if (account) {
        const nextBalance = Math.max(
          0,
          Math.round((account.currentBalance + recalc.creditDelta) * 100) / 100
        );
        const entry: CreditLedgerEntry = {
          id: `led_adj_${Date.now().toString(36)}`,
          accountId: account.id,
          type: recalc.creditDelta > 0 ? 'charge' : 'payment',
          amount: Math.abs(recalc.creditDelta),
          balanceAfter: nextBalance,
          orderId: existing.id,
          note: `تعديل فجر لطلب #${existing.orderNumber}${payload.adjustmentNote ? ` — ${payload.adjustmentNote}` : ''}`,
          createdAt: nowIso,
        };
        const nextAccount: CreditAccount = {
          ...account,
          currentBalance: nextBalance,
          updatedAt: nowIso,
          ledger: [entry, ...(account.ledger || [])],
        };
        updatedCreditPayload = { account: nextAccount, ledgerEntry: entry };
        updatedCreditAccounts = currentCreditAccounts.map((a) =>
          a.id === nextAccount.id ? nextAccount : a
        );
      }
    }

    try {
      await updateOrderInFirestore(updatedOrder, {
        updatedProducts: modifiedProducts,
        updatedCreditAccount: updatedCreditPayload,
      });

      const nextProducts = Array.from(productMap.values());
      if (modifiedProducts.length > 0) {
        await this.writeCachedProducts(nextProducts.filter((p) => p.active));
      }

      return {
        order: updatedOrder,
        orders: currentOrders.map((o) => (o.id === orderId ? updatedOrder : o)),
        products: nextProducts,
        creditAccounts: updatedCreditAccounts,
      };
    } catch (err) {
      throw formatUserFriendlySyncError(
        err,
        'تعذر حفظ تعديل الطلب في قاعدة البيانات السحابية.'
      );
    }
  }

  static async saveCreditAccount(
    payload: {
      id?: string;
      restaurantName: string;
      contactPhone: string;
      creditLimit: number;
      discountPercent?: number;
      active: boolean;
      notes?: string;
      regenerateVipToken?: boolean;
    },
    currentAccounts: CreditAccount[]
  ): Promise<CreditAccount[]> {
    const nowIso = new Date().toISOString();
    const normalizedPhone = normalizePhoneKey(payload.contactPhone);
    if (!normalizedPhone || normalizedPhone.length < 8) {
      throw new Error('يرجى إدخال رقم جوال صحيح للمطعم.');
    }

    const existing = payload.id
      ? currentAccounts.find((a) => a.id === payload.id)
      : currentAccounts.find((a) => a.normalizedPhone === normalizedPhone);

    const previousVipToken = existing?.vipToken;
    const vipToken =
      payload.regenerateVipToken || !existing?.vipToken || existing.vipToken.length < 20
        ? generateSecureToken('vip')
        : existing.vipToken;

    const account: CreditAccount = {
      id: existing?.id || sanitizeDocId(`cred_${normalizedPhone}`, 'cred'),
      restaurantName: payload.restaurantName.trim(),
      contactPhone: payload.contactPhone.trim(),
      normalizedPhone,
      creditLimit: Math.max(0, Math.round(Number(payload.creditLimit || 0) * 100) / 100),
      currentBalance: existing?.currentBalance ?? 0,
      discountPercent: sanitizeDiscountPercent(payload.discountPercent),
      active: Boolean(payload.active),
      vipToken,
      ...(payload.notes?.trim() ? { notes: payload.notes.trim() } : {}),
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
      ledger: existing?.ledger || [],
    };

    try {
      const saved = await syncCreditAccountToFirestore(account, {
        previousVipToken:
          previousVipToken && previousVipToken !== vipToken ? previousVipToken : undefined,
      });
      return [saved, ...currentAccounts.filter((a) => a.id !== saved.id)];
    } catch (err) {
      throw formatUserFriendlySyncError(
        err,
        'تعذر حفظ حساب الآجل في قاعدة البيانات السحابية.'
      );
    }
  }

  static async logCreditPayment(
    accountId: string,
    payload: { amount: number; note?: string },
    currentAccounts: CreditAccount[]
  ): Promise<CreditAccount[]> {
    const account = currentAccounts.find((a) => a.id === accountId);
    if (!account) {
      throw new Error('حساب الآجل غير موجود.');
    }
    const amount = Math.round(Number(payload.amount || 0) * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('يرجى إدخال مبلغ سداد صحيح أكبر من صفر.');
    }

    const nowIso = new Date().toISOString();
    const nextBalance = Math.max(0, Math.round((account.currentBalance - amount) * 100) / 100);
    const entry: CreditLedgerEntry = {
      id: `led_pay_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      accountId: account.id,
      type: 'payment',
      amount,
      balanceAfter: nextBalance,
      note: payload.note?.trim() || 'دفعة سداد آجل',
      createdAt: nowIso,
    };

    const updated: CreditAccount = {
      ...account,
      currentBalance: nextBalance,
      updatedAt: nowIso,
      ledger: [entry, ...(account.ledger || [])],
    };

    try {
      const saved = await syncCreditAccountToFirestore(updated, {
        newLedgerEntry: entry,
      });
      return currentAccounts.map((a) => (a.id === saved.id ? saved : a));
    } catch (err) {
      throw formatUserFriendlySyncError(
        err,
        'تعذر تسجيل دفعة السداد في قاعدة البيانات السحابية.'
      );
    }
  }

  static async saveKitchenList(
    payload: {
      contactPhone: string;
      restaurantName: string;
      items: PantryListItem[];
    },
    currentLists: Record<string, RestaurantKitchenList>
  ): Promise<Record<string, RestaurantKitchenList>> {
    const normalizedPhone = normalizePhoneKey(payload.contactPhone);
    if (!normalizedPhone || normalizedPhone.length < 8) {
      throw new Error('رقم الجوال غير صالح لحفظ قائمة المطعم.');
    }
    const list: RestaurantKitchenList = {
      normalizedPhone,
      restaurantName: (payload.restaurantName || '').trim(),
      items: sanitizePantryItems(payload.items),
      updatedAt: new Date().toISOString(),
    };

    try {
      const saved = await syncKitchenListToFirestore(list);
      return {
        ...currentLists,
        [saved.normalizedPhone]: saved,
      };
    } catch (err) {
      throw formatUserFriendlySyncError(
        err,
        'تعذر حفظ قائمة المطعم السريعة في قاعدة البيانات السحابية.'
      );
    }
  }

  // =========================================================================
  // BUYER FIRESTORE-FIRST OPERATIONS (Checkout, Tracking, Invoices, VIP, Pantry)
  // =========================================================================

  static async checkVipEligibility(vipToken: string): Promise<CreditEligibilityResponse> {
    const token = (vipToken || '').trim();
    if (token.length < 20) return { approved: false };
    try {
      const docData = await fetchVipLinkFromFirestore(token);
      if (!docData || !docData.active) {
        return { approved: false };
      }
      return {
        approved: true,
        restaurantName: docData.restaurantName,
        creditLimit: docData.creditLimit,
        currentBalance: docData.currentBalance,
        remainingCredit: docData.remainingCredit,
        discountPercent: docData.discountPercent,
      };
    } catch {
      return { approved: false };
    }
  }

  static async submitCustomerOrder(params: {
    restaurantName: string;
    contactPhone: string;
    deliveryAddress: string;
    gpsUrl?: string;
    deliveryNote?: string;
    paymentMethod: PaymentMethod;
    bankSenderName?: string;
    bankReceiptUrl?: string;
    vipToken?: string | null;
    items: CartEntry[];
    catalog: WholesaleProduct[];
    config: StoreConfig;
  }): Promise<B2BOrder> {
    if (!params.config.isAcceptingOrders) {
      throw new Error(
        params.config.closedMessageAr || 'المتجر متوقف مؤقتاً عن استقبال الطلبات.'
      );
    }

    let vipLink: PublicVipLinkDoc | null = null;
    if (params.vipToken && params.vipToken.trim().length >= 20) {
      vipLink = await fetchVipLinkFromFirestore(params.vipToken.trim()).catch(() => null);
    }

    const activeVipDiscount = vipLink?.active ? Number(vipLink.discountPercent || 0) : 0;
    const calc = calculateAuthoritativeOrder(params.items, params.catalog, params.config, {
      discountPercent: activeVipDiscount,
    });
    if (!calc.valid) {
      throw new Error(calc.errorAr || calc.errorEn || 'تعذر التحقق من أصناف السلة.');
    }

    if (params.paymentMethod === 'monthly_tab') {
      if (!vipLink || !vipLink.active) {
        throw new Error('رابط الآجل الشهري غير صالح أو متوقف.');
      }
      if (vipLink.remainingCredit < calc.grandTotal) {
        throw new Error('الرصيد المتاح في الآجل الشهري لا يكفي لقيمة هذا الطلب.');
      }
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const cutoff = evaluateCutoffStatus(params.config, now);
    const orderId = `ord_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const orderNumber = generateOrderNumber(now);
    const trackingToken = generateSecureToken('trk');

    const order: B2BOrder = {
      id: orderId,
      orderNumber,
      trackingToken,
      restaurantName: params.restaurantName.trim(),
      contactPhone: params.contactPhone.trim(),
      deliveryAddress: params.deliveryAddress.trim(),
      ...(params.gpsUrl?.trim() ? { gpsUrl: params.gpsUrl.trim() } : {}),
      ...(params.deliveryNote?.trim() ? { deliveryNote: params.deliveryNote.trim() } : {}),
      paymentMethod: params.paymentMethod,
      paymentStatus: params.paymentMethod === 'monthly_tab' ? 'on_tab' : 'unpaid',
      status: 'new',
      items: calc.items,
      itemsSummary: calc.itemsSummary,
      subtotal: calc.subtotal,
      ...(calc.discountPercent > 0
        ? {
            discountPercent: calc.discountPercent,
            discountAmount: calc.discountAmount,
          }
        : {}),
      deliveryFee: calc.deliveryFee,
      vatAmount: calc.vatAmount,
      grandTotal: calc.grandTotal,
      cutoffBatchDate: cutoff.targetDeliveryDate,
      ...(params.paymentMethod === 'monthly_tab' && vipLink
        ? { creditAccountId: vipLink.accountId }
        : {}),
      ...(params.paymentMethod === 'bank_transfer' && params.bankSenderName?.trim()
        ? { bankSenderName: params.bankSenderName.trim() }
        : {}),
      ...(params.paymentMethod === 'bank_transfer' && params.bankReceiptUrl?.trim()
        ? {
            bankReceiptUrl: params.bankReceiptUrl.trim(),
            bankReceiptUploadedAt: nowIso,
          }
        : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    try {
      const created = await createOrderInFirestore(order);
      this.saveBuyerOrderLocally(created);
      return created;
    } catch (err) {
      throw formatUserFriendlySyncError(
        err,
        'تعذر إرسال الطلب إلى السحابة. يرجى التحقق من الاتصال والمحاولة مجدداً.'
      );
    }
  }

  static async fetchInvoiceOrder(params: {
    orderNumber?: string | null;
    trackingToken?: string | null;
  }): Promise<B2BOrder | null> {
    const token = (params.trackingToken || '').trim();
    const orderNum = (params.orderNumber || '').trim();
    const localOrders = readBuyerOrdersStorage();
    const localMatch = localOrders.find(
      (o) =>
        (token && o.trackingToken === token) ||
        (orderNum && o.orderNumber.toLowerCase() === orderNum.toLowerCase())
    );

    const lookupToken = token || localMatch?.trackingToken || '';
    if (lookupToken.length >= 20) {
      try {
        const statusDoc = await fetchOrderStatusByToken(lookupToken);
        if (statusDoc) {
          const hydrated = publicStatusToOrderView(statusDoc, localMatch);
          if (localMatch) {
            this.saveBuyerOrderLocally(hydrated);
          }
          return hydrated;
        }
      } catch {
        // Fall through to local match if offline
      }
    }

    return localMatch || null;
  }

  static async lookupCustomerPortal(
    rawPhone: string,
    vipToken?: string | null
  ): Promise<CustomerPortalLookup> {
    const normalizedPhone = normalizePhoneKey(rawPhone);
    const localOrders = this.getBuyerOrdersLocally(rawPhone);

    // Refresh live status/adjustments/delivery proofs from Firestore /orderStatus/{trackingToken}
    const refreshedOrders = await Promise.all(
      localOrders.map(async (localOrder) => {
        if (!localOrder.trackingToken || localOrder.trackingToken.length < 20) {
          return localOrder;
        }
        try {
          const statusDoc = await fetchOrderStatusByToken(localOrder.trackingToken);
          if (!statusDoc) return localOrder;
          const hydrated = publicStatusToOrderView(statusDoc, localOrder);
          this.saveBuyerOrderLocally(hydrated);
          return hydrated;
        } catch {
          return localOrder;
        }
      })
    );

    refreshedOrders.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

    let creditAccount: CustomerPortalLookup['creditAccount'] = null;
    if (vipToken && vipToken.trim().length >= 20) {
      const vipDoc = await fetchVipLinkFromFirestore(vipToken.trim()).catch(() => null);
      if (vipDoc) {
        creditAccount = {
          id: vipDoc.accountId,
          restaurantName: vipDoc.restaurantName,
          creditLimit: vipDoc.creditLimit,
          currentBalance: vipDoc.currentBalance,
          remainingCredit: vipDoc.remainingCredit,
          discountPercent: vipDoc.discountPercent,
          active: vipDoc.active,
          ledger: [],
        };
      }
    }

    return {
      found: refreshedOrders.length > 0 || Boolean(creditAccount),
      normalizedPhone,
      orders: refreshedOrders,
      creditAccount,
    };
  }

  static async uploadCustomerBankReceipt(
    order: B2BOrder,
    imageDataUrl: string
  ): Promise<B2BOrder> {
    if (!order.trackingToken || order.trackingToken.length < 20) {
      throw new Error('تعذر رفع الإيصال لهذا الطلب (لا يوجد رمز تتبع سحابي).');
    }
    try {
      const res = await uploadCustomerReceiptInFirestore(order.trackingToken, imageDataUrl);
      const updated: B2BOrder = {
        ...order,
        bankReceiptUrl: res.bankReceiptUrl,
        bankReceiptUploadedAt: res.bankReceiptUploadedAt,
        updatedAt: res.updatedAt,
      };
      this.saveBuyerOrderLocally(updated);
      return updated;
    } catch (err) {
      throw formatUserFriendlySyncError(err, 'تعذر رفع صورة إيصال التحويل البنكي.');
    }
  }

  static async submitCustomerClaim(
    order: B2BOrder,
    reason: DeliveryClaimReason,
    note: string
  ): Promise<B2BOrder> {
    if (!order.trackingToken || order.trackingToken.length < 20) {
      throw new Error('تعذر إرسال البلاغ لهذا الطلب (لا يوجد رمز تتبع سحابي).');
    }
    const nowIso = new Date().toISOString();
    try {
      const savedClaim = await submitCustomerClaimInFirestore(order.trackingToken, {
        status: 'open',
        reason,
        note: note.trim(),
        reportedAt: nowIso,
      });
      const updated: B2BOrder = {
        ...order,
        deliveryClaim: savedClaim,
        updatedAt: nowIso,
      };
      this.saveBuyerOrderLocally(updated);
      return updated;
    } catch (err) {
      throw formatUserFriendlySyncError(err, 'تعذر إرسال بلاغ النقص أو التلف.');
    }
  }

  static async lookupKitchenList(rawPhone: string): Promise<KitchenListLookupResponse> {
    const normalizedPhone = normalizePhoneKey(rawPhone);
    if (!normalizedPhone || normalizedPhone.length < 8) {
      return {
        found: false,
        normalizedPhone: '',
        totalOrders: 0,
        assignedList: [],
        historyItems: [],
      };
    }

    const pantryDoc = await fetchKitchenPantryByPhone(normalizedPhone).catch(() => null);
    const localOrders = this.getBuyerOrdersLocally(normalizedPhone);
    const history = computeRestaurantOrderHistory(localOrders, normalizedPhone);

    const assignedList = pantryDoc?.items || [];
    const found = assignedList.length > 0 || history.totalOrders > 0;

    return {
      found,
      normalizedPhone,
      restaurantName: localOrders[0]?.restaurantName,
      totalOrders: history.totalOrders,
      assignedList,
      historyItems: history.historyItems,
    };
  }

  static async lookupKitchenListByHash(
    phoneHash: string,
    savedPhone?: string
  ): Promise<KitchenListLookupResponse> {
    const cleanHash = (phoneHash || '').trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(cleanHash)) {
      return {
        found: false,
        normalizedPhone: '',
        totalOrders: 0,
        assignedList: [],
        historyItems: [],
      };
    }

    const pantryDoc = await fetchKitchenPantryByHash(cleanHash).catch(() => null);
    const localOrders = savedPhone ? this.getBuyerOrdersLocally(savedPhone) : [];
    const history = savedPhone
      ? computeRestaurantOrderHistory(localOrders, savedPhone)
      : { totalOrders: 0, historyItems: [] };

    const assignedList = pantryDoc?.items || [];
    const found = assignedList.length > 0 || history.totalOrders > 0;

    return {
      found,
      normalizedPhone: savedPhone ? normalizePhoneKey(savedPhone) : '',
      restaurantName: localOrders[0]?.restaurantName,
      totalOrders: history.totalOrders,
      assignedList,
      historyItems: history.historyItems,
    };
  }

  // =========================================================================
  // FIRESTORE-NATIVE DRIVER PORTAL OPERATIONS (Admin + Standalone Driver)
  // =========================================================================

  static async manageDriverAccess(
    payload: { action: 'setup' | 'rotate' | 'disable'; pin?: string },
    context: { config: StoreConfig; orders: B2BOrder[] }
  ): Promise<DriverAccessStatus> {
    const nowIso = new Date().toISOString();
    try {
      const existing = await getAdminDriverAccessDoc().catch(() => null);

      if (payload.action === 'disable') {
        await saveDriverAccessConfigInFirestore(
          {
            enabled: false,
            hasPin: false,
            updatedAt: nowIso,
          },
          { previousRunKey: existing?.runKey }
        );
        return { enabled: false, hasPin: false, updatedAt: nowIso };
      }

      const cleanPin = normalizeArabicDigits(payload.pin || '').trim();
      if (!isValidDriverPin(cleanPin)) {
        throw new Error('أدخل رمز PIN للمندوب (من 4 إلى 6 أرقام) لإنشاء أو تحديث الرابط.');
      }

      const shareToken = generateSecureToken('drv');
      const runKey = await hashDriverRunKey(shareToken, cleanPin);
      if (!runKey) {
        throw new Error('تعذر توليد مفتاح أمان رابط المندوب.');
      }

      await saveDriverAccessConfigInFirestore(
        {
          enabled: true,
          hasPin: true,
          shareToken,
          runKey,
          updatedAt: nowIso,
        },
        {
          previousRunKey: existing?.runKey,
          storeConfig: context.config,
          orders: context.orders,
        }
      );

      return {
        enabled: true,
        hasPin: true,
        sharePath: `/driver?token=${encodeURIComponent(shareToken)}`,
        updatedAt: nowIso,
      };
    } catch (err) {
      if (err instanceof Error && /PIN|مفتاح/.test(err.message)) {
        throw err;
      }
      throw formatUserFriendlySyncError(
        err,
        'تعذر تحديث رابط المندوب في قاعدة البيانات السحابية.'
      );
    }
  }

  static async unlockDriverPortal(
    shareToken: string,
    pin: string
  ): Promise<{ runKey: string; meta: DriverRunMetaDoc }> {
    const cleanPin = normalizeArabicDigits(pin).trim();
    const runKey = await hashDriverRunKey(shareToken, cleanPin);
    if (!runKey) {
      throw new Error('الرابط أو رمز PIN غير صحيح.');
    }
    const meta = await fetchDriverRunMetaFromFirestore(runKey);
    if (!meta || !meta.enabled) {
      throw new Error('الرابط أو رمز PIN غير صحيح، أو تم تعطيل الرابط من المالك.');
    }
    return { runKey, meta };
  }

  static subscribeDriverPortalStops(
    runKey: string,
    onUpdate: (orders: B2BOrder[]) => void,
    onError?: (message: string) => void
  ): () => void {
    return subscribeDriverRunStops(
      runKey,
      (stops) => {
        onUpdate(stops.map(driverStopToOrderView));
      },
      (err) => {
        const raw = err instanceof Error ? err.message : String(err || '');
        if (/permission-denied|Missing or insufficient permissions/i.test(raw)) {
          onError?.('انتهت جلسة المندوب أو تم تعطيل الرابط من قِبل المالك.');
          return;
        }
        onError?.('تعذر مزامنة كشف التوصيل من السحابة.');
      }
    );
  }

  static async updateDriverStop(
    runKey: string,
    orderId: string,
    patch: {
      status?: 'out_for_delivery' | 'delivered';
      paymentStatus?: 'paid' | 'on_tab';
      deliveryProofUrl?: string | null;
    }
  ): Promise<void> {
    try {
      await updateDriverStopInFirestore(runKey, orderId, patch);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err || '');
      if (/permission-denied|Missing or insufficient permissions/i.test(raw)) {
        throw new Error('انتهت جلسة المندوب أو تم تعطيل الرابط من قِبل المالك.');
      }
      throw new Error('تعذر تحديث حالة المحطة في السحابة. يرجى إعادة المحاولة.');
    }
  }
}
