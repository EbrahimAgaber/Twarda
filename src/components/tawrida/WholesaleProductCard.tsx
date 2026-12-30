import React from 'react';
import { Minus, Plus, Star } from 'lucide-react';
import {
  type Lang,
  type WholesaleProduct,
} from '../../types/tawrida';
import { formatSAR, getEffectivePrice, sanitizeBulkTiers } from '../../utils/tawridaLogic';

interface WholesaleProductCardProps {
  product: WholesaleProduct;
  categoryLabel?: string;
  qtyInCart: number;
  isPinned?: boolean;
  lang: Lang;
  onAdd: (productId: string) => void;
  onChangeQty: (productId: string, nextQty: number) => void;
  onTogglePin?: (productId: string) => void;
}

const ProductImage: React.FC<{
  src: string;
  alt: string;
  outOfStock: boolean;
  isPinned?: boolean;
  lang: Lang;
  onTogglePin?: () => void;
}> = React.memo(({ src, alt, outOfStock, isPinned, lang, onTogglePin }) => (
  <div className="relative aspect-[4/3] w-full bg-slate-100 overflow-hidden rounded-t-xl">
    <img
      src={src || '/images/catalog/takeaway-packaging.jpg'}
      alt={alt}
      loading="lazy"
      decoding="async"
      fetchPriority="low"
      width={400}
      height={300}
      onError={(e) => {
        const img = e.currentTarget;
        if (!img.dataset.fallbackApplied) {
          img.dataset.fallbackApplied = '1';
          img.src = '/images/catalog/takeaway-packaging.jpg';
        }
      }}
      className={`w-full h-full object-cover ${outOfStock ? 'grayscale opacity-60' : ''}`}
    />
    {onTogglePin && (
      <button
        type="button"
        onClick={onTogglePin}
        className={`absolute top-2 end-2 w-8 h-8 rounded-full flex items-center justify-center border shadow-xs transition-colors cursor-pointer ${
          isPinned
            ? 'bg-amber-50 border-amber-300 text-amber-500'
            : 'bg-white/90 border-slate-200 text-slate-400 hover:text-amber-500'
        }`}
        title={
          isPinned
            ? lang === 'ar'
              ? 'إزالة من قائمتي السريعة'
              : 'Remove from My Kitchen Sheet'
            : lang === 'ar'
              ? 'حفظ في قائمتي السريعة'
              : 'Save to My Kitchen Sheet'
        }
        aria-label={
          isPinned
            ? lang === 'ar'
              ? 'إزالة من قائمتي السريعة'
              : 'Remove from My Kitchen Sheet'
            : lang === 'ar'
              ? 'حفظ في قائمتي السريعة'
              : 'Save to My Kitchen Sheet'
        }
      >
        <Star className={`w-4 h-4 ${isPinned ? 'fill-amber-400' : ''}`} />
      </button>
    )}
  </div>
));

ProductImage.displayName = 'ProductImage';

/**
 * High-performance B2B wholesale product card:
 * - React.memo prevents re-renders when sibling items change
 * - content-visibility: auto via .tawrida-card for smooth low-end Android scrolling
 * - ZERO animate-pulse, animate-bounce, or backdrop-blur
 * - Unboxed metadata with middot separators (zero pill clutter)
 */
export const WholesaleProductCard: React.FC<WholesaleProductCardProps> = React.memo(
  ({ product, categoryLabel, qtyInCart, isPinned = false, lang, onAdd, onChangeQty, onTogglePin }) => {
    const outOfStock = !product.inStock || product.stockQuantity <= 0;
    const isLowStock = !outOfStock && product.stockQuantity <= 10;
    const unitLabel = lang === 'ar' ? product.unitLabelAr : product.unitLabelEn;
    const shortCatAr: Record<string, string> = {
      disposables: 'التغليف',
      cleaning: 'المنظفات',
      produce: 'خضار وفواكه',
    };
    const shortCatEn: Record<string, string> = {
      disposables: 'Packaging',
      cleaning: 'Cleaning',
      produce: 'Produce',
    };
    const catLabel =
      categoryLabel ||
      (lang === 'ar'
        ? shortCatAr[product.category] || product.category
        : shortCatEn[product.category] || product.category);
    const title = lang === 'ar' ? product.nameAr : product.nameEn;
    const packSpec = lang === 'ar' ? product.packSpecsAr : product.packSpecsEn;
    const baseEffectivePrice = getEffectivePrice(product, 1);
    const effectivePrice = getEffectivePrice(product, Math.max(1, qtyInCart));
    const hasSale = effectivePrice < product.price;
    const bulkTierApplied = qtyInCart >= 2 && effectivePrice < baseEffectivePrice;
    const tiers = sanitizeBulkTiers(product.bulkTiers);

    const handleDecrement = () => {
      if (qtyInCart <= product.moq) {
        onChangeQty(product.id, 0);
      } else {
        onChangeQty(product.id, qtyInCart - 1);
      }
    };

    const handleIncrement = () => {
      if (qtyInCart < product.stockQuantity) {
        onChangeQty(product.id, qtyInCart + 1);
      }
    };

    return (
      <article
        className="tawrida-card bg-white border border-slate-200 rounded-xl flex flex-col justify-between transition-colors hover:border-slate-300"
        data-testid={`product-card-${product.sku}`}
      >
        <div>
          <ProductImage
            src={product.imageUrl}
            alt={title}
            outOfStock={outOfStock}
            isPinned={isPinned}
            lang={lang}
            onTogglePin={onTogglePin ? () => onTogglePin(product.id) : undefined}
          />

          <div className="p-3 sm:p-3.5 space-y-1.5">
            {/* Unboxed metadata line */}
            <div className="flex items-center justify-between gap-1.5 text-[11px] font-semibold text-slate-500">
              <span className="truncate">
                <span>{catLabel}</span>
                <span className="mx-1 text-slate-300">·</span>
                <bdi dir="ltr" className="font-latin uppercase text-[10px] sm:text-[11px]">
                  {product.sku}
                </bdi>
              </span>
              {isLowStock && (
                <span className="text-[#B45309] font-bold shrink-0 tabular-nums">
                  {lang === 'ar' ? `بقي ${product.stockQuantity}` : `${product.stockQuantity} left`}
                </span>
              )}
              {outOfStock && (
                <span className="text-rose-700 font-bold shrink-0">
                  {lang === 'ar' ? 'نفد' : 'Out'}
                </span>
              )}
            </div>

            {/* Product Name */}
            <h3 className="text-[14px] sm:text-[15px] font-bold text-[#0F172A] leading-snug line-clamp-2 min-h-[2.5rem]">
              {title}
            </h3>

            {/* Wholesale Pack Specs & MOQ */}
            <p className="text-xs text-slate-600 leading-relaxed line-clamp-1">
              {packSpec}
              {product.moq > 1 && (
                <>
                  <span className="mx-1 text-slate-300">·</span>
                  <span className="text-[#0F2942] font-semibold tabular-nums">
                    {lang === 'ar' ? `أدنى طلب ${product.moq}` : `MOQ ${product.moq}`}
                  </span>
                </>
              )}
            </p>

            {/* Compact Bulk Volume Tier Hint (no pill clutter) */}
            {tiers.length > 0 && (
              <p
                className="text-[11px] font-bold text-[#059669] tabular-nums line-clamp-1"
                data-testid={`bulk-tier-hint-${product.sku}`}
              >
                {bulkTierApplied
                  ? lang === 'ar'
                    ? `تم تطبيق سعر الكمية (${formatSAR(effectivePrice, 'ar')})`
                    : `Bulk rate applied (${formatSAR(effectivePrice, 'en')})`
                  : lang === 'ar'
                    ? `سعر الجملة: ${tiers.map((t) => `${t.minQty}+ بـ ${t.unitPrice}`).join(' · ')} ر.س`
                    : `Bulk: ${tiers.map((t) => `${t.minQty}+ @ ${t.unitPrice}`).join(' · ')} SAR`}
              </p>
            )}
          </div>
        </div>

        {/* Price + Action Footer */}
        <div className="px-3 sm:px-3.5 pb-3.5 pt-2 border-t border-slate-100 space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1.5">
              <span className="text-base sm:text-lg font-extrabold text-[#0F172A] tabular-nums">
                {formatSAR(effectivePrice, lang)}
              </span>
              {hasSale && (
                <span className="text-xs text-slate-400 line-through tabular-nums">
                  {Number.isInteger(product.price) ? product.price : product.price.toFixed(2)}
                </span>
              )}
            </div>
            <span className="text-xs font-bold text-[#059669]">/ {unitLabel}</span>
          </div>

          {outOfStock ? (
            <button
              type="button"
              disabled
              className="w-full py-2.5 rounded-xl bg-slate-100 text-slate-400 text-xs sm:text-sm font-bold cursor-not-allowed min-h-[44px]"
            >
              {lang === 'ar' ? 'غير متوفر حالياً' : 'Currently Out of Stock'}
            </button>
          ) : qtyInCart > 0 ? (
            <div className="flex items-center justify-between gap-1 bg-[#F8FAFC] border border-[#059669] rounded-xl p-1 min-h-[44px]">
              <button
                type="button"
                onClick={handleDecrement}
                className="w-10 h-9 rounded-lg bg-white hover:bg-slate-100 text-[#0F2942] flex items-center justify-center border border-slate-200 cursor-pointer shrink-0"
                aria-label={lang === 'ar' ? 'إنقاص الكمية' : 'Decrease quantity'}
              >
                <Minus className="w-4 h-4" />
              </button>
              <div className="text-center leading-tight flex-1 min-w-0">
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={product.stockQuantity}
                  value={qtyInCart}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    if (!Number.isFinite(parsed) || parsed <= 0) {
                      onChangeQty(product.id, 0);
                    } else {
                      onChangeQty(product.id, Math.min(product.stockQuantity, parsed));
                    }
                  }}
                  aria-label={lang === 'ar' ? 'الكمية' : 'Quantity'}
                  className="w-14 mx-auto block text-center text-sm font-extrabold text-[#0F2942] tabular-nums bg-transparent focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#059669] rounded"
                />
                <span className="block text-[10px] font-semibold text-slate-500">{unitLabel}</span>
              </div>
              <button
                type="button"
                onClick={handleIncrement}
                disabled={qtyInCart >= product.stockQuantity}
                className="w-10 h-9 rounded-lg bg-[#059669] hover:bg-[#047857] disabled:opacity-40 text-white flex items-center justify-center cursor-pointer shrink-0"
                aria-label={lang === 'ar' ? 'زيادة الكمية' : 'Increase quantity'}
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onAdd(product.id)}
              className="w-full py-2.5 px-3 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer min-h-[44px]"
              data-testid={`add-btn-${product.sku}`}
            >
              <Plus className="w-4 h-4" />
              <span>
                {lang === 'ar'
                  ? product.moq > 1
                    ? `إضافة (${product.moq} ${unitLabel})`
                    : `أضف ${unitLabel}`
                  : product.moq > 1
                    ? `Add (${product.moq} ${unitLabel})`
                    : `Add ${unitLabel}`}
              </span>
            </button>
          )}
        </div>
      </article>
    );
  }
);

WholesaleProductCard.displayName = 'WholesaleProductCard';
