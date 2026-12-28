import React, { useMemo, useState } from 'react';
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
} from 'lucide-react';
import type {
  B2BOrder,
  Lang,
  OrderStatus,
  PaymentStatus,
  StoreConfig,
} from '../../../types/tawrida';
import {
  buildDriverDeliverySummary,
  buildDriverOnTheWayWhatsAppUrl,
  buildGoogleMapsDirectionsUrl,
  formatSAR,
  formatTime12h,
} from '../../../utils/tawridaLogic';
import { TawridaLogo } from '../TawridaLogo';

interface DriverDeliveryTabProps {
  orders: B2BOrder[];
  config: StoreConfig;
  lang: Lang;
  onUpdateOrder: (
    orderId: string,
    patch: { status?: OrderStatus; paymentStatus?: PaymentStatus }
  ) => Promise<void>;
  onOpenInvoice: (order: B2BOrder) => void;
  onAdjustOrder: (order: B2BOrder) => void;
}

export const DriverDeliveryTab: React.FC<DriverDeliveryTabProps> = ({
  orders,
  config,
  lang,
  onUpdateOrder,
  onOpenInvoice,
  onAdjustOrder,
}) => {
  const [batchDate, setBatchDate] = useState<string>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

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
    patch: { status?: OrderStatus; paymentStatus?: PaymentStatus }
  ) => {
    setBusyId(order.id);
    try {
      await onUpdateOrder(order.id, patch);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4" data-testid="driver-delivery-tab">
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
          </div>
        </div>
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
    </div>
  );
};
