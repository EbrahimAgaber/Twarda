import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { Phone, ShoppingBag } from 'lucide-react';
import type {
  B2BOrder,
  CartEntry,
  KitchenListLookupResponse,
  Lang,
  PantryListItem,
  RestaurantProfile,
  StoreConfig,
  WholesaleProduct,
} from './types/tawrida';
import { DEFAULT_STORE_CONFIG } from './data/tawridaDefaults';
import {
  checkMonthlyTabEligibility,
  fetchKitchenList,
  fetchLastOrderByPhone,
  fetchOrderForInvoice,
  getAdminSessionToken,
  type CreditEligibilityResponse,
} from './services/tawridaApi';
import { TawridaStoreManager } from './services/tawridaStoreManager';
import { formatSAR, getEffectivePrice } from './utils/tawridaLogic';
import { buildKitchenSheetEntries } from './utils/kitchenListLogic';
import { CutoffBanner } from './components/tawrida/CutoffBanner';
import { OfflineIndicator } from './components/tawrida/OfflineIndicator';
import { TawridaHeader } from './components/tawrida/TawridaHeader';
import type { RepeatableOrderSummary } from './components/tawrida/RepeatLastOrderBar';
import { MyKitchenSheet } from './components/tawrida/MyKitchenSheet';
import { PasteWhatsAppListModal } from './components/tawrida/PasteWhatsAppListModal';
import { WholesaleCatalog } from './components/tawrida/WholesaleCatalog';
import { WholesaleCartDrawer } from './components/tawrida/WholesaleCartDrawer';
import { WholesaleCheckoutModal } from './components/tawrida/WholesaleCheckoutModal';
import { OrderConfirmationModal } from './components/tawrida/OrderConfirmationModal';
import { TawridaInvoiceModal } from './components/tawrida/TawridaInvoiceModal';
import { CustomerOrdersPortalModal } from './components/tawrida/CustomerOrdersPortalModal';

const AdminAuthGate = lazy(() =>
  import('./components/tawrida/admin/AdminAuthGate').then((m) => ({ default: m.AdminAuthGate }))
);
const AdminDashboard = lazy(() =>
  import('./components/tawrida/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);

const STORAGE_CART_KEY = 'tawrida_cart_v1';
const STORAGE_PROFILE_KEY = 'tawrida_profile_v1';
const STORAGE_LAST_ORDER_KEY = 'tawrida_last_order_v1';
const STORAGE_LANG_KEY = 'tawrida_lang_v1';
const STORAGE_VIP_KEY = 'tawrida_vip_token_v1';
const STORAGE_PINNED_LIST_KEY = 'tawrida_kitchen_pinned_v1';

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function readInitialVipToken(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = (params.get('vip') || '').trim();
    if (fromUrl) {
      localStorage.setItem(STORAGE_VIP_KEY, fromUrl);
      return fromUrl;
    }
    const saved = (localStorage.getItem(STORAGE_VIP_KEY) || '').trim();
    return saved || null;
  } catch {
    return null;
  }
}

export default function App() {
  const [route, setRoute] = useState<'store' | 'admin'>(() =>
    window.location.pathname.startsWith('/admin') ? 'admin' : 'store'
  );
  const [adminAuthenticated, setAdminAuthenticated] = useState(() =>
    Boolean(getAdminSessionToken())
  );

  const [lang, setLang] = useState<Lang>(() => {
    const saved = readJsonStorage<string>(STORAGE_LANG_KEY, 'ar');
    return saved === 'en' ? 'en' : 'ar';
  });

  const [config, setConfig] = useState<StoreConfig>(DEFAULT_STORE_CONFIG);
  const [products, setProducts] = useState<WholesaleProduct[]>([]);
  const [vipToken, setVipToken] = useState<string | null>(() => readInitialVipToken());
  const [vipCredit, setVipCredit] = useState<CreditEligibilityResponse | null>(null);

  const [cart, setCart] = useState<CartEntry[]>(() =>
    readJsonStorage<CartEntry[]>(STORAGE_CART_KEY, [])
  );
  const [profile, setProfile] = useState<RestaurantProfile>(() =>
    readJsonStorage<RestaurantProfile>(STORAGE_PROFILE_KEY, {
      restaurantName: '',
      contactPhone: '',
      deliveryAddress: '',
    })
  );
  const [lastOrder, setLastOrder] = useState<RepeatableOrderSummary | null>(() =>
    readJsonStorage<RepeatableOrderSummary | null>(STORAGE_LAST_ORDER_KEY, null)
  );
  const [localPinned, setLocalPinned] = useState<PantryListItem[]>(() =>
    readJsonStorage<PantryListItem[]>(STORAGE_PINNED_LIST_KEY, [])
  );
  const [serverKitchenList, setServerKitchenList] = useState<KitchenListLookupResponse | null>(
    null
  );

  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [portalOpen, setPortalOpen] = useState(false);
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<B2BOrder | null>(null);
  const [invoiceOrder, setInvoiceOrder] = useState<B2BOrder | null>(null);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    try {
      localStorage.setItem(STORAGE_LANG_KEY, JSON.stringify(lang));
    } catch {
      // ignore
    }
  }, [lang]);

  useEffect(() => {
    const handlePop = () => {
      setRoute(window.location.pathname.startsWith('/admin') ? 'admin' : 'store');
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  // Validate VIP credit link token (Credited / آجل is strictly gated by a valid VIP link)
  const refreshVipCredit = useCallback(async (token: string | null) => {
    if (!token) {
      setVipCredit(null);
      return;
    }
    try {
      const res = await checkMonthlyTabEligibility(token);
      if (res.approved) {
        setVipCredit(res);
        setProfile((prev) => {
          const next: RestaurantProfile = {
            ...prev,
            restaurantName: prev.restaurantName || res.restaurantName || '',
            contactPhone: prev.contactPhone || res.contactPhone || '',
          };
          if (
            next.restaurantName !== prev.restaurantName ||
            next.contactPhone !== prev.contactPhone
          ) {
            try {
              localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(next));
            } catch {
              // ignore
            }
          }
          return next;
        });
      } else {
        setVipCredit(null);
        setVipToken(null);
        try {
          localStorage.removeItem(STORAGE_VIP_KEY);
        } catch {
          // ignore
        }
      }
    } catch {
      setVipCredit(null);
    }
  }, []);

  useEffect(() => {
    void refreshVipCredit(vipToken);
  }, [vipToken, refreshVipCredit]);

  // Subscribe to live Firestore + IndexedDB + Server storage
  useEffect(() => {
    const unsubscribe = TawridaStoreManager.subscribeStorefront({
      onConfig: (nextConfig) => setConfig(nextConfig),
      onProducts: (nextProducts) => setProducts(nextProducts),
    });

    const params = new URLSearchParams(window.location.search);
    const invoiceParam = params.get('invoice');
    if (invoiceParam) {
      fetchOrderForInvoice(invoiceParam)
        .then((res) => {
          if (res.order) setInvoiceOrder(res.order);
        })
        .catch(() => {});
    }

    return () => unsubscribe();
  }, []);

  // Sync last order & kitchen frequency sheet automatically by VIP token or saved restaurant phone
  const refreshKitchenList = useCallback(
    async (opts: { phone?: string; vip?: string | null }) => {
      if (!opts.phone && !opts.vip) return null;
      try {
        const res = await fetchKitchenList(opts);
        if (res.found) {
          setServerKitchenList(res);
          return res;
        }
      } catch {
        // ignore offline
      }
      return null;
    },
    []
  );

  useEffect(() => {
    if (!vipToken && !profile.contactPhone) return;
    void refreshKitchenList({ phone: profile.contactPhone, vip: vipToken });
  }, [vipToken, profile.contactPhone, refreshKitchenList]);

  useEffect(() => {
    if (lastOrder || !profile.contactPhone) return;
    fetchLastOrderByPhone(profile.contactPhone)
      .then((res) => {
        if (res.found && res.lastOrder) {
          setLastOrder(res.lastOrder);
          try {
            localStorage.setItem(STORAGE_LAST_ORDER_KEY, JSON.stringify(res.lastOrder));
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {});
  }, [lastOrder, profile.contactPhone]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CART_KEY, JSON.stringify(cart));
    } catch {
      // ignore
    }
  }, [cart]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PINNED_LIST_KEY, JSON.stringify(localPinned));
    } catch {
      // ignore
    }
  }, [localPinned]);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const cartMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const entry of cart) {
      map[entry.productId] = entry.quantity;
    }
    return map;
  }, [cart]);

  const cartTotals = useMemo(() => {
    let count = 0;
    let subtotal = 0;
    for (const entry of cart) {
      const p = productMap.get(entry.productId);
      if (!p) continue;
      count += entry.quantity;
      subtotal += getEffectivePrice(p, entry.quantity) * entry.quantity;
    }
    return { count, subtotal: Math.round(subtotal * 100) / 100 };
  }, [cart, productMap]);

  const kitchenSheetEntries = useMemo(
    () =>
      buildKitchenSheetEntries({
        products,
        assignedList: serverKitchenList?.assignedList || [],
        historyItems: serverKitchenList?.historyItems || [],
        totalOrders: serverKitchenList?.totalOrders || 0,
        localPinned,
      }),
    [products, serverKitchenList, localPinned]
  );

  const pinnedProductIds = useMemo(
    () => new Set(localPinned.map((item) => item.productId)),
    [localPinned]
  );

  const handleAddProduct = useCallback(
    (productId: string, customInitialQty?: number) => {
      const product = productMap.get(productId);
      if (!product || !product.inStock || product.stockQuantity <= 0) return;
      setCart((prev) => {
        const existing = prev.find((c) => c.productId === productId);
        if (existing) {
          const nextQty = Math.min(product.stockQuantity, existing.quantity + 1);
          return prev.map((c) => (c.productId === productId ? { ...c, quantity: nextQty } : c));
        }
        const requested = customInitialQty && customInitialQty > 0 ? customInitialQty : product.moq;
        const initialQty = Math.min(product.stockQuantity, Math.max(1, product.moq, requested));
        return [...prev, { productId, quantity: initialQty }];
      });
    },
    [productMap]
  );

  const handleChangeQty = useCallback(
    (productId: string, nextQty: number) => {
      setCart((prev) => {
        if (nextQty <= 0) {
          return prev.filter((c) => c.productId !== productId);
        }
        const product = productMap.get(productId);
        const capped = product ? Math.min(product.stockQuantity, nextQty) : nextQty;
        const exists = prev.some((c) => c.productId === productId);
        if (!exists) return [...prev, { productId, quantity: capped }];
        return prev.map((c) => (c.productId === productId ? { ...c, quantity: capped } : c));
      });
    },
    [productMap]
  );

  const handleTogglePinProduct = useCallback(
    (productId: string) => {
      const product = productMap.get(productId);
      setLocalPinned((prev) => {
        if (prev.some((p) => p.productId === productId)) {
          return prev.filter((p) => p.productId !== productId);
        }
        return [
          ...prev,
          {
            productId,
            defaultQty: Math.max(1, product?.moq || 1),
          },
        ];
      });
    },
    [productMap]
  );

  const handleFillKitchenEntries = useCallback(
    (entriesToFill: CartEntry[]) => {
      if (entriesToFill.length === 0) return;
      setCart((prev) => {
        const nextMap = new Map(prev.map((c) => [c.productId, c.quantity]));
        for (const item of entriesToFill) {
          const prod = productMap.get(item.productId);
          if (!prod || !prod.active || !prod.inStock || prod.stockQuantity <= 0) continue;
          const qty = Math.min(prod.stockQuantity, Math.max(prod.moq || 1, item.quantity));
          const current = nextMap.get(prod.id) || 0;
          nextMap.set(prod.id, Math.max(current, qty));
        }
        return Array.from(nextMap.entries()).map(([productId, quantity]) => ({
          productId,
          quantity,
        }));
      });
    },
    [productMap]
  );

  const handleApplyPastedWhatsAppList = useCallback(
    (entriesToAdd: CartEntry[], itemsToSave: PantryListItem[]) => {
      if (entriesToAdd.length > 0) {
        setCart((prev) => {
          const nextMap = new Map(prev.map((c) => [c.productId, c.quantity]));
          for (const item of entriesToAdd) {
            const prod = productMap.get(item.productId);
            if (!prod || !prod.active || !prod.inStock || prod.stockQuantity <= 0) continue;
            const qty = Math.min(prod.stockQuantity, Math.max(prod.moq || 1, item.quantity));
            nextMap.set(prod.id, qty);
          }
          return Array.from(nextMap.entries()).map(([productId, quantity]) => ({
            productId,
            quantity,
          }));
        });
        setCartOpen(true);
      }
      if (itemsToSave.length > 0) {
        setLocalPinned((prev) => {
          const map = new Map(prev.map((p) => [p.productId, p]));
          for (const item of itemsToSave) {
            map.set(item.productId, item);
          }
          return Array.from(map.values());
        });
      }
    },
    [productMap]
  );

  const handleRepeatOrder = useCallback(
    (summary: RepeatableOrderSummary): number => {
      const nextEntries: CartEntry[] = [];
      for (const item of summary.items) {
        const prod = productMap.get(item.productId);
        if (!prod || !prod.active || !prod.inStock || prod.stockQuantity <= 0) continue;
        const qty = Math.min(prod.stockQuantity, Math.max(prod.moq, item.quantity));
        nextEntries.push({ productId: prod.id, quantity: qty });
      }
      if (nextEntries.length > 0) {
        setCart(nextEntries);
        setCartOpen(true);
      }
      return nextEntries.length;
    },
    [productMap]
  );

  const handleReorderFromPortal = useCallback(
    (order: B2BOrder) => {
      handleRepeatOrder({
        orderNumber: order.orderNumber,
        createdAt: order.createdAt,
        grandTotal: order.grandTotal,
        restaurantName: order.restaurantName,
        items: order.items.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
          nameAr: i.nameAr,
          nameEn: i.nameEn,
        })),
      });
    },
    [handleRepeatOrder]
  );

  const handleLookupKitchenAndOrderByPhone = useCallback(
    async (phone: string): Promise<{ foundList: boolean; foundOrder: boolean }> => {
      const [listRes, orderRes] = await Promise.all([
        fetchKitchenList({ phone }).catch(() => null),
        fetchLastOrderByPhone(phone).catch(() => null),
      ]);

      let foundList = false;
      let foundOrder = false;

      if (listRes?.found) {
        foundList = true;
        setServerKitchenList(listRes);
      }

      if (orderRes?.found && orderRes.lastOrder) {
        foundOrder = true;
        setLastOrder(orderRes.lastOrder);
        try {
          localStorage.setItem(STORAGE_LAST_ORDER_KEY, JSON.stringify(orderRes.lastOrder));
        } catch {
          // ignore
        }
      }

      if (foundList || foundOrder) {
        setProfile((prev) => {
          const next: RestaurantProfile = {
            ...prev,
            contactPhone: phone.trim(),
            restaurantName:
              prev.restaurantName ||
              listRes?.restaurantName ||
              orderRes?.lastOrder?.restaurantName ||
              '',
          };
          try {
            localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(next));
          } catch {
            // ignore
          }
          return next;
        });
      }

      return { foundList, foundOrder };
    },
    []
  );

  const handleSaveProfile = useCallback((nextProfile: RestaurantProfile) => {
    setProfile(nextProfile);
    try {
      localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(nextProfile));
    } catch {
      // ignore
    }
  }, []);

  const handleOrderCreated = useCallback(
    (order: B2BOrder) => {
      setCheckoutOpen(false);
      setCartOpen(false);
      setCart([]);
      setConfirmedOrder(order);

      const summary: RepeatableOrderSummary = {
        orderNumber: order.orderNumber,
        createdAt: order.createdAt,
        grandTotal: order.grandTotal,
        restaurantName: order.restaurantName,
        items: order.items.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
          nameAr: i.nameAr,
          nameEn: i.nameEn,
        })),
      };
      setLastOrder(summary);
      try {
        localStorage.setItem(STORAGE_LAST_ORDER_KEY, JSON.stringify(summary));
      } catch {
        // ignore
      }

      // Mirror order immediately to Firestore for live /admin onSnapshot reception
      void TawridaStoreManager.mirrorOrderToFirestore(order);
      void refreshKitchenList({ phone: order.contactPhone, vip: vipToken });
      if (vipToken) {
        void refreshVipCredit(vipToken);
      }
    },
    [vipToken, refreshVipCredit, refreshKitchenList]
  );

  const navigateTo = (target: 'store' | 'admin') => {
    const nextPath = target === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoute(target);
    window.scrollTo({ top: 0 });
  };

  const handlePublicDataChanged = useCallback(
    (nextConfig: StoreConfig, nextProducts: WholesaleProduct[]) => {
      setConfig(nextConfig);
      setProducts(nextProducts);
    },
    []
  );

  const toggleLang = () => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'));

  if (route === 'admin') {
    const adminFallback = (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6 text-sm font-bold text-[#0F2942]">
        {lang === 'ar' ? 'جاري تحميل لوحة الإدارة...' : 'Loading Owner Admin...'}
      </div>
    );

    if (!adminAuthenticated) {
      return (
        <Suspense fallback={adminFallback}>
          <AdminAuthGate
            lang={lang}
            onAuthenticated={() => setAdminAuthenticated(true)}
            onBackToStore={() => navigateTo('store')}
          />
        </Suspense>
      );
    }

    return (
      <Suspense fallback={adminFallback}>
        <AdminDashboard
          lang={lang}
          onToggleLang={toggleLang}
          onBackToStore={() => navigateTo('store')}
          onSignedOut={() => setAdminAuthenticated(false)}
          onOpenInvoice={(order) => setInvoiceOrder(order)}
          onPublicDataChanged={handlePublicDataChanged}
        />
        <TawridaInvoiceModal
          order={invoiceOrder}
          config={config}
          lang={lang}
          onClose={() => setInvoiceOrder(null)}
        />
      </Suspense>
    );
  }

  return (
    <div className="min-h-dvh bg-[#F8FAFC] text-[#0F172A] flex flex-col pt-header-safe print:pt-0">
      <TawridaHeader
        lang={lang}
        onToggleLang={toggleLang}
        cartCount={cartTotals.count}
        cartSubtotal={cartTotals.subtotal}
        onOpenCart={() => setCartOpen(true)}
        onOpenCustomerPortal={() => setPortalOpen(true)}
        onNavigateAdmin={() => navigateTo('admin')}
        onNavigateHome={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      />
      <OfflineIndicator lang={lang} />
      <CutoffBanner config={config} lang={lang} />

      <main className="no-print max-w-7xl w-full mx-auto px-3 sm:px-5 py-4 sm:py-6 space-y-4 sm:space-y-5 flex-1 pb-24 sm:pb-10">
        {/* Compact B2B Store Heading */}
        <div className="flex flex-wrap items-end justify-between gap-2 px-1">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[#0F2942] tracking-tight">
              {lang === 'ar'
                ? 'طلب مستلزمات المطاعم بالجملة'
                : 'Wholesale Restaurant Supply'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              {lang === 'ar'
                ? `${config.cityAr} · توصيل صباحي مباشر`
                : `${config.cityEn} · Direct morning delivery`}
            </p>
          </div>
          {config.supportPhone && (
            <a
              href={`tel:${config.supportPhone}`}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F2942] hover:text-[#059669] tabular-nums"
            >
              <Phone className="w-3.5 h-3.5 text-[#059669]" />
              <span dir="ltr">{config.supportPhone}</span>
            </a>
          )}
        </div>

        {/* Active VIP Credit Link Strip (only shown when opened via a valid VIP link) */}
        {vipToken && vipCredit?.approved && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs"
            data-testid="vip-active-banner"
          >
            <div className="flex items-center gap-2 font-bold text-[#0F2942]">
              <span className="px-2 py-0.5 rounded-md bg-amber-500 text-white text-[10px] font-extrabold">
                VIP
              </span>
              <span>
                {lang === 'ar'
                  ? `مرحباً ${vipCredit.restaurantName} — خيار الآجل الشهري مفعل لك`
                  : `Welcome ${vipCredit.restaurantName} — VIP Monthly Credit enabled`}
              </span>
            </div>
            <span className="font-extrabold text-[#059669] tabular-nums">
              {lang === 'ar'
                ? `الرصيد المتاح: ${formatSAR(vipCredit.remainingCredit || 0, 'ar')}`
                : `Available Credit: ${formatSAR(vipCredit.remainingCredit || 0, 'en')}`}
            </span>
          </div>
        )}

        {/* Pinned 3-Click My Kitchen Order Sheet + WhatsApp Paste Hub */}
        <MyKitchenSheet
          lang={lang}
          entries={kitchenSheetEntries}
          restaurantName={
            vipCredit?.restaurantName ||
            serverKitchenList?.restaurantName ||
            profile.restaurantName ||
            undefined
          }
          totalOrders={serverKitchenList?.totalOrders || 0}
          cartMap={cartMap}
          cartCount={cartTotals.count}
          cartSubtotal={cartTotals.subtotal}
          savedPhone={profile.contactPhone}
          lastOrder={lastOrder}
          onFillEntries={handleFillKitchenEntries}
          onAddProduct={handleAddProduct}
          onChangeQty={handleChangeQty}
          onUnpinLocal={handleTogglePinProduct}
          onOpenPasteModal={() => setPasteModalOpen(true)}
          onLookupByPhone={handleLookupKitchenAndOrderByPhone}
          onRepeatLastOrder={handleRepeatOrder}
          onProceedCheckout={() => setCheckoutOpen(true)}
        />

        {/* High-Performance Smart Wholesale Catalog (Sub-Aisles + Compact Quick Sheet) */}
        <WholesaleCatalog
          products={products}
          config={config}
          cartMap={cartMap}
          pinnedProductIds={pinnedProductIds}
          lang={lang}
          onAdd={handleAddProduct}
          onChangeQty={handleChangeQty}
          onTogglePin={handleTogglePinProduct}
          onNavigateAdmin={() => navigateTo('admin')}
        />
      </main>

      {/* Mobile Floating Bottom Cart Bar */}
      {cartTotals.count > 0 && !cartOpen && !checkoutOpen && (
        <div className="sm:hidden fixed bottom-0 inset-x-0 z-30 p-3 pb-safe bg-white/95 border-t border-slate-200 no-print">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="w-full py-3 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-sm flex items-center justify-between cursor-pointer min-h-[48px]"
            data-testid="mobile-cart-bar-btn"
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingBag className="w-4 h-4" />
              <span className="tabular-nums">
                {lang === 'ar'
                  ? `عرض السلة (${cartTotals.count} وحدة)`
                  : `View Cart (${cartTotals.count} units)`}
              </span>
            </span>
            <span className="font-extrabold tabular-nums">
              {formatSAR(cartTotals.subtotal, lang)}
            </span>
          </button>
        </div>
      )}

      {/* Clean Compact Footer */}
      <footer className="border-t border-slate-200 bg-white py-5 px-4 text-center text-xs text-slate-500 no-print">
        <p className="font-semibold text-[#0F2942]">
          {lang === 'ar' ? config.storeNameAr : config.storeNameEn} ·{' '}
          {lang === 'ar' ? config.cityAr : config.cityEn}
        </p>
        {(config.commercialRegister || config.vatNumber) && (
          <p className="mt-1 tabular-nums">
            {config.commercialRegister
              ? lang === 'ar'
                ? `السجل التجاري: ${config.commercialRegister}`
                : `CR: ${config.commercialRegister}`
              : ''}
            {config.commercialRegister && config.vatNumber ? ' · ' : ''}
            {config.vatNumber
              ? lang === 'ar'
                ? `الرقم الضريبي: ${config.vatNumber}`
                : `VAT: ${config.vatNumber}`
              : ''}
          </p>
        )}
      </footer>

      {/* Modals & Drawers */}
      <PasteWhatsAppListModal
        open={pasteModalOpen}
        onClose={() => setPasteModalOpen(false)}
        lang={lang}
        products={products}
        onApplyToCart={handleApplyPastedWhatsAppList}
      />

      <WholesaleCartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        lang={lang}
        cart={cart}
        products={products}
        config={config}
        onChangeQty={handleChangeQty}
        onClearCart={() => setCart([])}
        onProceedCheckout={() => {
          setCartOpen(false);
          setCheckoutOpen(true);
        }}
      />

      <WholesaleCheckoutModal
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        lang={lang}
        cart={cart}
        products={products}
        config={config}
        initialProfile={profile}
        vipToken={vipToken}
        vipCredit={vipCredit}
        onSaveProfile={handleSaveProfile}
        onOrderCreated={handleOrderCreated}
      />

      <OrderConfirmationModal
        order={confirmedOrder}
        config={config}
        lang={lang}
        onClose={() => setConfirmedOrder(null)}
        onOpenInvoice={(order) => {
          setConfirmedOrder(null);
          setInvoiceOrder(order);
        }}
      />

      <CustomerOrdersPortalModal
        open={portalOpen}
        onClose={() => setPortalOpen(false)}
        lang={lang}
        savedPhone={profile.contactPhone}
        onOpenInvoice={(order) => setInvoiceOrder(order)}
        onReorderOrder={handleReorderFromPortal}
      />

      <TawridaInvoiceModal
        order={invoiceOrder}
        config={config}
        lang={lang}
        onClose={() => {
          setInvoiceOrder(null);
          if (window.location.search.includes('invoice=')) {
            window.history.replaceState({}, '', window.location.pathname);
          }
        }}
      />
    </div>
  );
}
