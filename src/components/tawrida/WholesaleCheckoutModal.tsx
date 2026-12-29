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
  type CreditEligibilityResponse,
} from '../../services/tawridaApi';
import {
  calculateAuthoritativeOrder,
  formatSAR,
  isValidSaudiPhone,
} from '../../utils/tawridaLogic';

interface WholesaleCheckoutModalProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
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
  cart,
  products,
  config,
  initialProfile,
  vipToken,
  vipCredit,
  onSaveProfile,
  onOrderCreated,
}) => {
  const [restaurantName, setRestaurantName] = useState(initialProfile.restaurantName || '');
  const [contactPhone, setContactPhone] = useState(initialProfile.contactPhone || '');
  const [deliveryAddress, setDeliveryAddress] = useState(initialProfile.deliveryAddress || '');
  const [gpsUrl, setGpsUrl] = useState(initialProfile.gpsUrl || '');
  const [deliveryNote, setDeliveryNote] = useState(initialProfile.deliveryNote || '');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [bankSenderName, setBankSenderName] = useState('');

  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsMessage, setGpsMessage] = useState('');
  const [copiedIban, setCopiedIban] = useState(false);
  const [creditInfo, setCreditInfo] = useState<CreditEligibilityResponse | null>(vipCredit);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setCreditInfo(vipCredit);
  }, [vipCredit]);

  useEffect(() => {
    if (open) {
      setRestaurantName((prev) => prev || initialProfile.restaurantName || vipCredit?.restaurantName || '');
      setContactPhone((prev) => prev || initialProfile.contactPhone || vipCredit?.contactPhone || '');
      setDeliveryAddress((prev) => prev || initialProfile.deliveryAddress || '');
      setGpsUrl((prev) => prev || initialProfile.gpsUrl || '');
      setDeliveryNote((prev) => prev || initialProfile.deliveryNote || '');
      setErrorMsg('');
    }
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

  const calc = useMemo(
    () => calculateAuthoritativeOrder(cart, products, config),
    [cart, products, config]
  );

  const hasVipCredit = Boolean(vipToken && creditInfo?.approved);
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
      setGpsMessage(
        lang === 'ar'
          ? 'المتصفح لا يدعم تحديد الموقع تلقائياً — يمكنك لصق رابط خرائط قوقل يدوياً.'
          : 'Geolocation unavailable — paste your Google Maps link manually.'
      );
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        setGpsUrl(`https://maps.google.com/?q=${lat},${lng}`);
        setLocatingGps(false);
        setGpsMessage(
          lang === 'ar' ? 'تم حفظ إحداثيات موقع المطعم بنجاح.' : 'Restaurant GPS pin captured.'
        );
      },
      () => {
        setLocatingGps(false);
        setGpsMessage(
          lang === 'ar'
            ? 'تعذر قراءة الموقع — تأكد من السماح للمتصفح أو اكتب العنوان.'
            : 'Could not read GPS — allow location permission or type address.'
        );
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
      setErrorMsg(lang === 'ar' ? 'يرجى إدخال اسم المطعم أو المقهى.' : 'Please enter restaurant name.');
      return;
    }
    if (!isValidSaudiPhone(contactPhone)) {
      setErrorMsg(lang === 'ar' ? 'يرجى إدخال رقم جوال سعودي صحيح.' : 'Please enter a valid Saudi phone number.');
      return;
    }
    if (!deliveryAddress.trim()) {
      setErrorMsg(lang === 'ar' ? 'يرجى إدخال عنوان التوصيل.' : 'Please enter delivery address.');
      return;
    }
    if (paymentMethod === 'monthly_tab' && !canUseMonthlyTab) {
      setErrorMsg(
        lang === 'ar'
          ? 'حساب الآجل الشهري غير معتمد أو الرصيد المتبقي غير كافٍ.'
          : 'Monthly credit tab is not active or remaining credit is insufficient.'
      );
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
        vipToken: paymentMethod === 'monthly_tab' ? vipToken || undefined : undefined,
        bankSenderName: paymentMethod === 'bank_transfer' ? bankSenderName.trim() || undefined : undefined,
        items: cart,
      });
      onOrderCreated(response.order);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر إرسال الطلب، حاول مرة أخرى.'
            : 'Could not submit order, please try again.'
      );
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
            <h2 className="text-base sm:text-lg font-bold">
              {lang === 'ar' ? 'إتمام طلب التوريد' : 'Complete Wholesale Order'}
            </h2>
            <p className="text-xs text-white/75">
              {lang === 'ar'
                ? 'بدون كلمة مرور — تُحفظ بيانات مطعمك تلقائياً للطلبات القادمة'
                : 'No password needed — kitchen details save automatically for next time'}
            </p>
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

          {/* Restaurant Details */}
          <div className="space-y-3.5">
            <h3 className="text-sm font-extrabold text-[#0F2942]">
              {lang === 'ar' ? '1. بيانات المطعم والتوصيل' : '1. Kitchen & Delivery Details'}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">
                  {lang === 'ar' ? 'اسم المطعم / المقهى *' : 'Restaurant / Café Name *'}
                </span>
                <input
                  type="text"
                  required
                  value={restaurantName}
                  onChange={(e) => setRestaurantName(e.target.value)}
                  placeholder={lang === 'ar' ? 'مثال: مطعم شواية النخيل' : 'e.g. Al-Nakheel Grill'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-[#0F172A] min-h-[44px]"
                  data-testid="checkout-restaurant-name"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">
                  {lang === 'ar' ? 'رقم الجوال للتواصل *' : 'Contact Phone *'}
                </span>
                <input
                  type="tel"
                  inputMode="tel"
                  dir="ltr"
                  required
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="05XXXXXXXX"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-[#0F172A] tabular-nums min-h-[44px]"
                  data-testid="checkout-phone"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">
                {lang === 'ar' ? 'عنوان التوصيل (الحي / الشارع) *' : 'Delivery Address *'}
              </span>
              <input
                type="text"
                required
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder={lang === 'ar' ? 'الحي، الشارع، علامة مميزة قريبة' : 'District, street, nearby landmark'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-[#0F172A] min-h-[44px]"
                data-testid="checkout-address"
              />
            </label>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">
                  {lang === 'ar' ? 'رابط الموقع GPS (اختياري)' : 'GPS Location Pin (Optional)'}
                </span>
                <button
                  type="button"
                  onClick={handleCaptureGps}
                  disabled={locatingGps}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#059669] hover:text-[#047857] cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>
                    {locatingGps
                      ? lang === 'ar'
                        ? 'جاري تحديد الموقع...'
                        : 'Locating...'
                      : lang === 'ar'
                        ? 'تحديد موقعي الحالي'
                        : 'Use Current GPS'}
                  </span>
                </button>
              </div>
              <input
                type="url"
                dir="ltr"
                value={gpsUrl}
                onChange={(e) => setGpsUrl(e.target.value)}
                placeholder="https://maps.google.com/?q=..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs text-slate-700 min-h-[40px]"
              />
              {gpsMessage && <p className="text-xs text-[#059669] font-semibold">{gpsMessage}</p>}
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">
                {lang === 'ar' ? 'ملاحظة التوصيل المفضلة (اختياري)' : 'Preferred Delivery Note (Optional)'}
              </span>
              <input
                type="text"
                value={deliveryNote}
                onChange={(e) => setDeliveryNote(e.target.value)}
                placeholder={
                  lang === 'ar'
                    ? 'مثال: التسليم من الباب الخلفي الساعة 7:00 صباحاً'
                    : 'e.g. Deliver at kitchen back door at 7:00 AM'
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-[#0F172A] min-h-[44px]"
              />
            </label>
          </div>

          {/* Payment Options */}
          <div className="space-y-3">
            <h3 className="text-sm font-extrabold text-[#0F2942]">
              {lang === 'ar' ? '2. طريقة الدفع' : '2. Payment Method'}
            </h3>

            <div className="grid grid-cols-1 gap-2.5">
              {/* COD */}
              <label
                className={`p-3.5 rounded-xl border flex items-start gap-3 cursor-pointer transition-colors ${
                  paymentMethod === 'cod'
                    ? 'border-[#059669] bg-emerald-50/50'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  value="cod"
                  checked={paymentMethod === 'cod'}
                  onChange={() => setPaymentMethod('cod')}
                  className="mt-1 accent-[#059669]"
                />
                <Banknote className="w-5 h-5 text-[#059669] shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <span className="block text-sm font-bold text-[#0F172A]">
                    {lang === 'ar' ? 'دفع عند الاستلام (كاش أو شبكة)' : 'Cash / Mada on Delivery'}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {lang === 'ar'
                      ? 'ادفع للسائق عند استلام البضاعة صباحاً.'
                      : 'Pay driver upon morning kitchen delivery.'}
                  </span>
                </div>
              </label>

              {/* Bank Transfer */}
              <label
                className={`p-3.5 rounded-xl border flex items-start gap-3 cursor-pointer transition-colors ${
                  paymentMethod === 'bank_transfer'
                    ? 'border-[#059669] bg-emerald-50/50'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  value="bank_transfer"
                  checked={paymentMethod === 'bank_transfer'}
                  onChange={() => setPaymentMethod('bank_transfer')}
                  className="mt-1 accent-[#059669]"
                />
                <Building2 className="w-5 h-5 text-[#0F2942] shrink-0 mt-0.5" />
                <div className="flex-1 space-y-1">
                  <span className="block text-sm font-bold text-[#0F172A]">
                    {lang === 'ar' ? 'تحويل بنكي' : 'Bank Transfer'}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {lang === 'ar'
                      ? 'حوّل إلى حساب توريدة وأرسل الإيصال عبر الواتساب.'
                      : 'Transfer to Tawrida bank account and share receipt via WhatsApp.'}
                  </span>
                </div>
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
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-white border border-slate-300 font-bold text-[#0F2942] hover:bg-slate-100 cursor-pointer shrink-0"
                      >
                        {copiedIban ? <Check className="w-3.5 h-3.5 text-[#059669]" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedIban ? (lang === 'ar' ? 'تم النسخ' : 'Copied') : (lang === 'ar' ? 'نسخ الآيبان' : 'Copy IBAN')}</span>
                      </button>
                    </div>
                  ) : (
                    <p className="text-slate-600 font-semibold">
                      {lang === 'ar'
                        ? 'سيتم إرسال تفاصيل التحويل البنكي عبر الواتساب فور تأكيد الطلب.'
                        : 'Bank transfer details will be shared via WhatsApp upon order confirmation.'}
                    </p>
                  )}
                  <input
                    type="text"
                    value={bankSenderName}
                    onChange={(e) => setBankSenderName(e.target.value)}
                    placeholder={lang === 'ar' ? 'اسم المحوّل (اختياري)' : 'Transfer sender name (optional)'}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                  />
                </div>
              )}

              {/* Approved Monthly Tab — strictly hidden unless opened via a valid VIP link */}
              {hasVipCredit && (
                <label
                  className={`p-3.5 rounded-xl border flex items-start gap-3 transition-colors ${
                    canUseMonthlyTab ? 'cursor-pointer' : 'opacity-75 cursor-not-allowed'
                  } ${
                    paymentMethod === 'monthly_tab'
                      ? 'border-[#059669] bg-emerald-50/50'
                      : 'border-amber-300 bg-amber-50/30 hover:border-amber-400'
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
                    className="mt-1 accent-[#059669]"
                  />
                  <BookOpenCheck className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
                  <div className="space-y-0.5 flex-1">
                    <span className="flex items-center gap-1.5 text-sm font-bold text-[#0F172A]">
                      <span>{lang === 'ar' ? 'آجل شهري (VIP)' : 'Monthly Credit Tab (VIP)'}</span>
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-extrabold">
                        VIP
                      </span>
                    </span>
                    <span
                      className={`block text-xs font-semibold tabular-nums ${
                        canUseMonthlyTab ? 'text-[#059669]' : 'text-rose-600'
                      }`}
                    >
                      {canUseMonthlyTab
                        ? lang === 'ar'
                          ? `${creditInfo?.restaurantName} · المتبقي: ${formatSAR(creditInfo?.remainingCredit || 0, 'ar')}`
                          : `${creditInfo?.restaurantName} · Remaining: ${formatSAR(creditInfo?.remainingCredit || 0, 'en')}`
                        : lang === 'ar'
                          ? `الرصيد المتبقي غير كافٍ (${formatSAR(creditInfo?.remainingCredit || 0, 'ar')})`
                          : `Insufficient remaining credit (${formatSAR(creditInfo?.remainingCredit || 0, 'en')})`}
                    </span>
                  </div>
                </label>
              )}
            </div>
          </div>

          {/* Totals & Submit */}
          <div className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2">
            <div className="flex justify-between text-xs text-slate-600">
              <span>{lang === 'ar' ? 'عدد الأصناف' : 'Line items'}</span>
              <span className="font-bold tabular-nums">{calc.items.length}</span>
            </div>
            <div className="flex justify-between text-xs text-slate-600">
              <span>{lang === 'ar' ? 'التوصيل الصباحي' : 'Morning delivery'}</span>
              <span className="font-bold text-[#059669] tabular-nums">
                {calc.deliveryFee === 0
                  ? lang === 'ar'
                    ? 'مجاني'
                    : 'Free'
                  : formatSAR(calc.deliveryFee, lang)}
              </span>
            </div>
            <div className="flex justify-between text-base font-extrabold text-[#0F2942] pt-2 border-t border-slate-200">
              <span>{lang === 'ar' ? 'الإجمالي النهائي' : 'Final Total'}</span>
              <span className="tabular-nums">{formatSAR(calc.grandTotal, lang)}</span>
            </div>
          </div>

          {!config.isAcceptingOrders && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold">
              {lang === 'ar' ? config.closedMessageAr : config.closedMessageEn}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !calc.valid || !config.isAcceptingOrders}
            className="w-full py-3.5 px-5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-colors cursor-pointer min-h-[48px]"
            data-testid="submit-order-btn"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{lang === 'ar' ? 'جاري اعتماد الطلب...' : 'Confirming Order...'}</span>
              </>
            ) : (
              <span>
                {lang === 'ar'
                  ? `تأكيد الطلب (${formatSAR(calc.grandTotal, 'ar')})`
                  : `Place Order (${formatSAR(calc.grandTotal, 'en')})`}
              </span>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
