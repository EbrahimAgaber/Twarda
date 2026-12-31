import React, { useMemo, useState } from 'react';
import {
  FileText,
  MapPin,
  Phone,
  Search,
  CheckCircle2,
  Clock,
  Scale,
  BellRing,
  MessageCircle,
  ChevronDown,
  ChevronUp,
  Check,
  Camera,
  AlertTriangle,
  X,
} from 'lucide-react';
import type {
  B2BOrder,
  CreditAccount,
  Lang,
  OrderStatus,
  PaymentStatus,
  StoreConfig,
} from '../../../types/tawrida';
import { DEFAULT_STORE_CONFIG } from '../../../data/tawridaDefaults';
import {
  evaluateCutoffStatus,
  formatSAR,
  getAdminOrderAttentionCounts,
  resolvePublicBaseUrl,
} from '../../../utils/tawridaLogic';
import {
  buildOrderReminderWhatsAppUrl,
  findInactiveRegularRestaurants,
} from '../../../utils/reminderLogic';

const STORAGE_REMINDED_KEY = 'tawrida_reminded_batch_v1';

function readRemindedMap(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(STORAGE_REMINDED_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string[]>) : {};
  } catch {
    return {};
  }
}

interface AdminOrdersTabProps {
  orders: B2BOrder[];
  lang: Lang;
  creditAccounts?: CreditAccount[];
  config?: StoreConfig;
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
}

const STATUS_OPTIONS: Array<{ value: OrderStatus | 'all'; ar: string; en: string }> = [
  { value: 'all', ar: 'الكل', en: 'All' },
  { value: 'new', ar: 'جديد', en: 'New' },
  { value: 'preparing', ar: 'قيد التجهيز', en: 'Preparing' },
  { value: 'out_for_delivery', ar: 'خرج للتوصيل', en: 'Out for Delivery' },
  { value: 'delivered', ar: 'تم التسليم', en: 'Delivered' },
  { value: 'cancelled', ar: 'ملغي', en: 'Cancelled' },
];

type OrdersFilterValue = OrderStatus | 'all' | 'open_claims' | 'pending_receipts';

export const AdminOrdersTab: React.FC<AdminOrdersTabProps> = ({
  orders,
  lang,
  creditAccounts = [],
  config = DEFAULT_STORE_CONFIG,
  onUpdateOrder,
  onOpenInvoice,
  onAdjustOrder,
}) => {
  const [statusFilter, setStatusFilter] = useState<OrdersFilterValue>('all');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingCancelId, setPendingCancelId] = useState<string | null>(null);
  const [previewProofUrl, setPreviewProofUrl] = useState<string | null>(null);
  const [resolveNotes, setResolveNotes] = useState<Record<string, string>>({});
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [remindedByBatch, setRemindedByBatch] = useState<Record<string, string[]>>(() =>
    readRemindedMap()
  );

  const targetBatchDate = useMemo(() => {
    try {
      return evaluateCutoffStatus(config).targetDeliveryDate;
    } catch {
      return orders[0]?.cutoffBatchDate || new Date().toISOString().slice(0, 10);
    }
  }, [config, orders]);

  const inactiveRegulars = useMemo(
    () =>
      findInactiveRegularRestaurants({
        orders,
        creditAccounts,
        targetBatchDate,
      }),
    [orders, creditAccounts, targetBatchDate]
  );

  const remindedSet = useMemo(
    () => new Set(remindedByBatch[targetBatchDate] || []),
    [remindedByBatch, targetBatchDate]
  );

  const toggleReminded = (phoneKey: string, forceMark = false) => {
    setRemindedByBatch((prev) => {
      const current = new Set(prev[targetBatchDate] || []);
      if (forceMark) {
        current.add(phoneKey);
      } else if (current.has(phoneKey)) {
        current.delete(phoneKey);
      } else {
        current.add(phoneKey);
      }
      const next: Record<string, string[]> = {
        [targetBatchDate]: Array.from(current),
      };
      // Preserve last 3 batch dates only
      for (const [k, v] of Object.entries(prev)) {
        if (k !== targetBatchDate && Object.keys(next).length < 4) {
          next[k] = v;
        }
      }
      try {
        localStorage.setItem(STORAGE_REMINDED_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const storeUrl = `${resolvePublicBaseUrl(config)}/`;
  const unremindedCount = useMemo(
    () => inactiveRegulars.filter((r) => !remindedSet.has(r.normalizedPhone)).length,
    [inactiveRegulars, remindedSet]
  );

  const attention = useMemo(() => getAdminOrderAttentionCounts(orders), [orders]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter === 'open_claims') {
        if (o.deliveryClaim?.status !== 'open') return false;
      } else if (statusFilter === 'pending_receipts') {
        if (
          o.status === 'cancelled' ||
          o.paymentMethod !== 'bank_transfer' ||
          o.paymentStatus !== 'unpaid' ||
          !o.bankReceiptUrl
        ) {
          return false;
        }
      } else if (statusFilter !== 'all' && o.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.restaurantName.toLowerCase().includes(q) ||
        o.contactPhone.toLowerCase().includes(q)
      );
    });
  }, [orders, statusFilter, query]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: orders.length };
    for (const o of orders) {
      map[o.status] = (map[o.status] || 0) + 1;
    }
    return map;
  }, [orders]);

  const handlePatch = async (
    orderId: string,
    patch: {
      status?: OrderStatus;
      paymentStatus?: PaymentStatus;
      deliveryProofUrl?: string | null;
      resolveClaim?: { resolutionNote?: string };
    }
  ) => {
    setBusyId(orderId);
    try {
      await onUpdateOrder(orderId, patch);
    } finally {
      setBusyId(null);
    }
  };

  const paymentMethodLabel = (m: B2BOrder['paymentMethod']) => {
    if (m === 'cod') return lang === 'ar' ? 'عند الاستلام' : 'COD';
    if (m === 'bank_transfer') return lang === 'ar' ? 'تحويل بنكي' : 'Bank Transfer';
    return lang === 'ar' ? 'آجل شهري' : 'Monthly Tab';
  };

  return (
    <div className="space-y-4" data-testid="admin-orders-tab">
      {/* Inactive Regulars WhatsApp Reminder Panel */}
      {inactiveRegulars.length > 0 && (
        <section
          className="bg-white border border-amber-200 rounded-2xl overflow-hidden"
          data-testid="inactive-regulars-panel"
        >
          <button
            type="button"
            onClick={() => setRemindersOpen((prev) => !prev)}
            className="w-full px-4 py-3.5 bg-amber-50 hover:bg-amber-100/70 flex items-center justify-between gap-3 text-start cursor-pointer min-h-[56px]"
            data-testid="inactive-regulars-toggle-btn"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-xl bg-[#F59E0B] text-white flex items-center justify-center shrink-0">
                <BellRing className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm sm:text-base font-extrabold text-[#0F2942]">
                    {lang === 'ar'
                      ? 'تذكير العملاء المعتادين قبل إغلاق الطلبات'
                      : 'Remind Inactive Regulars Before Cutoff'}
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-amber-200 text-amber-950 text-xs font-extrabold tabular-nums">
                    {inactiveRegulars.length}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-0.5 truncate tabular-nums">
                  {lang === 'ar'
                    ? `لم يطلبوا لدفعة ${targetBatchDate} · متبقي للتذكير: ${unremindedCount}`
                    : `No order yet for ${targetBatchDate} · ${unremindedCount} left to remind`}
                </p>
              </div>
            </div>
            {remindersOpen ? (
              <ChevronUp className="w-5 h-5 text-[#0F2942] shrink-0" />
            ) : (
              <ChevronDown className="w-5 h-5 text-[#0F2942] shrink-0" />
            )}
          </button>

          {remindersOpen && (
            <div className="divide-y divide-slate-100" data-testid="inactive-regulars-list">
              {inactiveRegulars.map((rest) => {
                const reminded = remindedSet.has(rest.normalizedPhone);
                const waUrl = buildOrderReminderWhatsAppUrl({
                  phone: rest.contactPhone,
                  restaurantName: rest.restaurantName,
                  config,
                  storeUrl,
                  lang,
                });

                return (
                  <div
                    key={rest.normalizedPhone}
                    className={`px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 ${
                      reminded ? 'bg-emerald-50/40' : 'bg-white'
                    }`}
                    data-testid={`inactive-regular-row-${rest.normalizedPhone}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-extrabold text-[#0F2942] truncate">
                          {rest.restaurantName}
                        </span>
                        {rest.isVip && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[10px] font-extrabold shrink-0">
                            VIP
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 tabular-nums flex flex-wrap items-center gap-x-2">
                        <span dir="ltr">{rest.contactPhone}</span>
                        <span>·</span>
                        <span>
                          {rest.orderCount > 0
                            ? lang === 'ar'
                              ? `${rest.orderCount} طلبات`
                              : `${rest.orderCount} orders`
                            : lang === 'ar'
                              ? 'عميل مسجل'
                              : 'Registered VIP'}
                        </span>
                        {rest.daysSinceLastOrder !== null && (
                          <>
                            <span>·</span>
                            <span>
                              {lang === 'ar'
                                ? rest.daysSinceLastOrder === 0
                                  ? 'آخر طلب اليوم'
                                  : `منذ ${rest.daysSinceLastOrder} يوم`
                                : rest.daysSinceLastOrder === 0
                                  ? 'Last ordered today'
                                  : `${rest.daysSinceLastOrder}d ago`}
                            </span>
                          </>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleReminded(rest.normalizedPhone)}
                        className={`inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-extrabold border cursor-pointer min-h-[40px] ${
                          reminded
                            ? 'bg-[#059669] text-white border-[#059669]'
                            : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
                        }`}
                        data-testid={`reminder-tick-${rest.normalizedPhone}`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>
                          {reminded
                            ? lang === 'ar'
                              ? 'تم التذكير'
                              : 'Reminded'
                            : lang === 'ar'
                              ? 'تحديد'
                              : 'Mark Done'}
                        </span>
                      </button>

                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => toggleReminded(rest.normalizedPhone, true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-extrabold min-h-[40px]"
                        data-testid={`reminder-whatsapp-${rest.normalizedPhone}`}
                      >
                        <MessageCircle className="w-4 h-4 shrink-0" />
                        <span>{lang === 'ar' ? 'تذكير واتساب' : 'WhatsApp'}</span>
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              lang === 'ar'
                ? 'بحث برقم الطلب أو اسم المطعم أو الجوال...'
                : 'Search by order #, restaurant name, or phone...'
            }
            className="w-full ps-10 pe-4 py-2.5 rounded-xl border border-slate-300 bg-[#F8FAFC] focus:bg-white text-sm"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-0.5">
          <button
            type="button"
            onClick={() =>
              setStatusFilter((prev) => (prev === 'open_claims' ? 'all' : 'open_claims'))
            }
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer border ${
              statusFilter === 'open_claims'
                ? 'bg-rose-600 text-white border-rose-600'
                : attention.openClaims > 0
                  ? 'bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100'
                  : 'bg-[#F8FAFC] text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
            data-testid="orders-chip-open-claims"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'بلاغات مفتوحة' : 'Open Claims'}</span>
            <span
              className={`tabular-nums ${
                statusFilter === 'open_claims'
                  ? 'text-rose-100'
                  : attention.openClaims > 0
                    ? 'text-rose-700'
                    : 'text-slate-400'
              }`}
            >
              ({attention.openClaims})
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              setStatusFilter((prev) =>
                prev === 'pending_receipts' ? 'all' : 'pending_receipts'
              )
            }
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer border ${
              statusFilter === 'pending_receipts'
                ? 'bg-sky-600 text-white border-sky-600'
                : attention.pendingReceipts > 0
                  ? 'bg-sky-50 text-sky-900 border-sky-300 hover:bg-sky-100'
                  : 'bg-[#F8FAFC] text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
            data-testid="orders-chip-pending-receipts"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'إيصالات بانتظار التحقق' : 'Receipts to Verify'}</span>
            <span
              className={`tabular-nums ${
                statusFilter === 'pending_receipts'
                  ? 'text-sky-100'
                  : attention.pendingReceipts > 0
                    ? 'text-sky-700'
                    : 'text-slate-400'
              }`}
            >
              ({attention.pendingReceipts})
            </span>
          </button>

          <span className="h-5 w-px bg-slate-200 shrink-0 mx-0.5" aria-hidden="true" />

          {STATUS_OPTIONS.map((opt) => {
            const active = statusFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setStatusFilter(opt.value)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer border ${
                  active
                    ? 'bg-[#0F2942] text-white border-[#0F2942]'
                    : 'bg-[#F8FAFC] text-[#0F172A] border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span>{lang === 'ar' ? opt.ar : opt.en}</span>
                <span className={`ms-1.5 tabular-nums ${active ? 'text-[#34D399]' : 'text-slate-500'}`}>
                  ({counts[opt.value] || 0})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Orders List */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm font-semibold text-slate-500">
          {lang === 'ar' ? 'لا توجد طلبات ضمن هذه التصفية.' : 'No orders match this filter.'}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((order) => (
            <article
              key={order.id}
              className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5"
              data-testid={`admin-order-${order.orderNumber}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-latin font-extrabold text-sm text-[#0F2942] tabular-nums">
                      #{order.orderNumber}
                    </span>
                    <span className="text-slate-300">·</span>
                    <h3 className="text-base font-extrabold text-[#0F172A]">
                      {order.restaurantName}
                    </h3>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                    <a
                      href={`tel:${order.contactPhone}`}
                      className="inline-flex items-center gap-1 hover:text-[#059669] underline-offset-2 hover:underline tabular-nums"
                    >
                      <Phone className="w-3.5 h-3.5 text-slate-400" />
                      {order.contactPhone}
                    </a>
                    {order.gpsUrl ? (
                      <a
                        href={order.gpsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#059669] font-semibold hover:underline"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        {order.deliveryAddress}
                      </a>
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        {order.deliveryAddress}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      {lang === 'ar' ? `دفعة ${order.cutoffBatchDate}` : `Batch ${order.cutoffBatchDate}`}
                    </span>
                  </div>
                  {order.deliveryNote && (
                    <p className="text-xs font-semibold text-amber-800">
                      {lang === 'ar' ? 'ملاحظة:' : 'Note:'} {order.deliveryNote}
                    </p>
                  )}
                  {order.adjustedAt && (
                    <p className="text-xs font-bold text-[#0F2942]">
                      {lang === 'ar' ? 'تم تعديل كميات الفجر:' : '5 AM Adjusted:'}{' '}
                      {order.adjustmentNote ||
                        (lang === 'ar' ? 'تم إعادة احتساب الفاتورة' : 'Invoice recalculated')}
                    </p>
                  )}
                </div>

                <div className="text-end space-y-1">
                  <p className="text-lg font-extrabold text-[#0F2942] tabular-nums">
                    {formatSAR(order.grandTotal, lang)}
                  </p>
                  <p className="text-xs font-semibold text-slate-500">
                    {paymentMethodLabel(order.paymentMethod)}
                  </p>
                </div>
              </div>

              {/* Ordered Items Compact Table */}
              <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-3 space-y-1.5">
                {order.items.map((item, idx) => (
                  <div
                    key={`${item.productId}-${idx}`}
                    className="flex items-center justify-between gap-2 text-xs sm:text-sm"
                  >
                    <span className="text-[#0F172A] font-semibold">
                      <strong className="text-[#059669] tabular-nums">
                        {item.quantity} {lang === 'ar' ? item.unitLabelAr : item.unitLabelEn}
                      </strong>{' '}
                      × {lang === 'ar' ? item.nameAr : item.nameEn}
                    </span>
                    <span className="text-slate-600 font-bold tabular-nums shrink-0">
                      {formatSAR(item.lineTotal, lang)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Delivery Proof Photo Thumbnail (when driver attached one) */}
              {order.deliveryProofUrl && (
                <div className="flex items-center gap-3 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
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
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-extrabold text-[#047857] flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5 shrink-0" />
                      <span>{lang === 'ar' ? 'صورة إثبات التسليم متاحة' : 'Delivery proof photo attached'}</span>
                    </p>
                    <button
                      type="button"
                      onClick={() => setPreviewProofUrl(order.deliveryProofUrl || null)}
                      className="text-[11px] font-bold text-[#0F2942] underline cursor-pointer mt-0.5"
                    >
                      {lang === 'ar' ? 'تكبير الصورة' : 'View full photo'}
                    </button>
                  </div>
                </div>
              )}

              {/* Bank Transfer Receipt Photo Thumbnail (when buyer uploaded one) */}
              {order.bankReceiptUrl && (
                <div
                  className="flex items-center gap-3 p-2.5 rounded-xl bg-sky-50 border border-sky-200"
                  data-testid={`admin-receipt-${order.orderNumber}`}
                >
                  <button
                    type="button"
                    onClick={() => setPreviewProofUrl(order.bankReceiptUrl || null)}
                    className="w-12 h-12 rounded-lg overflow-hidden border border-sky-300 shrink-0 cursor-pointer"
                  >
                    <img
                      src={order.bankReceiptUrl}
                      alt={lang === 'ar' ? 'إيصال التحويل البنكي' : 'Bank transfer receipt'}
                      className="w-full h-full object-cover"
                    />
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-extrabold text-[#0F2942] flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                      <span>
                        {lang === 'ar'
                          ? 'إيصال التحويل البنكي مرفق'
                          : 'Bank transfer receipt uploaded'}
                      </span>
                    </p>
                    <button
                      type="button"
                      onClick={() => setPreviewProofUrl(order.bankReceiptUrl || null)}
                      className="text-[11px] font-bold text-sky-700 underline cursor-pointer mt-0.5"
                    >
                      {lang === 'ar' ? 'فحص الإيصال بالحجم الكامل' : 'Inspect full receipt'}
                    </button>
                  </div>
                </div>
              )}

              {/* Customer Delivery Claim Alert & Resolution */}
              {order.deliveryClaim && (
                <div
                  className={`p-3 rounded-xl border space-y-2 ${
                    order.deliveryClaim.status === 'open'
                      ? 'bg-rose-50 border-rose-200'
                      : 'bg-emerald-50/70 border-emerald-200'
                  }`}
                  data-testid={`admin-claim-${order.orderNumber}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span
                      className={`inline-flex items-center gap-1.5 font-extrabold ${
                        order.deliveryClaim.status === 'open' ? 'text-rose-800' : 'text-emerald-800'
                      }`}
                    >
                      {order.deliveryClaim.status === 'open' ? (
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        {order.deliveryClaim.status === 'open'
                          ? lang === 'ar'
                            ? 'بلاغ نقص / تلف مفتوح من المطعم'
                            : 'Open Delivery Claim'
                          : lang === 'ar'
                            ? 'تمت معالجة البلاغ'
                            : 'Claim Resolved'}
                      </span>
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white/80 text-[11px] font-bold text-slate-700">
                      {order.deliveryClaim.reason === 'missing'
                        ? lang === 'ar'
                          ? 'صنف ناقص'
                          : 'Missing item'
                        : order.deliveryClaim.reason === 'damaged'
                          ? lang === 'ar'
                            ? 'تالف'
                            : 'Damaged'
                          : order.deliveryClaim.reason === 'wrong_qty'
                            ? lang === 'ar'
                              ? 'كمية خطأ'
                              : 'Wrong qty'
                            : lang === 'ar'
                              ? 'أخرى'
                              : 'Other'}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[#0F172A]">{order.deliveryClaim.note}</p>
                  {order.deliveryClaim.status === 'resolved' && order.deliveryClaim.resolutionNote && (
                    <p className="text-[11px] font-bold text-emerald-800">
                      {lang === 'ar' ? 'الرد:' : 'Resolution:'} {order.deliveryClaim.resolutionNote}
                    </p>
                  )}
                  {order.deliveryClaim.status === 'open' && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={resolveNotes[order.id] || ''}
                        onChange={(e) =>
                          setResolveNotes((prev) => ({ ...prev, [order.id]: e.target.value }))
                        }
                        placeholder={
                          lang === 'ar'
                            ? 'ملاحظة الحل (مثال: تم تعويض الصندوق أو خصمه)...'
                            : 'Resolution note (e.g. Refunded / replaced)...'
                        }
                        className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-rose-200 bg-white text-xs font-medium"
                      />
                      <button
                        type="button"
                        disabled={busyId === order.id}
                        onClick={() =>
                          handlePatch(order.id, {
                            resolveClaim: {
                              resolutionNote: resolveNotes[order.id] || (lang === 'ar' ? 'تمت المعالجة' : 'Resolved'),
                            },
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-extrabold cursor-pointer min-h-[34px]"
                        data-testid={`admin-resolve-claim-${order.orderNumber}`}
                      >
                        {lang === 'ar' ? 'إغلاق البلاغ ✓' : 'Mark Resolved ✓'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Inline Order Cancellation Confirmation (iframe/PWA-safe, no window.confirm) */}
              {pendingCancelId === order.id && order.status !== 'cancelled' && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 border border-rose-300 flex flex-wrap items-center justify-between gap-2.5 text-xs"
                  data-testid={`confirm-cancel-bar-${order.orderNumber}`}
                >
                  <span className="font-extrabold text-rose-900">
                    {lang === 'ar'
                      ? `تأكيد إلغاء الطلب #${order.orderNumber}؟ سيتم إرجاع المخزون وتسوية الآجل تلقائياً.`
                      : `Confirm cancelling order #${order.orderNumber}? Stock and monthly-tab balance will be refunded automatically.`}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === order.id}
                      onClick={() => {
                        setPendingCancelId(null);
                        void handlePatch(order.id, { status: 'cancelled' });
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-extrabold cursor-pointer min-h-[34px]"
                    >
                      {lang === 'ar' ? 'نعم، إلغاء الطلب' : 'Yes, Cancel Order'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingCancelId(null)}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 font-bold cursor-pointer min-h-[34px]"
                    >
                      {lang === 'ar' ? 'تراجع' : 'Keep Order'}
                    </button>
                  </div>
                </div>
              )}

              {/* Action Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={order.status}
                    disabled={busyId === order.id}
                    onChange={(e) => {
                      const nextStatus = e.target.value as OrderStatus;
                      if (nextStatus === 'cancelled' && order.status !== 'cancelled') {
                        setPendingCancelId(order.id);
                        return;
                      }
                      if (pendingCancelId === order.id) {
                        setPendingCancelId(null);
                      }
                      handlePatch(order.id, { status: nextStatus });
                    }}
                    className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-bold text-[#0F2942] min-h-[40px]"
                    aria-label={lang === 'ar' ? 'حالة الطلب' : 'Order status'}
                  >
                    {STATUS_OPTIONS.filter((s) => s.value !== 'all').map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {lang === 'ar' ? opt.ar : opt.en}
                      </option>
                    ))}
                  </select>

                  <select
                    value={order.paymentStatus}
                    disabled={busyId === order.id}
                    onChange={(e) =>
                      handlePatch(order.id, {
                        paymentStatus: e.target.value as PaymentStatus,
                      })
                    }
                    className={`px-3 py-2 rounded-xl border text-xs sm:text-sm font-bold min-h-[40px] ${
                      order.paymentStatus === 'paid'
                        ? 'border-[#059669] bg-emerald-50 text-[#047857]'
                        : order.paymentStatus === 'on_tab'
                          ? 'border-amber-400 bg-amber-50 text-amber-900'
                          : 'border-slate-300 bg-white text-slate-700'
                    }`}
                    aria-label={lang === 'ar' ? 'حالة الدفع' : 'Payment status'}
                  >
                    <option value="unpaid">{lang === 'ar' ? 'غير مدفوع' : 'Unpaid'}</option>
                    <option value="paid">{lang === 'ar' ? 'مدفوع ✓' : 'Paid ✓'}</option>
                    <option value="on_tab">{lang === 'ar' ? 'على دفتر الآجل' : 'On Monthly Tab'}</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {order.status !== 'cancelled' && (
                    <button
                      type="button"
                      onClick={() => onAdjustOrder(order)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-[#0F2942] text-xs font-bold cursor-pointer min-h-[40px]"
                      data-testid={`admin-adjust-order-${order.orderNumber}`}
                    >
                      <Scale className="w-3.5 h-3.5 text-[#F59E0B]" />
                      <span>{lang === 'ar' ? 'تعديل الكميات' : 'Edit Qty'}</span>
                    </button>
                  )}

                  {order.paymentStatus !== 'paid' && (
                    <button
                      type="button"
                      disabled={busyId === order.id}
                      onClick={() => handlePatch(order.id, { paymentStatus: 'paid' })}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold cursor-pointer min-h-[40px]"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'تحديد كمدفوع' : 'Mark Paid'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenInvoice(order)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] text-white text-xs font-bold cursor-pointer min-h-[40px]"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'فاتورة ZATCA' : 'ZATCA Invoice'}</span>
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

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
              alt={lang === 'ar' ? 'إثبات التسليم' : 'Delivery proof'}
              className="w-full max-h-[85vh] object-contain rounded-2xl bg-black"
            />
          </div>
        </div>
      )}
    </div>
  );
};
