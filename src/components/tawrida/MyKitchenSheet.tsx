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
  BookmarkPlus,
  CalendarDays,
  Trash2,
  Volume2,
} from 'lucide-react';
import type {
  CartEntry,
  KitchenItemTier,
  KitchenSheetEntry,
  Lang,
  TemplateDayTag,
  WeeklyOrderTemplate,
} from '../../types/tawrida';
import { getEffectivePrice } from '../../utils/tawridaLogic';
import {
  formatSpokenProduct,
  isSpeechSynthesisSupported,
  speakText,
} from '../../utils/voiceAssist';
import {
  formatShopperPrice,
  getShopperCopy,
  getShopperLangMeta,
  type ShopperLang,
} from '../../utils/shopperI18n';
import {
  getLocalizedPackSpec,
  getLocalizedProductName,
  getLocalizedUnitLabel,
} from '../../utils/productI18n';
import type { RepeatableOrderSummary } from './RepeatLastOrderBar';

interface MyKitchenSheetProps {
  lang: Lang;
  shopperLang?: ShopperLang;
  entries: KitchenSheetEntry[];
  restaurantName?: string;
  totalOrders: number;
  cartMap: Record<string, number>;
  cartCount: number;
  cartSubtotal: number;
  savedPhone: string;
  lastOrder: RepeatableOrderSummary | null;
  templates?: WeeklyOrderTemplate[];
  currentCart?: CartEntry[];
  onSaveTemplate?: (payload: { name: string; dayTag: TemplateDayTag; items: CartEntry[] }) => void;
  onDeleteTemplate?: (templateId: string) => void;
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

const DAY_TAGS: Array<{ id: TemplateDayTag; ar: string; en: string }> = [
  { id: 'any', ar: 'أي يوم', en: 'Any Day' },
  { id: 'sun', ar: 'الأحد', en: 'Sun' },
  { id: 'mon', ar: 'الإثنين', en: 'Mon' },
  { id: 'tue', ar: 'الثلاثاء', en: 'Tue' },
  { id: 'wed', ar: 'الأربعاء', en: 'Wed' },
  { id: 'thu', ar: 'الخميس', en: 'Thu' },
  { id: 'fri', ar: 'الجمعة', en: 'Fri' },
  { id: 'sat', ar: 'السبت', en: 'Sat' },
];

function getRiyadhTodayTag(): TemplateDayTag {
  try {
    const wd = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Riyadh',
      weekday: 'short',
    })
      .format(new Date())
      .toLowerCase()
      .slice(0, 3);
    if (['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].includes(wd)) {
      return wd as TemplateDayTag;
    }
  } catch {
    // ignore
  }
  return 'any';
}

export const MyKitchenSheet: React.FC<MyKitchenSheetProps> = ({
  lang,
  shopperLang,
  entries,
  restaurantName,
  totalOrders,
  cartMap,
  cartCount,
  cartSubtotal,
  savedPhone,
  lastOrder,
  templates = [],
  currentCart = [],
  onSaveTemplate,
  onDeleteTemplate,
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
  const [filledFeedback, setFilledFeedback] = useState<'daily' | 'all' | 'repeat' | string | null>(null);
  const [showSaveTemplateForm, setShowSaveTemplateForm] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateDayTag, setTemplateDayTag] = useState<TemplateDayTag>('any');

  const todayTag = useMemo(() => getRiyadhTodayTag(), []);
  const sortedTemplates = useMemo(() => {
    return [...templates].sort((a, b) => {
      const aToday = a.dayTag === todayTag ? 0 : 1;
      const bToday = b.dayTag === todayTag ? 0 : 1;
      if (aToday !== bToday) return aToday - bToday;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [templates, todayTag]);

  const activeLang: ShopperLang = shopperLang || lang;
  const activeMeta = getShopperLangMeta(activeLang);
  const copy = getShopperCopy(activeLang);
  const DirArrow = activeMeta.dir === 'rtl' ? ArrowLeft : ArrowRight;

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

  const triggerFillFeedback = (mode: string) => {
    setFilledFeedback(mode);
    window.setTimeout(() => setFilledFeedback((prev) => (prev === mode ? null : prev)), 2200);
  };

  const handleCreateTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveTemplate) return;
    const cleanName = templateName.trim();
    if (!cleanName) return;
    const sourceItems: CartEntry[] =
      currentCart.length > 0
        ? currentCart
        : inStockEntries.map((entry) => ({
            productId: entry.product.id,
            quantity: Math.min(
              entry.product.stockQuantity,
              Math.max(entry.product.moq || 1, entry.defaultQty)
            ),
          }));
    if (sourceItems.length === 0) return;
    onSaveTemplate({ name: cleanName, dayTag: templateDayTag, items: sourceItems });
    setTemplateName('');
    setTemplateDayTag('any');
    setShowSaveTemplateForm(false);
    triggerFillFeedback('saved-tpl');
  };

  const renderTemplatesStrip = () => {
    if (!onSaveTemplate && sortedTemplates.length === 0) return null;
    const canSaveNow = currentCart.length > 0 || inStockEntries.length > 0;
    if (sortedTemplates.length === 0 && !canSaveNow) return null;

    return (
      <div
        className="pt-3 border-t border-slate-100 space-y-2.5"
        data-testid="weekly-templates-section"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-extrabold text-[#0F2942] inline-flex items-center gap-1.5">
            <CalendarDays className="w-3.5 h-3.5 text-[#059669]" />
            <span>{copy.templatesTitle(sortedTemplates.length)}</span>
          </span>
          {onSaveTemplate && canSaveNow && (
            <button
              type="button"
              onClick={() => setShowSaveTemplateForm((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-[11px] font-bold cursor-pointer"
              data-testid="open-save-template-btn"
            >
              <BookmarkPlus className="w-3.5 h-3.5 text-[#059669]" />
              <span>
                {currentCart.length > 0
                  ? copy.saveCartAsTemplate(currentCart.length)
                  : copy.saveListAsTemplate}
              </span>
            </button>
          )}
        </div>

        {showSaveTemplateForm && (
          <form
            onSubmit={handleCreateTemplate}
            className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-[#F8FAFC] border border-slate-200"
            data-testid="save-template-form"
          >
            <input
              type="text"
              required
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              placeholder={copy.templateNamePlaceholder}
              className="flex-1 min-w-[160px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-bold"
              data-testid="template-name-input"
            />
            <select
              value={templateDayTag}
              onChange={(e) => setTemplateDayTag(e.target.value as TemplateDayTag)}
              className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-bold"
              data-testid="template-day-select"
            >
              {DAY_TAGS.map((day) => (
                <option key={day.id} value={day.id}>
                  {copy.dayLabels[day.id]}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="px-3.5 py-2 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold cursor-pointer"
              data-testid="template-save-submit-btn"
            >
              {copy.saveBtn}
            </button>
          </form>
        )}

        {filledFeedback === 'saved-tpl' && (
          <p className="text-[11px] font-bold text-[#059669]">
            {copy.templateSavedMsg}
          </p>
        )}

        {sortedTemplates.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {sortedTemplates.map((tpl) => {
              const isToday = tpl.dayTag === todayTag;
              const loaded = filledFeedback === `tpl-${tpl.id}`;
              return (
                <div
                  key={tpl.id}
                  className={`inline-flex items-center rounded-xl border overflow-hidden ${
                    isToday
                      ? 'border-amber-400 bg-amber-50'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onFillEntries(tpl.items);
                      triggerFillFeedback(`tpl-${tpl.id}`);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-[#0F2942] hover:bg-emerald-50 cursor-pointer"
                    data-testid={`load-template-${tpl.id}`}
                  >
                    {loaded ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" />
                    ) : (
                      <Zap className={`w-3.5 h-3.5 ${isToday ? 'text-amber-600' : 'text-[#059669]'}`} />
                    )}
                    <span>{tpl.name}</span>
                    {tpl.dayTag !== 'any' && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                          isToday
                            ? 'bg-amber-200 text-amber-900'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {isToday ? copy.todayBadge : copy.dayLabels[tpl.dayTag]}
                      </span>
                    )}
                    <span className="text-[10px] text-slate-500 tabular-nums">
                      ({tpl.items.length})
                    </span>
                  </button>
                  {onDeleteTemplate && (
                    <button
                      type="button"
                      onClick={() => onDeleteTemplate(tpl.id)}
                      className="px-2 py-2 border-s border-slate-200 text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      aria-label={copy.deleteTemplateAria}
                      data-testid={`delete-template-${tpl.id}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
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
        setLookupFeedback(copy.noListFound);
      }
    } catch {
      setLookupFeedback(copy.lookupFailed);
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
                {copy.kitchenHubTitle}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                {copy.kitchenHubDesc}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenPasteModal}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-sm font-extrabold cursor-pointer min-h-[48px] shrink-0"
            data-testid="open-paste-whatsapp-btn"
          >
            <ClipboardPaste className="w-5 h-5" />
            <span>
              {copy.pasteWhatsapp}
            </span>
          </button>
        </div>

        {lastOrder && (
          <button
            type="button"
            onClick={handleRepeatLast}
            className="w-full p-3.5 rounded-xl bg-amber-50 hover:bg-amber-100/80 border-2 border-amber-300 flex items-center justify-between gap-3 cursor-pointer min-h-[58px] transition-colors text-start"
            data-testid="repeat-last-order-hero-btn"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-11 h-11 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                <RotateCcw className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <span className="block text-sm sm:text-base font-extrabold text-[#0F2942]">
                  {copy.repeatLastHero}
                </span>
                <span className="block text-xs font-bold text-slate-600 tabular-nums">
                  {copy.itemsCountLabel(lastOrder.items.length)} ·{' '}
                  {formatShopperPrice(lastOrder.grandTotal, activeLang)}
                </span>
              </div>
            </div>
            <DirArrow className="w-5 h-5 text-[#0F2942] shrink-0" />
          </button>
        )}

        {/* Unified Phone Lookup Bar (loads both Kitchen Frequency Sheet & Last Order) */}
        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <span className="text-xs font-bold text-slate-600">
            {copy.returningPhonePrompt}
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
                aria-label={copy.contactPhoneLabel}
                data-testid="kitchen-phone-lookup-input"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="px-4 py-2 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer shrink-0 min-h-[42px]"
              data-testid="kitchen-phone-lookup-btn"
            >
              {searching ? copy.loadingShort : copy.loadMyList}
            </button>
          </form>
        </div>

        {lookupFeedback && (
          <p className="text-xs font-semibold text-amber-700">{lookupFeedback}</p>
        )}

        {renderTemplatesStrip()}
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
    const unitLabel = getLocalizedUnitLabel(product, activeLang);
    const productTitle = getLocalizedProductName(product, activeLang);
    const packSpec = getLocalizedPackSpec(product, activeLang);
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
          <button
            type="button"
            disabled={outOfStock}
            onClick={() =>
              qtyInCart > 0
                ? onChangeQty(product.id, Math.min(product.stockQuantity, qtyInCart + 1))
                : onAddProduct(
                    product.id,
                    Math.min(product.stockQuantity, Math.max(product.moq || 1, entry.defaultQty))
                  )
            }
            className="relative w-12 h-12 rounded-xl overflow-hidden bg-slate-100 shrink-0 cursor-pointer disabled:cursor-default"
            aria-label={`${copy.addBtn} ${productTitle}`}
          >
            <img
              src={product.imageUrl || '/images/catalog/fresh-vegetables.jpg'}
              alt={productTitle}
              loading="lazy"
              decoding="async"
              width={48}
              height={48}
              onError={(e) => {
                const img = e.currentTarget;
                if (!img.dataset.fallbackApplied) {
                  img.dataset.fallbackApplied = '1';
                  img.src = '/images/catalog/fresh-vegetables.jpg';
                }
              }}
              className="w-full h-full object-cover"
            />
            {qtyInCart > 0 && !outOfStock && (
              <span className="absolute bottom-0.5 end-0.5 px-1 rounded bg-[#059669] text-white text-[10px] font-extrabold tabular-nums border border-white">
                ×{qtyInCart}
              </span>
            )}
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <p className="text-xs sm:text-sm font-extrabold text-[#0F172A] truncate">
                {productTitle}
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
              <span className="font-bold text-[#0F2942]">
                {formatShopperPrice(unitPrice, activeLang)}
              </span>
              <span className="text-[#059669] font-semibold"> / {unitLabel}</span>
              {packSpec && (
                <>
                  <span className="mx-1 text-slate-300">·</span>
                  <span>{packSpec}</span>
                </>
              )}
            </p>
          </div>
        </div>

        {/* Right Controls: Speak + Unpin local + Instant Stepper */}
        <div className="flex items-center gap-1.5 shrink-0">
          {isSpeechSynthesisSupported() && (
            <button
              type="button"
              onClick={() => speakText(formatSpokenProduct(product, unitPrice, activeLang), activeLang)}
              className="w-9 h-9 rounded-lg border border-slate-200 bg-[#F8FAFC] hover:bg-emerald-50 hover:border-[#059669] text-[#0F2942] hover:text-[#059669] flex items-center justify-center cursor-pointer"
              aria-label={copy.hearItem}
            >
              <Volume2 className="w-4 h-4" />
            </button>
          )}

          {entry.inLocalPinned && !entry.inAssignedList && !entry.inOrderHistory && (
            <button
              type="button"
              onClick={() => onUnpinLocal(product.id)}
              className="hidden sm:flex p-1.5 rounded-lg text-amber-500 hover:bg-amber-50 cursor-pointer"
              title={copy.removeFromList}
              aria-label={copy.removeFromList}
            >
              <Star className="w-3.5 h-3.5 fill-amber-400" />
            </button>
          )}

          {outOfStock ? (
            <span className="px-2.5 py-1.5 rounded-lg bg-slate-200 text-slate-500 text-[11px] font-bold">
              {copy.outBadge}
            </span>
          ) : qtyInCart > 0 ? (
            <div className="flex items-center gap-1 bg-white border-2 border-[#059669] rounded-xl p-0.5 min-h-[44px]">
              <button
                type="button"
                onClick={() =>
                  onChangeQty(product.id, qtyInCart <= product.moq ? 0 : qtyInCart - 1)
                }
                className="w-9 h-9 rounded-lg hover:bg-slate-100 text-[#0F2942] flex items-center justify-center cursor-pointer"
                aria-label={copy.decreaseQty}
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="w-7 text-center text-sm font-extrabold text-[#0F2942] tabular-nums">
                {qtyInCart}
              </span>
              <button
                type="button"
                disabled={qtyInCart >= product.stockQuantity}
                onClick={() => onChangeQty(product.id, qtyInCart + 1)}
                className="w-9 h-9 rounded-lg bg-[#059669] hover:bg-[#047857] disabled:opacity-40 text-white flex items-center justify-center cursor-pointer"
                aria-label={copy.increaseQty}
              >
                <Plus className="w-4 h-4" />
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
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-extrabold cursor-pointer min-h-[44px] tabular-nums"
              data-testid={`kitchen-add-${product.sku}`}
            >
              <Plus className="w-4 h-4" />
              <span>{entry.defaultQty > 1 ? `${entry.defaultQty}` : copy.addBtn}</span>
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
                  ? copy.kitchenSheetRestaurantTitle(restaurantName)
                  : copy.kitchenSheetTitle}
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-white/15 text-[#34D399] text-[11px] font-extrabold tabular-nums">
                {copy.itemsCountLabel(entries.length)}
              </span>
            </div>
            <p className="text-[11px] text-white/75 truncate">
              {totalOrders > 0
                ? copy.kitchenAutoRanked(totalOrders)
                : copy.kitchenEssentialsSub}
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
            <span>{copy.pasteShort}</span>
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
                  <span>{copy.fillDailyDone}</span>
                </>
              ) : (
                <>
                  <Zap className="w-4 h-4" />
                  <span>
                    {copy.fillDaily} ({inStockDaily.length})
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
                {copy.fillFull} ({inStockEntries.length})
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
                <span>{copy.fillFullDone}</span>
              </>
            ) : (
              <>
                <Zap className="w-4 h-4" />
                <span>
                  {copy.fillFull} ({inStockEntries.length})
                </span>
              </>
            )}
          </button>
        )}

        {lastOrder && (
          <button
            type="button"
            onClick={handleRepeatLast}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border-2 border-amber-300 text-[#0F2942] text-xs sm:text-sm font-extrabold cursor-pointer min-h-[48px]"
            data-testid="repeat-last-order-inline-btn"
          >
            {filledFeedback === 'repeat' ? (
              <CheckCircle2 className="w-4 h-4 text-[#059669]" />
            ) : (
              <RotateCcw className="w-4 h-4 text-amber-600" />
            )}
            <span>
              {copy.repeatLastBtn(formatShopperPrice(lastOrder.grandTotal, activeLang))}
            </span>
          </button>
        )}
      </div>

      {/* Standing Weekly Templates */}
      {(sortedTemplates.length > 0 || onSaveTemplate) && (
        <div className="px-3.5 sm:px-5 pb-3 bg-[#F8FAFC] border-b border-slate-200">
          {renderTemplatesStrip()}
        </div>
      )}

      {/* Expandable Compact Order Sheet */}
      {expanded && (
        <div className="p-3.5 sm:p-4 space-y-4">
          {hasFrequencyTiers ? (
            tierGroups.map((group) => {
              const meta = TIER_META[group.tier];
              const tierTitle =
                group.tier === 'daily'
                  ? copy.tierDaily
                  : group.tier === 'regular'
                    ? copy.tierRegular
                    : copy.tierOccasional;
              const tierDesc =
                group.tier === 'daily'
                  ? copy.tierDailyDesc
                  : group.tier === 'regular'
                    ? copy.tierRegularDesc
                    : copy.tierOccasionalDesc;
              return (
                <div key={group.tier} className="space-y-2">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} />
                      <h3 className="text-xs sm:text-sm font-extrabold text-[#0F2942]">
                        {tierTitle}
                      </h3>
                      <span className="text-[11px] font-bold text-slate-400 tabular-nums">
                        ({group.items.length})
                      </span>
                    </div>
                    <span className="hidden sm:inline text-[11px] text-slate-500">
                      {tierDesc}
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
                  {copy.inCartUnitsLabel(cartCount)}
                </span>
                <span className="font-extrabold text-[#0F2942] tabular-nums">
                  {formatShopperPrice(cartSubtotal, activeLang)}
                </span>
              </div>
              <button
                type="button"
                onClick={onProceedCheckout}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] text-white text-xs sm:text-sm font-extrabold cursor-pointer min-h-[44px]"
                data-testid="kitchen-sheet-checkout-btn"
              >
                <span>{copy.proceedCheckout}</span>
                <DirArrow className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
