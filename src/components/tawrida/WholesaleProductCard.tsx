import React from 'react';
import { Minus, Plus, Star, Volume2 } from 'lucide-react';
import {
  type Lang,
  type WholesaleProduct,
} from '../../types/tawrida';
import { getEffectivePrice, sanitizeBulkTiers } from '../../utils/tawridaLogic';
import {
  formatSpokenProduct,
  isSpeechSynthesisSupported,
  speakText,
} from '../../utils/voiceAssist';
import {
  formatShopperPrice,
  getShopperCopy,
  type ShopperLang,
} from '../../utils/shopperI18n';
import {
  getLocalizedCategoryLabel,
  getLocalizedPackSpec,
  getLocalizedProductName,
  getLocalizedUnitLabel,
} from '../../utils/productI18n';
import {
  resolveCategoryFallbackImage,
  resolveSafeProductImageUrl,
} from '../../utils/firestoreSanitizers';

interface WholesaleProductCardProps {
  product: WholesaleProduct;
  categoryLabel?: string;
  qtyInCart: number;
  isPinned?: boolean;
  easyMode?: boolean;
  lang: Lang;
  shopperLang?: ShopperLang;
  onAdd: (productId: string) => void;
  onChangeQty: (productId: string, nextQty: number) => void;
  onTogglePin?: (productId: string) => void;
}

const ProductImage: React.FC<{
  src: string;
  category?: string;
  alt: string;
  sku: string;
  qtyInCart: number;
  outOfStock: boolean;
  isPinned?: boolean;
  easyMode?: boolean;
  lang: ShopperLang;
  outBadgeText: string;
  canSpeak: boolean;
  onImageTap?: () => void;
  onSpeak?: () => void;
  onTogglePin?: () => void;
}> = React.memo(
  ({
    src,
    category,
    alt,
    sku,
    qtyInCart,
    outOfStock,
    isPinned,
    easyMode = false,
    lang,
    outBadgeText,
    canSpeak,
    onImageTap,
    onSpeak,
    onTogglePin,
  }) => (
    <div
      className={`relative w-full bg-slate-100 overflow-hidden rounded-t-xl ${
        easyMode ? 'aspect-square sm:aspect-[4/3]' : 'aspect-[4/3]'
      }`}
    >
      <button
        type="button"
        disabled={outOfStock || !onImageTap}
        onClick={onImageTap}
        className={`block w-full h-full text-start focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#059669] ${
          !outOfStock && onImageTap ? 'cursor-pointer active:opacity-90' : 'cursor-default'
        }`}
        aria-label={
          outOfStock
            ? `${alt} — ${getShopperCopy(lang).outBadge}`
            : `${getShopperCopy(lang).addBtn} ${alt}`
        }
        data-testid={`product-image-tap-${sku}`}
      >
        <img
          src={resolveSafeProductImageUrl(src, category)}
          alt={alt}
          loading="lazy"
          decoding="async"
          fetchPriority="low"
          width={400}
          height={400}
          onError={(e) => {
            const img = e.currentTarget;
            if (!img.dataset.fallbackApplied) {
              img.dataset.fallbackApplied = '1';
              img.src = resolveCategoryFallbackImage(category);
            }
          }}
          className={`w-full h-full object-cover ${outOfStock ? 'grayscale opacity-55' : ''}`}
        />

        {/* Selected quantity badge overlay inside photo */}
        {qtyInCart > 0 && !outOfStock && (
          <div className="pointer-events-none absolute inset-0 bg-[#059669]/18 flex items-end justify-start p-2">
            <span
              className={`inline-flex items-center justify-center rounded-xl bg-[#059669] text-white font-extrabold tabular-nums shadow-md border-2 border-white ${
                easyMode ? 'min-w-[44px] h-11 px-2.5 text-lg' : 'min-w-[34px] h-8 px-2 text-sm'
              }`}
              data-testid={`product-qty-badge-${sku}`}
            >
              ×{qtyInCart}
            </span>
          </div>
        )}

        {/* Out of stock clear visual stamp */}
        {outOfStock && (
          <div className="pointer-events-none absolute inset-0 bg-slate-900/35 flex items-center justify-center">
            <span className="px-3 py-1.5 rounded-xl bg-rose-700 text-white text-xs sm:text-sm font-extrabold border border-white/70">
              {outBadgeText}
            </span>
          </div>
        )}
      </button>

      {/* Top-Start: Audio Read-Aloud Button */}
      {canSpeak && onSpeak && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSpeak();
          }}
          className={`absolute top-2 start-2 rounded-full flex items-center justify-center border shadow-xs transition-colors cursor-pointer bg-white/95 border-slate-200 text-[#0F2942] hover:bg-emerald-50 hover:border-[#059669] hover:text-[#059669] ${
            easyMode ? 'w-10 h-10' : 'w-8 h-8'
          }`}
          title={getShopperCopy(lang).hearItem}
          aria-label={getShopperCopy(lang).hearItem}
          data-testid={`speak-product-${sku}`}
        >
          <Volume2 className={easyMode ? 'w-5 h-5' : 'w-4 h-4'} />
        </button>
      )}

      {/* Top-End: Pin / Star */}
      {onTogglePin && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onTogglePin();
          }}
          className={`absolute top-2 end-2 rounded-full flex items-center justify-center border shadow-xs transition-colors cursor-pointer ${
            easyMode ? 'w-10 h-10' : 'w-8 h-8'
          } ${
            isPinned
              ? 'bg-amber-50 border-amber-300 text-amber-500'
              : 'bg-white/95 border-slate-200 text-slate-400 hover:text-amber-500'
          }`}
          title={isPinned ? getShopperCopy(lang).pinRemove : getShopperCopy(lang).pinAdd}
          aria-label={isPinned ? getShopperCopy(lang).pinRemove : getShopperCopy(lang).pinAdd}
        >
          <Star className={`${easyMode ? 'w-5 h-5' : 'w-4 h-4'} ${isPinned ? 'fill-amber-400' : ''}`} />
        </button>
      )}
    </div>
  )
);

ProductImage.displayName = 'ProductImage';

/**
 * High-performance B2B wholesale product card:
 * - React.memo prevents re-renders when sibling items change
 * - content-visibility: auto via .tawrida-card for smooth low-end Android scrolling
 * - ZERO animate-pulse, animate-bounce, or backdrop-blur
 * - Supports Easy Visual Mode (larger photo tap-to-add, audio read-aloud, huge + / +5 / - controls)
 */
export const WholesaleProductCard: React.FC<WholesaleProductCardProps> = React.memo(
  ({
    product,
    categoryLabel,
    qtyInCart,
    isPinned = false,
    easyMode = false,
    lang,
    shopperLang,
    onAdd,
    onChangeQty,
    onTogglePin,
  }) => {
    const activeLang: ShopperLang = shopperLang || lang;
    const copy = getShopperCopy(activeLang);
    const outOfStock = !product.inStock || product.stockQuantity <= 0;
    const isLowStock = !outOfStock && product.stockQuantity <= 10;
    const unitLabel = getLocalizedUnitLabel(product, activeLang);
    const catLabel =
      categoryLabel || getLocalizedCategoryLabel(product.category, undefined, activeLang);
    const title = getLocalizedProductName(product, activeLang);
    const packSpec = getLocalizedPackSpec(product, activeLang);
    const baseEffectivePrice = getEffectivePrice(product, 1);
    const effectivePrice = getEffectivePrice(product, Math.max(1, qtyInCart));
    const hasSale = effectivePrice < product.price;
    const bulkTierApplied = qtyInCart >= 2 && effectivePrice < baseEffectivePrice;
    const tiers = sanitizeBulkTiers(product.bulkTiers);
    const canSpeak = isSpeechSynthesisSupported();
    const canBump5 = !outOfStock && product.stockQuantity >= 5 && qtyInCart < product.stockQuantity;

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

    const handleBump5 = () => {
      if (outOfStock) return;
      if (qtyInCart <= 0) {
        onChangeQty(product.id, Math.min(product.stockQuantity, Math.max(product.moq, 5)));
      } else {
        onChangeQty(product.id, Math.min(product.stockQuantity, qtyInCart + 5));
      }
    };

    const handleImageTap = () => {
      if (outOfStock) return;
      if (qtyInCart > 0) {
        handleIncrement();
      } else {
        onAdd(product.id);
      }
    };

    const handleSpeak = () => {
      speakText(formatSpokenProduct(product, effectivePrice, activeLang), activeLang);
    };

    return (
      <article
        className={`tawrida-card bg-white rounded-xl flex flex-col justify-between transition-colors ${
          qtyInCart > 0
            ? 'border-2 border-[#059669] bg-emerald-50/20 shadow-xs'
            : 'border border-slate-200 hover:border-slate-300'
        }`}
        data-testid={`product-card-${product.sku}`}
      >
        <div>
          <ProductImage
            src={product.imageUrl}
            category={product.category}
            alt={title}
            sku={product.sku}
            qtyInCart={qtyInCart}
            outOfStock={outOfStock}
            isPinned={isPinned}
            easyMode={easyMode}
            lang={activeLang}
            outBadgeText={copy.outBadge}
            canSpeak={canSpeak}
            onImageTap={handleImageTap}
            onSpeak={handleSpeak}
            onTogglePin={onTogglePin ? () => onTogglePin(product.id) : undefined}
          />

          <div className={easyMode ? 'p-3 space-y-1' : 'p-3 sm:p-3.5 space-y-1.5'}>
            {/* Unboxed metadata line — hidden in Easy Mode except low stock warning */}
            {easyMode ? (
              (isLowStock || outOfStock) && (
                <div className="text-xs font-extrabold">
                  {isLowStock && (
                    <span className="text-[#B45309] tabular-nums">
                      {copy.onlyLeft(product.stockQuantity)}
                    </span>
                  )}
                  {outOfStock && <span className="text-rose-700">{copy.outBadge}</span>}
                </div>
              )
            ) : (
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
                    {copy.onlyLeft(product.stockQuantity)}
                  </span>
                )}
                {outOfStock && (
                  <span className="text-rose-700 font-bold shrink-0">
                    {copy.outBadge}
                  </span>
                )}
              </div>
            )}

            {/* Product Name */}
            <h3
              className={`font-extrabold text-[#0F172A] leading-snug line-clamp-2 ${
                easyMode
                  ? 'text-[15px] sm:text-base min-h-[2.6rem]'
                  : 'text-[14px] sm:text-[15px] font-bold min-h-[2.5rem]'
              }`}
            >
              {title}
            </h3>

            {/* Wholesale Pack Specs & MOQ — simplified in Easy Mode */}
            {!easyMode && (
              <p className="text-xs text-slate-600 leading-relaxed line-clamp-1">
                {packSpec}
                {product.moq > 1 && (
                  <>
                    <span className="mx-1 text-slate-300">·</span>
                    <span className="text-[#0F2942] font-semibold tabular-nums">
                      {copy.moqLabel(product.moq)}
                    </span>
                  </>
                )}
              </p>
            )}

            {/* Compact Bulk Volume Tier Hint (no pill clutter) */}
            {tiers.length > 0 && !easyMode && (
              <p
                className="text-[11px] font-bold text-[#059669] tabular-nums line-clamp-1"
                data-testid={`bulk-tier-hint-${product.sku}`}
              >
                {bulkTierApplied
                  ? copy.bulkRateApplied(formatShopperPrice(effectivePrice, activeLang))
                  : `${copy.bulkPrefix} ${tiers
                      .map((t) => `${t.minQty}+ · ${formatShopperPrice(t.unitPrice, activeLang)}`)
                      .join(' · ')}`}
              </p>
            )}
          </div>
        </div>

        {/* Price + Action Footer */}
        <div
          className={`border-t border-slate-100 space-y-2.5 ${
            easyMode ? 'px-3 pb-3 pt-2.5' : 'px-3 sm:px-3.5 pb-3.5 pt-2'
          }`}
        >
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1.5">
              <span
                className={`font-extrabold text-[#0F172A] tabular-nums ${
                  easyMode ? 'text-lg sm:text-xl' : 'text-base sm:text-lg'
                }`}
              >
                {formatShopperPrice(effectivePrice, activeLang)}
              </span>
              {hasSale && (
                <span className="text-xs text-slate-400 line-through tabular-nums">
                  {Number.isInteger(product.price) ? product.price : product.price.toFixed(2)}
                </span>
              )}
            </div>
            <span className={`font-bold text-[#059669] ${easyMode ? 'text-xs sm:text-sm' : 'text-xs'}`}>
              / {unitLabel}
            </span>
          </div>

          {outOfStock ? (
            <button
              type="button"
              disabled
              className={`w-full rounded-xl bg-slate-100 text-slate-400 text-xs sm:text-sm font-bold cursor-not-allowed ${
                easyMode ? 'py-3 min-h-[52px]' : 'py-2.5 min-h-[44px]'
              }`}
            >
              {copy.outOfStock}
            </button>
          ) : qtyInCart > 0 ? (
            <div className="space-y-1.5">
              <div
                className={`flex items-center justify-between gap-1 bg-white border-2 border-[#059669] rounded-xl p-1 ${
                  easyMode ? 'min-h-[52px]' : 'min-h-[44px]'
                }`}
              >
                <button
                  type="button"
                  onClick={handleDecrement}
                  className={`rounded-lg bg-slate-100 hover:bg-slate-200 text-[#0F2942] flex items-center justify-center border border-slate-200 cursor-pointer shrink-0 ${
                    easyMode ? 'w-11 h-11' : 'w-10 h-9'
                  }`}
                  aria-label={copy.decreaseQty}
                >
                  <Minus className={easyMode ? 'w-5 h-5' : 'w-4 h-4'} />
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
                    aria-label={copy.qtyLabel}
                    className={`w-14 mx-auto block text-center font-extrabold text-[#0F2942] tabular-nums bg-transparent focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#059669] rounded ${
                      easyMode ? 'text-lg' : 'text-sm'
                    }`}
                  />
                  <span className="block text-[10px] font-bold text-slate-500">{unitLabel}</span>
                </div>
                <button
                  type="button"
                  onClick={handleIncrement}
                  disabled={qtyInCart >= product.stockQuantity}
                  className={`rounded-lg bg-[#059669] hover:bg-[#047857] disabled:opacity-40 text-white flex items-center justify-center cursor-pointer shrink-0 ${
                    easyMode ? 'w-11 h-11' : 'w-10 h-9'
                  }`}
                  aria-label={copy.increaseQty}
                >
                  <Plus className={easyMode ? 'w-5 h-5' : 'w-4 h-4'} />
                </button>
              </div>

              {canBump5 && (
                <button
                  type="button"
                  onClick={handleBump5}
                  className="w-full py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[#059669] text-xs font-extrabold tabular-nums cursor-pointer min-h-[34px]"
                  data-testid={`card-bump5-${product.sku}`}
                >
                  {`+5 ${unitLabel}`}
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onAdd(product.id)}
                className={`flex-1 px-3 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  easyMode ? 'py-3 text-sm sm:text-base min-h-[52px]' : 'py-2.5 text-xs sm:text-sm min-h-[44px]'
                }`}
                data-testid={`add-btn-${product.sku}`}
              >
                <Plus className={easyMode ? 'w-5 h-5 shrink-0' : 'w-4 h-4 shrink-0'} />
                <span>
                  {easyMode
                    ? product.moq > 1
                      ? `${copy.addBtn} ${product.moq}`
                      : copy.addBtn
                    : product.moq > 1
                      ? `${copy.addBtn} (${product.moq} ${unitLabel})`
                      : `${copy.addBtn} ${unitLabel}`}
                </span>
              </button>
              {easyMode && canBump5 && (
                <button
                  type="button"
                  onClick={handleBump5}
                  className="px-3 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] text-white text-sm font-extrabold tabular-nums cursor-pointer min-h-[52px] shrink-0"
                  aria-label={`${copy.addBtn} 5`}
                  data-testid={`card-bump5-${product.sku}`}
                >
                  +5
                </button>
              )}
            </div>
          )}
        </div>
      </article>
    );
  }
);

WholesaleProductCard.displayName = 'WholesaleProductCard';
