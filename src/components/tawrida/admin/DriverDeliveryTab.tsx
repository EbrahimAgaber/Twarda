import React, { useMemo, useRef, useState } from 'react';
import {
  Truck,
  MapPin,
  Phone,
  MessageCircle,
  CheckCircle2,
  Printer,
  FileText,
  Scale,
  Banknote,
  Navigation,
  Camera,
  Loader2,
  X,
  Link2,
  Lock,
  Copy,
  RefreshCw,
  ShieldOff,
  Check,
  Clock,
} from 'lucide-react';
import type {
  B2BOrder,
  DriverAccessStatus,
  Lang,
  OrderStatus,
  PaymentStatus,
  StoreConfig,
} from '../../../types/tawrida';
import {
  buildDriverArrivingWhatsAppUrl,
  buildDriverDeliverySummary,
  buildDriverOnTheWayWhatsAppUrl,
  buildGoogleMapsDirectionsUrl,
  formatSAR,
  formatTime12h,
  isValidDriverPin,
  normalizeArabicDigits,
  resolvePublicBaseUrl,
} from '../../../utils/tawridaLogic';
import { uploadImageToServer } from '../../../utils/imageUploader';
import { TawridaLogo } from '../TawridaLogo';

interface DriverDeliveryTabProps {
  orders: B2BOrder[];
  config: StoreConfig;
  lang: Lang;
  onUpdateOrder: (
    orderId: string,
    patch: {
      status?: OrderStatus;
      paymentStatus?: PaymentStatus;
      deliveryProofUrl?: string | null;
      resolveClaim?: { resolutionNote?: string };
    }
  ) => Promise<void>;
  onOpenInvoice: (order: B2BOrder) => void;
  onAdjustOrder: (order: B2BOrder) => void;
  driverAccessStatus?: DriverAccessStatus;
  onManageDriverAccess?: (payload: {
    action: 'setup' | 'rotate' | 'disable';
    pin?: string;
  }) => Promise<DriverAccessStatus>;
}

export const DriverDeliveryTab: React.FC<DriverDeliveryTabProps> = ({
  orders,
  config,
  lang,
  onUpdateOrder,
  onOpenInvoice,
  onAdjustOrder,
  driverAccessStatus,
  onManageDriverAccess,
}) => {
  const [batchDate, setBatchDate] = useState<string>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [uploadingProofId, setUploadingProofId] = useState<string | null>(null);
  const [proofError, setProofError] = useState<string>('');
  const [previewProofUrl, setPreviewProofUrl] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [driverPinInput, setDriverPinInput] = useState('');
  const [driverAccessBusy, setDriverAccessBusy] = useState(false);
  const [driverAccessError, setDriverAccessError] = useState('');
  const [copiedDriverLink, setCopiedDriverLink] = useState(false);
  const proofInputRef = useRef<HTMLInputElement | null>(null);
  const proofTargetOrderRef = useRef<B2BOrder | null>(null);

  const driverShareFullUrl = useMemo(() => {
    if (!driverAccessStatus?.enabled || !driverAccessStatus?.sharePath) return '';
    return `${resolvePublicBaseUrl(config)}${driverAccessStatus.sharePath}`;
  }, [driverAccessStatus, config]);

  const handleDriverAccessAction = async (action: 'setup' | 'rotate' | 'disable') => {
    if (!onManageDriverAccess) return;
    setDriverAccessError('');
    const cleanPin = normalizeArabicDigits(driverPinInput).trim();
    if (action !== 'disable' && !isValidDriverPin(cleanPin)) {
      setDriverAccessError(
        lang === 'ar'
          ? 'أدخل رمز PIN للمندوب (من 4 إلى 6 أرقام فقط) لإنشاء أو تحديث الرابط.'
          : 'Enter a 4 to 6 digit driver PIN to enable or rotate the link.'
      );
      return;
    }
    setDriverAccessBusy(true);
    try {
      await onManageDriverAccess({
        action,
        ...(action !== 'disable' && cleanPin ? { pin: cleanPin } : {}),
      });
      if (action !== 'disable') {
        setDriverPinInput('');
      }
    } catch (err) {
      setDriverAccessError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر تحديث رابط المندوب.'
            : 'Could not update driver link.'
      );
    } finally {
      setDriverAccessBusy(false);
    }
  };

  const handleCopyDriverLink = async () => {
    if (!driverShareFullUrl) return;
    try {
      await navigator.clipboard.writeText(driverShareFullUrl);
      setCopiedDriverLink(true);
      setTimeout(() => setCopiedDriverLink(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const driverWhatsAppShareUrl = driverShareFullUrl
    ? `https://wa.me/?text=${encodeURIComponent(
        lang === 'ar'
          ? `كشف توصيل ${config.storeNameAr} الصباحي:\n${driverShareFullUrl}\n(ملاحظة: أرسل رمز PIN في رسالة منفصلة للأمان)`
          : `${config.storeNameEn} Morning Delivery Run Sheet:\n${driverShareFullUrl}\n(Share the PIN separately for security)`
      )}`
    : '';

  const availableDates = useMemo(() => {
    const dates = new Set<string>();
    orders.forEach((o) => {
      if (o.status !== 'cancelled' && o.cutoffBatchDate) {
        dates.add(o.cutoffBatchDate);
      }
    });
    return Array.from(dates).sort().reverse();
  }, [orders]);

  const summary = useMemo(
    () => buildDriverDeliverySummary(orders, batchDate),
    [orders, batchDate]
  );

  const deliveryTimeFmt = formatTime12h(config.deliveryTime);

  const handleQuickAction = async (
    order: B2BOrder,
    patch: {
      status?: OrderStatus;
      paymentStatus?: PaymentStatus;
      deliveryProofUrl?: string | null;
    }
  ) => {
    setBusyId(order.id);
    try {
      await onUpdateOrder(order.id, patch);
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenProofPicker = (order: B2BOrder) => {
    setProofError('');
    proofTargetOrderRef.current = order;
    if (proofInputRef.current) {
      proofInputRef.current.value = '';
      proofInputRef.current.click();
    }
  };

  const handleProofFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetOrder = proofTargetOrderRef.current;
    if (!file || !targetOrder) return;
    setProofError('');
    setUploadingProofId(targetOrder.id);
    try {
      const url = await uploadImageToServer(file, {
        maxWidth: 960,
        maxHeight: 960,
        quality: 0.78,
        prefix: 'proof',
      });
      await onUpdateOrder(targetOrder.id, { deliveryProofUrl: url });
    } catch (err) {
      setProofError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر رفع صورة إثبات التسليم.'
            : 'Failed to upload delivery proof photo.'
      );
    } finally {
      setUploadingProofId(null);
      proofTargetOrderRef.current = null;
    }
  };

  return (
    <div className="space-y-4" data-testid="driver-delivery-tab">
      <input
        ref={proofInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleProofFileSelected}
        className="hidden"
        data-testid="driver-proof-file-input"
      />
      {proofError && (
        <div
          role="alert"
          className="px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center justify-between gap-2 no-print"
        >
          <span>{proofError}</span>
          <button type="button" onClick={() => setProofError('')} className="p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {/* Header Controls (Non-printable) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#0F2942] flex items-center gap-2">
              <Truck className="w-5 h-5 text-[#059669]" />
              <span>
                {lang === 'ar'
                  ? 'مسار السائق وكشف التوصيل الصباحي'
                  : '7 AM Driver Delivery Run Sheet'}
              </span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {lang === 'ar'
                ? 'جدول التوصيل محطة بمحطة مع روابط خرائط Google ومبالغ التحصيل النقدي (COD) وتأكيد التسليم بضغطة واحدة.'
                : 'Stop-by-stop morning drop-off checklist with 1-tap GPS directions, COD cash totals, and instant delivery confirmation.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={batchDate}
              onChange={(e) => setBatchDate(e.target.value)}
              className="px-3 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm font-bold text-[#0F2942] bg-[#F8FAFC]"
              data-testid="driver-batch-select"
            >
              <option value="all">
                {lang === 'ar' ? 'كل محطات التوصيل النشطة' : 'All Active Stops'}
              </option>
              {availableDates.map((d) => (
                <option key={d} value={d}>
                  {lang === 'ar' ? `رحلة ${d}` : `Run ${d}`}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => window.print()}
              disabled={summary.totalStops === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] disabled:opacity-40 text-white text-xs sm:text-sm font-bold cursor-pointer min-h-[42px]"
              data-testid="driver-print-btn"
            >
              <Printer className="w-4 h-4 text-[#34D399]" />
              <span>{lang === 'ar' ? 'طباعة كشف السائق' : 'Print Driver Sheet'}</span>
            </button>

            {onManageDriverAccess && (
              <button
                type="button"
                onClick={() => setShareOpen((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-bold cursor-pointer min-h-[42px] ${
                  driverAccessStatus?.enabled
                    ? 'bg-emerald-50 border-emerald-300 text-[#047857]'
                    : 'bg-slate-50 border-slate-300 text-[#0F2942]'
                }`}
                data-testid="driver-share-toggle-btn"
              >
                <Link2 className="w-4 h-4" />
                <span>
                  {lang === 'ar' ? 'رابط المندوب (PIN)' : 'Driver Link (PIN)'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Private PIN-Protected Driver Link Card */}
        {onManageDriverAccess && shareOpen && (
          <div
            className="border-t border-slate-200 pt-3 mt-2 space-y-3"
            data-testid="driver-share-card"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold ${
                    driverAccessStatus?.enabled
                      ? 'bg-emerald-100 text-[#047857]'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {driverAccessStatus?.enabled
                    ? lang === 'ar'
                      ? 'مفعّل'
                      : 'Enabled'
                    : lang === 'ar'
                      ? 'معطّل'
                      : 'Disabled'}
                </span>
                <p className="text-xs text-slate-600 font-semibold">
                  {lang === 'ar'
                    ? 'يفتح السائق خط التوصيل فقط دون لوحة الإدارة أو الأسعار والتكاليف.'
                    : 'Gives drivers delivery stops only — no admin settings, catalog, or cost prices.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <label className="space-y-1">
                <span className="text-[11px] font-bold text-[#0F2942] flex items-center gap-1">
                  <Lock className="w-3 h-3 text-[#059669]" />
                  {driverAccessStatus?.hasPin
                    ? lang === 'ar'
                      ? 'رمز PIN الجديد للتحديث (4-6 أرقام)'
                      : 'New PIN to rotate (4-6 digits)'
                    : lang === 'ar'
                      ? 'تعيين رمز PIN (4-6 أرقام)'
                      : 'Set Driver PIN (4-6 digits)'}
                </span>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={driverPinInput}
                  onChange={(e) =>
                    setDriverPinInput(
                      normalizeArabicDigits(e.target.value).replace(/\D/g, '').slice(0, 6)
                    )
                  }
                  placeholder="4829"
                  dir="ltr"
                  data-testid="driver-admin-pin-input"
                  className="w-36 px-3 py-2 rounded-xl border border-slate-300 text-sm font-extrabold text-[#0F2942] tabular-nums bg-[#F8FAFC]"
                />
              </label>

              <button
                type="button"
                disabled={driverAccessBusy}
                onClick={() =>
                  void handleDriverAccessAction(
                    driverAccessStatus?.enabled ? 'rotate' : 'setup'
                  )
                }
                data-testid="driver-generate-link-btn"
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer min-h-[40px]"
              >
                {driverAccessBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                <span>
                  {driverAccessStatus?.enabled
                    ? lang === 'ar'
                      ? 'تحديث الرابط / PIN'
                      : 'Rotate Link / PIN'
                    : lang === 'ar'
                      ? 'تفعيل وإنشاء رابط'
                      : 'Enable & Generate Link'}
                </span>
              </button>

              {driverAccessStatus?.enabled && (
                <button
                  type="button"
                  disabled={driverAccessBusy}
                  onClick={() => void handleDriverAccessAction('disable')}
                  data-testid="driver-disable-link-btn"
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold cursor-pointer min-h-[40px]"
                >
                  <ShieldOff className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'تعطيل الرابط' : 'Disable'}</span>
                </button>
              )}
            </div>

            {driverAccessError && (
              <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                {driverAccessError}
              </p>
            )}

            {driverShareFullUrl && (
              <div className="flex flex-wrap items-center gap-2 bg-[#F8FAFC] border border-slate-200 rounded-xl p-2.5">
                <code
                  dir="ltr"
                  className="flex-1 min-w-[200px] text-[11px] text-[#0F2942] font-bold truncate"
                  data-testid="driver-share-url"
                >
                  {driverShareFullUrl}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyDriverLink()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F2942] text-white text-xs font-bold cursor-pointer"
                >
                  {copiedDriverLink ? <Check className="w-3.5 h-3.5 text-[#34D399]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>
                    {copiedDriverLink
                      ? lang === 'ar'
                        ? 'تم النسخ'
                        : 'Copied'
                      : lang === 'ar'
                        ? 'نسخ الرابط'
                        : 'Copy Link'}
                  </span>
                </button>
                <a
                  href={driverWhatsAppShareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#059669] text-white text-xs font-bold"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'إرسال واتساب' : 'WhatsApp'}</span>
                </a>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Printable Run Summary + Stop List */}
      <div className="tawrida-printable space-y-4">
        {/* Print Header */}
        <div className="hidden print:flex items-center justify-between border-b border-black pb-3">
          <TawridaLogo variant="monochrome" size="sm" />
          <div className="text-end text-xs">
            <p className="font-bold">
              {lang === 'ar' ? 'كشف توصيل السائق والتحصيل الصباحي' : 'Driver Delivery & COD Sheet'}
            </p>
            <p className="tabular-nums">
              {lang === 'ar'
                ? `الانطلاق: ${deliveryTimeFmt.ar} · الدفعة: ${batchDate === 'all' ? 'كل النشطة' : batchDate}`
                : `Dispatch: ${deliveryTimeFmt.en} · Run: ${batchDate === 'all' ? 'All Active' : batchDate}`}
            </p>
          </div>
        </div>

        {/* Driver KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <span className="text-xs font-bold text-slate-500 block">
              {lang === 'ar' ? 'المحطات المنجزة' : 'Stops Completed'}
            </span>
            <p className="text-2xl font-extrabold text-[#0F2942] tabular-nums mt-1" data-testid="driver-stops-kpi">
              {summary.deliveredStops} / {summary.totalStops}
            </p>
            <span className="text-[11px] font-semibold text-slate-500">
              {lang === 'ar'
                ? `متبقي ${summary.pendingStops} محطة`
                : `${summary.pendingStops} pending`}
            </span>
          </div>

          <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4">
            <span className="text-xs font-bold text-amber-900 flex items-center gap-1">
              <Banknote className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'كاش مطلوب تحصيله (COD)' : 'COD Cash to Collect'}</span>
            </span>
            <p className="text-2xl font-extrabold text-[#0F2942] tabular-nums mt-1" data-testid="driver-cod-kpi">
              {formatSAR(summary.totalCodToCollect, lang)}
            </p>
            <span className="text-[11px] font-semibold text-amber-800">
              {lang === 'ar' ? 'تحصيل نقدي عند التسليم' : 'Remaining cash on route'}
            </span>
          </div>

          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4">
            <span className="text-xs font-bold text-[#047857] block">
              {lang === 'ar' ? 'كاش تم تحصيله' : 'COD Cash Collected'}
            </span>
            <p className="text-2xl font-extrabold text-[#047857] tabular-nums mt-1">
              {formatSAR(summary.totalCodCollected, lang)}
            </p>
            <span className="text-[11px] font-semibold text-[#047857]/80">
              {lang === 'ar' ? 'تسلّمها المندوب' : 'Collected by driver'}
            </span>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <span className="text-xs font-bold text-slate-500 block">
              {lang === 'ar' ? 'آجل شهري / تحويل بنكي' : 'Monthly Tab / Bank'}
            </span>
            <p className="text-2xl font-extrabold text-[#0F2942] tabular-nums mt-1">
              {formatSAR(summary.totalOnTabValue + summary.totalBankTransferValue, lang)}
            </p>
            <span className="text-[11px] font-semibold text-slate-500">
              {lang === 'ar' ? 'بدون تحصيل كاش' : 'No cash collection needed'}
            </span>
          </div>
        </div>

        {/* End-of-Shift COD Cash Reconciliation Summary */}
        {(() => {
          const expectedCod = Math.round((summary.totalCodCollected + summary.totalCodToCollect) * 100) / 100;
          const codCollectedPct = expectedCod > 0 ? Math.round((summary.totalCodCollected / expectedCod) * 100) : 0;
          const unpaidCodStops = summary.stops.filter(
            (o) => o.paymentMethod === 'cod' && o.paymentStatus !== 'paid'
          ).length;
          if (expectedCod <= 0) return null;
          return (
            <div
              className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5"
              data-testid="driver-cod-reconciliation"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                <div className="flex items-center gap-2 font-extrabold text-[#0F2942]">
                  <Banknote className="w-4 h-4 text-[#059669]" />
                  <span>
                    {lang === 'ar'
                      ? 'تسوية الكاش لنهاية الوردية (COD)'
                      : 'End-of-Shift COD Cash Reconciliation'}
                  </span>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold tabular-nums ${
                    summary.totalCodToCollect <= 0
                      ? 'bg-emerald-50 text-[#059669]'
                      : 'bg-amber-50 text-[#B45309]'
                  }`}
                >
                  {summary.totalCodToCollect <= 0
                    ? lang === 'ar'
                      ? 'تم تحصيل كامل الكاش ✓'
                      : 'All COD Collected ✓'
                    : lang === 'ar'
                      ? `متبقي ${unpaidCodStops} تحصيل (${formatSAR(summary.totalCodToCollect, 'ar')})`
                      : `${unpaidCodStops} stop${unpaidCodStops === 1 ? '' : 's'} left (${formatSAR(summary.totalCodToCollect, 'en')})`}
                </span>
              </div>

              <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    codCollectedPct === 100 ? 'bg-[#059669]' : 'bg-amber-500'
                  }`}
                  style={{ width: `${codCollectedPct}%` }}
                />
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                <div>
                  <span className="text-slate-500 block font-semibold">
                    {lang === 'ar' ? 'المتوقع تسليمه' : 'Expected Total'}
                  </span>
                  <strong className="text-[#0F2942] font-extrabold">
                    {formatSAR(expectedCod, lang)}
                  </strong>
                </div>
                <div className="text-center">
                  <span className="text-slate-500 block font-semibold">
                    {lang === 'ar' ? 'المحصّل فعلياً' : 'Collected'}
                  </span>
                  <strong className="text-[#059669] font-extrabold">
                    {formatSAR(summary.totalCodCollected, lang)} ({codCollectedPct}%)
                  </strong>
                </div>
                <div className="text-end">
                  <span className="text-slate-500 block font-semibold">
                    {lang === 'ar' ? 'الفرق / المتبقي' : 'Remaining'}
                  </span>
                  <strong
                    className={`font-extrabold ${
                      summary.totalCodToCollect > 0 ? 'text-[#B45309]' : 'text-[#059669]'
                    }`}
                  >
                    {formatSAR(summary.totalCodToCollect, lang)}
                  </strong>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Stop Cards */}
        {summary.stops.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
            <Truck className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-[#0F2942]">
              {lang === 'ar'
                ? 'لا توجد محطات توصيل مجدولة لهذه الرحلة بعد.'
                : 'No delivery stops scheduled for this run yet.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {summary.stops.map((order, idx) => {
              const isDelivered = order.status === 'delivered';
              const isOut = order.status === 'out_for_delivery';
              const mapsUrl = buildGoogleMapsDirectionsUrl(order, config);
              const waUrl = buildDriverOnTheWayWhatsAppUrl(order, config, lang);
              const arrivingUrl =
                !isDelivered && order.status !== 'cancelled'
                  ? buildDriverArrivingWhatsAppUrl(order, config, lang, 10)
                  : null;
              const needsCodCash = order.paymentMethod === 'cod' && order.paymentStatus !== 'paid';

              return (
                <article
                  key={order.id}
                  className={`bg-white border rounded-2xl p-4 sm:p-5 space-y-3.5 transition-colors ${
                    isDelivered
                      ? 'border-emerald-200 bg-emerald-50/30 opacity-85'
                      : isOut
                        ? 'border-[#059669] ring-1 ring-[#059669]/20'
                        : 'border-slate-200'
                  }`}
                  data-testid={`driver-stop-${order.orderNumber}`}
                >
                  {/* Top Row: Stop # + Restaurant + Payment Callout */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm font-extrabold tabular-nums shrink-0 ${
                          isDelivered
                            ? 'bg-[#059669] text-white'
                            : 'bg-[#0F2942] text-white'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-extrabold text-[#0F172A]">
                            {order.restaurantName}
                          </h3>
                          <span className="font-latin text-xs font-bold text-slate-500">
                            #{order.orderNumber}
                          </span>
                          {isDelivered && (
                            <span className="text-xs font-extrabold text-[#059669]">
                              ✓ {lang === 'ar' ? 'تم التسليم' : 'Delivered'}
                            </span>
                          )}
                          {isOut && (
                            <span className="text-xs font-extrabold text-[#B45309]">
                              • {lang === 'ar' ? 'في الطريق الآن' : 'Out for Delivery'}
                            </span>
                          )}
                        </div>
                        <p className="text-xs sm:text-sm text-slate-700 font-semibold flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                          <span>{order.deliveryAddress}</span>
                        </p>
                        {order.deliveryNote && (
                          <p className="text-xs font-bold text-amber-800">
                            {lang === 'ar' ? 'ملاحظة المطبخ:' : 'Kitchen Note:'} {order.deliveryNote}
                          </p>
                        )}
                        {order.adjustmentNote && (
                          <p className="text-xs font-bold text-[#0F2942]">
                            {lang === 'ar' ? 'تعديل الفجر:' : '5 AM Adjustment:'}{' '}
                            {order.adjustmentNote}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* COD / Payment Box */}
                    <div
                      className={`px-3.5 py-2 rounded-xl border text-end shrink-0 ${
                        needsCodCash
                          ? 'bg-amber-50 border-amber-300 text-amber-950'
                          : order.paymentStatus === 'paid'
                            ? 'bg-emerald-50 border-emerald-200 text-[#047857]'
                            : 'bg-slate-50 border-slate-200 text-[#0F2942]'
                      }`}
                    >
                      <span className="block text-[11px] font-bold">
                        {needsCodCash
                          ? lang === 'ar'
                            ? 'تحصيل كاش عند الاستلام'
                            : 'Collect COD Cash'
                          : order.paymentMethod === 'monthly_tab'
                            ? lang === 'ar'
                              ? 'آجل شهري (لا يُحصّل كاش)'
                              : 'Monthly Tab (No Cash)'
                            : order.paymentStatus === 'paid'
                              ? lang === 'ar'
                                ? 'مدفوع ✓'
                                : 'Paid ✓'
                              : lang === 'ar'
                                ? 'تحويل بنكي'
                                : 'Bank Transfer'}
                      </span>
                      <span className="text-lg font-extrabold tabular-nums">
                        {formatSAR(order.grandTotal, lang)}
                      </span>
                    </div>
                  </div>

                  {/* Drop-off Items Checklist */}
                  <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                    {order.items.map((item, i) => (
                      <div key={`${item.productId}-${i}`} className="flex items-center gap-2">
                        <span className="w-4 h-4 rounded border border-slate-400 inline-block shrink-0 print:border-black" />
                        <span className="font-extrabold text-[#059669] tabular-nums shrink-0">
                          {item.quantity} {lang === 'ar' ? item.unitLabelAr : item.unitLabelEn}
                        </span>
                        <span className="font-semibold text-[#0F172A] truncate">
                          {lang === 'ar' ? item.nameAr : item.nameEn}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Optional Delivery Proof Photo Preview */}
                  {order.deliveryProofUrl && (
                    <div
                      className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 no-print"
                      data-testid={`driver-proof-preview-${order.orderNumber}`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => setPreviewProofUrl(order.deliveryProofUrl || null)}
                          className="w-12 h-12 rounded-lg overflow-hidden border border-emerald-300 shrink-0 cursor-pointer"
                        >
                          <img
                            src={order.deliveryProofUrl}
                            alt={lang === 'ar' ? 'إثبات التسليم' : 'Delivery proof'}
                            className="w-full h-full object-cover"
                          />
                        </button>
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-[#047857]">
                            {lang === 'ar' ? 'تم إرفاق صورة إثبات التسليم' : 'Delivery proof photo attached'}
                          </p>
                          <button
                            type="button"
                            onClick={() => setPreviewProofUrl(order.deliveryProofUrl || null)}
                            className="text-[11px] font-bold text-[#0F2942] underline cursor-pointer"
                          >
                            {lang === 'ar' ? 'عرض الصورة بالحجم الكامل' : 'View full photo'}
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busyId === order.id}
                        onClick={() => handleQuickAction(order, { deliveryProofUrl: null })}
                        className="p-2 rounded-lg text-rose-600 hover:bg-rose-100 cursor-pointer shrink-0"
                        aria-label={lang === 'ar' ? 'حذف الصورة' : 'Remove photo'}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {/* Driver Field Action Bar (Non-printable) */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 no-print">
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] text-white text-xs font-bold min-h-[40px]"
                        data-testid={`driver-gps-link-${order.orderNumber}`}
                      >
                        <Navigation className="w-3.5 h-3.5 text-[#34D399]" />
                        <span>{lang === 'ar' ? 'خرائط Google' : 'Google Maps'}</span>
                      </a>

                      <a
                        href={`tel:${order.contactPhone}`}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-[#0F2942] text-xs font-bold min-h-[40px] tabular-nums"
                      >
                        <Phone className="w-3.5 h-3.5 text-[#059669]" />
                        <bdi dir="ltr">{order.contactPhone}</bdi>
                      </a>

                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[#047857] text-xs font-bold min-h-[40px]"
                        data-testid={`driver-wa-link-${order.orderNumber}`}
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'واتساب: بالطريق' : 'WhatsApp ETA'}</span>
                      </a>

                      {arrivingUrl && (
                        <a
                          href={arrivingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-[#92400E] text-xs font-bold min-h-[40px]"
                          data-testid={`driver-arriving-btn-${order.orderNumber}`}
                        >
                          <Clock className="w-3.5 h-3.5 text-[#D97706]" />
                          <span>{lang === 'ar' ? 'وصول خلال 10 د' : 'Arriving 10m'}</span>
                        </a>
                      )}

                      <button
                        type="button"
                        onClick={() => onAdjustOrder(order)}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer min-h-[40px]"
                      >
                        <Scale className="w-3.5 h-3.5 text-[#F59E0B]" />
                        <span>{lang === 'ar' ? 'تعديل كمية' : 'Adjust Qty'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={uploadingProofId === order.id || busyId === order.id}
                        onClick={() => handleOpenProofPicker(order)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-emerald-50 border border-slate-300 hover:border-[#059669] text-[#0F2942] text-xs font-bold cursor-pointer min-h-[40px]"
                        data-testid={`driver-proof-btn-${order.orderNumber}`}
                      >
                        {uploadingProofId === order.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#059669]" />
                        ) : (
                          <Camera className="w-3.5 h-3.5 text-[#059669]" />
                        )}
                        <span>
                          {order.deliveryProofUrl
                            ? lang === 'ar'
                              ? 'تغيير الصورة'
                              : 'Replace Photo'
                            : lang === 'ar'
                              ? 'صورة التسليم'
                              : 'Proof Photo'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenInvoice(order)}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer min-h-[40px]"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'الفاتورة' : 'Invoice'}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {!isOut && !isDelivered && (
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() =>
                            handleQuickAction(order, { status: 'out_for_delivery' })
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-[#0F2942] text-xs font-extrabold cursor-pointer min-h-[40px]"
                          data-testid={`driver-start-btn-${order.orderNumber}`}
                        >
                          <Truck className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'خرج للتوصيل' : 'Out for Delivery'}</span>
                        </button>
                      )}

                      {!isDelivered && (
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() =>
                            handleQuickAction(order, {
                              status: 'delivered',
                              ...(order.paymentMethod === 'cod'
                                ? { paymentStatus: 'paid' }
                                : order.paymentMethod === 'monthly_tab'
                                  ? { paymentStatus: 'on_tab' }
                                  : {}),
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold cursor-pointer min-h-[40px]"
                          data-testid={`driver-deliver-btn-${order.orderNumber}`}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            {needsCodCash
                              ? lang === 'ar'
                                ? 'تم التسليم وتحصيل الكاش'
                                : 'Delivered & Cash Collected'
                              : lang === 'ar'
                                ? 'تأكيد التسليم'
                                : 'Mark Delivered'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Fullscreen Delivery Proof Lightbox */}
      {previewProofUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/80 flex items-center justify-center p-4 no-print"
          onClick={() => setPreviewProofUrl(null)}
        >
          <div className="relative max-w-2xl w-full" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewProofUrl(null)}
              className="absolute top-2 end-2 p-2 rounded-full bg-slate-900/70 text-white cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={previewProofUrl}
              alt={lang === 'ar' ? 'صورة إثبات التسليم' : 'Delivery proof'}
              className="w-full max-h-[85vh] object-contain rounded-2xl bg-black"
            />
          </div>
        </div>
      )}
    </div>
  );
};
