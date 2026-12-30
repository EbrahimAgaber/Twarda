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
  XCircle,
  Volume2,
  Camera,
  AlertTriangle,
  Check,
  Loader2,
} from 'lucide-react';
import type {
  B2BOrder,
  CustomerPortalLookup,
  DeliveryClaimReason,
  Lang,
  OrderStatus,
} from '../../types/tawrida';
import {
  fetchCustomerPortal,
  submitCustomerDeliveryClaim,
  uploadCustomerBankReceipt,
} from '../../services/tawridaApi';
import { compressImageToUploadDataUrl } from '../../utils/imageUploader';
import {
  formatShopperPrice,
  getShopperCopy,
  type ShopperLang,
} from '../../utils/shopperI18n';
import { getLocalizedProductName } from '../../utils/productI18n';
import { isSpeechSynthesisSupported, speakText } from '../../utils/voiceAssist';

interface CustomerOrdersPortalModalProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  shopperLang?: ShopperLang;
  savedPhone?: string;
  onOpenInvoice: (order: B2BOrder) => void;
  onReorderOrder: (order: B2BOrder) => void;
}

const PROGRESS_STEPS: Array<{
  key: Exclude<OrderStatus, 'cancelled'>;
  activeBg: string;
  activeRing: string;
  bannerBg: string;
  bannerBorder: string;
  bannerText: string;
  icon: React.ReactNode;
}> = [
  {
    key: 'new',
    activeBg: 'bg-amber-500 text-white border-amber-600',
    activeRing: 'ring-amber-200',
    bannerBg: 'bg-amber-50',
    bannerBorder: 'border-amber-200',
    bannerText: 'text-amber-900',
    icon: <Clock className="w-5 h-5" />,
  },
  {
    key: 'preparing',
    activeBg: 'bg-sky-600 text-white border-sky-700',
    activeRing: 'ring-sky-200',
    bannerBg: 'bg-sky-50',
    bannerBorder: 'border-sky-200',
    bannerText: 'text-sky-900',
    icon: <Package className="w-5 h-5" />,
  },
  {
    key: 'out_for_delivery',
    activeBg: 'bg-indigo-600 text-white border-indigo-700',
    activeRing: 'ring-indigo-200',
    bannerBg: 'bg-indigo-50',
    bannerBorder: 'border-indigo-200',
    bannerText: 'text-indigo-900',
    icon: <Truck className="w-5 h-5" />,
  },
  {
    key: 'delivered',
    activeBg: 'bg-[#059669] text-white border-emerald-700',
    activeRing: 'ring-emerald-200',
    bannerBg: 'bg-emerald-50',
    bannerBorder: 'border-emerald-200',
    bannerText: 'text-emerald-900',
    icon: <CheckCircle2 className="w-5 h-5" />,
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
  shopperLang,
  savedPhone,
  onOpenInvoice,
  onReorderOrder,
}) => {
  const activeLang: ShopperLang = shopperLang || lang;
  const copy = getShopperCopy(activeLang);
  const canSpeak = isSpeechSynthesisSupported();

  const [phoneInput, setPhoneInput] = useState(savedPhone || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<CustomerPortalLookup | null>(null);
  const [showLedger, setShowLedger] = useState(false);
  const [previewProofUrl, setPreviewProofUrl] = useState<string | null>(null);
  const [claimOrderNumber, setClaimOrderNumber] = useState<string | null>(null);
  const [claimReason, setClaimReason] = useState<DeliveryClaimReason>('missing');
  const [claimNote, setClaimNote] = useState('');
  const [submittingClaim, setSubmittingClaim] = useState(false);
  const [claimError, setClaimError] = useState('');
  const [uploadingReceiptOrderNum, setUploadingReceiptOrderNum] = useState<string | null>(null);
  const [receiptError, setReceiptError] = useState('');

  const handleUploadReceipt = async (order: B2BOrder, file?: File | null) => {
    if (!file) return;
    setReceiptError('');
    setUploadingReceiptOrderNum(order.orderNumber);
    try {
      const dataUrl = await compressImageToUploadDataUrl(file, {
        maxWidth: 960,
        maxHeight: 960,
        quality: 0.78,
      });
      const res = await uploadCustomerBankReceipt({
        orderNumber: order.orderNumber,
        contactPhone: order.contactPhone,
        imageDataUrl: dataUrl,
      });
      setResult((prev) =>
        prev
          ? {
              ...prev,
              orders: prev.orders.map((o) =>
                o.id === res.order.id ? res.order : o
              ),
            }
          : prev
      );
    } catch (err) {
      setReceiptError(
        err instanceof Error ? err.message : copy.receiptUploadFailed
      );
    } finally {
      setUploadingReceiptOrderNum(null);
    }
  };

  const performLookup = useCallback(
    async (rawPhone: string) => {
      const cleaned = rawPhone.trim();
      if (cleaned.replace(/\D/g, '').length < 8) {
        setError(copy.invalidPhoneErr);
        return;
      }
      setLoading(true);
      setError('');
      try {
        const data = await fetchCustomerPortal(cleaned);
        setResult(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : copy.lookupOrdersErr);
      } finally {
        setLoading(false);
      }
    },
    [copy]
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
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, savedPhone, performLookup]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void performLookup(phoneInput);
  };

  const handleSubmitClaim = async (order: B2BOrder) => {
    setClaimError('');
    const note = claimNote.trim();
    if (!note) {
      setClaimError(copy.claimNoteRequired);
      return;
    }
    setSubmittingClaim(true);
    try {
      const res = await submitCustomerDeliveryClaim({
        orderNumber: order.orderNumber,
        contactPhone: phoneInput.trim() || order.contactPhone,
        reason: claimReason,
        note,
      });
      setResult((prev) =>
        prev
          ? {
              ...prev,
              orders: prev.orders.map((o) =>
                o.orderNumber === res.order.orderNumber ? res.order : o
              ),
            }
          : prev
      );
      setClaimOrderNumber(null);
      setClaimNote('');
      setClaimReason('missing');
    } catch (err) {
      setClaimError(err instanceof Error ? err.message : copy.claimFailed);
    } finally {
      setSubmittingClaim(false);
    }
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
            <h2 className="text-base sm:text-lg font-extrabold">{copy.portalTitle}</h2>
            <p className="text-xs text-white/75 mt-0.5">{copy.portalSubtitle}</p>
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
              className="w-full ps-9 pe-3 py-2.5 rounded-xl border border-slate-300 bg-[#F8FAFC] text-base sm:text-sm font-bold text-[#0F172A] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#059669] min-h-[46px]"
              data-testid="portal-phone-input"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold cursor-pointer min-h-[46px] shrink-0"
            data-testid="portal-search-btn"
          >
            {loading ? copy.searching : copy.lookUp}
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
              <p className="text-sm font-bold text-[#0F2942]">{copy.portalSubtitle}</p>
            </div>
          )}

          {result && !result.found && (
            <div
              className="bg-white border border-slate-200 rounded-2xl p-8 text-center"
              data-testid="portal-empty-state"
            >
              <p className="text-sm font-extrabold text-[#0F2942]">{copy.emptyOrders}</p>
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
                    <p className="text-[11px] font-bold text-white/70">{copy.payTabTitle}</p>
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
                  {credit.active ? copy.activeBadge : copy.pausedBadge}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/15">
                <div>
                  <p className="text-[10px] text-white/70">{copy.balanceDueLabel}</p>
                  <p
                    className="text-sm sm:text-lg font-extrabold text-[#F59E0B] tabular-nums"
                    data-testid="portal-credit-due"
                  >
                    {formatShopperPrice(credit.currentBalance, activeLang)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-white/70">{copy.availableLabel}</p>
                  <p className="text-sm sm:text-lg font-extrabold text-[#34D399] tabular-nums">
                    {formatShopperPrice(remainingCredit, activeLang)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-white/70">{copy.creditLimitLabel}</p>
                  <p className="text-sm sm:text-lg font-extrabold text-white tabular-nums">
                    {formatShopperPrice(credit.creditLimit, activeLang)}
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
                      ? copy.hideLedger
                      : copy.showLedger(credit.ledger.length)}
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
                                    activeLang === 'ar' || activeLang === 'ur' ? 'ar-SA' : 'en-GB'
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
                              {formatShopperPrice(Math.abs(entry.amount), activeLang)}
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

          {/* Orders History with Big Color-Coded Visual Icon Timeline */}
          {result && result.orders.length > 0 && (
            <section className="space-y-3.5" data-testid="portal-orders-list">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                  {copy.ordersBtn} ({result.orders.length})
                </h3>
              </div>

              {result.orders.map((order) => {
                const stepIdx = getStepIndex(order.status);
                const isCancelled = order.status === 'cancelled';
                const currentStepMeta =
                  !isCancelled && stepIdx >= 0 ? PROGRESS_STEPS[stepIdx] : null;
                const progressPercent =
                  stepIdx <= 0 ? 0 : Math.min(100, (stepIdx / (PROGRESS_STEPS.length - 1)) * 100);
                const statusLabel = copy.statusLabels[order.status];

                return (
                  <article
                    key={order.id}
                    className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3.5 shadow-2xs"
                    data-testid={`portal-order-${order.orderNumber}`}
                  >
                    {/* Order Top Meta */}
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
                            {order.cutoffBatchDate}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                          {activeLang === 'ar'
                            ? order.itemsSummary
                            : (order.items || [])
                                .map((it) => `${getLocalizedProductName(it, activeLang)} ×${it.quantity}`)
                                .join(' · ') || order.itemsSummary}
                        </p>
                      </div>

                      <div className="text-end shrink-0">
                        <p className="text-lg font-extrabold text-[#0F2942] tabular-nums">
                          {formatShopperPrice(order.grandTotal, activeLang)}
                        </p>
                        <p
                          className={`text-[11px] font-extrabold ${
                            order.paymentStatus === 'paid'
                              ? 'text-[#059669]'
                              : order.paymentStatus === 'on_tab'
                                ? 'text-amber-700'
                                : 'text-slate-500'
                          }`}
                        >
                          {order.paymentStatus === 'paid'
                            ? copy.paid
                            : order.paymentStatus === 'on_tab'
                              ? copy.onTab
                              : copy.unpaid}
                        </p>
                      </div>
                    </div>

                    {/* 5 AM Short-Ship Notice */}
                    {order.adjustedAt && (
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                        <Scale className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>{copy.adjustedNotice(order.adjustmentNote)}</span>
                      </div>
                    )}

                    {/* Big Visual Status Timeline */}
                    {isCancelled ? (
                      <div
                        className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-rose-50 border-2 border-rose-200 text-rose-800"
                        data-testid={`portal-status-${order.orderNumber}`}
                      >
                        <div className="flex items-center gap-3">
                          <span className="w-10 h-10 rounded-full bg-rose-600 text-white flex items-center justify-center shrink-0">
                            <XCircle className="w-6 h-6" />
                          </span>
                          <span className="text-sm sm:text-base font-extrabold">
                            {copy.cancelledLabel}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3" data-testid={`portal-status-${order.orderNumber}`}>
                        {/* Current Status Hero Strip */}
                        {currentStepMeta && (
                          <div
                            className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border-2 ${currentStepMeta.bannerBg} ${currentStepMeta.bannerBorder} ${currentStepMeta.bannerText}`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 border ${currentStepMeta.activeBg}`}
                              >
                                {currentStepMeta.icon}
                              </span>
                              <span className="text-sm sm:text-base font-extrabold truncate">
                                {statusLabel}
                              </span>
                            </div>
                            {canSpeak && (
                              <button
                                type="button"
                                onClick={() =>
                                  speakText(`#${order.orderNumber}: ${statusLabel}`, activeLang)
                                }
                                className="w-9 h-9 rounded-lg bg-white/80 hover:bg-white border border-current/15 flex items-center justify-center cursor-pointer shrink-0"
                                aria-label={copy.hearItem}
                              >
                                <Volume2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        )}

                        {/* Connected Big Icon Circles Timeline */}
                        <div className="relative pt-1 pb-1">
                          <div className="absolute top-[26px] inset-x-[12.5%] h-1.5 bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#059669] rounded-full transition-all duration-300"
                              style={{ width: `${progressPercent}%` }}
                            />
                          </div>

                          <div className="relative grid grid-cols-4 gap-1">
                            {PROGRESS_STEPS.map((step, idx) => {
                              const reached = idx <= stepIdx;
                              const isCurrent = idx === stepIdx;
                              return (
                                <div key={step.key} className="flex flex-col items-center gap-1.5 text-center">
                                  <div
                                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border-2 flex items-center justify-center transition-colors ${
                                      isCurrent
                                        ? `${step.activeBg} ring-4 ${step.activeRing}`
                                        : reached
                                          ? 'bg-[#059669] text-white border-emerald-700'
                                          : 'bg-white text-slate-300 border-slate-200'
                                    }`}
                                  >
                                    {step.icon}
                                  </div>
                                  <span
                                    className={`text-[11px] sm:text-xs leading-tight px-0.5 ${
                                      isCurrent
                                        ? 'font-extrabold text-[#0F2942]'
                                        : reached
                                          ? 'font-bold text-emerald-800'
                                          : 'font-semibold text-slate-400'
                                    }`}
                                  >
                                    {copy.statusLabels[step.key]}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Delivery Proof Photo (when driver attached one) */}
                    {order.deliveryProofUrl && (
                      <div className="flex items-center gap-3 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                        <button
                          type="button"
                          onClick={() => setPreviewProofUrl(order.deliveryProofUrl || null)}
                          className="w-12 h-12 rounded-lg overflow-hidden border border-emerald-300 shrink-0 cursor-pointer"
                        >
                          <img
                            src={order.deliveryProofUrl}
                            alt={copy.deliveryProofTitle}
                            className="w-full h-full object-cover"
                          />
                        </button>
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-[#047857] flex items-center gap-1.5">
                            <Camera className="w-3.5 h-3.5 shrink-0" />
                            <span>{copy.deliveryProofTitle}</span>
                          </p>
                          <button
                            type="button"
                            onClick={() => setPreviewProofUrl(order.deliveryProofUrl || null)}
                            className="text-[11px] font-bold text-[#0F2942] underline cursor-pointer mt-0.5"
                          >
                            {copy.viewFullPhoto}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Optional Bank Transfer Receipt Photo Upload / View */}
                    {order.paymentMethod === 'bank_transfer' && !isCancelled && (
                      <div
                        className="flex flex-wrap items-center justify-between gap-2.5 p-2.5 rounded-xl bg-sky-50 border border-sky-200"
                        data-testid={`portal-receipt-${order.orderNumber}`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {order.bankReceiptUrl && (
                            <button
                              type="button"
                              onClick={() => setPreviewProofUrl(order.bankReceiptUrl || null)}
                              className="w-11 h-11 rounded-lg overflow-hidden border border-sky-300 shrink-0 cursor-pointer"
                            >
                              <img
                                src={order.bankReceiptUrl}
                                alt={copy.bankReceiptTitle}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-[#0F2942] flex items-center gap-1.5">
                              <Camera className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                              <span>
                                {order.bankReceiptUrl
                                  ? copy.bankReceiptAttached
                                  : copy.bankReceiptTitle}
                              </span>
                            </p>
                            {order.bankReceiptUrl && (
                              <button
                                type="button"
                                onClick={() => setPreviewProofUrl(order.bankReceiptUrl || null)}
                                className="text-[11px] font-bold text-[#0F2942] underline cursor-pointer"
                              >
                                {copy.viewFullPhoto}
                              </button>
                            )}
                          </div>
                        </div>

                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-sky-100 border border-sky-300 text-[#0F2942] text-xs font-extrabold cursor-pointer min-h-[34px]">
                          {uploadingReceiptOrderNum === order.orderNumber ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#059669]" />
                          ) : (
                            <Camera className="w-3.5 h-3.5 text-[#059669]" />
                          )}
                          <span>
                            {order.bankReceiptUrl ? copy.replaceBtn : copy.uploadReceiptBtn}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            className="sr-only"
                            disabled={uploadingReceiptOrderNum === order.orderNumber}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              void handleUploadReceipt(order, file);
                            }}
                          />
                        </label>
                        {receiptError && uploadingReceiptOrderNum === null && (
                          <p className="w-full text-[11px] font-bold text-rose-700">
                            {receiptError}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Existing Delivery Claim Status */}
                    {order.deliveryClaim && (
                      <div
                        className={`p-3 rounded-xl border text-xs space-y-1 ${
                          order.deliveryClaim.status === 'open'
                            ? 'bg-amber-50 border-amber-200 text-amber-950'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                        }`}
                        data-testid={`portal-claim-status-${order.orderNumber}`}
                      >
                        <p className="font-extrabold flex items-center gap-1.5">
                          {order.deliveryClaim.status === 'open' ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          ) : (
                            <Check className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                          )}
                          <span>
                            {order.deliveryClaim.status === 'open'
                              ? copy.claimOpenStatus
                              : copy.claimResolvedStatus}
                          </span>
                        </p>
                        <p className="font-semibold">{order.deliveryClaim.note}</p>
                        {order.deliveryClaim.resolutionNote && (
                          <p className="font-bold text-[#047857]">
                            {copy.storeResponsePrefix} {order.deliveryClaim.resolutionNote}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Inline Missing / Damaged Item Claim Form */}
                    {claimOrderNumber === order.orderNumber && (
                      <div
                        className="p-3 rounded-xl bg-rose-50/70 border border-rose-200 space-y-2.5"
                        data-testid={`portal-claim-form-${order.orderNumber}`}
                      >
                        <p className="text-xs font-extrabold text-rose-900">
                          {copy.claimFormTitle}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {(
                            [
                              { id: 'missing' as const, label: copy.claimReasonMissing },
                              { id: 'damaged' as const, label: copy.claimReasonDamaged },
                              { id: 'wrong_qty' as const, label: copy.claimReasonWrongQty },
                              { id: 'other' as const, label: copy.claimReasonOther },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setClaimReason(opt.id)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border cursor-pointer min-h-[36px] ${
                                claimReason === opt.id
                                  ? 'bg-rose-600 text-white border-rose-600'
                                  : 'bg-white text-slate-700 border-rose-200'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        <textarea
                          rows={2}
                          value={claimNote}
                          onChange={(e) => setClaimNote(e.target.value)}
                          placeholder={copy.claimNotePlaceholder}
                          className="w-full p-2.5 rounded-xl border border-rose-200 bg-white text-xs font-medium"
                          data-testid={`portal-claim-note-${order.orderNumber}`}
                        />
                        {claimError && (
                          <p className="text-xs font-bold text-rose-700">{claimError}</p>
                        )}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={submittingClaim}
                            onClick={() => void handleSubmitClaim(order)}
                            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer min-h-[40px]"
                            data-testid={`portal-claim-submit-${order.orderNumber}`}
                          >
                            {submittingClaim ? copy.claimSubmittingBtn : copy.claimSubmitBtn}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setClaimOrderNumber(null);
                              setClaimError('');
                            }}
                            className="px-3 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer min-h-[40px]"
                          >
                            {copy.cancelBtn}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Actions */}
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => onOpenInvoice(order)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#0F2942] hover:bg-[#17395B] text-white text-xs font-extrabold cursor-pointer min-h-[42px]"
                        data-testid={`portal-invoice-btn-${order.orderNumber}`}
                      >
                        <FileText className="w-4 h-4" />
                        <span>{copy.invoiceBtn}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onReorderOrder(order);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#059669] border-2 border-emerald-200 text-xs font-extrabold cursor-pointer min-h-[42px]"
                        data-testid={`portal-reorder-btn-${order.orderNumber}`}
                      >
                        <RotateCcw className="w-4 h-4" />
                        <span>{copy.reorderBtn}</span>
                      </button>

                      {order.status === 'delivered' &&
                        !order.deliveryClaim &&
                        claimOrderNumber !== order.orderNumber && (
                          <button
                            type="button"
                            onClick={() => {
                              setClaimOrderNumber(order.orderNumber);
                              setClaimError('');
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-extrabold cursor-pointer min-h-[42px]"
                            data-testid={`portal-report-claim-btn-${order.orderNumber}`}
                          >
                            <AlertTriangle className="w-4 h-4" />
                            <span>{copy.reportIssueBtn}</span>
                          </button>
                        )}
                    </div>
                  </article>
                );
              })}
            </section>
          )}
        </div>
      </div>

      {/* Delivery Proof Fullscreen Lightbox */}
      {previewProofUrl && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/80 flex items-center justify-center p-4 no-print"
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
              alt={copy.deliveryProofTitle}
              className="w-full max-h-[85vh] object-contain rounded-2xl bg-black"
            />
          </div>
        </div>
      )}
    </div>
  );
};
