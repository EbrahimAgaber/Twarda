import type {
  B2BOrder,
  CreditAccount,
  OrderStatus,
  PaymentStatus,
  StoreConfig,
  WholesaleProduct,
} from '../types/tawrida';
import { DEFAULT_STORE_CONFIG } from '../data/tawridaDefaults';
import {
  adjustAdminOrderItems,
  bulkImportAdminProducts,
  deleteAdminProduct,
  fetchAdminState,
  fetchStorefrontBootstrap,
  recordCreditPayment,
  saveAdminConfig,
  updateAdminOrder,
  upsertAdminProduct,
  upsertCreditAccount,
} from './tawridaApi';
import type { AdjustedOrderItemInput } from '../utils/tawridaLogic';
import {
  auth,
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
        if (Array.isArray(payload.products) && payload.products.length > 0 && !receivedFirestoreProducts) {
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
        this.writeCachedConfig(state.config);
        void this.writeCachedProducts(products);
        callbacks.onConfig(state.config);
        callbacks.onProducts(products);
        handleOrdersSnapshot(orders);
        callbacks.onCreditAccounts(creditAccounts);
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
          if (!active || !Array.isArray(state?.orders)) return;
          handleOrdersSnapshot(state.orders);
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
  // MUTATIONS (Write to Firestore + Authoritative Server API + IndexedDB)
  // =========================================================================

  static async saveProduct(
    product: WholesaleProduct,
    currentProducts: WholesaleProduct[]
  ): Promise<WholesaleProduct[]> {
    const clean: WholesaleProduct = {
      ...product,
      updatedAt: new Date().toISOString(),
    };

    let updatedList: WholesaleProduct[] = [
      clean,
      ...currentProducts.filter((p) => p.id !== clean.id),
    ];

    try {
      const res = await upsertAdminProduct(clean);
      updatedList = res.products;
    } catch {
      // Static Firebase Hosting fallback: persist directly to Firestore
    }

    await syncProductToFirestore(clean).catch((err) =>
      console.warn('Firestore product write notice:', err)
    );
    await this.writeCachedProducts(updatedList);
    return updatedList;
  }

  static async bulkImportProducts(
    imported: WholesaleProduct[],
    currentProducts: WholesaleProduct[]
  ): Promise<WholesaleProduct[]> {
    let updatedList = [...currentProducts];
    const map = new Map(updatedList.map((p) => [p.id, p]));
    for (const item of imported) {
      map.set(item.id, item);
    }
    updatedList = Array.from(map.values());

    try {
      const CHUNK_SIZE = 250;
      for (let i = 0; i < imported.length; i += CHUNK_SIZE) {
        const res = await bulkImportAdminProducts(imported.slice(i, i + CHUNK_SIZE));
        updatedList = res.products;
      }
    } catch {
      // Static Firebase Hosting fallback
    }

    await bulkSyncProductsToFirestore(imported).catch((err) =>
      console.warn('Firestore bulk write notice:', err)
    );
    await this.writeCachedProducts(updatedList);
    return updatedList;
  }

  static async deleteProduct(
    productId: string,
    currentProducts: WholesaleProduct[]
  ): Promise<WholesaleProduct[]> {
    let updatedList = currentProducts.filter((p) => p.id !== productId);

    try {
      const res = await deleteAdminProduct(productId);
      updatedList = res.products;
    } catch {
      // Static Firebase Hosting fallback
    }

    await deleteProductFromFirestore(productId).catch((err) =>
      console.warn('Firestore delete notice:', err)
    );
    await this.writeCachedProducts(updatedList);
    return updatedList;
  }

  static async updateOrder(
    orderId: string,
    patch: { status?: OrderStatus; paymentStatus?: PaymentStatus },
    currentOrders: B2BOrder[]
  ): Promise<B2BOrder[]> {
    const now = new Date().toISOString();
    let updatedOrder = currentOrders.find((o) => o.id === orderId);
    if (!updatedOrder) return currentOrders;

    updatedOrder = {
      ...updatedOrder,
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.paymentStatus ? { paymentStatus: patch.paymentStatus } : {}),
      updatedAt: now,
    };

    try {
      const res = await updateAdminOrder(orderId, patch);
      updatedOrder = res.order;
    } catch {
      // Static Firebase Hosting fallback
    }

    await updateOrderInFirestore(orderId, {
      status: updatedOrder.status,
      paymentStatus: updatedOrder.paymentStatus,
      updatedAt: updatedOrder.updatedAt,
    }).catch((err) => console.warn('Firestore order update notice:', err));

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
    try {
      const res = await saveAdminConfig(saved);
      saved = res.config;
    } catch {
      // Static Firebase Hosting fallback
    }
    await syncConfigToFirestore(saved).catch((err) =>
      console.warn('Firestore config write notice:', err)
    );
    this.writeCachedConfig(saved);
    return saved;
  }

  static async saveCreditAccount(
    payload: {
      id?: string;
      restaurantName: string;
      contactPhone: string;
      creditLimit: number;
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

  static async mirrorOrderToFirestore(order: B2BOrder): Promise<void> {
    await syncOrderToFirestore(order).catch((err) =>
      console.warn('Firestore order mirror notice:', err)
    );
  }
}
