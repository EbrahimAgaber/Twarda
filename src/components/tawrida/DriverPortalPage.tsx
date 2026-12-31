import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  CreditCard,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  Phone,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import type { B2BOrder, DriverRunMetaDoc, Lang, StoreConfig } from '../../types/tawrida';
import { TawridaStoreManager } from '../../services/tawridaStoreManager';
import {
  buildDriverArrivingWhatsAppUrl,
  buildDriverDeliverySummary,
  buildDriverOnTheWayWhatsAppUrl,
  buildGoogleMapsDirectionsUrl,
  formatSAR,
  isValidDriverPin,
  normalizeArabicDigits,
} from '../../utils/tawridaLogic';
import { compressImageToUploadDataUrl } from '../../utils/imageUploader';

const DRIVER_SESSION_STORAGE_KEY = 'tawrida_driver_run_session_v2';

interface StoredDriverSession {
  runKey: string;
  shareToken: string;
  meta: DriverRunMetaDoc;
}

function readDriverSession(currentUrlToken: string): StoredDriverSession | null {
  try {
    const raw = sessionStorage.getItem(DRIVER_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDriverSession;
    if (!parsed?.runKey || !/^[0-9a-f]{64}$/.test(parsed.runKey)) return null;
    if (currentUrlToken && parsed.shareToken && parsed.shareToken !== currentUrlToken) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function saveDriverSession(session: StoredDriverSession | null): void {
  try {
    if (!session) {
      sessionStorage.removeItem(DRIVER_SESSION_STORAGE_KEY);
    } else {
      sessionStorage.setItem(DRIVER_SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore private mode
  }
}

interface DriverPortalPageProps {
  lang: Lang;
  onToggleLang: () => void;
}

export const DriverPortalPage: React.FC<DriverPortalPageProps> = ({ lang, onToggleLang }) => {
  const isAr = lang === 'ar';
  const [urlToken] = useState<string>(() => {
    try {
      return (new URLSearchParams(window.location.search).get('token') || '').trim();
    } catch {
      return '';
    }
  });

  const initialSession = useMemo(() => readDriverSession(urlToken), [urlToken]);

  const [pin, setPin] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [runKey, setRunKey] = useState<string | null>(() => initialSession?.runKey || null);
  const [portalConfig, setPortalConfig] = useState<DriverRunMetaDoc | null>(
    () => initialSession?.meta || null
  );
  const [orders, setOrders] = useState<B2BOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [batchFilter, setBatchFilter] = useState<string>('all');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [uploadingProofOrderId, setUploadingProofOrderId] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>({});
  const [refreshTick, setRefreshTick] = useState(0);

  const authenticated = Boolean(runKey);

  const handleSignOut = useCallback(() => {
    saveDriverSession(null);
    setRunKey(null);
    setOrders([]);
    setPortalConfig(null);
    setPin('');
    setUnlockError(null);
    setError(null);
  }, []);

  useEffect(() => {
    if (!runKey) return;
    setLoading(true);
    setError(null);
    const unsub = TawridaStoreManager.subscribeDriverPortalStops(
      runKey,
      (nextOrders) => {
        setOrders(nextOrders);
        setLoading(false);
      },
      (msg) => {
        setError(msg);
        setLoading(false);
        if (msg.includes('انتهت') || msg.includes('تعطيل')) {
          handleSignOut();
          setUnlockError(msg);
        }
      }
    );
    return () => unsub();
  }, [runKey, refreshTick, handleSignOut]);

  const loadOrders = useCallback(async () => {
    setRefreshTick((t) => t + 1);
  }, []);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError(null);
    const normalizedPin = normalizeArabicDigits(pin).trim();
    if (!urlToken) {
      setUnlockError(
        isAr
          ? 'الرابط غير مكتمل. اطلب رابط التوصيل الخاص من مدير المتجر.'
          : 'Invalid driver link. Please request the private link from the store owner.'
      );
      return;
    }
    if (!isValidDriverPin(normalizedPin)) {
      setUnlockError(
        isAr ? 'أدخل رمز PIN المكون من 4 إلى 6 أرقام.' : 'Enter your 4 to 6 digit driver PIN.'
      );
      return;
    }
    setUnlocking(true);
    try {
      const res = await TawridaStoreManager.unlockDriverPortal(urlToken, normalizedPin);
      saveDriverSession({ runKey: res.runKey, shareToken: urlToken, meta: res.meta });
      setPortalConfig(res.meta);
      setRunKey(res.runKey);
      setPin('');
    } catch (err) {
      setUnlockError(
        err instanceof Error
          ? err.message
          : isAr
            ? 'الرابط أو رمز PIN غير صحيح.'
            : 'Invalid link or driver PIN.'
      );
    } finally {
      setUnlocking(false);
    }
  };

  const batchDates = useMemo(() => {
    const unique = new Set<string>();
    for (const o of orders) {
      if (o.cutoffBatchDate) unique.add(o.cutoffBatchDate);
    }
    return Array.from(unique).sort((a, b) => b.localeCompare(a));
  }, [orders]);

  const summary = useMemo(
    () => buildDriverDeliverySummary(orders, batchFilter),
    [orders, batchFilter]
  );

  const handleUpdateOrder = async (
    orderId: string,
    patch: {
      status?: 'out_for_delivery' | 'delivered';
      paymentStatus?: 'paid' | 'on_tab';
      deliveryProofUrl?: string | null;
    }
  ) => {
    if (!runKey) return;
    setBusyOrderId(orderId);
    setError(null);
    try {
      await TawridaStoreManager.updateDriverStop(runKey, orderId, patch);
    } catch (err) {
      const msg = err instanceof Error ? err.message : isAr ? 'تعذر تحديث الطلب.' : 'Could not update stop.';
      setError(msg);
      if (msg.includes('انتهت') || msg.includes('تعطيل')) {
        handleSignOut();
      }
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleProofFileChange = async (orderId: string, file?: File | null) => {
    if (!file || !runKey) return;
    setUploadingProofOrderId(orderId);
    setError(null);
    try {
      const dataUrl = await compressImageToUploadDataUrl(file, {
        maxWidth: 800,
        maxHeight: 800,
        quality: 0.72,
      });
      if (dataUrl.length > 175_000) {
        throw new Error(
          isAr
            ? 'حجم الصورة كبير جداً. يرجى التقاط صورة أوضح وأصغر حجماً.'
            : 'Photo is too large. Please try a smaller image.'
        );
      }
      await TawridaStoreManager.updateDriverStop(runKey, orderId, { deliveryProofUrl: dataUrl });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذر رفع صورة إثبات التسليم.'
            : 'Failed to upload delivery proof.'
      );
    } finally {
      setUploadingProofOrderId(null);
    }
  };

  const configLike = useMemo(
    () =>
      ({
        storeNameAr: portalConfig?.storeNameAr || 'توريدة',
        storeNameEn: portalConfig?.storeNameEn || 'Tawrida',
        cityAr: portalConfig?.cityAr || '',
        cityEn: portalConfig?.cityEn || '',
      }) as Pick<StoreConfig, 'storeNameAr' | 'storeNameEn' | 'cityAr' | 'cityEn'>,
    [portalConfig]
  );

  if (!authenticated) {
    return (
      <div className="min-h-dvh bg-[#0F2942] flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl border border-slate-200 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#059669]/15 text-[#059669] flex items-center justify-center shrink-0">
                <Truck className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-lg font-extrabold text-[#0F2942]">
                  {isAr ? 'بوابة المندوب' : 'Driver Portal'}
                </h1>
                <p className="text-xs text-slate-500 font-semibold">
                  {isAr ? 'كشف توصيل الفجر فقط' : 'Morning delivery run only'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleLang}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-extrabold text-[#0F2942] cursor-pointer"
            >
              {isAr ? 'EN' : 'عربي'}
            </button>
          </div>

          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-[#047857]">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>
              {isAr
                ? 'دخول محدود لعرض طلبات التوصيل وتحديث التسليم فقط.'
                : 'Scoped access for viewing & completing delivery stops only.'}
            </span>
          </div>

          <form onSubmit={handleUnlock} className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-extrabold text-[#0F2942] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#059669]" />
                {isAr ? 'أدخل رمز PIN للمندوب (4-6 أرقام)' : 'Enter Driver PIN (4-6 digits)'}
              </span>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(normalizeArabicDigits(e.target.value).replace(/\D/g, '').slice(0, 6))}
                placeholder="••••"
                dir="ltr"
                data-testid="driver-pin-input"
                className="w-full h-14 px-4 rounded-2xl border-2 border-slate-200 focus:border-[#059669] focus:outline-none text-center text-2xl font-extrabold tracking-[0.4em] text-[#0F2942] tabular-nums"
              />
            </label>

            {unlockError && (
              <div
                className="px-3 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700"
                data-testid="driver-unlock-error"
              >
                {unlockError}
              </div>
            )}

            <button
              type="submit"
              disabled={unlocking || !urlToken}
              data-testid="driver-unlock-btn"
              className="w-full h-13 rounded-2xl bg-[#059669] hover:bg-[#047857] disabled:bg-slate-300 text-white font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              {unlocking ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <Truck className="w-5 h-5" />
              )}
              <span>{isAr ? 'فتح كشف التوصيل' : 'Unlock Run Sheet'}</span>
            </button>
          </form>

          {!urlToken && (
            <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5 font-semibold text-center">
              {isAr
                ? 'لا يوجد رمز رابط في العنوان. افتح الرابط الذي أرسله لك المالك.'
                : 'Missing link token. Open the exact link shared by the store owner.'}
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#F8FAFC] text-[#0F172A] pb-12">
      {/* Compact Sticky Driver Top Bar */}
      <header className="sticky top-0 z-30 bg-[#0F2942] text-white shadow-md">
        <div className="max-w-2xl mx-auto px-3.5 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#059669] flex items-center justify-center shrink-0">
              <Truck className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-extrabold truncate">
                {isAr ? portalConfig?.storeNameAr || 'توريدة' : portalConfig?.storeNameEn || 'Tawrida'}
              </h1>
              <p className="text-[11px] text-slate-300 font-semibold truncate">
                {isAr ? 'خط التوصيل الصباحي' : 'Morning Delivery Run'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleLang}
              className="px-2.5 h-9 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-extrabold cursor-pointer"
            >
              {isAr ? 'EN' : 'عربي'}
            </button>
            <button
              type="button"
              onClick={() => void loadOrders()}
              disabled={loading}
              aria-label={isAr ? 'تحديث' : 'Refresh'}
              className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              aria-label={isAr ? 'خروج' : 'Sign out'}
              className="w-9 h-9 rounded-lg bg-red-500/20 hover:bg-red-500/35 text-red-100 flex items-center justify-center cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-3.5 py-4 space-y-4">
        {error && (
          <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">
            {error}
          </div>
        )}

        {/* Driver Shift KPI Cards (Zero Revenue/Profit/Admin Data) */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="bg-white rounded-2xl p-3 border border-slate-200 shadow-sm">
            <p className="text-[11px] font-bold text-slate-500">
              {isAr ? 'التوقفات' : 'Stops Done'}
            </p>
            <p className="text-xl font-extrabold text-[#0F2942] tabular-nums mt-0.5">
              {summary.deliveredStops}/{summary.totalStops}
            </p>
          </div>
          <div className="bg-amber-50 rounded-2xl p-3 border border-amber-200 shadow-sm">
            <p className="text-[11px] font-bold text-amber-800 flex items-center gap-1">
              <Wallet className="w-3 h-3 shrink-0" />
              <span>{isAr ? 'كاش متبقي' : 'COD Due'}</span>
            </p>
            <p className="text-base sm:text-lg font-extrabold text-amber-900 tabular-nums mt-0.5">
              {formatSAR(summary.totalCodToCollect, lang)}
            </p>
          </div>
          <div className="bg-emerald-50 rounded-2xl p-3 border border-emerald-200 shadow-sm">
            <p className="text-[11px] font-bold text-emerald-800">
              {isAr ? 'كاش محصّل' : 'Collected'}
            </p>
            <p className="text-base sm:text-lg font-extrabold text-[#059669] tabular-nums mt-0.5">
              {formatSAR(summary.totalCodCollected, lang)}
            </p>
          </div>
        </div>

        {/* Batch Date Filter */}
        {batchDates.length > 1 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setBatchFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer ${
                batchFilter === 'all'
                  ? 'bg-[#0F2942] text-white'
                  : 'bg-white border border-slate-200 text-slate-700'
              }`}
            >
              {isAr ? 'كل الدفعات' : 'All Runs'}
            </button>
            {batchDates.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setBatchFilter(d)}
                dir="ltr"
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap tabular-nums cursor-pointer ${
                  batchFilter === d
                    ? 'bg-[#0F2942] text-white'
                    : 'bg-white border border-slate-200 text-slate-700'
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        )}

        {/* Stops List */}
        {loading && orders.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm font-bold text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[#059669]" />
            <span>{isAr ? 'جاري تحميل كشف التوصيل...' : 'Loading delivery stops...'}</span>
          </div>
        ) : summary.stops.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-[#059669] mx-auto" />
            <p className="text-sm font-extrabold text-[#0F2942]">
              {isAr ? 'لا توجد توصيلات نشطة الآن' : 'No active delivery stops right now'}
            </p>
          </div>
        ) : (
          <div className="space-y-3" data-testid="driver-portal-stops">
            {summary.stops.map((stop, idx) => {
              const isDelivered = stop.status === 'delivered';
              const isOnWay = stop.status === 'out_for_delivery';
              const isCodUnpaid = stop.paymentMethod === 'cod' && stop.paymentStatus !== 'paid';
              const isBusy = busyOrderId === stop.id;
              const isUploading = uploadingProofOrderId === stop.id;
              const mapsUrl = buildGoogleMapsDirectionsUrl(stop, configLike);
              const waUrl = buildDriverOnTheWayWhatsAppUrl(stop, configLike, lang);
              const arrivingUrl =
                !isDelivered && stop.status !== 'cancelled'
                  ? buildDriverArrivingWhatsAppUrl(stop, configLike, lang, 10)
                  : null;
              const cleanTel = (stop.contactPhone || '').replace(/[^\d+]/g, '');
              const itemsExpanded = Boolean(expandedItems[stop.id]);

              return (
                <article
                  key={stop.id}
                  data-testid={`driver-portal-stop-${stop.orderNumber}`}
                  className={`bg-white rounded-2xl border-2 p-4 shadow-sm space-y-3 ${
                    isDelivered
                      ? 'border-emerald-200 bg-emerald-50/40'
                      : isOnWay
                        ? 'border-[#059669]'
                        : 'border-slate-200'
                  }`}
                >
                  {/* Top Row */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="w-6 h-6 rounded-lg bg-[#0F2942] text-white text-xs font-extrabold flex items-center justify-center tabular-nums">
                          {idx + 1}
                        </span>
                        <h2 className="text-base font-extrabold text-[#0F2942] truncate">
                          {stop.restaurantName}
                        </h2>
                        <span className="text-[11px] font-bold text-slate-500 tabular-nums" dir="ltr">
                          #{stop.orderNumber}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1 flex items-start gap-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                        <span>{stop.deliveryAddress}</span>
                      </p>
                      {stop.deliveryNote && (
                        <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 mt-1.5">
                          {stop.deliveryNote}
                        </p>
                      )}
                    </div>

                    <div className="text-end shrink-0">
                      <p className="text-sm font-extrabold text-[#0F2942] tabular-nums">
                        {formatSAR(stop.grandTotal, lang)}
                      </p>
                      <span
                        className={`inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                          isCodUnpaid
                            ? 'bg-amber-100 text-amber-800'
                            : stop.paymentMethod === 'monthly_tab'
                              ? 'bg-sky-100 text-sky-800'
                              : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        <CreditCard className="w-3 h-3" />
                        {stop.paymentMethod === 'cod'
                          ? stop.paymentStatus === 'paid'
                            ? isAr
                              ? 'كاش محصّل'
                              : 'COD Paid'
                            : isAr
                              ? 'تحصيل كاش'
                              : 'Collect COD'
                          : stop.paymentMethod === 'monthly_tab'
                            ? isAr
                              ? 'آجل شهري'
                              : 'Monthly Tab'
                            : isAr
                              ? 'تحويل بنكي'
                              : 'Bank Transfer'}
                      </span>
                    </div>
                  </div>

                  {/* Quick Navigation / Call / WhatsApp / Arriving 10m */}
                  <div className="grid grid-cols-3 gap-2">
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-11 rounded-xl bg-[#0F2942] hover:bg-[#193b5c] text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                    >
                      <Navigation className="w-4 h-4 shrink-0" />
                      <span>{isAr ? 'خرائط' : 'Maps'}</span>
                    </a>
                    <a
                      href={`tel:${cleanTel}`}
                      className="h-11 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F2942] text-xs font-extrabold flex items-center justify-center gap-1.5"
                    >
                      <Phone className="w-4 h-4 shrink-0 text-[#059669]" />
                      <span>{isAr ? 'اتصال' : 'Call'}</span>
                    </a>
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-11 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[#059669] text-xs font-extrabold flex items-center justify-center gap-1.5"
                    >
                      <MessageCircle className="w-4 h-4 shrink-0" />
                      <span>{isAr ? 'واتساب' : 'WhatsApp'}</span>
                    </a>
                  </div>

                  {arrivingUrl && (
                    <a
                      href={arrivingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid={`driver-arriving-btn-${stop.orderNumber}`}
                      className="w-full h-11 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-[#92400E] text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition-colors"
                    >
                      <Clock className="w-4 h-4 shrink-0 text-[#D97706]" />
                      <span>
                        {isAr
                          ? 'تنبيه واتساب: وصول خلال 10 دقائق'
                          : 'WhatsApp: Arriving in 10 min'}
                      </span>
                    </a>
                  )}

                  {/* Expandable Items Checklist */}
                  <div className="border-t border-slate-100 pt-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedItems((prev) => ({ ...prev, [stop.id]: !prev[stop.id] }))
                      }
                      className="w-full flex items-center justify-between text-xs font-extrabold text-[#0F2942] py-1 cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5">
                        <Package className="w-3.5 h-3.5 text-[#059669]" />
                        {isAr
                          ? `الأصناف (${stop.items.length})`
                          : `Items (${stop.items.length})`}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {itemsExpanded ? (isAr ? 'إخفاء' : 'Hide') : isAr ? 'عرض' : 'Show'}
                      </span>
                    </button>
                    {itemsExpanded && (
                      <ul className="mt-1.5 space-y-1 bg-slate-50 rounded-xl p-2.5 text-xs">
                        {stop.items.map((item) => (
                          <li
                            key={`${stop.id}-${item.productId}`}
                            className="flex items-center justify-between gap-2 text-slate-700 font-semibold"
                          >
                            <span className="truncate">
                              {isAr ? item.nameAr : item.nameEn}
                            </span>
                            <span className="font-extrabold text-[#0F2942] shrink-0 tabular-nums">
                              {item.quantity} {isAr ? item.unitLabelAr : item.unitLabelEn}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Delivery Proof Photo Upload */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {stop.deliveryProofUrl && (
                      <div className="relative flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-1.5 pr-2">
                        <button
                          type="button"
                          onClick={() => setLightboxUrl(stop.deliveryProofUrl || null)}
                          className="w-11 h-11 rounded-lg overflow-hidden border border-slate-200 cursor-pointer shrink-0"
                        >
                          <img
                            src={stop.deliveryProofUrl}
                            alt={isAr ? 'صورة التسليم' : 'Delivery proof'}
                            className="w-full h-full object-cover"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleUpdateOrder(stop.id, { deliveryProofUrl: null })}
                          disabled={isBusy}
                          aria-label={isAr ? 'حذف الصورة' : 'Remove photo'}
                          className="w-7 h-7 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    <label className="inline-flex items-center gap-1.5 px-3 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F2942] text-xs font-extrabold cursor-pointer">
                      {isUploading ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#059669]" />
                      ) : (
                        <Camera className="w-4 h-4 text-[#059669]" />
                      )}
                      <span>
                        {stop.deliveryProofUrl
                          ? isAr
                            ? 'تغيير صورة الإثبات'
                            : 'Replace Proof Photo'
                          : isAr
                            ? 'تصوير إثبات التسليم'
                            : 'Upload Proof Photo'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="sr-only"
                        disabled={isUploading}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          void handleProofFileChange(stop.id, file);
                        }}
                      />
                    </label>
                  </div>

                  {/* Driver Status Action Buttons */}
                  {!isDelivered ? (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {!isOnWay && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleUpdateOrder(stop.id, { status: 'out_for_delivery' })
                          }
                          className="flex-1 min-w-[130px] h-12 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <Truck className="w-4 h-4" />
                          <span>{isAr ? 'في الطريق' : 'Out for Delivery'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleUpdateOrder(stop.id, {
                            status: 'delivered',
                            ...(isCodUnpaid ? { paymentStatus: 'paid' as const } : {}),
                          })
                        }
                        data-testid={`driver-deliver-btn-${stop.orderNumber}`}
                        className="flex-1 min-w-[160px] h-12 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        {isBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4" />
                        )}
                        <span>
                          {isCodUnpaid
                            ? isAr
                              ? 'تم التسليم وتحصيل الكاش'
                              : 'Delivered & Cash Collected'
                            : isAr
                              ? 'تم التسليم'
                              : 'Mark Delivered'}
                        </span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-100/70 text-emerald-900 text-xs font-extrabold">
                      <span className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-[#059669]" />
                        {isAr ? 'تم التسليم بنجاح' : 'Delivered'}
                      </span>
                      {isCodUnpaid && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleUpdateOrder(stop.id, { paymentStatus: 'paid' })}
                          className="px-2.5 py-1 rounded-lg bg-[#059669] text-white text-[11px] font-extrabold cursor-pointer"
                        >
                          {isAr ? 'تأكيد تحصيل الكاش' : 'Mark COD Paid'}
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </main>

      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 p-4 flex items-center justify-center"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 end-4 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center cursor-pointer"
            aria-label={isAr ? 'إغلاق' : 'Close'}
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt={isAr ? 'صورة إثبات التسليم' : 'Delivery proof'}
            className="max-w-full max-h-[85vh] rounded-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
