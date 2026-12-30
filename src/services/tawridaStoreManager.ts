import type {
  B2BOrder,
  CreditAccount,
  OrderStatus,
  PantryListItem,
  PaymentStatus,
  RestaurantKitchenList,
  StoreConfig,
  WholesaleProduct,
} from '../types/tawrida';
import { DEFAULT_STORE_CONFIG } from '../data/tawridaDefaults';
import {
  adjustAdminOrderItems,
  bulkDeleteAdminProducts,
  bulkImportAdminProducts,
  deleteAdminProduct,
  fetchAdminState,
  fetchStorefrontBootstrap,
  recordCreditPayment,
  saveAdminConfig,
  saveAdminKitchenList,
  updateAdminOrder,
  upsertAdminProduct,
  upsertCreditAccount,
} from './tawridaApi';
import type { AdjustedOrderItemInput } from '../utils/tawridaLogic';
import {
  auth,
  bulkDeleteProductsFromFirestore,
  bulkSyncProductsToFirestore,
  deleteProductFromFirestore,
  isVerifiedOwnerAdmin,
  subscribeAdminCreditAccounts,
  subscribeAdminOrders,
  subscribeAdminProducts,
  subscribePublicProducts,
  subscribePublicStoreConfig,
  syncConfigToFirestore,
  syncCreditAccountToFirestore,
  syncOrderToFirestore,
  syncProductToFirestore,
  updateOrderInFirestore,
} from './tawridaFirebase';

/**
 * TawridaStoreManager — Single-Store Storage Engine modeled on Quick E-Commerce's
 * hybrid Firestore + IndexedDB + Server API architecture:
 *
 * 1. Instant local cache via IndexedDB (`tawrida_catalog_idb`) + `localStorage` for
 *    sub-second loads & offline browsing on older Android phones.
 * 2. Real-time Firestore `onSnapshot` listeners for live catalog, config, incoming orders,
 *    and credit ledger across devices & Firebase Hosting deployments.
 * 3. Server API synchronization (`/api/tawrida/*`) so server-side price, MOQ, stock, and
 *    credit-limit validation stays authoritative alongside Firestore.
 * 4. Starts completely empty (zero fake products, zero fake orders).
 */

const IDB_NAME = 'tawrida_catalog_idb';
const IDB_VERSION = 1;
const IDB_STORE = 'catalog_cache';
const CONFIG_CACHE_KEY = 'tawrida_config_cache_v2';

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

function toSyncError(err: unknown, fallbackAr: string): Error {
  if (err instanceof Error && err.message.trim()) {
    return err;
  }
  return new Error(fallbackAr);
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
        return { ...DEFAULT_STORE_CONFIG, ...(JSON.parse(raw) as Partial<StoreConfig>) };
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

  /**
   * Storefront live subscription:
   * Hydrates immediately from IndexedDB + localStorage, then attaches Firestore
   * `onSnapshot` listeners + server bootstrap so updates appear automatically.
   */
  static subscribeStorefront(callbacks: {
    onConfig: (config: StoreConfig) => void;
    onProducts: (products: WholesaleProduct[]) => void;
  }): () => void {
    let active = true;
    let receivedFirestoreProducts = false;

    // 1. Instant local cache
    callbacks.onConfig(this.readCachedConfig());
    void this.readCachedProducts().then((cached) => {
      if (active && cached.length > 0 && !receivedFirestoreProducts) {
        callbacks.onProducts(cached);
      }
    });

    // 2. Real-time Firestore listeners (primary cloud source of truth)
    const unsubConfig = subscribePublicStoreConfig((cloudConfig) => {
      if (!active || !cloudConfig) return;
      const merged = { ...DEFAULT_STORE_CONFIG, ...cloudConfig };
      this.writeCachedConfig(merged);
      callbacks.onConfig(merged);
    });

    const unsubProducts = subscribePublicProducts((cloudProducts) => {
      if (!active) return;
      receivedFirestoreProducts = true;
      void this.writeCachedProducts(cloudProducts);
      callbacks.onProducts(cloudProducts);
    });

    // 3. Server bootstrap fallback/sync (keeps local API state in sync when Firestore is empty or offline)
    fetchStorefrontBootstrap()
      .then((payload) => {
        if (!active) return;
        if (payload.config) {
          const merged = { ...DEFAULT_STORE_CONFIG, ...payload.config };
          this.writeCachedConfig(merged);
          callbacks.onConfig(merged);
        }
        if (Array.isArray(payload.products) && !receivedFirestoreProducts) {
          void this.writeCachedProducts(payload.products);
          callbacks.onProducts(payload.products);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      unsubConfig();
      unsubProducts();
    };
  }

  /**
   * Owner Admin real-time subscriptions (exact Quick E-Commerce pattern):
   * - Loads from `/api/tawrida/admin/state` AND attaches live Firestore `onSnapshot`
   *   streams for products, orders, creditAccounts, and config whenever Firebase owner auth is active.
   * - Calls `onNewOrderArrived` whenever a brand-new order enters live so the owner hears
   *   a chime and sees an instant notification toast!
   */
  static subscribeAdminPortal(callbacks: {
    onConfig: (config: StoreConfig) => void;
    onProducts: (products: WholesaleProduct[]) => void;
    onOrders: (orders: B2BOrder[]) => void;
    onCreditAccounts: (accounts: CreditAccount[]) => void;
    onKitchenLists?: (lists: Record<string, RestaurantKitchenList>) => void;
    onNewOrderArrived?: (order: B2BOrder) => void;
    onLoaded?: () => void;
    onError?: (message: string) => void;
  }): () => void {
    let active = true;
    const seenOrderIds = new Set<string>();
    let initialOrdersLoaded = false;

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
      callbacks.onOrders(nextOrders);
    };

    // 1. Fetch authoritative admin state from API
    fetchAdminState()
      .then((state) => {
        if (!active || !state || !state.config) return;
        const products = Array.isArray(state.products) ? state.products : [];
        const orders = Array.isArray(state.orders) ? state.orders : [];
        const creditAccounts = Array.isArray(state.creditAccounts) ? state.creditAccounts : [];
        const kitchenLists =
          state.kitchenLists && typeof state.kitchenLists === 'object' ? state.kitchenLists : {};
        this.writeCachedConfig(state.config);
        void this.writeCachedProducts(products);
        callbacks.onConfig(state.config);
        callbacks.onProducts(products);
        handleOrdersSnapshot(orders);
        callbacks.onCreditAccounts(creditAccounts);
        callbacks.onKitchenLists?.(kitchenLists);
        callbacks.onLoaded?.();
      })
      .catch((err) => {
        if (!active) return;
        if (!isVerifiedOwnerAdmin(auth.currentUser)) {
          callbacks.onError?.(err instanceof Error ? err.message : 'Failed to load admin data');
        }
        callbacks.onLoaded?.();
      });

    // 2. Attach real-time Firestore listeners when authenticated as Firebase owner
    const unsubs: Array<() => void> = [];
    if (isVerifiedOwnerAdmin(auth.currentUser)) {
      unsubs.push(
        subscribePublicStoreConfig((cfg) => {
          if (active && cfg) {
            const merged = { ...DEFAULT_STORE_CONFIG, ...cfg };
            this.writeCachedConfig(merged);
            callbacks.onConfig(merged);
          }
        })
      );
      unsubs.push(
        subscribeAdminProducts((cloudProducts) => {
          if (active) {
            void this.writeCachedProducts(cloudProducts);
            callbacks.onProducts(cloudProducts);
          }
        })
      );
      unsubs.push(
        subscribeAdminOrders((cloudOrders) => {
          if (active) {
            handleOrdersSnapshot(cloudOrders);
          }
        })
      );
      unsubs.push(
        subscribeAdminCreditAccounts((cloudAccounts) => {
          if (active) {
            callbacks.onCreditAccounts(cloudAccounts);
          }
        })
      );
    }

    // 3. Lightweight polling fallback (every 12s) when signed in via passcode without Google popup
    const pollTimer = window.setInterval(() => {
      if (!active || isVerifiedOwnerAdmin(auth.currentUser)) return;
      fetchAdminState()
        .then((state) => {
          if (!active || !state) return;
          if (state.config) {
            this.writeCachedConfig(state.config);
            callbacks.onConfig(state.config);
          }
          if (Array.isArray(state.products)) {
            void this.writeCachedProducts(state.products);
            callbacks.onProducts(state.products);
          }
          if (Array.isArray(state.orders)) {
            handleOrdersSnapshot(state.orders);
          }
        })
        .catch(() => {});
    }, 12_000);

    return () => {
      active = false;
      window.clearInterval(pollTimer);
      unsubs.forEach((u) => u());
    };
  }

  // =========================================================================
  // MUTATIONS (Write to Authoritative Server API + Firestore + IndexedDB)
  // Never fake success when BOTH server and Firestore fail!
  // =========================================================================

  static async saveProduct(
    product: WholesaleProduct,
    currentProducts: WholesaleProduct[]
  ): Promise<WholesaleProduct[]> {
    const clean: WholesaleProduct = {
      ...product,
      updatedAt: new Date().toISOString(),
    };

    let savedProduct = clean;
    let updatedList: WholesaleProduct[] = [
      clean,
      ...currentProducts.filter((p) => p.id !== clean.id),
    ];
    let serverSaved = false;
    let serverError: unknown = null;

    try {
      const res = await upsertAdminProduct(clean);
      savedProduct = res.product;
      updatedList = res.products;
      serverSaved = true;
    } catch (err) {
      serverError = err;
    }

    let firestoreSaved = false;
    let firestoreError: unknown = null;
    if (isVerifiedOwnerAdmin(auth.currentUser)) {
      try {
        await syncProductToFirestore(savedProduct);
        firestoreSaved = true;
      } catch (err) {
        firestoreError = err;
        console.warn('Firestore product write notice:', err);
      }
    }

    if (!serverSaved && !firestoreSaved) {
      throw toSyncError(
        serverError || firestoreError,
        'تعذر حفظ الصنف على الخادم. يرجى التحقق من الاتصال أو إعادة تسجيل الدخول.'
      );
    }

    await this.writeCachedProducts(updatedList);
    return updatedList;
  }

  static async bulkImportProducts(
    imported: WholesaleProduct[],
    currentProducts: WholesaleProduct[],
    mode: 'merge' | 'replace' = 'merge'
  ): Promise<WholesaleProduct[]> {
    if (imported.length === 0) return currentProducts;

    const map = new Map(
      (mode === 'replace' ? [] : currentProducts).map((p) => [p.id, p])
    );
    for (const item of imported) {
      map.set(item.id, item);
    }
    let updatedList = Array.from(map.values());

    let serverSaved = false;
    let serverError: unknown = null;
    const canonicalSaved: WholesaleProduct[] = [];

    try {
      const CHUNK_SIZE = 250;
      for (let i = 0; i < imported.length; i += CHUNK_SIZE) {
        const chunkMode: 'merge' | 'replace' = i === 0 ? mode : 'merge';
        const res = await bulkImportAdminProducts(
          imported.slice(i, i + CHUNK_SIZE),
          chunkMode
        );
        updatedList = res.products;
        if (Array.isArray(res.savedProducts)) {
          canonicalSaved.push(...res.savedProducts);
        }
      }
      serverSaved = true;
    } catch (err) {
      serverError = err;
    }

    let firestoreSaved = false;
    let firestoreError: unknown = null;
    if (isVerifiedOwnerAdmin(auth.currentUser)) {
      // Always sync the canonical server-saved products (same IDs) when server succeeded
      // so client Firestore never creates duplicate IDs!
      const toSync = serverSaved && canonicalSaved.length > 0 ? canonicalSaved : imported;
      const keepIds = new Set(toSync.map((p) => p.id));
      const removedIds =
        mode === 'replace'
          ? currentProducts.filter((p) => !keepIds.has(p.id)).map((p) => p.id)
          : [];
      try {
        await bulkSyncProductsToFirestore(toSync);
        if (removedIds.length > 0) {
          await bulkDeleteProductsFromFirestore(removedIds);
        }
        firestoreSaved = true;
      } catch (err) {
        firestoreError = err;
        console.warn('Firestore bulk write notice:', err);
      }
    }

    if (!serverSaved && !firestoreSaved) {
      throw toSyncError(
        serverError || firestoreError,
        'تعذر استيراد الأصناف إلى الخادم. يرجى التحقق من الاتصال أو إعادة تسجيل الدخول.'
      );
    }

    await this.writeCachedProducts(updatedList);
    return updatedList;
  }

  static async deleteProduct(
    productId: string,
    currentProducts: WholesaleProduct[]
  ): Promise<WholesaleProduct[]> {
    let updatedList = currentProducts.filter((p) => p.id !== productId);
    let serverSaved = false;
    let serverError: unknown = null;

    try {
      const res = await deleteAdminProduct(productId);
      updatedList = res.products;
      serverSaved = true;
    } catch (err) {
      serverError = err;
    }

    let firestoreSaved = false;
    let firestoreError: unknown = null;
    if (isVerifiedOwnerAdmin(auth.currentUser)) {
      try {
        await deleteProductFromFirestore(productId);
        firestoreSaved = true;
      } catch (err) {
        firestoreError = err;
        console.warn('Firestore delete notice:', err);
      }
    }

    if (!serverSaved && !firestoreSaved) {
      throw toSyncError(
        serverError || firestoreError,
        'تعذر حذف الصنف من الخادم. يرجى إعادة تسجيل الدخول والمحاولة مجدداً.'
      );
    }

    await this.writeCachedProducts(updatedList);
    return updatedList;
  }

  static async bulkDeleteProducts(
    productIds: string[],
    currentProducts: WholesaleProduct[]
  ): Promise<WholesaleProduct[]> {
    const uniqueIds = Array.from(
      new Set(productIds.map((id) => (typeof id === 'string' ? id.trim() : '')).filter(Boolean))
    );
    if (uniqueIds.length === 0) return currentProducts;

    const idSet = new Set(uniqueIds);
    let updatedList = currentProducts.filter((p) => !idSet.has(p.id));
    let serverSaved = false;
    let serverError: unknown = null;

    try {
      const CHUNK_SIZE = 250;
      for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
        const res = await bulkDeleteAdminProducts(uniqueIds.slice(i, i + CHUNK_SIZE));
        updatedList = res.products;
      }
      serverSaved = true;
    } catch (err) {
      serverError = err;
    }

    let firestoreSaved = false;
    let firestoreError: unknown = null;
    if (isVerifiedOwnerAdmin(auth.currentUser)) {
      try {
        await bulkDeleteProductsFromFirestore(uniqueIds);
        firestoreSaved = true;
      } catch (err) {
        firestoreError = err;
        console.warn('Firestore bulk delete notice:', err);
      }
    }

    if (!serverSaved && !firestoreSaved) {
      throw toSyncError(
        serverError || firestoreError,
        'تعذر حذف الأصناف المحددة من الخادم. يرجى إعادة تسجيل الدخول والمحاولة مجدداً.'
      );
    }

    await this.writeCachedProducts(updatedList);
    return updatedList;
  }

  static async updateOrder(
    orderId: string,
    patch: {
      status?: OrderStatus;
      paymentStatus?: PaymentStatus;
      deliveryProofUrl?: string | null;
      resolveClaim?: { resolutionNote?: string };
    },
    currentOrders: B2BOrder[]
  ): Promise<B2BOrder[]> {
    const now = new Date().toISOString();
    let updatedOrder = currentOrders.find((o) => o.id === orderId);
    if (!updatedOrder) return currentOrders;

    updatedOrder = {
      ...updatedOrder,
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.paymentStatus ? { paymentStatus: patch.paymentStatus } : {}),
      ...(patch.deliveryProofUrl !== undefined
        ? { deliveryProofUrl: patch.deliveryProofUrl || undefined }
        : {}),
      ...(patch.status === 'delivered' && !updatedOrder.deliveredAt
        ? { deliveredAt: now }
        : {}),
      ...(patch.resolveClaim && updatedOrder.deliveryClaim
        ? {
            deliveryClaim: {
              ...updatedOrder.deliveryClaim,
              status: 'resolved',
              resolvedAt: now,
              resolutionNote: (patch.resolveClaim.resolutionNote || '').trim(),
            },
          }
        : {}),
      updatedAt: now,
    };

    let serverSaved = false;
    let serverError: unknown = null;
    try {
      const res = await updateAdminOrder(orderId, patch);
      updatedOrder = res.order;
      serverSaved = true;
    } catch (err) {
      serverError = err;
    }

    let firestoreSaved = false;
    let firestoreError: unknown = null;
    if (isVerifiedOwnerAdmin(auth.currentUser)) {
      try {
        await updateOrderInFirestore(orderId, {
          status: updatedOrder.status,
          paymentStatus: updatedOrder.paymentStatus,
          ...(updatedOrder.deliveryProofUrl ? { deliveryProofUrl: updatedOrder.deliveryProofUrl } : {}),
          ...(updatedOrder.deliveredAt ? { deliveredAt: updatedOrder.deliveredAt } : {}),
          ...(updatedOrder.deliveryClaim ? { deliveryClaim: updatedOrder.deliveryClaim } : {}),
          updatedAt: updatedOrder.updatedAt,
        });
        firestoreSaved = true;
      } catch (err) {
        firestoreError = err;
        console.warn('Firestore order update notice:', err);
      }
    }

    if (!serverSaved && !firestoreSaved) {
      throw toSyncError(
        serverError || firestoreError,
        'تعذر تحديث حالة الطلب على الخادم. يرجى إعادة تسجيل الدخول والمحاولة مجدداً.'
      );
    }

    return currentOrders.map((o) => (o.id === orderId ? updatedOrder! : o));
  }

  static async adjustOrderItems(
    orderId: string,
    payload: { items: AdjustedOrderItemInput[]; adjustmentNote?: string },
    currentOrders: B2BOrder[]
  ): Promise<{
    order: B2BOrder;
    orders: B2BOrder[];
    products: WholesaleProduct[];
    creditAccounts: CreditAccount[];
  }> {
    const res = await adjustAdminOrderItems(orderId, payload);
    const updatedOrder = res.order;

    await updateOrderInFirestore(orderId, {
      items: updatedOrder.items,
      itemsSummary: updatedOrder.itemsSummary,
      subtotal: updatedOrder.subtotal,
      deliveryFee: updatedOrder.deliveryFee,
      vatAmount: updatedOrder.vatAmount,
      grandTotal: updatedOrder.grandTotal,
      adjustmentNote: updatedOrder.adjustmentNote,
      adjustedAt: updatedOrder.adjustedAt,
      updatedAt: updatedOrder.updatedAt,
    }).catch((err) => console.warn('Firestore order adjustment notice:', err));

    if (res.products?.length) {
      await this.writeCachedProducts(res.products);
    }

    return {
      order: updatedOrder,
      orders: currentOrders.map((o) => (o.id === orderId ? updatedOrder : o)),
      products: res.products,
      creditAccounts: res.creditAccounts,
    };
  }

  static async saveConfig(nextConfig: StoreConfig): Promise<StoreConfig> {
    let saved = { ...nextConfig, updatedAt: new Date().toISOString() };
    let serverSaved = false;
    let serverError: unknown = null;

    try {
      const res = await saveAdminConfig(saved);
      saved = res.config;
      serverSaved = true;
    } catch (err) {
      serverError = err;
    }

    let firestoreSaved = false;
    let firestoreError: unknown = null;
    if (isVerifiedOwnerAdmin(auth.currentUser)) {
      try {
        await syncConfigToFirestore(saved);
        firestoreSaved = true;
      } catch (err) {
        firestoreError = err;
        console.warn('Firestore config write notice:', err);
      }
    }

    if (!serverSaved && !firestoreSaved) {
      throw toSyncError(
        serverError || firestoreError,
        'تعذر حفظ إعدادات المتجر على الخادم. يرجى إعادة تسجيل الدخول والمحاولة مجدداً.'
      );
    }

    this.writeCachedConfig(saved);
    return saved;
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
    const res = await upsertCreditAccount(payload);
    await syncCreditAccountToFirestore(res.account).catch((err) =>
      console.warn('Firestore creditAccount write notice:', err)
    );
    return res.creditAccounts.length ? res.creditAccounts : currentAccounts;
  }

  static async logCreditPayment(
    accountId: string,
    payload: { amount: number; note?: string },
    currentAccounts: CreditAccount[]
  ): Promise<CreditAccount[]> {
    const res = await recordCreditPayment(accountId, payload);
    const latestEntry = res.account.ledger?.[0];
    await syncCreditAccountToFirestore(res.account, latestEntry).catch((err) =>
      console.warn('Firestore ledger write notice:', err)
    );
    return res.creditAccounts.length ? res.creditAccounts : currentAccounts;
  }

  static async saveKitchenList(payload: {
    contactPhone: string;
    restaurantName: string;
    items: PantryListItem[];
  }): Promise<Record<string, RestaurantKitchenList>> {
    const res = await saveAdminKitchenList(payload);
    return res.kitchenLists || {};
  }

  static async mirrorOrderToFirestore(order: B2BOrder): Promise<void> {
    await syncOrderToFirestore(order).catch((err) =>
      console.warn('Firestore order mirror notice:', err)
    );
  }
}
