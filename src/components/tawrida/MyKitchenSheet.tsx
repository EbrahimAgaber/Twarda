import React, { useMemo, useState } from 'react';
import {
  Sparkles,
  ClipboardPaste,
  Phone,
  Zap,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Minus,
  Plus,
  ShoppingBag,
  Star,
  ArrowLeft,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import type {
  CartEntry,
  KitchenItemTier,
  KitchenSheetEntry,
  Lang,
} from '../../types/tawrida';
import { formatSAR, getEffectivePrice } from '../../utils/tawridaLogic';
import type { RepeatableOrderSummary } from './RepeatLastOrderBar';

interface MyKitchenSheetProps {
  lang: Lang;
  entries: KitchenSheetEntry[];
  restaurantName?: string;
  totalOrders: number;
  cartMap: Record<string, number>;
  cartCount: number;
  cartSubtotal: number;
  savedPhone: string;
  lastOrder: RepeatableOrderSummary | null;
  onFillEntries: (entries: CartEntry[]) => void;
  onAddProduct: (productId: string, initialQty?: number) => void;
  onChangeQty: (productId: string, nextQty: number) => void;
  onUnpinLocal: (productId: string) => void;
  onOpenPasteModal: () => void;
  onLookupByPhone: (phone: string) => Promise<{ foundList: boolean; foundOrder: boolean }>;
  onRepeatLastOrder: (order: RepeatableOrderSummary) => number;
  onProceedCheckout: () => void;
}

const TIER_META: Record<
  KitchenItemTier,
  { ar: string; en: string; descAr: string; descEn: string; dotClass: string; badgeClass: string }
> = {
  daily: {
    ar: 'أساسياتك اليومية (60%+)',
    en: 'Daily Staples (60%+)',
    descAr: 'الأكثر طلباً في أغلب طلباتك',
    descEn: 'Ordered in most of your runs',
    dotClass: 'bg-[#059669]',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  regular: {
    ar: 'أصناف متكررة (25–59%)',
    en: 'Regular Restocks (25–59%)',
    descAr: 'تُطلب كل عدة أيام',
    descEn: 'Ordered every few runs',
    dotClass: 'bg-sky-600',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  occasional: {
    ar: 'أصناف احتياطية ومحفوظة',
    en: 'Occasional & Saved Items',
    descAr: 'أضف منها ما تحتاجه اليوم بضغطة',
    descEn: 'Tap + on anything you are low on today',
    dotClass: 'bg-slate-400',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

export const MyKitchenSheet: React.FC<MyKitchenSheetProps> = ({
  lang,
  entries,
  restaurantName,
  totalOrders,
  cartMap,
  cartCount,
  cartSubtotal,
  savedPhone,
  lastOrder,
  onFillEntries,
  onAddProduct,
  onChangeQty,
  onUnpinLocal,
  onOpenPasteModal,
  onLookupByPhone,
  onRepeatLastOrder,
  onProceedCheckout,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [phoneInput, setPhoneInput] = useState(savedPhone || '');
  const [searching, setSearching] = useState(false);
  const [lookupFeedback, setLookupFeedback] = useState('');
  const [filledFeedback, setFilledFeedback] = useState<'daily' | 'all' | 'repeat' | null>(null);

  const DirArrow = lang === 'ar' ? ArrowLeft : ArrowRight;

  const { dailyEntries, regularEntries, occasionalEntries, hasFrequencyTiers, inStockEntries } =
    useMemo(() => {
      const inStock = entries.filter(
        (e) => e.product.inStock && e.product.stockQuantity > 0
      );
      const daily = entries.filter((e) => e.tier === 'daily');
      const regular = entries.filter((e) => e.tier === 'regular');
      const occasional = entries.filter((e) => e.tier === 'occasional');
      const hasFreq = entries.some((e) => e.orderFrequencyPercent > 0);
      return {
        dailyEntries: daily,
        regularEntries: regular,
        occasionalEntries: occasional,
        hasFrequencyTiers: hasFreq,
        inStockEntries: inStock,
      };
    }, [entries]);

  const inStockDaily = useMemo(
    () => dailyEntries.filter((e) => e.product.inStock && e.product.stockQuantity > 0),
    [dailyEntries]
  );

  const triggerFillFeedback = (mode: 'daily' | 'all' | 'repeat') => {
    setFilledFeedback(mode);
    window.setTimeout(() => setFilledFeedback((prev) => (prev === mode ? null : prev)), 2200);
  };

  const handleFillDaily = () => {
    if (inStockDaily.length === 0) return;
    onFillEntries(
      inStockDaily.map((e) => ({
        productId: e.product.id,
        quantity: Math.min(e.product.stockQuantity, Math.max(e.product.moq || 1, e.defaultQty)),
      }))
    );
    triggerFillFeedback('daily');
  };

  const handleFillAll = () => {
    if (inStockEntries.length === 0) return;
    onFillEntries(
      inStockEntries.map((e) => ({
        productId: e.product.id,
        quantity: Math.min(e.product.stockQuantity, Math.max(e.product.moq || 1, e.defaultQty)),
      }))
    );
    triggerFillFeedback('all');
  };

  const handleRepeatLast = () => {
    if (!lastOrder) return;
    const count = onRepeatLastOrder(lastOrder);
    if (count > 0) {
      triggerFillFeedback('repeat');
    }
  };

  const handlePhoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupFeedback('');
    if (!phoneInput.trim()) return;
    setSearching(true);
    try {
      const res = await onLookupByPhone(phoneInput.trim());
      if (!res.foundList && !res.foundOrder) {
        setLookupFeedback(
          lang === 'ar'
            ? 'لم نجد قائمة أو طلب سابق لهذا الرقم بعد — يمكنك لصق قائمة الواتساب مباشرة.'
            : 'No saved list or prior order for this phone yet — paste your WhatsApp list instead.'
        );
      }
    } catch {
      setLookupFeedback(
        lang === 'ar' ? 'تعذر البحث الآن، حاول مجدداً.' : 'Could not look up right now.'
      );
    } finally {
      setSearching(false);
    }
  };

  // =========================================================================
  // STATE A: NO PERSONAL KITCHEN LIST YET — Fast Onboarding Hub (Paste or Phone)
  // =========================================================================
  if (entries.length === 0) {
    return (
      <section
        className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5"
        data-testid="kitchen-sheet-empty-hub"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-[#059669] flex items-center justify-center shrink-0">
              <Zap className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-[#0F2942]">
                {lang === 'ar'
                  ? 'اطلب قائمة مطعمك كاملة في 3 نقرات'
                  : 'Order Your Whole Kitchen List in 3 Clicks'}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                {lang === 'ar'
                  ? 'الصق قائمتك من الواتساب لنطابقها تلقائياً، أو أدخل رقم جوال مطعمك لاسترجاع قائمتك المخصصة، أو اضغط النجمة ⭐ على أصنافك.'
                  : 'Paste your WhatsApp list for instant matching, enter your phone to pull up your custom sheet, or star ⭐ your staples below.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenPasteModal}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-extrabold cursor-pointer min-h-[44px] shrink-0"
            data-testid="open-paste-whatsapp-btn"
          >
            <ClipboardPaste className="w-4 h-4" />
            <span>
              {lang === 'ar' ? 'الصق قائمة الواتساب' : 'Paste WhatsApp List'}
            </span>
          </button>
        </div>

        {/* Unified Phone Lookup Bar (loads both Kitchen Frequency Sheet & Last Order) */}
        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <span className="text-xs font-bold text-slate-600">
            {lang === 'ar'
              ? 'عميل مسجّل أو طلبت من قبل؟ أدخل رقم الجوال:'
              : 'Returning restaurant? Enter your phone:'}
          </span>
          <form onSubmit={handlePhoneSubmit} className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-52">
              <Phone className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="tel"
                inputMode="tel"
                dir="ltr"
                value={phoneInput}
                onChange={(e) => {
                  setPhoneInput(e.target.value);
                  if (lookupFeedback) setLookupFeedback('');
                }}
                placeholder="05XXXXXXXX"
                className="w-full ps-9 pe-3 py-2 rounded-xl border border-slate-300 bg-[#F8FAFC] focus:bg-white text-sm font-medium text-[#0F172A] tabular-nums min-h-[42px]"
                aria-label={lang === 'ar' ? 'رقم جوال المطعم' : 'Restaurant phone'}
                data-testid="kitchen-phone-lookup-input"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="px-4 py-2 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer shrink-0 min-h-[42px]"
              data-testid="kitchen-phone-lookup-btn"
            >
              {searching
                ? lang === 'ar'
                  ? 'جاري...'
                  : 'Loading...'
                : lang === 'ar'
                  ? 'استرجاع قائمتي'
                  : 'Load My List'}
            </button>
          </form>
        </div>

        {lookupFeedback && (
          <p className="text-xs font-semibold text-amber-700">{lookupFeedback}</p>
        )}
      </section>
    );
  }

  // =========================================================================
  // STATE B: ACTIVE PERSONAL KITCHEN ORDER SHEET (3-4 CLICK FLOW)
  // =========================================================================
  const renderEntryRow = (entry: KitchenSheetEntry) => {
    const { product } = entry;
    const outOfStock = !product.inStock || product.stockQuantity <= 0;
    const qtyInCart = cartMap[product.id] || 0;
    const unitLabel = lang === 'ar' ? product.unitLabelAr : product.unitLabelEn;
    const unitPrice = getEffectivePrice(product, Math.max(1, qtyInCart || entry.defaultQty));

    return (
      <div
        key={product.id}
        className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border transition-colors ${
          qtyInCart > 0
            ? 'bg-emerald-50/50 border-[#059669]/40'
            : outOfStock
              ? 'bg-slate-50 border-slate-200 opacity-60'
              : 'bg-white border-slate-200 hover:border-slate-300'
        }`}
        data-testid={`kitchen-sheet-row-${product.sku}`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <img
            src={product.imageUrl || '/images/catalog/fresh-vegetables.jpg'}
            alt={lang === 'ar' ? product.nameAr : product.nameEn}
            loading="lazy"
            decoding="async"
            width={40}
            height={40}
            onError={(e) => {
              const img = e.currentTarget;
              if (!img.dataset.fallbackApplied) {
                img.dataset.fallbackApplied = '1';
                img.src = '/images/catalog/fresh-vegetables.jpg';
              }
            }}
            className="w-10 h-10 rounded-lg object-cover bg-slate-100 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <p className="text-xs sm:text-sm font-extrabold text-[#0F172A] truncate">
                {lang === 'ar' ? product.nameAr : product.nameEn}
              </p>
              {entry.orderFrequencyPercent > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold tabular-nums border shrink-0 ${
                    TIER_META[entry.tier].badgeClass
                  }`}
                >
                  {entry.orderFrequencyPercent}%
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 truncate tabular-nums">
              <span className="font-bold text-[#0F2942]">{formatSAR(unitPrice, lang)}</span>
              <span className="text-[#059669] font-semibold"> / {unitLabel}</span>
              {product.packSpecsAr && (
                <>
                  <span className="mx-1 text-slate-300">·</span>
                  <span>{lang === 'ar' ? product.packSpecsAr : product.packSpecsEn}</span>
                </>
              )}
            </p>
          </div>
        </div>

        {/* Right Controls: Unpin local + Instant Stepper */}
        <div className="flex items-center gap-1.5 shrink-0">
          {entry.inLocalPinned && !entry.inAssignedList && !entry.inOrderHistory && (
            <button
              type="button"
              onClick={() => onUnpinLocal(product.id)}
              className="p-1.5 rounded-lg text-amber-500 hover:bg-amber-50 cursor-pointer"
              title={lang === 'ar' ? 'إزالة من قائمتي' : 'Remove from My List'}
              aria-label={lang === 'ar' ? 'إزالة من قائمتي' : 'Remove from My List'}
            >
              <Star className="w-3.5 h-3.5 fill-amber-400" />
            </button>
          )}

          {outOfStock ? (
            <span className="px-2.5 py-1.5 rounded-lg bg-slate-200 text-slate-500 text-[11px] font-bold">
              {lang === 'ar' ? 'نفد' : 'Out'}
            </span>
          ) : qtyInCart > 0 ? (
            <div className="flex items-center gap-1 bg-white border border-[#059669] rounded-xl p-0.5">
              <button
                type="button"
                onClick={() =>
                  onChangeQty(product.id, qtyInCart <= product.moq ? 0 : qtyInCart - 1)
                }
                className="w-8 h-8 rounded-lg hover:bg-slate-100 text-[#0F2942] flex items-center justify-center cursor-pointer"
                aria-label={lang === 'ar' ? 'إنقاص' : 'Decrease'}
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="w-7 text-center text-xs sm:text-sm font-extrabold text-[#0F2942] tabular-nums">
                {qtyInCart}
              </span>
              <button
                type="button"
                disabled={qtyInCart >= product.stockQuantity}
                onClick={() => onChangeQty(product.id, qtyInCart + 1)}
                className="w-8 h-8 rounded-lg bg-[#059669] hover:bg-[#047857] disabled:opacity-40 text-white flex items-center justify-center cursor-pointer"
                aria-label={lang === 'ar' ? 'زيادة' : 'Increase'}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() =>
                onAddProduct(
                  product.id,
                  Math.min(product.stockQuantity, Math.max(product.moq || 1, entry.defaultQty))
                )
              }
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-extrabold cursor-pointer min-h-[36px] tabular-nums"
              data-testid={`kitchen-add-${product.sku}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{entry.defaultQty > 1 ? `${entry.defaultQty}` : lang === 'ar' ? 'أضف' : 'Add'}</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  const tierGroups: Array<{ tier: KitchenItemTier; items: KitchenSheetEntry[] }> = hasFrequencyTiers
    ? (
        [
          { tier: 'daily' as const, items: dailyEntries },
          { tier: 'regular' as const, items: regularEntries },
          { tier: 'occasional' as const, items: occasionalEntries },
        ]
      ).filter((g) => g.items.length > 0)
    : [];

  return (
    <section
      className="bg-white border-2 border-[#059669]/30 rounded-2xl overflow-hidden"
      data-testid="my-kitchen-sheet"
    >
      {/* Top Bar */}
      <div className="px-4 sm:px-5 py-3.5 bg-gradient-to-l from-[#0F2942] to-[#163B5E] text-white flex flex-wrap items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex items-center gap-2.5 min-w-0 text-start cursor-pointer"
        >
          <div className="w-9 h-9 rounded-xl bg-[#059669] text-white flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm sm:text-base font-extrabold truncate">
                {restaurantName
                  ? lang === 'ar'
                    ? `ورقة طلب ${restaurantName}`
                    : `${restaurantName} Kitchen Sheet`
                  : lang === 'ar'
                    ? 'قائمتي السريعة (طلب في 3 نقرات)'
                    : 'My Kitchen Sheet (3-Click Order)'}
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-white/15 text-[#34D399] text-[11px] font-extrabold tabular-nums">
                {entries.length} {lang === 'ar' ? 'صنف' : 'items'}
              </span>
            </div>
            <p className="text-[11px] text-white/75 truncate">
              {totalOrders > 0
                ? lang === 'ar'
                  ? `مرتبة تلقائياً حسب تكرار طلباتك (${totalOrders} طلبات سابقة)`
                  : `Auto-ranked by order frequency (${totalOrders} past orders)`
                : lang === 'ar'
                  ? 'كل احتياجات مطعمك في شاشة واحدة — عبّئ السلة بضغطة'
                  : 'All your restaurant essentials on one screen — fill cart in 1 tap'}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenPasteModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer min-h-[38px]"
            data-testid="open-paste-whatsapp-btn"
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-[#34D399]" />
            <span>{lang === 'ar' ? 'لصق واتساب' : 'Paste List'}</span>
          </button>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer min-h-[38px]"
            aria-label={expanded ? 'Collapse' : 'Expand'}
          >
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* 1-Tap Quick-Fill Action Bar (Click 1!) */}
      <div className="px-3.5 sm:px-5 py-3 bg-[#F8FAFC] border-b border-slate-200 flex flex-wrap items-center gap-2">
        {hasFrequencyTiers && inStockDaily.length > 0 ? (
          <>
            <button
              type="button"
              onClick={handleFillDaily}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-extrabold cursor-pointer min-h-[44px]"
              data-testid="fill-daily-staples-btn"
            >
              {filledFeedback === 'daily' ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'تمت تعبئة الأساسيات' : 'Daily Staples Added'}</span>
                </>
              ) : (
                <>
                  <Zap className="w-4 h-4" />
                  <span>
                    {lang === 'ar'
                      ? `تعبئة الأساسيات اليومية (${inStockDaily.length})`
                      : `Fill Daily Staples (${inStockDaily.length})`}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleFillAll}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 hover:border-[#0F2942] text-[#0F2942] text-xs font-extrabold cursor-pointer min-h-[44px]"
              data-testid="fill-all-kitchen-btn"
            >
              {filledFeedback === 'all' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" />
              ) : (
                <ShoppingBag className="w-3.5 h-3.5 text-[#059669]" />
              )}
              <span>
                {lang === 'ar'
                  ? `القائمة كاملة (${inStockEntries.length})`
                  : `Full List (${inStockEntries.length})`}
              </span>
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={handleFillAll}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-extrabold cursor-pointer min-h-[44px]"
            data-testid="fill-all-kitchen-btn"
          >
            {filledFeedback === 'all' ? (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>{lang === 'ar' ? 'تمت إضافة القائمة للسلة' : 'Full List Added'}</span>
              </>
            ) : (
              <>
                <Zap className="w-4 h-4" />
                <span>
                  {lang === 'ar'
                    ? `إضافة قائمتي كاملة للسلة (${inStockEntries.length})`
                    : `Add Full List to Cart (${inStockEntries.length})`}
                </span>
              </>
            )}
          </button>
        )}

        {lastOrder && (
          <button
            type="button"
            onClick={handleRepeatLast}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-slate-300 text-slate-700 text-xs font-bold cursor-pointer min-h-[44px]"
            data-testid="repeat-last-order-inline-btn"
          >
            {filledFeedback === 'repeat' ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
            )}
            <span>{lang === 'ar' ? 'تكرار آخر طلب' : 'Repeat Last'}</span>
          </button>
        )}
      </div>

      {/* Expandable Compact Order Sheet */}
      {expanded && (
        <div className="p-3.5 sm:p-4 space-y-4">
          {hasFrequencyTiers ? (
            tierGroups.map((group) => {
              const meta = TIER_META[group.tier];
              return (
                <div key={group.tier} className="space-y-2">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} />
                      <h3 className="text-xs sm:text-sm font-extrabold text-[#0F2942]">
                        {lang === 'ar' ? meta.ar : meta.en}
                      </h3>
                      <span className="text-[11px] font-bold text-slate-400 tabular-nums">
                        ({group.items.length})
                      </span>
                    </div>
                    <span className="hidden sm:inline text-[11px] text-slate-500">
                      {lang === 'ar' ? meta.descAr : meta.descEn}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {group.items.map(renderEntryRow)}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {entries.map(renderEntryRow)}
            </div>
          )}

          {/* Direct 1-Tap Checkout Strip inside Sheet (Click 3!) */}
          {cartCount > 0 && (
            <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs sm:text-sm">
                <span className="text-slate-600 font-semibold">
                  {lang === 'ar' ? `في السلة الآن (${cartCount} وحدة): ` : `In Cart (${cartCount} units): `}
                </span>
                <span className="font-extrabold text-[#0F2942] tabular-nums">
                  {formatSAR(cartSubtotal, lang)}
                </span>
              </div>
              <button
                type="button"
                onClick={onProceedCheckout}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] text-white text-xs sm:text-sm font-extrabold cursor-pointer min-h-[44px]"
                data-testid="kitchen-sheet-checkout-btn"
              >
                <span>{lang === 'ar' ? 'إتمام الطلب الآن' : 'Proceed to Checkout'}</span>
                <DirArrow className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
