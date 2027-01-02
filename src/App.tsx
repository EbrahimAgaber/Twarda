import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  MessageCircle,
  Phone,
  ShoppingBag,
  Volume2,
} from 'lucide-react';
import type {
  B2BOrder,
  CartEntry,
  KitchenListLookupResponse,
  Lang,
  PantryListItem,
  RestaurantProfile,
  StoreConfig,
  TemplateDayTag,
  WeeklyOrderTemplate,
  WholesaleProduct,
} from './types/tawrida';
import { DEFAULT_STORE_CONFIG } from './data/tawridaDefaults';
import {
  loginAdminWithFirebaseToken,
  setAdminSessionToken,
  type CreditEligibilityResponse,
} from './services/tawridaApi';
import {
  auth,
  isVerifiedOwnerAdmin,
  subscribeToAuth,
} from './services/tawridaFirebase';
import { TawridaStoreManager } from './services/tawridaStoreManager';
import { mergeCatalogWithBundledPlastics } from './data/plasticsCatalog';
import {
  calculateAuthoritativeOrder,
  formatSAR,
  getEffectivePrice,
} from './utils/tawridaLogic';
import {
  formatSpokenTotal,
  isSpeechSynthesisSupported,
  speakText,
} from './utils/voiceAssist';
import {
  formatShopperPrice,
  getShopperCopy,
  getShopperLangMeta,
  isShopperLang,
  type ShopperLang,
} from './utils/shopperI18n';
import {
  buildKitchenSheetEntries,
  mergeCartIntoPinnedList,
  updateSinglePinnedUsualQty,
} from './utils/kitchenListLogic';
import { hashPhoneForPantry } from './utils/firestoreSanitizers';
import { CutoffBanner } from './components/tawrida/CutoffBanner';
import { OfflineIndicator } from './components/tawrida/OfflineIndicator';
import { TawridaHeader } from './components/tawrida/TawridaHeader';
import type { RepeatableOrderSummary } from './components/tawrida/RepeatLastOrderBar';
import { MyKitchenSheet } from './components/tawrida/MyKitchenSheet';
import { DailyDealsStrip } from './components/tawrida/DailyDealsStrip';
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
const DriverPortalPage = lazy(() =>
  import('./components/tawrida/DriverPortalPage').then((m) => ({ default: m.DriverPortalPage }))
);

const STORAGE_CART_KEY = 'tawrida_cart_v1';
const STORAGE_PROFILE_KEY = 'tawrida_profile_v1';
const STORAGE_LAST_ORDER_KEY = 'tawrida_last_order_v1';
const STORAGE_LANG_KEY = 'tawrida_lang_v1';
const STORAGE_SHOPPER_LANG_KEY = 'tawrida_shopper_lang_v1';
const STORAGE_VIP_KEY = 'tawrida_vip_token_v1';
const STORAGE_PINNED_LIST_KEY = 'tawrida_kitchen_pinned_v1';
const STORAGE_WEEKLY_TEMPLATES_KEY = 'tawrida_weekly_templates_v1';
const STORAGE_PANTRY_HASH_KEY = 'tawrida_pantry_hash_v1';

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function readInitialPantryHash(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = (params.get('pantry') || '').trim().toLowerCase();
    if (/^[0-9a-f]{64}$/.test(fromUrl)) {
      localStorage.setItem(STORAGE_PANTRY_HASH_KEY, fromUrl);
      return fromUrl;
    }
    const saved = (localStorage.getItem(STORAGE_PANTRY_HASH_KEY) || '').trim().toLowerCase();
    return /^[0-9a-f]{64}$/.test(saved) ? saved : null;
  } catch {
    return null;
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
  const [route, setRoute] = useState<'store' | 'admin' | 'driver'>(() =>
    window.location.pathname.startsWith('/admin')
      ? 'admin'
      : window.location.pathname.startsWith('/driver')
        ? 'driver'
        : 'store'
  );
  const [adminAuthReady, setAdminAuthReady] = useState(false);
  const [adminAuthenticated, setAdminAuthenticated] = useState(() =>
    isVerifiedOwnerAdmin(auth.currentUser)
  );

  useEffect(() => {
    return subscribeToAuth((user) => {
      if (isVerifiedOwnerAdmin(user)) {
        setAdminAuthenticated(true);
      }
    });
  }, []);

  const [shopperLang, setShopperLang] = useState<ShopperLang>(() => {
    try {
      const savedShopper = localStorage.getItem(STORAGE_SHOPPER_LANG_KEY);
      if (isShopperLang(savedShopper)) return savedShopper;
    } catch {
      // ignore
    }
    const saved = readJsonStorage<string>(STORAGE_LANG_KEY, 'ar');
    return saved === 'en' ? 'en' : 'ar';
  });

  const [lang, setLang] = useState<Lang>(() => {
    try {
      const savedShopper = localStorage.getItem(STORAGE_SHOPPER_LANG_KEY);
      if (isShopperLang(savedShopper)) return getShopperLangMeta(savedShopper).fallbackLang;
    } catch {
      // ignore
    }
    const saved = readJsonStorage<string>(STORAGE_LANG_KEY, 'ar');
    return saved === 'en' ? 'en' : 'ar';
  });

  const shopperMeta = useMemo(() => getShopperLangMeta(shopperLang), [shopperLang]);
  const copy = useMemo(() => getShopperCopy(shopperLang), [shopperLang]);

  const [config, setConfig] = useState<StoreConfig>(DEFAULT_STORE_CONFIG);
  const [products, setProducts] = useState<WholesaleProduct[]>([]);
  const [catalogLoading, setCatalogLoading] = useState<boolean>(true);
  const [pantryHash, setPantryHash] = useState<string | null>(() => readInitialPantryHash());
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
  const [weeklyTemplates, setWeeklyTemplates] = useState<WeeklyOrderTemplate[]>(() =>
    readJsonStorage<WeeklyOrderTemplate[]>(STORAGE_WEEKLY_TEMPLATES_KEY, [])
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
    if (route === 'admin') {
      document.documentElement.lang = lang;
      document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    } else {
      document.documentElement.lang = shopperMeta.code;
      document.documentElement.dir = shopperMeta.dir;
    }
    try {
      localStorage.setItem(STORAGE_LANG_KEY, JSON.stringify(lang));
      localStorage.setItem(STORAGE_SHOPPER_LANG_KEY, shopperLang);
    } catch {
      // ignore
    }
  }, [lang, shopperLang, shopperMeta, route]);

  useEffect(() => {
    const handlePop = () => {
      setRoute(
        window.location.pathname.startsWith('/admin')
          ? 'admin'
          : window.location.pathname.startsWith('/driver')
            ? 'driver'
            : 'store'
      );
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  // Persist owner admin authentication seamlessly across browser refreshes via Firebase Auth
  useEffect(() => {
    const unsub = subscribeToAuth((user) => {
      const verified = isVerifiedOwnerAdmin(user);
      setAdminAuthenticated(verified);
      setAdminAuthReady(true);
      if (verified && user) {
        user
          .getIdToken()
          .then((idToken) => loginAdminWithFirebaseToken(idToken))
          .then((res) => {
            if (res?.token) setAdminSessionToken(res.token);
          })
          .catch(() => {});
      }
    });
    return () => unsub();
  }, []);

  // Validate VIP credit link token directly from Firestore /vipLinks/{vipToken}
  const refreshVipCredit = useCallback(async (token: string | null) => {
    if (!token) {
      setVipCredit(null);
      return;
    }
    try {
      const res = await TawridaStoreManager.checkVipEligibility(token);
      if (res.approved) {
        setVipCredit(res);
        setProfile((prev) => {
          const next: RestaurantProfile = {
            ...prev,
            restaurantName: prev.restaurantName || res.restaurantName || '',
          };
          if (next.restaurantName !== prev.restaurantName) {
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

  // Subscribe to live Firestore + IndexedDB offline cache
  useEffect(() => {
    const loadSafetyTimer = window.setTimeout(() => {
      setCatalogLoading(false);
    }, 5000);

    const unsubscribe = TawridaStoreManager.subscribeStorefront({
      onConfig: (nextConfig) => setConfig(nextConfig),
      onProducts: (nextProducts) => {
        setProducts(mergeCatalogWithBundledPlastics(nextProducts));
        setCatalogLoading(false);
        window.clearTimeout(loadSafetyTimer);
      },
    });

    const params = new URLSearchParams(window.location.search);
    const invoiceParam = params.get('invoice');
    const trackingParam = params.get('t');
    if (invoiceParam || trackingParam) {
      TawridaStoreManager.fetchInvoiceOrder({
        orderNumber: invoiceParam,
        trackingToken: trackingParam,
      })
        .then((order) => {
          if (order) setInvoiceOrder(order);
        })
        .catch(() => {});
    }

    return () => {
      window.clearTimeout(loadSafetyTimer);
      unsubscribe();
    };
  }, []);

  // Sync assigned kitchen pantry from Firestore /kitchenPantry/{sha256(phone)} + local order history
  const refreshKitchenList = useCallback(
    async (opts: { phone?: string; hash?: string | null; vip?: string | null }) => {
      try {
        if (opts.phone) {
          const res = await TawridaStoreManager.lookupKitchenList(opts.phone);
          if (res.found) {
            setServerKitchenList(res);
            return res;
          }
        }
        if (opts.hash) {
          const res = await TawridaStoreManager.lookupKitchenListByHash(opts.hash, opts.phone);
          if (res.found) {
            setServerKitchenList(res);
            return res;
          }
        }
      } catch {
        // ignore offline
      }
      return null;
    },
    []
  );

  useEffect(() => {
    if (!profile.contactPhone && !pantryHash) return;
    void refreshKitchenList({
      phone: profile.contactPhone,
      hash: pantryHash,
      vip: vipToken,
    });
  }, [vipToken, profile.contactPhone, pantryHash, refreshKitchenList]);

  useEffect(() => {
    if (lastOrder || !profile.contactPhone) return;
    const localOrders = TawridaStoreManager.getBuyerOrdersLocally(profile.contactPhone);
    if (localOrders.length > 0) {
      const latest = localOrders[0];
      const summary: RepeatableOrderSummary = {
        orderNumber: latest.orderNumber,
        createdAt: latest.createdAt,
        grandTotal: latest.grandTotal,
        restaurantName: latest.restaurantName,
        items: latest.items.map((i) => ({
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
    }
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

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_WEEKLY_TEMPLATES_KEY, JSON.stringify(weeklyTemplates));
    } catch {
      // ignore
    }
  }, [weeklyTemplates]);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const cartMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const entry of cart) {
      map[entry.productId] = entry.quantity;
    }
    return map;
  }, [cart]);

  const activeVipDiscountPercent =
    vipToken && vipCredit?.approved ? Number(vipCredit.discountPercent || 0) : 0;

  const cartOrderPreview = useMemo(
    () =>
      calculateAuthoritativeOrder(cart, products, config, {
        discountPercent: activeVipDiscountPercent,
      }),
    [cart, products, config, activeVipDiscountPercent]
  );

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

  const handleSaveWeeklyTemplate = useCallback(
    (payload: { name: string; dayTag: TemplateDayTag; items: CartEntry[] }) => {
      if (!payload.name.trim() || payload.items.length === 0) return;
      const newTemplate: WeeklyOrderTemplate = {
        id: `tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: payload.name.trim().slice(0, 60),
        dayTag: payload.dayTag,
        items: payload.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
        })),
        updatedAt: new Date().toISOString(),
      };
      setWeeklyTemplates((prev) => [newTemplate, ...prev].slice(0, 12));
    },
    []
  );

  const handleDeleteWeeklyTemplate = useCallback((templateId: string) => {
    setWeeklyTemplates((prev) => prev.filter((tpl) => tpl.id !== templateId));
  }, []);

  const handleSaveUsualQty = useCallback(
    (productId: string, usualQty: number) => {
      const prod = productMap.get(productId);
      setLocalPinned((prev) =>
        updateSinglePinnedUsualQty(productId, usualQty, prev, prod?.moq || 1)
      );
    },
    [productMap]
  );

  const handleSaveCartAsDailySheet = useCallback(() => {
    if (cart.length === 0) return;
    setLocalPinned((prev) => mergeCartIntoPinnedList(cart, prev, productMap));
  }, [cart, productMap]);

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
      const listRes = await TawridaStoreManager.lookupKitchenList(phone).catch(() => null);
      const localOrders = TawridaStoreManager.getBuyerOrdersLocally(phone);

      let foundList = false;
      let foundOrder = false;

      if (listRes?.found) {
        foundList = true;
        setServerKitchenList(listRes);
        hashPhoneForPantry(phone)
          .then((h) => {
            if (h) {
              setPantryHash(h);
              try {
                localStorage.setItem(STORAGE_PANTRY_HASH_KEY, h);
              } catch {
                // ignore
              }
            }
          })
          .catch(() => {});
      }

      if (localOrders.length > 0) {
        foundOrder = true;
        const latest = localOrders[0];
        const summary: RepeatableOrderSummary = {
          orderNumber: latest.orderNumber,
          createdAt: latest.createdAt,
          grandTotal: latest.grandTotal,
          restaurantName: latest.restaurantName,
          items: latest.items.map((i) => ({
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
      }

      if (foundList || foundOrder) {
        setProfile((prev) => {
          const next: RestaurantProfile = {
            ...prev,
            contactPhone: phone.trim(),
            restaurantName:
              prev.restaurantName ||
              listRes?.restaurantName ||
              localOrders[0]?.restaurantName ||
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
      setProducts(mergeCatalogWithBundledPlastics(nextProducts));
    },
    []
  );

  const handleSelectShopperLang = useCallback((next: ShopperLang) => {
    setShopperLang(next);
    setLang(getShopperLangMeta(next).fallbackLang);
  }, []);

  const toggleLang = () => {
    const next: Lang = lang === 'ar' ? 'en' : 'ar';
    setLang(next);
    setShopperLang(next);
  };

  if (route === 'driver') {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#0F2942] flex items-center justify-center p-6 text-sm font-bold text-white">
            {lang === 'ar' ? 'جاري تحميل بوابة المندوب...' : 'Loading Driver Portal...'}
          </div>
        }
      >
        <DriverPortalPage lang={lang} onToggleLang={toggleLang} />
      </Suspense>
    );
  }

  if (route === 'admin') {
    const adminFallback = (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6 text-sm font-bold text-[#0F2942]">
        {lang === 'ar' ? 'جاري تحميل لوحة الإدارة...' : 'Loading Owner Admin...'}
      </div>
    );

    if (!adminAuthReady) {
      return adminFallback;
    }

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
        shopperLang={shopperLang}
        onToggleLang={toggleLang}
        onSelectShopperLang={handleSelectShopperLang}
        cartCount={cartTotals.count}
        cartSubtotal={cartTotals.subtotal}
        onOpenCart={() => setCartOpen(true)}
        onOpenCustomerPortal={() => setPortalOpen(true)}
        onNavigateAdmin={() => navigateTo('admin')}
        onNavigateHome={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      />
      <OfflineIndicator lang={lang} />
      <CutoffBanner config={config} lang={lang} shopperLang={shopperLang} />

      <main className="no-print max-w-7xl w-full mx-auto px-3 sm:px-5 py-4 sm:py-6 space-y-4 sm:space-y-5 flex-1 pb-28">
        {/* Compact B2B Store Heading */}
        <div className="flex flex-wrap items-end justify-between gap-2 px-1">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[#0F2942] tracking-tight">
              {copy.storeTitle}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              {shopperMeta.dir === 'rtl' ? config.cityAr : config.cityEn} ·{' '}
              {copy.directMorningDelivery}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {config.whatsappNumber && config.whatsappNumber.replace(/\D/g, '').length >= 9 && (
              <a
                href={`https://wa.me/${config.whatsappNumber.replace(/\D/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-extrabold text-[#059669] min-h-[40px]"
                data-testid="storefront-whatsapp-help-btn"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>{copy.whatsappHelp}</span>
              </a>
            )}
            {config.supportPhone && (
              <a
                href={`tel:${config.supportPhone}`}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-xs font-bold text-[#0F2942] tabular-nums min-h-[40px]"
              >
                <Phone className="w-3.5 h-3.5 text-[#059669]" />
                <span dir="ltr">{config.supportPhone}</span>
              </a>
            )}
          </div>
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
              {Number(vipCredit.discountPercent || 0) > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-[#059669] text-white text-[10px] font-extrabold tabular-nums">
                  {copy.vipDiscountBadge(Number(vipCredit.discountPercent || 0))}
                </span>
              )}
              <span>{copy.vipWelcome(vipCredit.restaurantName || '')}</span>
            </div>
            <span className="font-extrabold text-[#059669] tabular-nums">
              {copy.availableCredit(formatShopperPrice(vipCredit.remainingCredit || 0, shopperLang))}
            </span>
          </div>
        )}

        {/* Pinned 3-Click My Kitchen Order Sheet + WhatsApp Paste Hub */}
        <MyKitchenSheet
          lang={lang}
          shopperLang={shopperLang}
          entries={kitchenSheetEntries}
          restaurantName={
            vipCredit?.restaurantName ||
            serverKitchenList?.restaurantName ||
            profile.restaurantName ||
            undefined
          }
          totalOrders={serverKitchenList?.totalOrders || 0}
          pantryLinkActive={Boolean(pantryHash)}
          cartMap={cartMap}
          cartCount={cartTotals.count}
          cartSubtotal={cartTotals.subtotal}
          savedPhone={profile.contactPhone}
          lastOrder={lastOrder}
          templates={weeklyTemplates}
          currentCart={cart}
          onSaveTemplate={handleSaveWeeklyTemplate}
          onDeleteTemplate={handleDeleteWeeklyTemplate}
          onSaveUsualQty={handleSaveUsualQty}
          onSaveCartAsDailySheet={handleSaveCartAsDailySheet}
          onFillEntries={handleFillKitchenEntries}
          onAddProduct={handleAddProduct}
          onChangeQty={handleChangeQty}
          onUnpinLocal={handleTogglePinProduct}
          onOpenPasteModal={() => setPasteModalOpen(true)}
          onLookupByPhone={handleLookupKitchenAndOrderByPhone}
          onRepeatLastOrder={handleRepeatOrder}
          onProceedCheckout={() => setCheckoutOpen(true)}
        />

        {/* Real In-Stock Daily Market Deals Strip (auto-hidden if empty) */}
        <DailyDealsStrip
          products={products}
          cartMap={cartMap}
          shopperLang={shopperLang}
          onAdd={handleAddProduct}
          onChangeQty={handleChangeQty}
        />

        {/* High-Performance Smart Wholesale Catalog (Sub-Aisles + Compact Quick Sheet) */}
        <WholesaleCatalog
          products={products}
          isLoading={catalogLoading}
          config={config}
          cartMap={cartMap}
          pinnedProductIds={pinnedProductIds}
          lang={lang}
          shopperLang={shopperLang}
          onAdd={handleAddProduct}
          onChangeQty={handleChangeQty}
          onTogglePin={handleTogglePinProduct}
          onNavigateAdmin={() => navigateTo('admin')}
        />
      </main>

      {/* Always-Visible Floating Bottom Direct-Order Bar (Mobile + Tablet/Desktop) */}
      {cartTotals.count > 0 && !cartOpen && !checkoutOpen && (
        <div className="fixed bottom-0 inset-x-0 z-30 p-3 pb-safe bg-white/95 border-t border-slate-200 shadow-lg no-print">
          <div className="max-w-3xl mx-auto flex items-center gap-2">
            {/* Review Cart button */}
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 border-2 border-slate-200 text-[#0F2942] font-extrabold text-sm cursor-pointer min-h-[54px] shrink-0"
              data-testid="mobile-cart-bar-btn"
              aria-label={copy.viewCartAria}
            >
              <ShoppingBag className="w-5 h-5 text-[#059669]" />
              <span className="tabular-nums">{cartTotals.count}</span>
            </button>

            {/* Optional Audio Total Read-Aloud */}
            {isSpeechSynthesisSupported() && (
              <button
                type="button"
                onClick={() =>
                  speakText(
                    formatSpokenTotal(cartOrderPreview.grandTotal, cartTotals.count, shopperLang),
                    shopperLang
                  )
                }
                className="w-13 h-[54px] rounded-xl bg-[#F8FAFC] hover:bg-emerald-50 border-2 border-slate-200 hover:border-[#059669] text-[#0F2942] hover:text-[#059669] flex items-center justify-center cursor-pointer shrink-0"
                aria-label={copy.hearTotal}
                data-testid="floating-speak-total-btn"
              >
                <Volume2 className="w-5 h-5" />
              </button>
            )}

            {/* Direct 1-Tap Checkout CTA */}
            <button
              type="button"
              onClick={() => setCheckoutOpen(true)}
              className="flex-1 py-3 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-extrabold text-sm sm:text-base flex items-center justify-between gap-2 cursor-pointer min-h-[54px]"
              data-testid="floating-order-now-btn"
            >
              <span className="inline-flex items-center gap-2">
                <span>{copy.orderNow}</span>
                {shopperMeta.dir === 'rtl' ? (
                  <ArrowLeft className="w-5 h-5 shrink-0" />
                ) : (
                  <ArrowRight className="w-5 h-5 shrink-0" />
                )}
              </span>
              <span className="font-extrabold tabular-nums">
                {formatShopperPrice(cartOrderPreview.grandTotal, shopperLang)}
              </span>
            </button>
          </div>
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
        shopperLang={shopperLang}
        products={products}
        onApplyToCart={handleApplyPastedWhatsAppList}
      />

      <WholesaleCartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        lang={lang}
        shopperLang={shopperLang}
        cart={cart}
        products={products}
        config={config}
        vipDiscountPercent={activeVipDiscountPercent}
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
        shopperLang={shopperLang}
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
        shopperLang={shopperLang}
        onClose={() => setConfirmedOrder(null)}
        onOpenInvoice={(order) => {
          setConfirmedOrder(null);
          setInvoiceOrder(order);
        }}
        onOrderUpdated={(updated) => setConfirmedOrder(updated)}
      />

      <CustomerOrdersPortalModal
        open={portalOpen}
        onClose={() => setPortalOpen(false)}
        lang={lang}
        shopperLang={shopperLang}
        savedPhone={profile.contactPhone}
        vipToken={vipToken}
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
