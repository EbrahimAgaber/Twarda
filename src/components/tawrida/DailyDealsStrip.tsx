import React, { useMemo } from 'react';
import { Flame, Minus, Plus, Star, Tag } from 'lucide-react';
import type { WholesaleProduct } from '../../types/tawrida';
import { getDailyMarketDeals } from '../../utils/tawridaLogic';
import {
  formatShopperPrice,
  getShopperCopy,
  type ShopperLang,
} from '../../utils/shopperI18n';
import {
  getLocalizedProductName,
  getLocalizedUnitLabel,
} from '../../utils/productI18n';
import {
  resolveCategoryFallbackImage,
  resolveSafeProductImageUrl,
} from '../../utils/firestoreSanitizers';

interface DailyDealsStripProps {
  products: WholesaleProduct[];
  cartMap: Record<string, number>;
  shopperLang: ShopperLang;
  onAdd: (productId: string) => void;
  onChangeQty: (productId: string, nextQty: number) => void;
}

export const DailyDealsStrip: React.FC<DailyDealsStripProps> = ({
  products,
  cartMap,
  shopperLang,
  onAdd,
  onChangeQty,
}) => {
  const copy = getShopperCopy(shopperLang);
  const deals = useMemo(() => getDailyMarketDeals(products, 10), [products]);

  if (deals.length === 0) return null;

  return (
    <section
      className="bg-white border border-amber-200/80 rounded-2xl p-3.5 sm:p-4 space-y-3"
      data-testid="daily-deals-strip"
    >
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 text-[#D97706] flex items-center justify-center shrink-0">
            <Flame className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-[#0F2942] truncate">
              {copy.dealsTitle}
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-600 truncate">
              {copy.dealsSubtitle}
            </p>
          </div>
        </div>
        <span className="px-2 py-0.5 rounded-lg bg-[#FEF3C7] text-[#92400E] text-[11px] font-extrabold tabular-nums shrink-0">
          {deals.length}
        </span>
      </div>

      <div className="flex items-stretch gap-3 overflow-x-auto pb-1 scrollbar-none -mx-1 px-1">
        {deals.map((deal) => {
          const { product } = deal;
          const title = getLocalizedProductName(product, shopperLang);
          const unitLabel = getLocalizedUnitLabel(product, shopperLang);
          const qtyInCart = cartMap[product.id] || 0;
          const minQty = Math.max(1, product.moq || 1);

          return (
            <article
              key={product.id}
              className={`w-[158px] sm:w-[178px] shrink-0 rounded-xl border flex flex-col justify-between overflow-hidden transition-colors ${
                qtyInCart > 0
                  ? 'border-2 border-[#059669] bg-emerald-50/20'
                  : 'border-slate-200 bg-[#F8FAFC]/60 hover:border-amber-300'
              }`}
              data-testid={`daily-deal-card-${product.sku}`}
            >
              <div>
                <button
                  type="button"
                  onClick={() =>
                    qtyInCart > 0
                      ? onChangeQty(product.id, Math.min(product.stockQuantity, qtyInCart + 1))
                      : onAdd(product.id)
                  }
                  className="relative block w-full aspect-[4/3] bg-slate-100 overflow-hidden cursor-pointer text-start"
                  aria-label={`${copy.addBtn} ${title}`}
                >
                  <img
                    src={resolveSafeProductImageUrl(product.imageUrl, product.category)}
                    alt={title}
                    loading="lazy"
                    decoding="async"
                    width={178}
                    height={134}
                    onError={(e) => {
                      const img = e.currentTarget;
                      if (!img.dataset.fallbackApplied) {
                        img.dataset.fallbackApplied = '1';
                        img.src = resolveCategoryFallbackImage(product.category);
                      }
                    }}
                    className="w-full h-full object-cover"
                  />

                  <span
                    className={`absolute top-1.5 start-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-extrabold shadow-xs tabular-nums ${
                      deal.kind === 'sale'
                        ? 'bg-rose-600 text-white'
                        : deal.kind === 'bulk'
                          ? 'bg-[#0F2942] text-[#34D399]'
                          : 'bg-[#F59E0B] text-[#0F2942]'
                    }`}
                  >
                    {deal.kind === 'sale' ? (
                      <>
                        <Tag className="w-2.5 h-2.5 shrink-0" />
                        <span>-{deal.discountPercent}%</span>
                      </>
                    ) : deal.kind === 'bulk' ? (
                      <span>{copy.dealBulkBadge(deal.minBulkQty || 5)}</span>
                    ) : (
                      <>
                        <Star className="w-2.5 h-2.5 fill-current shrink-0" />
                        <span>{copy.dealFeaturedBadge}</span>
                      </>
                    )}
                  </span>

                  {qtyInCart > 0 && (
                    <span className="absolute bottom-1.5 end-1.5 px-1.5 py-0.5 rounded-md bg-[#059669] text-white text-[10px] font-extrabold tabular-nums border border-white">
                      ×{qtyInCart}
                    </span>
                  )}
                </button>

                <div className="p-2.5 space-y-1">
                  <h3 className="text-xs sm:text-[13px] font-extrabold text-[#0F172A] leading-snug line-clamp-2 min-h-[2.2rem]">
                    {title}
                  </h3>
                  <p className="text-[11px] font-semibold text-[#059669] truncate">
                    / {unitLabel}
                  </p>
                </div>
              </div>

              <div className="px-2.5 pb-2.5 space-y-2">
                <div className="flex items-baseline gap-1.5 flex-wrap tabular-nums">
                  <span className="text-sm font-extrabold text-[#0F2942]">
                    {formatShopperPrice(deal.displayPrice, shopperLang)}
                  </span>
                  {deal.kind === 'sale' && deal.basePrice > deal.displayPrice && (
                    <span className="text-[10px] text-slate-400 line-through">
                      {Number.isInteger(deal.basePrice)
                        ? deal.basePrice
                        : deal.basePrice.toFixed(2)}
                    </span>
                  )}
                </div>

                {qtyInCart > 0 ? (
                  <div className="flex items-center justify-between gap-1 bg-white border-2 border-[#059669] rounded-lg p-0.5 min-h-[36px]">
                    <button
                      type="button"
                      onClick={() =>
                        onChangeQty(product.id, qtyInCart <= minQty ? 0 : qtyInCart - 1)
                      }
                      className="w-8 h-7 rounded bg-slate-100 hover:bg-slate-200 text-[#0F2942] flex items-center justify-center cursor-pointer"
                      aria-label={copy.decreaseQty}
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs font-extrabold text-[#0F2942] tabular-nums">
                      {qtyInCart}
                    </span>
                    <button
                      type="button"
                      disabled={qtyInCart >= product.stockQuantity}
                      onClick={() => onChangeQty(product.id, qtyInCart + 1)}
                      className="w-8 h-7 rounded bg-[#059669] hover:bg-[#047857] disabled:opacity-40 text-white flex items-center justify-center cursor-pointer"
                      aria-label={copy.increaseQty}
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onAdd(product.id)}
                    className="w-full py-1.5 px-2 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-extrabold flex items-center justify-center gap-1 cursor-pointer min-h-[36px]"
                    data-testid={`daily-deal-add-${product.sku}`}
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>{copy.addBtn}</span>
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};
