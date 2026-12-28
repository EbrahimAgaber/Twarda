import React, { useCallback, useEffect, useState } from 'react';
import {
  X,
  Search,
  FileText,
  RotateCcw,
  Wallet,
  CheckCircle2,
  Package,
  Truck,
  Clock,
  AlertCircle,
  Scale,
  ArrowDownLeft,
  ArrowUpRight,
} from 'lucide-react';
import type {
  B2BOrder,
  CustomerPortalLookup,
  Lang,
  OrderStatus,
} from '../../types/tawrida';
import { fetchCustomerPortal } from '../../services/tawridaApi';
import { formatSAR } from '../../utils/tawridaLogic';

interface CustomerOrdersPortalModalProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  savedPhone?: string;
  onOpenInvoice: (order: B2BOrder) => void;
  onReorderOrder: (order: B2BOrder) => void;
}

const PROGRESS_STEPS: Array<{
  key: Exclude<OrderStatus, 'cancelled'>;
  ar: string;
  en: string;
  icon: React.ReactNode;
}> = [
  { key: 'new', ar: 'مستلم', en: 'Received', icon: <Clock className="w-3.5 h-3.5" /> },
  { key: 'preparing', ar: 'قيد التجهيز', en: 'Packing', icon: <Package className="w-3.5 h-3.5" /> },
  {
    key: 'out_for_delivery',
    ar: 'في الطريق',
    en: 'On the Way',
    icon: <Truck className="w-3.5 h-3.5" />,
  },
  {
    key: 'delivered',
    ar: 'تم التسليم',
    en: 'Delivered',
    icon: <CheckCircle2 className="w-3.5 h-3.5" />,
  },
];

function getStepIndex(status: OrderStatus): number {
  switch (status) {
    case 'new':
      return 0;
    case 'preparing':
      return 1;
    case 'out_for_delivery':
      return 2;
    case 'delivered':
      return 3;
    default:
      return -1;
  }
}

export const CustomerOrdersPortalModal: React.FC<CustomerOrdersPortalModalProps> = ({
  open,
  onClose,
  lang,
  savedPhone,
  onOpenInvoice,
  onReorderOrder,
}) => {
  const [phoneInput, setPhoneInput] = useState(savedPhone || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<CustomerPortalLookup | null>(null);
  const [showLedger, setShowLedger] = useState(false);

  const performLookup = useCallback(
    async (rawPhone: string) => {
      const cleaned = rawPhone.trim();
      if (cleaned.replace(/\D/g, '').length < 8) {
        setError(
          lang === 'ar'
            ? 'الرجاء إدخال رقم جوال صحيح (مثال: 05xxxxxxxx).'
            : 'Please enter a valid mobile number (e.g. 05xxxxxxxx).'
        );
        return;
      }
      setLoading(true);
      setError('');
      try {
        const data = await fetchCustomerPortal(cleaned);
        setResult(data);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : lang === 'ar'
              ? 'تعذر البحث عن الطلبات الآن.'
              : 'Failed to look up orders right now.'
        );
      } finally {
        setLoading(false);
      }
    },
    [lang]
  );

  useEffect(() => {
    if (!open) return;
    const candidate = (savedPhone || phoneInput).trim();
    if (savedPhone && !phoneInput) {
      setPhoneInput(savedPhone);
    }
    if (candidate.replace(/\D/g, '').length >= 9) {
      void performLookup(candidate);
    }
  }, [open, savedPhone, performLookup]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void performLookup(phoneInput);
  };

  const credit = result?.creditAccount || null;
  const remainingCredit = credit ? credit.remainingCredit : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-2 sm:p-4 overflow-y-auto no-print"
      onClick={onClose}
      data-testid="customer-portal-modal"
    >
      <div
        className="bg-[#F8FAFC] rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden border border-slate-200 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-[#0F2942] text-white flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold">
              {lang === 'ar' ? 'طلباتي وحساب الآجل' : 'My Orders & Monthly Tab'}
            </h2>
            <p className="text-xs text-white/75 mt-0.5">
              {lang === 'ar'
                ? 'تتبع حالة التوصيل، فواتير ZATCA السابقة، ورصيد الآجل برقم الجوال'
                : 'Track live delivery status, past ZATCA invoices, and monthly tab balance by phone'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
            aria-label="Close"
            data-testid="close-customer-portal-btn"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Phone Search Bar */}
        <form
          onSubmit={handleSubmit}
          className="px-5 py-3.5 bg-white border-b border-slate-200 flex items-center gap-2 shrink-0"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="tel"
              dir="ltr"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="05xxxxxxxx"
              className="w-full ps-9 pe-3 py-2.5 rounded-xl border border-slate-300 bg-[#F8FAFC] text-sm font-bold text-[#0F172A] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#059669]"
              data-testid="portal-phone-input"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold cursor-pointer min-h-[42px] shrink-0"
            data-testid="portal-search-btn"
          >
            {loading
              ? lang === 'ar'
                ? 'جاري البحث...'
                : 'Searching...'
              : lang === 'ar'
                ? 'عرض الطلبات'
                : 'Look Up'}
          </button>
        </form>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!result && !loading && !error && (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
              <p className="text-sm font-bold text-[#0F2942]">
                {lang === 'ar'
                  ? 'أدخل رقم جوال المطعم المسجل في الطلب'
                  : 'Enter your restaurant phone number'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {lang === 'ar'
                  ? 'لا حاجة لكلمة مرور — ستظهر طلباتك وفواتيرك ورصيد الآجل فوراً.'
                  : 'No password needed — view live order tracking, ZATCA invoices, and credit tab immediately.'}
              </p>
            </div>
          )}

          {result && !result.found && (
            <div
              className="bg-white border border-slate-200 rounded-2xl p-8 text-center"
              data-testid="portal-empty-state"
            >
              <p className="text-sm font-extrabold text-[#0F2942]">
                {lang === 'ar'
                  ? 'لا توجد طلبات أو حساب آجل مرتبط بهذا الرقم'
                  : 'No orders or monthly tab found for this number'}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums" dir="ltr">
                {phoneInput}
              </p>
            </div>
          )}

          {/* Approved Monthly Tab Balance Card */}
          {credit && (
            <section
              className="bg-[#0F2942] text-white rounded-2xl p-4 sm:p-5 space-y-3"
              data-testid="portal-credit-card"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wallet className="w-5 h-5 text-[#34D399]" />
                  <div>
                    <p className="text-[11px] font-bold text-white/70">
                      {lang === 'ar' ? 'حساب الآجل الشهري المعتمد' : 'Approved Monthly Credit Tab'}
                    </p>
                    <h3 className="text-sm sm:text-base font-extrabold">{credit.restaurantName}</h3>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-md text-[11px] font-extrabold ${
                    credit.active
                      ? 'bg-[#059669] text-white'
                      : 'bg-rose-500/25 text-rose-100 border border-rose-400/40'
                  }`}
                >
                  {credit.active
                    ? lang === 'ar'
                      ? 'نشط'
                      : 'Active'
                    : lang === 'ar'
                      ? 'موقوف مؤقتاً'
                      : 'Paused'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/15">
                <div>
                  <p className="text-[10px] text-white/70">
                    {lang === 'ar' ? 'الرصيد المستحق' : 'Balance Due'}
                  </p>
                  <p
                    className="text-sm sm:text-lg font-extrabold text-[#F59E0B] tabular-nums"
                    data-testid="portal-credit-due"
                  >
                    {formatSAR(credit.currentBalance, lang)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-white/70">
                    {lang === 'ar' ? 'المتاح للطلب' : 'Available'}
                  </p>
                  <p className="text-sm sm:text-lg font-extrabold text-[#34D399] tabular-nums">
                    {formatSAR(remainingCredit, lang)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-white/70">
                    {lang === 'ar' ? 'الحد الائتماني' : 'Credit Limit'}
                  </p>
                  <p className="text-sm sm:text-lg font-extrabold text-white tabular-nums">
                    {formatSAR(credit.creditLimit, lang)}
                  </p>
                </div>
              </div>

              {credit.ledger.length > 0 && (
                <div className="pt-2 border-t border-white/15">
                  <button
                    type="button"
                    onClick={() => setShowLedger((prev) => !prev)}
                    className="text-xs font-bold text-[#34D399] hover:underline cursor-pointer"
                    data-testid="portal-toggle-ledger-btn"
                  >
                    {showLedger
                      ? lang === 'ar'
                        ? 'إخفاء كشف الحساب الأخير'
                        : 'Hide recent statement'
                      : lang === 'ar'
                        ? `عرض آخر ${credit.ledger.length} حركات في كشف الحساب`
                        : `Show last ${credit.ledger.length} ledger entries`}
                  </button>

                  {showLedger && (
                    <div className="mt-2.5 space-y-1.5 max-h-48 overflow-y-auto pe-1">
                      {credit.ledger.map((entry) => {
                        const isPayment = entry.type === 'payment';
                        return (
                          <div
                            key={entry.id}
                            className="flex items-center justify-between gap-2 text-xs bg-white/10 rounded-lg px-3 py-2"
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              {isPayment ? (
                                <ArrowDownLeft className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                              ) : (
                                <ArrowUpRight className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
                              )}
                              <div className="min-w-0">
                                <p className="font-bold truncate">{entry.note}</p>
                                <p className="text-[10px] text-white/65 tabular-nums">
                                  {new Date(entry.createdAt).toLocaleDateString(
                                    lang === 'ar' ? 'ar-SA' : 'en-GB'
                                  )}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`font-extrabold tabular-nums shrink-0 ${
                                isPayment ? 'text-[#34D399]' : 'text-[#F59E0B]'
                              }`}
                            >
                              {isPayment ? '-' : '+'}
                              {formatSAR(Math.abs(entry.amount), lang)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Orders History & Live Tracking */}
          {result && result.orders.length > 0 && (
            <section className="space-y-3" data-testid="portal-orders-list">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                  {lang === 'ar'
                    ? `سجل الطلبات (${result.orders.length})`
                    : `Orders History (${result.orders.length})`}
                </h3>
              </div>

              {result.orders.map((order) => {
                const stepIdx = getStepIndex(order.status);
                const isCancelled = order.status === 'cancelled';

                return (
                  <article
                    key={order.id}
                    className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3"
                    data-testid={`portal-order-${order.orderNumber}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className="font-latin text-xs font-extrabold text-[#0F2942] bg-slate-100 px-2 py-0.5 rounded-md tabular-nums"
                            dir="ltr"
                          >
                            #{order.orderNumber}
                          </span>
                          <span className="text-xs font-bold text-slate-600 tabular-nums">
                            {lang === 'ar'
                              ? `توصيل ${order.cutoffBatchDate}`
                              : `Run ${order.cutoffBatchDate}`}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                          {order.itemsSummary}
                        </p>
                      </div>

                      <div className="text-end shrink-0">
                        <p className="text-base font-extrabold text-[#0F2942] tabular-nums">
                          {formatSAR(order.grandTotal, lang)}
                        </p>
                        <p className="text-[11px] font-bold text-slate-500">
                          {order.paymentStatus === 'paid'
                            ? lang === 'ar'
                              ? 'مدفوع'
                              : 'Paid'
                            : order.paymentStatus === 'on_tab'
                              ? lang === 'ar'
                                ? 'على الآجل'
                                : 'On Monthly Tab'
                              : lang === 'ar'
                                ? 'غير مدفوع'
                                : 'Unpaid'}
                        </p>
                      </div>
                    </div>

                    {/* 5 AM Short-Ship Notice */}
                    {order.adjustedAt && (
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                        <Scale className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>
                          {lang === 'ar'
                            ? `تم تحديث الكميات والفاتورة قبل التوصيل${order.adjustmentNote ? `: ${order.adjustmentNote}` : ''}`
                            : `Quantities & invoice adjusted before delivery${order.adjustmentNote ? `: ${order.adjustmentNote}` : ''}`}
                        </span>
                      </div>
                    )}

                    {/* Live Status Stepper */}
                    {isCancelled ? (
                      <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-extrabold">
                        {lang === 'ar' ? 'تم إلغاء الطلب' : 'Order Cancelled'}
                      </div>
                    ) : (
                      <div
                        className="grid grid-cols-4 gap-1.5 pt-1"
                        data-testid={`portal-status-${order.orderNumber}`}
                      >
                        {PROGRESS_STEPS.map((step, idx) => {
                          const reached = idx <= stepIdx;
                          const isCurrent = idx === stepIdx;
                          return (
                            <div
                              key={step.key}
                              className={`rounded-lg px-2 py-2 border text-center transition-colors ${
                                isCurrent
                                  ? 'bg-[#059669] text-white border-[#059669]'
                                  : reached
                                    ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                                    : 'bg-slate-50 text-slate-400 border-slate-200'
                              }`}
                            >
                              <div className="flex justify-center mb-0.5">{step.icon}</div>
                              <p className="text-[10px] sm:text-[11px] font-extrabold leading-tight">
                                {lang === 'ar' ? step.ar : step.en}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Actions */}
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => onOpenInvoice(order)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0F2942] hover:bg-[#17395B] text-white text-xs font-bold cursor-pointer min-h-[38px]"
                        data-testid={`portal-invoice-btn-${order.orderNumber}`}
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'فاتورة ZATCA' : 'ZATCA Invoice'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onReorderOrder(order);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#059669] border border-emerald-200 text-xs font-bold cursor-pointer min-h-[38px]"
                        data-testid={`portal-reorder-btn-${order.orderNumber}`}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'إعادة طلب للسلة' : 'Reorder to Cart'}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
