import React from 'react';
import { Minus, Plus, Star } from 'lucide-react';
import type { Lang, WholesaleProduct } from '../../types/tawrida';
import { formatSAR, getEffectivePrice, sanitizeBulkTiers } from '../../utils/tawridaLogic';

interface WholesaleCompactRowProps {
  product: WholesaleProduct;
  qtyInCart: number;
  isPinned?: boolean;
  lang: Lang;
  onAdd: (productId: string) => void;
  onChangeQty: (productId: string, nextQty: number) => void;
  onTogglePin?: (productId: string) => void;
}

/**
 * Compact Quick Order Sheet row designed for fast B2B kitchen procurement on mobile:
 * fits 8-10 items per screen with 1-tap quantity stepper and Star/Pin to My Kitchen List.
 */
export const WholesaleCompactRow: React.FC<WholesaleCompactRowProps> = React.memo(
  ({ product, qtyInCart, isPinned = false, lang, onAdd, onChangeQty, onTogglePin }) => {
    const outOfStock = !product.inStock || product.stockQuantity <= 0;
    const isLowStock = !outOfStock && product.stockQuantity <= 10;
    const unitLabel = lang === 'ar' ? product.unitLabelAr : product.unitLabelEn;
    const title = lang === 'ar' ? product.nameAr : product.nameEn;
    const packSpec = lang === 'ar' ? product.packSpecsAr : product.packSpecsEn;
    const effectivePrice = getEffectivePrice(product, Math.max(1, qtyInCart));
    const hasSale = effectivePrice < product.price;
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
        className={`tawrida-card bg-white border rounded-xl px-2.5 sm:px-3 py-2 flex items-center justify-between gap-2.5 transition-colors ${
          qtyInCart > 0
            ? 'border-[#059669] bg-emerald-50/35'
            : 'border-slate-200 hover:border-slate-300'
        }`}
        data-testid={`compact-row-${product.sku}`}
      >
        {/* Thumbnail + Pin + Text */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="relative w-12 h-12 rounded-lg bg-slate-100 overflow-hidden shrink-0">
            <img
              src={product.imageUrl || '/images/catalog/fresh-vegetables.jpg'}
              alt={title}
              loading="lazy"
              decoding="async"
              fetchPriority="low"
              width={48}
              height={48}
              onError={(e) => {
                const img = e.currentTarget;
                if (!img.dataset.fallbackApplied) {
                  img.dataset.fallbackApplied = '1';
                  img.src = '/images/catalog/fresh-vegetables.jpg';
                }
              }}
              className={`w-full h-full object-cover ${outOfStock ? 'grayscale opacity-60' : ''}`}
            />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <h3 className="text-[13px] sm:text-sm font-extrabold text-[#0F172A] leading-snug truncate">
                {title}
              </h3>
              {isLowStock && (
                <span className="text-[10px] font-bold text-[#B45309] shrink-0 tabular-nums">
                  {lang === 'ar' ? `بقي ${product.stockQuantity}` : `${product.stockQuantity} left`}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap text-[11px] sm:text-xs text-slate-600 mt-0.5 tabular-nums">
              <span className="font-extrabold text-[#0F2942]">
                {formatSAR(effectivePrice, lang)}
              </span>
              {hasSale && (
                <span className="text-[10px] text-slate-400 line-through">
                  {Number.isInteger(product.price) ? product.price : product.price.toFixed(2)}
                </span>
              )}
              <span className="font-bold text-[#059669]">/ {unitLabel}</span>
              {packSpec && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="truncate max-w-[120px] sm:max-w-[180px] text-slate-500">
                    {packSpec}
                  </span>
                </>
              )}
              {product.moq > 1 && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="text-[#0F2942] font-semibold">
                    {lang === 'ar' ? `أدنى ${product.moq}` : `MOQ ${product.moq}`}
                  </span>
                </>
              )}
            </div>

            {tiers.length > 0 && (
              <p className="text-[10px] font-bold text-[#059669] truncate tabular-nums mt-0.5">
                {lang === 'ar'
                  ? `جملة: ${tiers.map((t) => `${t.minQty}+ بـ ${t.unitPrice}`).join(' · ')} ر.س`
                  : `Bulk: ${tiers.map((t) => `${t.minQty}+ @ ${t.unitPrice}`).join(' · ')} SAR`}
              </p>
            )}
          </div>
        </div>

        {/* Right Actions: Pin to My List + Stepper */}
        <div className="flex items-center gap-1.5 shrink-0">
          {onTogglePin && (
            <button
              type="button"
              onClick={() => onTogglePin(product.id)}
              className={`w-9 h-9 rounded-lg flex items-center justify-center border transition-colors cursor-pointer shrink-0 ${
                isPinned
                  ? 'bg-amber-50 border-amber-300 text-amber-500'
                  : 'bg-[#F8FAFC] border-slate-200 text-slate-400 hover:text-amber-500 hover:border-amber-200'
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
              data-testid={`pin-btn-${product.sku}`}
            >
              <Star className={`w-4 h-4 ${isPinned ? 'fill-amber-400' : ''}`} />
            </button>
          )}

          {outOfStock ? (
            <span className="px-2.5 py-2 rounded-xl bg-slate-100 text-slate-400 text-[11px] font-bold">
              {lang === 'ar' ? 'نفد' : 'Out'}
            </span>
          ) : qtyInCart > 0 ? (
            <div className="flex items-center gap-0.5 bg-white border border-[#059669] rounded-xl p-0.5 min-h-[38px]">
              <button
                type="button"
                onClick={handleDecrement}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 text-[#0F2942] flex items-center justify-center cursor-pointer shrink-0"
                aria-label={lang === 'ar' ? 'إنقاص الكمية' : 'Decrease quantity'}
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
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
                className="w-9 text-center text-xs sm:text-sm font-extrabold text-[#0F2942] tabular-nums bg-transparent focus:bg-white focus:outline-none rounded"
              />
              <button
                type="button"
                onClick={handleIncrement}
                disabled={qtyInCart >= product.stockQuantity}
                className="w-8 h-8 rounded-lg bg-[#059669] hover:bg-[#047857] disabled:opacity-40 text-white flex items-center justify-center cursor-pointer shrink-0"
                aria-label={lang === 'ar' ? 'زيادة الكمية' : 'Increase quantity'}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onAdd(product.id)}
              className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-extrabold transition-colors cursor-pointer min-h-[38px] shrink-0"
              data-testid={`add-btn-${product.sku}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {product.moq > 1
                  ? `${product.moq}`
                  : lang === 'ar'
                    ? 'أضف'
                    : 'Add'}
              </span>
            </button>
          )}
        </div>
      </article>
    );
  }
);

WholesaleCompactRow.displayName = 'WholesaleCompactRow';
