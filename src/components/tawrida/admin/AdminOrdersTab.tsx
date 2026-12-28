import React, { useMemo, useState } from 'react';
import { FileText, MapPin, Phone, Search, CheckCircle2, Clock, Scale } from 'lucide-react';
import type { B2BOrder, Lang, OrderStatus, PaymentStatus } from '../../../types/tawrida';
import { formatSAR } from '../../../utils/tawridaLogic';

interface AdminOrdersTabProps {
  orders: B2BOrder[];
  lang: Lang;
  onUpdateOrder: (
    orderId: string,
    patch: { status?: OrderStatus; paymentStatus?: PaymentStatus }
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

export const AdminOrdersTab: React.FC<AdminOrdersTabProps> = ({
  orders,
  lang,
  onUpdateOrder,
  onOpenInvoice,
  onAdjustOrder,
}) => {
  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'all'>('all');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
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
    patch: { status?: OrderStatus; paymentStatus?: PaymentStatus }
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

              {/* Action Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={order.status}
                    disabled={busyId === order.id}
                    onChange={(e) => {
                      const nextStatus = e.target.value as OrderStatus;
                      if (
                        nextStatus === 'cancelled' &&
                        order.status !== 'cancelled' &&
                        !window.confirm(
                          lang === 'ar'
                            ? `هل أنت متأكد من إلغاء الطلب #${order.orderNumber}؟ سيتم إرجاع المخزون وتسوية الآجل تلقائياً.`
                            : `Cancel order #${order.orderNumber}? Stock and monthly-tab balance will be refunded automatically.`
                        )
                      ) {
                        return;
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
    </div>
  );
};
