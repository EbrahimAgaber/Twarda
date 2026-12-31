import React, { useEffect, useState } from 'react';
import { Minus, Plus, Star, Volume2 } from 'lucide-react';
import type { Lang, WholesaleProduct } from '../../types/tawrida';
import {
  getEffectivePrice,
  normalizeArabicDigits,
  sanitizeBulkTiers,
} from '../../utils/tawridaLogic';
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
  getLocalizedPackSpec,
  getLocalizedProductName,
  getLocalizedUnitLabel,
} from '../../utils/productI18n';
import {
  resolveCategoryFallbackImage,
  resolveSafeProductImageUrl,
} from '../../utils/firestoreSanitizers';

interface WholesaleCompactRowProps {
  product: WholesaleProduct;
  qtyInCart: number;
  isPinned?: boolean;
  lang: Lang;
  shopperLang?: ShopperLang;
  onAdd: (productId: string) => void;
  onChangeQty: (productId: string, nextQty: number) => void;
  onTogglePin?: (productId: string) => void;
}

function focusAdjacentSheetInput(current: HTMLInputElement, direction: 1 | -1): void {
  const inputs = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[data-sheet-qty-input="true"]:not(:disabled)')
  );
  const idx = inputs.indexOf(current);
  if (idx === -1) return;
  const target = inputs[idx + direction];
  if (target) {
    target.focus();
    target.select();
    target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

/**
 * Compact Quick Order Sheet row designed for ultra-fast B2B kitchen procurement:
 * supports tappable photo, audio read-aloud, direct numeric bulk entry,
 * Enter/Arrow navigation across rows, mobile +5/+10 bumps, and 1-tap Star/Pin.
 */
export const WholesaleCompactRow: React.FC<WholesaleCompactRowProps> = React.memo(
  ({ product, qtyInCart, isPinned = false, lang, shopperLang, onAdd, onChangeQty, onTogglePin }) => {
    const activeLang: ShopperLang = shopperLang || lang;
    const copy = getShopperCopy(activeLang);
    const outOfStock = !product.inStock || product.stockQuantity <= 0;
    const isLowStock = !outOfStock && product.stockQuantity <= 10;
    const unitLabel = getLocalizedUnitLabel(product, activeLang);
    const title = getLocalizedProductName(product, activeLang);
    const packSpec = getLocalizedPackSpec(product, activeLang);
    const effectivePrice = getEffectivePrice(product, Math.max(1, qtyInCart));
    const hasSale = effectivePrice < product.price;
    const tiers = sanitizeBulkTiers(product.bulkTiers);
    const stepSize = Math.max(1, product.step || 1);
    const lineSubtotal = Math.round(effectivePrice * qtyInCart * 100) / 100;
    const canSpeak = isSpeechSynthesisSupported();

    const [draftQty, setDraftQty] = useState<string>(qtyInCart > 0 ? String(qtyInCart) : '');
    const [isFocused, setIsFocused] = useState(false);

    useEffect(() => {
      if (!isFocused) {
        setDraftQty(qtyInCart > 0 ? String(qtyInCart) : '');
      }
    }, [qtyInCart, isFocused]);

    const commitQuantity = (raw: string) => {
      const normalized = normalizeArabicDigits(raw).replace(/[^\d]/g, '');
      if (!normalized) {
        onChangeQty(product.id, 0);
        setDraftQty('');
        return;
      }
      const parsed = parseInt(normalized, 10);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        onChangeQty(product.id, 0);
        setDraftQty('');
        return;
      }
      const clamped = Math.min(product.stockQuantity, Math.max(product.moq, parsed));
      onChangeQty(product.id, clamped);
      setDraftQty(String(clamped));
    };

    const handleDecrement = () => {
      if (qtyInCart <= product.moq) {
        onChangeQty(product.id, 0);
      } else {
        onChangeQty(product.id, Math.max(product.moq, qtyInCart - stepSize));
      }
    };

    const handleBump = (delta: number) => {
      if (outOfStock) return;
      if (qtyInCart <= 0) {
        const startQty = Math.min(product.stockQuantity, Math.max(product.moq, delta));
        onChangeQty(product.id, startQty);
      } else {
        onChangeQty(product.id, Math.min(product.stockQuantity, qtyInCart + delta));
      }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault();
        commitQuantity(draftQty);
        focusAdjacentSheetInput(e.currentTarget, 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        commitQuantity(draftQty);
        focusAdjacentSheetInput(e.currentTarget, -1);
      }
    };

    const canBump5 = !outOfStock && product.stockQuantity >= 5 && qtyInCart < product.stockQuantity;
    const canBump10 = !outOfStock && product.stockQuantity >= 10 && qtyInCart < product.stockQuantity;

    return (
      <article
        className={`tawrida-card bg-white rounded-xl px-2.5 sm:px-3 py-2.5 flex items-center justify-between gap-2 transition-colors ${
          qtyInCart > 0
            ? 'border-2 border-[#059669] bg-emerald-50/40'
            : 'border border-slate-200 hover:border-slate-300'
        }`}
        data-testid={`compact-row-${product.sku}`}
      >
        {/* Tappable Thumbnail + Text */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            disabled={outOfStock}
            onClick={() => (qtyInCart > 0 ? handleBump(stepSize) : onAdd(product.id))}
            className="relative w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-slate-100 overflow-hidden shrink-0 cursor-pointer disabled:cursor-default focus:outline-none focus-visible:ring-2 focus-visible:ring-[#059669]"
            aria-label={`${copy.addBtn} ${title}`}
          >
            <img
              src={resolveSafeProductImageUrl(product.imageUrl, product.category)}
              alt={title}
              loading="lazy"
              decoding="async"
              fetchPriority="low"
              width={56}
              height={56}
              onError={(e) => {
                const img = e.currentTarget;
                if (!img.dataset.fallbackApplied) {
                  img.dataset.fallbackApplied = '1';
                  img.src = resolveCategoryFallbackImage(product.category);
                }
              }}
              className={`w-full h-full object-cover ${outOfStock ? 'grayscale opacity-60' : ''}`}
            />
            {qtyInCart > 0 && !outOfStock && (
              <span className="absolute bottom-0.5 end-0.5 px-1.5 py-0.5 rounded-md bg-[#059669] text-white text-[10px] font-extrabold tabular-nums border border-white">
                ×{qtyInCart}
              </span>
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <h3 className="text-[13px] sm:text-sm font-extrabold text-[#0F172A] leading-snug truncate">
                {title}
              </h3>
              {isLowStock && (
                <span className="text-[10px] font-bold text-[#B45309] shrink-0 tabular-nums">
                  {copy.onlyLeft(product.stockQuantity)}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap text-[11px] sm:text-xs text-slate-600 mt-0.5 tabular-nums">
              <span className="font-extrabold text-[#0F2942]">
                {formatShopperPrice(effectivePrice, activeLang)}
              </span>
              {hasSale && (
                <span className="text-[10px] text-slate-400 line-through">
                  {Number.isInteger(product.price) ? product.price : product.price.toFixed(2)}
                </span>
              )}
              <span className="font-bold text-[#059669]">/ {unitLabel}</span>
              {packSpec && (
                <>
                  <span className="text-slate-300 hidden sm:inline">·</span>
                  <span className="truncate max-w-[100px] sm:max-w-[160px] text-slate-500 hidden sm:inline">
                    {packSpec}
                  </span>
                </>
              )}
              {product.moq > 1 && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="text-[#0F2942] font-semibold">
                    {copy.moqLabel(product.moq)}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
              {tiers.length > 0 && (
                <p className="text-[10px] font-bold text-[#059669] truncate tabular-nums">
                  {`${copy.bulkPrefix} ${tiers
                    .map((t) => `${t.minQty}+ · ${formatShopperPrice(t.unitPrice, activeLang)}`)
                    .join(' · ')}`}
                </p>
              )}
              {qtyInCart > 0 && (
                <span
                  className="text-[10px] font-extrabold text-[#0F2942] bg-emerald-100/90 px-1.5 py-0.5 rounded tabular-nums"
                  data-testid={`line-subtotal-${product.sku}`}
                >
                  {copy.lineLabel(formatShopperPrice(lineSubtotal, activeLang))}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right Actions: Speak + Pin + Bulk Bump Chips + Inline Sheet Quantity Input */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {canSpeak && (
            <button
              type="button"
              onClick={() => speakText(formatSpokenProduct(product, effectivePrice, activeLang), activeLang)}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center border border-slate-200 bg-[#F8FAFC] hover:bg-emerald-50 hover:border-[#059669] text-[#0F2942] hover:text-[#059669] transition-colors cursor-pointer shrink-0"
              title={copy.hearItem}
              aria-label={copy.hearItem}
              data-testid={`speak-row-${product.sku}`}
            >
              <Volume2 className="w-4 h-4" />
            </button>
          )}

          {onTogglePin && (
            <button
              type="button"
              onClick={() => onTogglePin(product.id)}
              className={`hidden sm:flex w-9 h-9 rounded-lg items-center justify-center border transition-colors cursor-pointer shrink-0 ${
                isPinned
                  ? 'bg-amber-50 border-amber-300 text-amber-500'
                  : 'bg-[#F8FAFC] border-slate-200 text-slate-400 hover:text-amber-500 hover:border-amber-200'
              }`}
              title={isPinned ? copy.pinRemove : copy.pinAdd}
              aria-label={isPinned ? copy.pinRemove : copy.pinAdd}
              data-testid={`pin-btn-${product.sku}`}
            >
              <Star className={`w-4 h-4 ${isPinned ? 'fill-amber-400' : ''}`} />
            </button>
          )}

          {outOfStock ? (
            <span className="px-2.5 py-2 rounded-xl bg-slate-100 text-slate-400 text-[11px] font-bold">
              {copy.outBadge}
            </span>
          ) : (
            <div className="flex items-center gap-1">
              {canBump5 && (
                <button
                  type="button"
                  onClick={() => handleBump(5)}
                  className="inline-flex items-center justify-center h-9 px-2 rounded-lg bg-[#F8FAFC] hover:bg-emerald-50 border border-slate-200 hover:border-[#059669] text-[11px] font-extrabold text-[#0F2942] hover:text-[#059669] tabular-nums transition-colors cursor-pointer"
                  aria-label={`${copy.addBtn} 5`}
                  data-testid={`bump5-btn-${product.sku}`}
                >
                  +5
                </button>
              )}
              {canBump10 && (
                <button
                  type="button"
                  onClick={() => handleBump(10)}
                  className="hidden md:inline-flex items-center justify-center h-9 px-2 rounded-lg bg-[#F8FAFC] hover:bg-emerald-50 border border-slate-200 hover:border-[#059669] text-[11px] font-extrabold text-[#0F2942] hover:text-[#059669] tabular-nums transition-colors cursor-pointer"
                  aria-label={`${copy.addBtn} 10`}
                  data-testid={`bump10-btn-${product.sku}`}
                >
                  +10
                </button>
              )}

              <div
                className={`flex items-center gap-0.5 rounded-xl p-0.5 min-h-[42px] border transition-colors ${
                  qtyInCart > 0
                    ? 'bg-white border-[#059669]'
                    : 'bg-[#F8FAFC] border-slate-200 hover:border-slate-300'
                }`}
              >
                <button
                  type="button"
                  onClick={handleDecrement}
                  disabled={qtyInCart <= 0}
                  className="w-8 h-9 sm:w-9 rounded-lg hover:bg-slate-100 disabled:opacity-30 text-[#0F2942] flex items-center justify-center cursor-pointer disabled:cursor-default shrink-0"
                  aria-label={copy.decreaseQty}
                >
                  <Minus className="w-4 h-4" />
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={draftQty}
                  placeholder="0"
                  data-sheet-qty-input="true"
                  data-testid={`sheet-qty-input-${product.sku}`}
                  aria-label={`${copy.qtyLabel} ${title}`}
                  onFocus={(e) => {
                    setIsFocused(true);
                    e.currentTarget.select();
                  }}
                  onBlur={() => {
                    setIsFocused(false);
                    commitQuantity(draftQty);
                  }}
                  onKeyDown={handleKeyDown}
                  onChange={(e) => {
                    const cleaned = normalizeArabicDigits(e.target.value).replace(/[^\d]/g, '');
                    setDraftQty(cleaned);
                    if (!cleaned) {
                      onChangeQty(product.id, 0);
                      return;
                    }
                    const parsed = parseInt(cleaned, 10);
                    if (Number.isFinite(parsed) && parsed >= product.moq) {
                      onChangeQty(product.id, Math.min(product.stockQuantity, parsed));
                    }
                  }}
                  className={`w-10 sm:w-11 text-center text-sm font-extrabold tabular-nums bg-transparent focus:bg-white focus:outline-none rounded py-1 ${
                    qtyInCart > 0 ? 'text-[#0F2942]' : 'text-slate-500 placeholder:text-slate-400'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => (qtyInCart > 0 ? handleBump(stepSize) : onAdd(product.id))}
                  disabled={qtyInCart >= product.stockQuantity}
                  className="w-8 h-9 sm:w-9 rounded-lg bg-[#059669] hover:bg-[#047857] disabled:opacity-40 text-white flex items-center justify-center cursor-pointer shrink-0"
                  aria-label={copy.increaseQty}
                  data-testid={`add-btn-${product.sku}`}
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </article>
    );
  }
);

WholesaleCompactRow.displayName = 'WholesaleCompactRow';
