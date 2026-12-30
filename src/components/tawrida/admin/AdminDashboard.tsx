import React, { useEffect, useState } from 'react';
import {
  ClipboardList,
  Package,
  BookOpenCheck,
  Settings,
  Inbox,
  LogOut,
  Store,
  BellRing,
  Globe,
  X,
  Truck,
} from 'lucide-react';
import type {
  B2BOrder,
  CreditAccount,
  Lang,
  OrderStatus,
  PantryListItem,
  PaymentStatus,
  RestaurantKitchenList,
  StoreConfig,
  WholesaleProduct,
} from '../../../types/tawrida';
import { DEFAULT_STORE_CONFIG } from '../../../data/tawridaDefaults';
import { setAdminSessionToken } from '../../../services/tawridaApi';
import { signOutAdmin } from '../../../services/tawridaFirebase';
import { TawridaStoreManager } from '../../../services/tawridaStoreManager';
import { playOrderNotificationSound } from '../../../services/notificationService';
import { formatSAR, type AdjustedOrderItemInput } from '../../../utils/tawridaLogic';
import { TawridaLogo } from '../TawridaLogo';
import { AdminOrdersTab } from './AdminOrdersTab';
import { MorningBatchTab } from './MorningBatchTab';
import { DriverDeliveryTab } from './DriverDeliveryTab';
import { AdminCatalogTab } from './AdminCatalogTab';
import { AdminCreditLedgerTab } from './AdminCreditLedgerTab';
import { AdminSettingsTab } from './AdminSettingsTab';
import { OrderAdjustModal } from './OrderAdjustModal';
import { StoreQrPrintModal, type QrPrintTarget } from './StoreQrPrintModal';
import {
  AdminRestaurantListModal,
  type RestaurantListTarget,
} from './AdminRestaurantListModal';

type AdminTab = 'orders' | 'batch' | 'driver' | 'catalog' | 'credit' | 'settings';

interface AdminDashboardProps {
  lang: Lang;
  onToggleLang: () => void;
  onBackToStore: () => void;
  onSignedOut: () => void;
  onOpenInvoice: (order: B2BOrder) => void;
  onPublicDataChanged: (config: StoreConfig, products: WholesaleProduct[]) => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  lang,
  onToggleLang,
  onBackToStore,
  onSignedOut,
  onOpenInvoice,
  onPublicDataChanged,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('catalog');
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<StoreConfig>(DEFAULT_STORE_CONFIG);
  const [products, setProducts] = useState<WholesaleProduct[]>([]);
  const [orders, setOrders] = useState<B2BOrder[]>([]);
  const [creditAccounts, setCreditAccounts] = useState<CreditAccount[]>([]);
  const [kitchenLists, setKitchenLists] = useState<Record<string, RestaurantKitchenList>>({});
  const [liveOrderAlert, setLiveOrderAlert] = useState<B2BOrder | null>(null);
  const [adjustingOrder, setAdjustingOrder] = useState<B2BOrder | null>(null);
  const [qrPrintTarget, setQrPrintTarget] = useState<QrPrintTarget | null>(null);
  const [kitchenListTarget, setKitchenListTarget] = useState<RestaurantListTarget | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Real-time Firestore + Server subscription (identical ergonomics to Quick E-Commerce)
  useEffect(() => {
    setLoading(true);
    let latestProducts: WholesaleProduct[] = [];
    let hasReceivedProducts = false;
    let latestConfig: StoreConfig = DEFAULT_STORE_CONFIG;
    let didInitialTabSwitch = false;

    const unsubscribe = TawridaStoreManager.subscribeAdminPortal({
      onConfig: (nextCfg) => {
        latestConfig = nextCfg;
        setConfig(nextCfg);
        if (hasReceivedProducts) {
          onPublicDataChanged(nextCfg, latestProducts);
        }
      },
      onProducts: (nextProducts) => {
        latestProducts = nextProducts;
        hasReceivedProducts = true;
        setProducts(nextProducts);
        onPublicDataChanged(latestConfig, nextProducts);
      },
      onOrders: (nextOrders) => {
        setOrders(nextOrders);
        if (!didInitialTabSwitch && nextOrders.some((o) => o.status === 'new')) {
          didInitialTabSwitch = true;
          setActiveTab((curr) => (curr === 'catalog' && latestProducts.length > 0 ? 'orders' : curr));
        }
      },
      onCreditAccounts: (nextAccounts) => {
        setCreditAccounts(nextAccounts);
      },
      onKitchenLists: (nextLists) => {
        setKitchenLists(nextLists);
      },
      onNewOrderArrived: (newOrder) => {
        playOrderNotificationSound();
        setLiveOrderAlert(newOrder);
      },
      onLoaded: () => setLoading(false),
      onError: (msg) => setErrorMsg(msg),
    });

    return () => unsubscribe();
  }, [onPublicDataChanged]);

  const reportMutationError = (err: unknown, fallbackAr: string, fallbackEn: string) => {
    const rawMsg = err instanceof Error ? err.message : '';
    const msg = rawMsg.trim() || (lang === 'ar' ? fallbackAr : fallbackEn);
    setErrorMsg(msg);
  };

  const handleUpdateOrder = async (
    orderId: string,
    patch: { status?: OrderStatus; paymentStatus?: PaymentStatus }
  ) => {
    setErrorMsg('');
    try {
      const nextOrders = await TawridaStoreManager.updateOrder(orderId, patch, orders);
      setOrders(nextOrders);
    } catch (err) {
      reportMutationError(err, 'تعذر تحديث حالة الطلب.', 'Failed to update order status.');
      throw err;
    }
  };

  const handleSaveOrderAdjustment = async (
    orderId: string,
    payload: { items: AdjustedOrderItemInput[]; adjustmentNote?: string },
    openInvoiceAfter: boolean
  ) => {
    setErrorMsg('');
    try {
      const result = await TawridaStoreManager.adjustOrderItems(
        orderId,
        payload,
        orders
      );
      setOrders(result.orders);
      setProducts(result.products);
      setCreditAccounts(result.creditAccounts);
      onPublicDataChanged(config, result.products);
      setAdjustingOrder(null);
      if (openInvoiceAfter) {
        onOpenInvoice(result.order);
      }
    } catch (err) {
      reportMutationError(err, 'تعذر حفظ تعديل الطلب.', 'Failed to save order adjustment.');
      throw err;
    }
  };

  const handleSaveProduct = async (product: WholesaleProduct) => {
    setErrorMsg('');
    try {
      const nextProducts = await TawridaStoreManager.saveProduct(product, products);
      setProducts(nextProducts);
      onPublicDataChanged(config, nextProducts);
    } catch (err) {
      reportMutationError(err, 'تعذر حفظ الصنف على الخادم.', 'Failed to save product to server.');
      throw err;
    }
  };

  const handleBulkImport = async (
    imported: WholesaleProduct[],
    mode: 'merge' | 'replace' = 'merge'
  ) => {
    setErrorMsg('');
    try {
      const nextProducts = await TawridaStoreManager.bulkImportProducts(
        imported,
        products,
        mode
      );
      setProducts(nextProducts);
      onPublicDataChanged(config, nextProducts);
    } catch (err) {
      reportMutationError(err, 'تعذر استيراد الأصناف.', 'Failed to import products.');
      throw err;
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    setErrorMsg('');
    try {
      const nextProducts = await TawridaStoreManager.deleteProduct(productId, products);
      setProducts(nextProducts);
      onPublicDataChanged(config, nextProducts);
    } catch (err) {
      reportMutationError(err, 'تعذر حذف الصنف من الخادم.', 'Failed to delete product from server.');
      throw err;
    }
  };

  const handleBulkDeleteProducts = async (productIds: string[]) => {
    setErrorMsg('');
    try {
      const nextProducts = await TawridaStoreManager.bulkDeleteProducts(productIds, products);
      setProducts(nextProducts);
      onPublicDataChanged(config, nextProducts);
    } catch (err) {
      reportMutationError(
        err,
        'تعذر حذف الأصناف المحددة من الخادم.',
        'Failed to delete selected products from server.'
      );
      throw err;
    }
  };

  const handleUpsertCredit = async (payload: {
    id?: string;
    restaurantName: string;
    contactPhone: string;
    creditLimit: number;
    active: boolean;
    notes?: string;
    regenerateVipToken?: boolean;
  }) => {
    setErrorMsg('');
    try {
      const nextAccounts = await TawridaStoreManager.saveCreditAccount(payload, creditAccounts);
      setCreditAccounts(nextAccounts);
    } catch (err) {
      reportMutationError(err, 'تعذر حفظ حساب الآجل.', 'Failed to save credit account.');
      throw err;
    }
  };

  const handleRecordPayment = async (
    accountId: string,
    payload: { amount: number; note?: string }
  ) => {
    setErrorMsg('');
    try {
      const nextAccounts = await TawridaStoreManager.logCreditPayment(
        accountId,
        payload,
        creditAccounts
      );
      setCreditAccounts(nextAccounts);
    } catch (err) {
      reportMutationError(err, 'تعذر تسجيل الدفعة.', 'Failed to record payment.');
      throw err;
    }
  };

  const handleSaveKitchenList = async (payload: {
    contactPhone: string;
    restaurantName: string;
    items: PantryListItem[];
  }) => {
    setErrorMsg('');
    try {
      const nextLists = await TawridaStoreManager.saveKitchenList(payload);
      setKitchenLists(nextLists);
    } catch (err) {
      reportMutationError(err, 'تعذر حفظ قائمة المطعم السريعة.', 'Failed to save kitchen list.');
      throw err;
    }
  };

  const handleSaveConfig = async (next: StoreConfig) => {
    setErrorMsg('');
    try {
      const saved = await TawridaStoreManager.saveConfig(next);
      setConfig(saved);
      onPublicDataChanged(saved, products);
    } catch (err) {
      reportMutationError(err, 'تعذر حفظ الإعدادات.', 'Failed to save settings.');
      throw err;
    }
  };

  const handleLogout = async () => {
    setAdminSessionToken(null);
    await signOutAdmin();
    onSignedOut();
  };

  const isSessionExpiredError = /401|unauth|session|expired|جلسة|انتهت|تسجيل الدخول/i.test(errorMsg);

  const newOrdersCount = orders.filter((o) => o.status === 'new').length;
  const pendingStopsCount = orders.filter(
    (o) => o.status !== 'cancelled' && o.status !== 'delivered'
  ).length;

  const tabs: Array<{ id: AdminTab; ar: string; en: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'orders', ar: 'الطلبات الواردة', en: 'Incoming Orders', icon: <Inbox className="w-4 h-4" />, badge: newOrdersCount },
    { id: 'batch', ar: 'كشف التجهيز الصباحي', en: 'Morning Batch Sheet', icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'driver', ar: 'مسار السائق', en: 'Driver Run', icon: <Truck className="w-4 h-4" />, badge: pendingStopsCount },
    { id: 'catalog', ar: 'الكتالوج والأسعار', en: 'Catalog Manager', icon: <Package className="w-4 h-4" /> },
    { id: 'credit', ar: 'دفتر الآجل', en: 'Credit Ledger', icon: <BookOpenCheck className="w-4 h-4" /> },
    { id: 'settings', ar: 'الإعدادات', en: 'Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-dvh bg-[#F8FAFC] flex flex-col pt-header-safe print:pt-0 overflow-x-clip">
      {/* Admin Header */}
      <header className="fixed top-0 inset-x-0 z-40 bg-[#0F2942] text-white border-b border-white/10 pt-safe no-print overflow-x-clip">
        <div className="max-w-7xl mx-auto px-3 sm:px-5 h-15 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <TawridaLogo variant="horizontal" theme="dark" size="sm" />
            <span className="hidden md:inline text-xs font-bold text-[#F59E0B] border-s border-white/20 ps-3 whitespace-nowrap">
              {lang === 'ar' ? 'إدارة المالك' : 'Owner Portal'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleLang}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-bold text-white/90 hover:bg-white/10 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-[#34D399]" />
              <span className="font-latin">{lang === 'ar' ? 'EN' : 'عربي'}</span>
            </button>

            <button
              type="button"
              onClick={onBackToStore}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
              data-testid="admin-back-store-btn"
            >
              <Store className="w-3.5 h-3.5 text-[#34D399]" />
              <span className="hidden sm:inline">{lang === 'ar' ? 'المتجر' : 'Storefront'}</span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 text-xs font-bold cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{lang === 'ar' ? 'خروج' : 'Sign Out'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Real-Time New Order Alert Banner (Quick E-Commerce style) */}
      {liveOrderAlert && (
        <div
          className="bg-[#059669] text-white px-4 py-3 no-print"
          role="alert"
          data-testid="live-order-alert"
        >
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setActiveTab('orders');
                setLiveOrderAlert(null);
              }}
              className="flex items-center gap-2.5 text-start cursor-pointer min-w-0"
            >
              <BellRing className="w-5 h-5 shrink-0" />
              <span className="text-xs sm:text-sm font-bold break-words">
                {lang === 'ar'
                  ? `وصل طلب جديد من ${liveOrderAlert.restaurantName} (#${liveOrderAlert.orderNumber}) — الإجمالي ${formatSAR(liveOrderAlert.grandTotal, 'ar')}`
                  : `New order from ${liveOrderAlert.restaurantName} (#${liveOrderAlert.orderNumber}) — ${formatSAR(liveOrderAlert.grandTotal, 'en')}`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setLiveOrderAlert(null)}
              className="p-1 rounded-lg hover:bg-white/15 cursor-pointer shrink-0"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main
        className={`max-w-7xl w-full min-w-0 mx-auto px-3 sm:px-5 py-4 sm:py-5 space-y-4 sm:space-y-5 flex-1 ${
          qrPrintTarget ? 'no-print' : ''
        }`}
      >
        {/* Tabs */}
        <nav className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-1 no-print">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap cursor-pointer border min-h-[42px] transition-colors shrink-0 ${
                  active
                    ? 'bg-[#0F2942] text-white border-[#0F2942]'
                    : 'bg-white text-[#0F172A] border-slate-200 hover:bg-slate-100'
                }`}
                data-testid={`admin-tab-${tab.id}`}
              >
                {tab.icon}
                <span>{lang === 'ar' ? tab.ar : tab.en}</span>
                {typeof tab.badge === 'number' && tab.badge > 0 && (
                  <span className="px-1.5 py-0.5 rounded-md bg-[#F59E0B] text-[#0F2942] text-[11px] font-extrabold tabular-nums">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {errorMsg && (
          <div
            role="alert"
            className="p-3.5 sm:p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-bold flex flex-wrap items-center justify-between gap-3"
            data-testid="admin-dashboard-error"
          >
            <span className="break-words flex-1 min-w-[200px]">{errorMsg}</span>
            <div className="flex items-center gap-2 shrink-0">
              {isSessionExpiredError && (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer min-h-[34px]"
                >
                  {lang === 'ar' ? 'إعادة تسجيل الدخول' : 'Sign In Again'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setErrorMsg('')}
                className="p-1.5 rounded-lg hover:bg-rose-100 text-rose-700 cursor-pointer"
                aria-label="Dismiss error"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-sm font-semibold text-slate-500">
            {lang === 'ar' ? 'جاري تحميل بيانات توريدة...' : 'Loading Tawrida portal...'}
          </div>
        ) : (
          <>
            {activeTab === 'orders' && (
              <AdminOrdersTab
                orders={orders}
                lang={lang}
                onUpdateOrder={handleUpdateOrder}
                onOpenInvoice={onOpenInvoice}
                onAdjustOrder={setAdjustingOrder}
              />
            )}
            {activeTab === 'batch' && (
              <MorningBatchTab orders={orders} config={config} lang={lang} />
            )}
            {activeTab === 'driver' && (
              <DriverDeliveryTab
                orders={orders}
                config={config}
                lang={lang}
                onUpdateOrder={handleUpdateOrder}
                onOpenInvoice={onOpenInvoice}
                onAdjustOrder={setAdjustingOrder}
              />
            )}
            {activeTab === 'catalog' && (
              <AdminCatalogTab
                products={products}
                config={config}
                lang={lang}
                onSaveProduct={handleSaveProduct}
                onBulkImport={handleBulkImport}
                onDeleteProduct={handleDeleteProduct}
                onBulkDeleteProducts={handleBulkDeleteProducts}
                onSaveConfig={handleSaveConfig}
              />
            )}
            {activeTab === 'credit' && (
              <AdminCreditLedgerTab
                accounts={creditAccounts}
                kitchenLists={kitchenLists}
                lang={lang}
                onUpsertAccount={handleUpsertCredit}
                onRecordPayment={handleRecordPayment}
                onOpenQrPrint={setQrPrintTarget}
                onOpenKitchenList={setKitchenListTarget}
              />
            )}
            {activeTab === 'settings' && (
              <AdminSettingsTab
                config={config}
                lang={lang}
                creditAccounts={creditAccounts}
                orders={orders}
                onSaveConfig={handleSaveConfig}
                onUpsertCredit={handleUpsertCredit}
                onOpenQrPrint={setQrPrintTarget}
              />
            )}
          </>
        )}
      </main>

      {adjustingOrder && (
        <OrderAdjustModal
          order={adjustingOrder}
          config={config}
          lang={lang}
          onClose={() => setAdjustingOrder(null)}
          onSaveAdjustment={handleSaveOrderAdjustment}
        />
      )}

      {kitchenListTarget && (
        <AdminRestaurantListModal
          target={kitchenListTarget}
          products={products}
          lang={lang}
          onClose={() => setKitchenListTarget(null)}
          onSave={handleSaveKitchenList}
        />
      )}

      <StoreQrPrintModal
        target={qrPrintTarget}
        config={config}
        lang={lang}
        onClose={() => setQrPrintTarget(null)}
      />
    </div>
  );
};
