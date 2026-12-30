import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  MapPin,
  Banknote,
  Building2,
  BookOpenCheck,
  Copy,
  Check,
  AlertCircle,
  Loader2,
  CheckCircle2,
  Pencil,
  Phone,
  Store,
  Volume2,
  ArrowLeft,
  ArrowRight,
  Camera,
  Trash2,
} from 'lucide-react';
import type {
  B2BOrder,
  CartEntry,
  Lang,
  PaymentMethod,
  RestaurantProfile,
  StoreConfig,
  WholesaleProduct,
} from '../../types/tawrida';
import {
  checkMonthlyTabEligibility,
  submitB2BOrder,
  uploadCustomerBankReceipt,
  type CreditEligibilityResponse,
} from '../../services/tawridaApi';
import { compressImageToUploadDataUrl } from '../../utils/imageUploader';
import {
  calculateAuthoritativeOrder,
  isValidSaudiPhone,
} from '../../utils/tawridaLogic';
import {
  formatSpokenTotal,
  isSpeechSynthesisSupported,
  speakText,
} from '../../utils/voiceAssist';
import {
  formatShopperPrice,
  getShopperCopy,
  type ShopperLang,
} from '../../utils/shopperI18n';

interface WholesaleCheckoutModalProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  shopperLang?: ShopperLang;
  cart: CartEntry[];
  products: WholesaleProduct[];
  config: StoreConfig;
  initialProfile: RestaurantProfile;
  vipToken: string | null;
  vipCredit: CreditEligibilityResponse | null;
  onSaveProfile: (profile: RestaurantProfile) => void;
  onOrderCreated: (order: B2BOrder) => void;
}

export const WholesaleCheckoutModal: React.FC<WholesaleCheckoutModalProps> = ({
  open,
  onClose,
  lang,
  shopperLang,
  cart,
  products,
  config,
  initialProfile,
  vipToken,
  vipCredit,
  onSaveProfile,
  onOrderCreated,
}) => {
  const activeLang: ShopperLang = shopperLang || lang;
  const copy = getShopperCopy(activeLang);
  const isRtl = activeLang === 'ar' || activeLang === 'ur';
  const [restaurantName, setRestaurantName] = useState(initialProfile.restaurantName || '');
  const [contactPhone, setContactPhone] = useState(initialProfile.contactPhone || '');
  const [deliveryAddress, setDeliveryAddress] = useState(initialProfile.deliveryAddress || '');
  const [gpsUrl, setGpsUrl] = useState(initialProfile.gpsUrl || '');
  const [deliveryNote, setDeliveryNote] = useState(initialProfile.deliveryNote || '');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [bankSenderName, setBankSenderName] = useState('');
  const [receiptDataUrl, setReceiptDataUrl] = useState<string | null>(null);
  const [compressingReceipt, setCompressingReceipt] = useState(false);

  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsMessage, setGpsMessage] = useState('');
  const [copiedIban, setCopiedIban] = useState(false);
  const [creditInfo, setCreditInfo] = useState<CreditEligibilityResponse | null>(vipCredit);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [editingProfile, setEditingProfile] = useState(() => {
    const hasName = Boolean((initialProfile.restaurantName || vipCredit?.restaurantName || '').trim());
    const hasPhone = isValidSaudiPhone(initialProfile.contactPhone || vipCredit?.contactPhone || '');
    const hasAddress = Boolean((initialProfile.deliveryAddress || '').trim());
    return !(hasName && hasPhone && hasAddress);
  });

  useEffect(() => {
    setCreditInfo(vipCredit);
  }, [vipCredit]);

  useEffect(() => {
    if (open) {
      const nextName = restaurantName || initialProfile.restaurantName || vipCredit?.restaurantName || '';
      const nextPhone = contactPhone || initialProfile.contactPhone || vipCredit?.contactPhone || '';
      const nextAddr = deliveryAddress || initialProfile.deliveryAddress || '';
      setRestaurantName((prev) => prev || initialProfile.restaurantName || vipCredit?.restaurantName || '');
      setContactPhone((prev) => prev || initialProfile.contactPhone || vipCredit?.contactPhone || '');
      setDeliveryAddress((prev) => prev || initialProfile.deliveryAddress || '');
      setGpsUrl((prev) => prev || initialProfile.gpsUrl || '');
      setDeliveryNote((prev) => prev || initialProfile.deliveryNote || '');
      const complete = Boolean(nextName.trim()) && isValidSaudiPhone(nextPhone) && Boolean(nextAddr.trim());
      setEditingProfile(!complete);
      setErrorMsg('');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialProfile, vipCredit]);

  // Refresh VIP credit balance when modal opens with a valid VIP token
  useEffect(() => {
    if (!open || !vipToken) {
      if (!vipToken) setCreditInfo(null);
      return;
    }
    let cancelled = false;
    checkMonthlyTabEligibility(vipToken)
      .then((res) => {
        if (!cancelled) setCreditInfo(res.approved ? res : null);
      })
      .catch(() => {
        if (!cancelled) setCreditInfo(vipCredit);
      });
    return () => {
      cancelled = true;
    };
  }, [open, vipToken, vipCredit]);

  const hasVipCredit = Boolean(vipToken && creditInfo?.approved);
  const activeVipDiscount = hasVipCredit ? Number(creditInfo?.discountPercent || 0) : 0;

  const calc = useMemo(
    () =>
      calculateAuthoritativeOrder(cart, products, config, {
        discountPercent: activeVipDiscount,
      }),
    [cart, products, config, activeVipDiscount]
  );

  const canUseMonthlyTab =
    hasVipCredit && (creditInfo?.remainingCredit ?? 0) >= calc.grandTotal;

  useEffect(() => {
    if (paymentMethod === 'monthly_tab' && !canUseMonthlyTab) {
      setPaymentMethod('cod');
    }
  }, [paymentMethod, canUseMonthlyTab]);

  if (!open) return null;

  const handleCaptureGps = () => {
    setGpsMessage('');
    if (!navigator.geolocation) {
      setGpsMessage(copy.gpsUnavailable);
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        setGpsUrl(`https://maps.google.com/?q=${lat},${lng}`);
        setLocatingGps(false);
        setGpsMessage(copy.gpsCaptured);
      },
      () => {
        setLocatingGps(false);
        setGpsMessage(copy.gpsFailed);
      },
      { enableHighAccuracy: true, timeout: 10_000 }
    );
  };

  const handleCopyIban = async () => {
    try {
      await navigator.clipboard.writeText(config.bankIban);
      setCopiedIban(true);
      window.setTimeout(() => setCopiedIban(false), 2000);
    } catch {
      // fallback ignore
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!restaurantName.trim()) {
      setEditingProfile(true);
      setErrorMsg(copy.errRestaurantName);
      return;
    }
    if (!isValidSaudiPhone(contactPhone)) {
      setEditingProfile(true);
      setErrorMsg(copy.errValidPhone);
      return;
    }
    if (!deliveryAddress.trim()) {
      setEditingProfile(true);
      setErrorMsg(copy.errAddress);
      return;
    }
    if (paymentMethod === 'monthly_tab' && !canUseMonthlyTab) {
      setErrorMsg(copy.errCreditLimit);
      return;
    }

    const profile: RestaurantProfile = {
      restaurantName: restaurantName.trim(),
      contactPhone: contactPhone.trim(),
      deliveryAddress: deliveryAddress.trim(),
      gpsUrl: gpsUrl.trim() || undefined,
      deliveryNote: deliveryNote.trim() || undefined,
    };
    onSaveProfile(profile);

    setSubmitting(true);
    try {
      const response = await submitB2BOrder({
        ...profile,
        paymentMethod,
        vipToken: hasVipCredit ? vipToken || undefined : undefined,
        bankSenderName: paymentMethod === 'bank_transfer' ? bankSenderName.trim() || undefined : undefined,
        items: cart,
      });
      let createdOrder = response.order;
      if (paymentMethod === 'bank_transfer' && receiptDataUrl) {
        try {
          const recRes = await uploadCustomerBankReceipt({
            orderNumber: createdOrder.orderNumber,
            contactPhone: profile.contactPhone,
            imageDataUrl: receiptDataUrl,
          });
          createdOrder = recRes.order;
        } catch {
          // Order already created; buyer can re-upload inside OrderConfirmationModal
        }
      }
      setReceiptDataUrl(null);
      onOrderCreated(createdOrder);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : copy.errSubmitOrder);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-3 sm:p-4 overflow-y-auto no-print"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl w-full max-w-xl border border-slate-200 shadow-2xl overflow-hidden my-auto max-h-[94vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
        data-testid="checkout-modal"
      >
        {/* Header */}
        <div className="px-5 py-4 bg-[#0F2942] text-white flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-bold">{copy.checkoutTitle}</h2>
            <p className="text-xs text-white/75">{copy.checkoutSubtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-bold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Restaurant Details — Express Saved Summary OR Full Form */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm sm:text-base font-extrabold text-[#0F2942]">
                {copy.deliverTo}
              </h3>
              {!editingProfile && (
                <button
                  type="button"
                  onClick={() => setEditingProfile(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#0F2942] text-xs font-extrabold cursor-pointer min-h-[34px]"
                  data-testid="checkout-edit-profile-btn"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>{copy.editBtn}</span>
                </button>
              )}
            </div>

            {!editingProfile ? (
              <div
                className="p-4 rounded-xl bg-emerald-50/60 border-2 border-emerald-200 space-y-2"
                data-testid="checkout-saved-profile-card"
              >
                <div className="flex items-center gap-2 text-sm sm:text-base font-extrabold text-[#0F2942]">
                  <Store className="w-4 h-4 text-[#059669] shrink-0" />
                  <span className="truncate">{restaurantName}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm font-bold text-slate-700">
                  <span className="inline-flex items-center gap-1.5 tabular-nums" dir="ltr">
                    <Phone className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                    {contactPhone}
                  </span>
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <MapPin className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                    <span className="truncate">{deliveryAddress}</span>
                  </span>
                </div>
                {deliveryNote && (
                  <p className="text-xs text-slate-600 font-medium pt-1 border-t border-emerald-200/70">
                    {deliveryNote}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-slate-700">
                      {copy.restaurantNameLabel}
                    </span>
                    <input
                      type="text"
                      required
                      value={restaurantName}
                      onChange={(e) => setRestaurantName(e.target.value)}
                      placeholder={copy.restaurantNamePlaceholder}
                      className="w-full px-3.5 py-3 rounded-xl border border-slate-300 text-sm sm:text-base font-semibold text-[#0F172A] min-h-[48px]"
                      data-testid="checkout-restaurant-name"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-slate-700">
                      {copy.contactPhoneLabel}
                    </span>
                    <input
                      type="tel"
                      inputMode="tel"
                      dir="ltr"
                      required
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                      placeholder="05XXXXXXXX"
                      className="w-full px-3.5 py-3 rounded-xl border border-slate-300 text-sm sm:text-base font-semibold text-[#0F172A] tabular-nums min-h-[48px]"
                      data-testid="checkout-phone"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-slate-700">
                    {copy.deliveryAddressLabel}
                  </span>
                  <input
                    type="text"
                    required
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder={copy.deliveryAddressPlaceholder}
                    className="w-full px-3.5 py-3 rounded-xl border border-slate-300 text-sm sm:text-base font-semibold text-[#0F172A] min-h-[48px]"
                    data-testid="checkout-address"
                  />
                </label>

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={handleCaptureGps}
                    disabled={locatingGps}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-[#059669] text-sm font-extrabold cursor-pointer min-h-[48px]"
                  >
                    <MapPin className="w-5 h-5" />
                    <span>{locatingGps ? copy.locatingGps : copy.gpsBtn}</span>
                  </button>
                  <input
                    type="url"
                    dir="ltr"
                    value={gpsUrl}
                    onChange={(e) => setGpsUrl(e.target.value)}
                    placeholder="https://maps.google.com/?q=..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs text-slate-700 min-h-[42px]"
                  />
                  {gpsMessage && <p className="text-xs text-[#059669] font-bold">{gpsMessage}</p>}
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-slate-700">
                    {copy.driverNoteLabel}
                  </span>
                  <input
                    type="text"
                    value={deliveryNote}
                    onChange={(e) => setDeliveryNote(e.target.value)}
                    placeholder={copy.driverNotePlaceholder}
                    className="w-full px-3.5 py-3 rounded-xl border border-slate-300 text-sm text-[#0F172A] min-h-[46px]"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Large Visual Payment Icon Cards */}
          <div className="space-y-3">
            <h3 className="text-sm sm:text-base font-extrabold text-[#0F2942]">
              {copy.choosePayment}
            </h3>

            <div className="grid grid-cols-1 gap-2.5">
              {/* COD */}
              <label
                className={`p-4 rounded-xl border-2 flex items-center gap-3.5 cursor-pointer transition-colors min-h-[68px] ${
                  paymentMethod === 'cod'
                    ? 'border-[#059669] bg-emerald-50/70'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  value="cod"
                  checked={paymentMethod === 'cod'}
                  onChange={() => setPaymentMethod('cod')}
                  className="sr-only"
                />
                <span
                  className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                    paymentMethod === 'cod'
                      ? 'bg-[#059669] text-white'
                      : 'bg-emerald-50 text-[#059669]'
                  }`}
                >
                  <Banknote className="w-6 h-6" />
                </span>
                <div className="flex-1 min-w-0">
                  <span className="block text-sm sm:text-base font-extrabold text-[#0F172A]">
                    {copy.payCodTitle}
                  </span>
                  <span className="block text-xs text-slate-500 font-semibold">
                    {copy.payCodDesc}
                  </span>
                </div>
                {paymentMethod === 'cod' && (
                  <CheckCircle2 className="w-6 h-6 text-[#059669] shrink-0" />
                )}
              </label>

              {/* Bank Transfer */}
              <label
                className={`p-4 rounded-xl border-2 flex items-center gap-3.5 cursor-pointer transition-colors min-h-[68px] ${
                  paymentMethod === 'bank_transfer'
                    ? 'border-[#059669] bg-emerald-50/70'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  value="bank_transfer"
                  checked={paymentMethod === 'bank_transfer'}
                  onChange={() => setPaymentMethod('bank_transfer')}
                  className="sr-only"
                />
                <span
                  className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                    paymentMethod === 'bank_transfer'
                      ? 'bg-[#0F2942] text-white'
                      : 'bg-slate-100 text-[#0F2942]'
                  }`}
                >
                  <Building2 className="w-6 h-6" />
                </span>
                <div className="flex-1 min-w-0">
                  <span className="block text-sm sm:text-base font-extrabold text-[#0F172A]">
                    {copy.payBankTitle}
                  </span>
                  <span className="block text-xs text-slate-500 font-semibold">
                    {copy.payBankDesc}
                  </span>
                </div>
                {paymentMethod === 'bank_transfer' && (
                  <CheckCircle2 className="w-6 h-6 text-[#059669] shrink-0" />
                )}
              </label>

              {paymentMethod === 'bank_transfer' && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                  {config.bankIban?.trim() ? (
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        {config.bankName && <p className="font-bold text-[#0F2942]">{config.bankName}</p>}
                        {config.bankAccountHolder && <p className="text-slate-600">{config.bankAccountHolder}</p>}
                        <p className="font-latin font-bold text-[#0F172A] mt-1 tabular-nums" dir="ltr">
                          {config.bankIban}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyIban}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-white border border-slate-300 font-bold text-[#0F2942] hover:bg-slate-100 cursor-pointer shrink-0 min-h-[40px]"
                      >
                        {copiedIban ? <Check className="w-4 h-4 text-[#059669]" /> : <Copy className="w-4 h-4" />}
                        <span>{copiedIban ? copy.copiedBtn : copy.copyBtn}</span>
                      </button>
                    </div>
                  ) : (
                    <p className="text-slate-600 font-semibold">
                      {copy.bankDetailsLater}
                    </p>
                  )}
                  <input
                    type="text"
                    value={bankSenderName}
                    onChange={(e) => setBankSenderName(e.target.value)}
                    placeholder={copy.bankSenderPlaceholder}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm min-h-[42px]"
                  />

                  <div className="flex items-center gap-2 pt-1">
                    {receiptDataUrl && (
                      <div className="relative w-12 h-12 rounded-lg overflow-hidden border border-emerald-300 shrink-0">
                        <img
                          src={receiptDataUrl}
                          alt={copy.bankReceiptTitle}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => setReceiptDataUrl(null)}
                          className="absolute top-0.5 end-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                          aria-label={copy.removeReceiptAria}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                    <label className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-white hover:bg-emerald-50 border border-dashed border-slate-300 hover:border-[#059669] text-[#0F2942] text-xs font-bold cursor-pointer min-h-[42px]">
                      {compressingReceipt ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#059669]" />
                      ) : (
                        <Camera className="w-4 h-4 text-[#059669]" />
                      )}
                      <span>
                        {receiptDataUrl ? copy.changeReceiptPhoto : copy.attachReceiptOptional}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        disabled={compressingReceipt}
                        data-testid="checkout-receipt-input"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          setCompressingReceipt(true);
                          compressImageToUploadDataUrl(file, {
                            maxWidth: 960,
                            maxHeight: 960,
                            quality: 0.78,
                          })
                            .then((url) => setReceiptDataUrl(url))
                            .catch(() => setErrorMsg(copy.receiptReadFailed))
                            .finally(() => setCompressingReceipt(false));
                        }}
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* Approved Monthly Tab — strictly hidden unless opened via a valid VIP link */}
              {hasVipCredit && (
                <label
                  className={`p-4 rounded-xl border-2 flex items-center gap-3.5 transition-colors min-h-[68px] ${
                    canUseMonthlyTab ? 'cursor-pointer' : 'opacity-75 cursor-not-allowed'
                  } ${
                    paymentMethod === 'monthly_tab'
                      ? 'border-[#059669] bg-emerald-50/70'
                      : 'border-amber-300 bg-amber-50/40 hover:border-amber-400'
                  }`}
                  data-testid="vip-monthly-tab-option"
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="monthly_tab"
                    disabled={!canUseMonthlyTab}
                    checked={paymentMethod === 'monthly_tab' && canUseMonthlyTab}
                    onChange={() => setPaymentMethod('monthly_tab')}
                    className="sr-only"
                  />
                  <span
                    className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                      paymentMethod === 'monthly_tab'
                        ? 'bg-amber-500 text-white'
                        : 'bg-amber-100 text-[#D97706]'
                    }`}
                  >
                    <BookOpenCheck className="w-6 h-6" />
                  </span>
                  <div className="space-y-0.5 flex-1 min-w-0">
                    <span className="flex items-center gap-1.5 text-sm sm:text-base font-extrabold text-[#0F172A]">
                      <span>{copy.payTabTitle}</span>
                      <span className="px-1.5 py-0.5 rounded bg-amber-200 text-amber-900 text-[10px] font-extrabold">
                        VIP
                      </span>
                    </span>
                    <span
                      className={`block text-xs font-bold tabular-nums ${
                        canUseMonthlyTab ? 'text-[#059669]' : 'text-rose-600'
                      }`}
                    >
                      {canUseMonthlyTab
                        ? copy.remainingCreditLabel(
                            formatShopperPrice(creditInfo?.remainingCredit || 0, activeLang)
                          )
                        : copy.insufficientCreditLabel(
                            formatShopperPrice(creditInfo?.remainingCredit || 0, activeLang)
                          )}
                    </span>
                  </div>
                  {paymentMethod === 'monthly_tab' && canUseMonthlyTab && (
                    <CheckCircle2 className="w-6 h-6 text-[#059669] shrink-0" />
                  )}
                </label>
              )}
            </div>
          </div>

          {/* Totals & Speak Aloud & Submit */}
          <div className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2">
            <div className="flex justify-between text-xs text-slate-600">
              <span>{copy.lineItemsLabel}</span>
              <span className="font-bold tabular-nums">{calc.items.length}</span>
            </div>
            {calc.discountAmount > 0 && (
              <div
                className="flex justify-between text-xs font-bold text-[#059669]"
                data-testid="checkout-vip-discount-row"
              >
                <span>{copy.vipDiscountLabel(calc.discountPercent)}</span>
                <span className="tabular-nums">
                  -{formatShopperPrice(calc.discountAmount, activeLang)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-xs text-slate-600">
              <span>{copy.morningDeliveryLabel}</span>
              <span className="font-bold text-[#059669] tabular-nums">
                {calc.deliveryFee === 0
                  ? copy.freeLabel
                  : formatShopperPrice(calc.deliveryFee, activeLang)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-lg font-extrabold text-[#0F2942] pt-2 border-t border-slate-200">
              <span>{copy.totalLabel}</span>
              <div className="flex items-center gap-2">
                <span className="tabular-nums">
                  {formatShopperPrice(calc.grandTotal, activeLang)}
                </span>
                {isSpeechSynthesisSupported() && (
                  <button
                    type="button"
                    onClick={() =>
                      speakText(formatSpokenTotal(calc.grandTotal, calc.items.length, activeLang), activeLang)
                    }
                    className="w-9 h-9 rounded-lg bg-white border border-slate-300 hover:border-[#059669] hover:text-[#059669] text-[#0F2942] flex items-center justify-center cursor-pointer"
                    aria-label={copy.hearTotal}
                    data-testid="checkout-speak-total-btn"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {!config.isAcceptingOrders && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold">
              {activeLang === 'ar'
                ? config.closedMessageAr || copy.storePausedFallback
                : activeLang === 'en'
                  ? config.closedMessageEn || copy.storePausedFallback
                  : copy.storePausedFallback}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !calc.valid || !config.isAcceptingOrders}
            className="w-full py-4 px-5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white font-extrabold text-base sm:text-lg flex items-center justify-center gap-2.5 transition-colors cursor-pointer min-h-[58px]"
            data-testid="submit-order-btn"
          >
            {submitting ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>{copy.confirmingOrder}</span>
              </>
            ) : (
              <>
                <span>
                  {copy.placeOrderNow} · {formatShopperPrice(calc.grandTotal, activeLang)}
                </span>
                {isRtl ? (
                  <ArrowLeft className="w-5 h-5 shrink-0" />
                ) : (
                  <ArrowRight className="w-5 h-5 shrink-0" />
                )}
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
