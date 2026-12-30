import React, { useState } from 'react';
import { RotateCcw, Phone, ArrowLeft, ArrowRight, CheckCircle2 } from 'lucide-react';
import type { Lang } from '../../types/tawrida';
import { formatSAR } from '../../utils/tawridaLogic';
import type { ShopperLang } from '../../utils/shopperI18n';
import { getLocalizedProductName } from '../../utils/productI18n';

export interface RepeatableOrderSummary {
  orderNumber: string;
  createdAt: string;
  grandTotal: number;
  restaurantName: string;
  items: Array<{ productId: string; quantity: number; nameAr: string; nameEn: string }>;
}

interface RepeatLastOrderBarProps {
  lang: Lang;
  shopperLang?: ShopperLang;
  lastOrder: RepeatableOrderSummary | null;
  savedPhone: string;
  onRepeatOrder: (order: RepeatableOrderSummary) => number;
  onLookupByPhone: (phone: string) => Promise<RepeatableOrderSummary | null>;
}

export const RepeatLastOrderBar: React.FC<RepeatLastOrderBarProps> = ({
  lang,
  shopperLang,
  lastOrder,
  savedPhone,
  onRepeatOrder,
  onLookupByPhone,
}) => {
  const activeLang: ShopperLang = shopperLang || lang;
  const [phoneInput, setPhoneInput] = useState(savedPhone || '');
  const [searching, setSearching] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [repeatedFeedback, setRepeatedFeedback] = useState(false);

  const handleRepeat = () => {
    if (!lastOrder) return;
    setLookupError('');
    const addedCount = onRepeatOrder(lastOrder);
    if (addedCount > 0) {
      setRepeatedFeedback(true);
      window.setTimeout(() => setRepeatedFeedback(false), 2500);
    } else {
      setLookupError(
        lang === 'ar'
          ? 'أصناف هذا الطلب غير متوفرة حالياً في المخزون.'
          : 'Items from this order are currently out of stock.'
      );
    }
  };

  const handlePhoneLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError('');
    if (!phoneInput.trim()) return;
    setSearching(true);
    try {
      const found = await onLookupByPhone(phoneInput.trim());
      if (!found) {
        setLookupError(
          lang === 'ar'
            ? 'لا يوجد طلب سابق مسجل لهذا الرقم بعد.'
            : 'No previous order found for this phone number yet.'
        );
      }
    } catch {
      setLookupError(
        lang === 'ar'
          ? 'تعذر البحث الآن، حاول مجدداً.'
          : 'Could not look up order right now.'
      );
    } finally {
      setSearching(false);
    }
  };

  const DirArrow = lang === 'ar' ? ArrowLeft : ArrowRight;

  if (lastOrder) {
    const itemCount = lastOrder.items.reduce((sum, item) => sum + item.quantity, 0);
    const previewNames = lastOrder.items
      .slice(0, 3)
      .map((item) => getLocalizedProductName(item, activeLang))
      .join(' · ');

    return (
      <section
        className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
        data-testid="repeat-last-order-bar"
      >
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-bold text-[#059669]">
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>
              {lang === 'ar' ? 'طلبك الأخير جاهز للإعادة' : 'Your last kitchen order is ready'}
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-[#0F2942]">{lastOrder.restaurantName}</span>
          </div>
          <p className="text-sm font-bold text-[#0F172A] truncate">
            {previewNames}
            {lastOrder.items.length > 3
              ? lang === 'ar'
                ? ` (+${lastOrder.items.length - 3} أصناف)`
                : ` (+${lastOrder.items.length - 3} more)`
              : ''}
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            {lang === 'ar' ? (
              <>
                رقم <bdi dir="ltr" className="font-latin font-semibold">{lastOrder.orderNumber}</bdi> · {itemCount} وحدة جملة · الإجمالي {formatSAR(lastOrder.grandTotal, 'ar')}
              </>
            ) : (
              <>
                #<bdi dir="ltr" className="font-latin font-semibold">{lastOrder.orderNumber}</bdi> · {itemCount} wholesale units · Total {formatSAR(lastOrder.grandTotal, 'en')}
              </>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={handleRepeat}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-sm transition-colors cursor-pointer shrink-0 min-h-[46px]"
          data-testid="repeat-last-order-btn"
        >
          {repeatedFeedback ? (
            <>
              <CheckCircle2 className="w-4 h-4" />
              <span>{lang === 'ar' ? 'تمت الإضافة للسلة' : 'Added to Cart'}</span>
            </>
          ) : (
            <>
              <RotateCcw className="w-4 h-4" />
              <span>{lang === 'ar' ? 'إعادة آخر طلب بضغطة واحدة' : '1-Tap Repeat Last Order'}</span>
              <DirArrow className="w-4 h-4" />
            </>
          )}
        </button>
      </section>
    );
  }

  return (
    <section
      className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      data-testid="repeat-lookup-bar"
    >
      <div className="flex items-center gap-2.5">
        <div className="w-9 h-9 rounded-xl bg-[#0F2942]/5 text-[#0F2942] flex items-center justify-center shrink-0">
          <RotateCcw className="w-4 h-4" />
        </div>
        <div>
          <p className="text-sm font-bold text-[#0F2942]">
            {lang === 'ar' ? 'عميل متكرر؟ أعد آخر طلب خلال ثوانٍ' : 'Returning kitchen? Repeat your last order'}
          </p>
          <p className="text-xs text-slate-500">
            {lang === 'ar'
              ? 'أدخل رقم جوال المطعم لاستعادة طلبك السابق مباشرة.'
              : 'Enter your restaurant phone number to pull up your previous order.'}
          </p>
        </div>
      </div>

      <div className="flex flex-col items-stretch sm:items-end gap-1 w-full sm:w-auto">
        <form onSubmit={handlePhoneLookup} className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-52">
            <Phone className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="tel"
              inputMode="tel"
              dir="ltr"
              value={phoneInput}
              onChange={(e) => {
                setPhoneInput(e.target.value);
                if (lookupError) setLookupError('');
              }}
              placeholder="05XXXXXXXX"
              className="w-full ps-9 pe-3 py-2.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-sm font-medium text-[#0F172A] tabular-nums min-h-[42px]"
              aria-label={lang === 'ar' ? 'رقم جوال المطعم' : 'Restaurant phone number'}
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="px-4 py-2.5 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer shrink-0 min-h-[42px]"
          >
            {searching
              ? lang === 'ar'
                ? 'جاري البحث...'
                : 'Finding...'
              : lang === 'ar'
                ? 'استعادة'
                : 'Find Order'}
          </button>
        </form>
        {lookupError && <p className="text-xs font-semibold text-amber-700">{lookupError}</p>}
      </div>
    </section>
  );
};
