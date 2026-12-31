import React, { useMemo } from 'react';
import { X, Minus, Plus, Trash2, ShoppingBag, Truck, ArrowLeft, ArrowRight } from 'lucide-react';
import type { CartEntry, Lang, StoreConfig, WholesaleProduct } from '../../types/tawrida';
import { calculateAuthoritativeOrder, formatSAR, getEffectivePrice } from '../../utils/tawridaLogic';
import { getShopperCopy, getShopperLangMeta, type ShopperLang } from '../../utils/shopperI18n';
import { getLocalizedProductName, getLocalizedUnitLabel } from '../../utils/productI18n';
import {
  resolveCategoryFallbackImage,
  resolveSafeProductImageUrl,
} from '../../utils/firestoreSanitizers';

interface WholesaleCartDrawerProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  shopperLang?: ShopperLang;
  cart: CartEntry[];
  products: WholesaleProduct[];
  config: StoreConfig;
  vipDiscountPercent?: number;
  onChangeQty: (productId: string, nextQty: number) => void;
  onClearCart: () => void;
  onProceedCheckout: () => void;
}

export const WholesaleCartDrawer: React.FC<WholesaleCartDrawerProps> = ({
  open,
  onClose,
  lang,
  shopperLang,
  cart,
  products,
  config,
  vipDiscountPercent = 0,
  onChangeQty,
  onClearCart,
  onProceedCheckout,
}) => {
  const activeLang: ShopperLang = shopperLang || lang;
  const copy = getShopperCopy(activeLang);
  const meta = getShopperLangMeta(activeLang);
  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const calc = useMemo(
    () => calculateAuthoritativeOrder(cart, products, config, { discountPercent: vipDiscountPercent }),
    [cart, products, config, vipDiscountPercent]
  );

  if (!open) return null;

  const DirArrow = meta.dir === 'rtl' ? ArrowLeft : ArrowRight;
  const discountedSubtotal = Math.max(0, Math.round((calc.subtotal - calc.discountAmount) * 100) / 100);
  const remainingForFreeDelivery =
    config.freeDeliveryThreshold > 0
      ? Math.max(0, config.freeDeliveryThreshold - discountedSubtotal)
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex justify-end no-print"
      onClick={onClose}
      data-testid="cart-drawer-backdrop"
    >
      <aside
        className="w-full max-w-md bg-white h-full flex flex-col shadow-2xl border-s border-slate-200"
        onClick={(e) => e.stopPropagation()}
        aria-label={copy.cartTitle}
        data-testid="cart-drawer"
      >
        {/* Header */}
        <div className="px-5 py-4 bg-[#0F2942] text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="w-5 h-5 text-[#34D399]" />
            <h2 className="text-base font-bold">{copy.cartTitle}</h2>
          </div>
          <div className="flex items-center gap-2">
            {cart.length > 0 && (
              <button
                type="button"
                onClick={onClearCart}
                className="text-xs font-semibold text-white/75 hover:text-white px-2 py-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                {copy.clearCart}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
              aria-label={copy.closeLabel}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Free Delivery Progress */}
        {cart.length > 0 && config.freeDeliveryThreshold > 0 && (
          <div className="px-5 py-2.5 bg-[#F8FAFC] border-b border-slate-200 text-xs font-semibold text-[#0F2942] flex items-center gap-2">
            <Truck className="w-4 h-4 text-[#059669] shrink-0" />
            {remainingForFreeDelivery > 0 ? (
              <span className="tabular-nums">
                {copy.freeDeliveryRemaining(formatSAR(remainingForFreeDelivery, lang))}
              </span>
            ) : (
              <span className="text-[#059669] font-bold">
                {copy.freeDeliveryEligible}
              </span>
            )}
          </div>
        )}

        {/* Line Items */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {cart.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
                <ShoppingBag className="w-7 h-7" />
              </div>
              <p className="text-base font-bold text-[#0F2942]">{copy.emptyCartTitle}</p>
              <p className="text-xs text-slate-500 max-w-xs">{copy.emptyCartDesc}</p>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-xl bg-[#0F2942] text-white text-sm font-bold cursor-pointer"
              >
                {copy.browseCatalog}
              </button>
            </div>
          ) : (
            cart.map((entry) => {
              const product = productMap.get(entry.productId);
              if (!product) {
                return (
                  <div
                    key={entry.productId}
                    className="p-3 rounded-xl border border-amber-200 bg-amber-50 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-bold text-amber-900">{copy.itemUnavailable}</span>
                    <button
                      type="button"
                      onClick={() => onChangeQty(entry.productId, 0)}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 text-rose-700 font-bold cursor-pointer shrink-0"
                    >
                      {copy.removeItem}
                    </button>
                  </div>
                );
              }
              const unitLabel = getLocalizedUnitLabel(product, activeLang);
              const title = getLocalizedProductName(product, activeLang);
              const basePrice = getEffectivePrice(product, 1);
              const effectivePrice = getEffectivePrice(product, entry.quantity);
              const bulkDiscountActive = effectivePrice < basePrice;
              const lineTotal = Math.round(effectivePrice * entry.quantity * 100) / 100;

              return (
                <div
                  key={entry.productId}
                  className="p-3 rounded-xl border border-slate-200 bg-white flex gap-3 items-start"
                >
                  <img
                    src={resolveSafeProductImageUrl(product.imageUrl, product.category)}
                    alt={title}
                    className="w-16 h-16 rounded-lg object-cover bg-slate-100 shrink-0"
                    loading="lazy"
                    decoding="async"
                    onError={(e) => {
                      const img = e.currentTarget;
                      if (!img.dataset.fallbackApplied) {
                        img.dataset.fallbackApplied = '1';
                        img.src = resolveCategoryFallbackImage(product.category);
                      }
                    }}
                  />
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#0F172A] leading-snug line-clamp-2">
                        {title}
                      </h3>
                      <button
                        type="button"
                        onClick={() => onChangeQty(entry.productId, 0)}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                        aria-label={copy.removeItem}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <p className="text-xs text-slate-500 tabular-nums">
                      <span className={bulkDiscountActive ? 'text-[#059669] font-bold' : ''}>
                        {formatSAR(effectivePrice, lang)} / {unitLabel}
                      </span>
                      {bulkDiscountActive && (
                        <span className="ms-1.5 text-[11px] text-[#059669] font-bold">
                          · {copy.bulkTierLabel}
                        </span>
                      )}
                      {product.moq > 1 && (
                        <span className="ms-1.5 text-[#0F2942] font-semibold">
                          · {copy.moqLabel(product.moq)}
                        </span>
                      )}
                    </p>

                    <div className="flex items-center justify-between pt-1">
                      <div className="inline-flex items-center gap-1 border border-slate-200 rounded-lg p-0.5 bg-[#F8FAFC]">
                        <button
                          type="button"
                          onClick={() =>
                            onChangeQty(
                              entry.productId,
                              entry.quantity <= product.moq ? 0 : entry.quantity - 1
                            )
                          }
                          className="w-8 h-8 rounded-md bg-white hover:bg-slate-100 text-[#0F2942] flex items-center justify-center border border-slate-200 cursor-pointer"
                          aria-label="Decrease"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={product.stockQuantity}
                          value={entry.quantity}
                          onChange={(e) => {
                            const parsed = parseInt(e.target.value, 10);
                            if (!Number.isFinite(parsed) || parsed <= 0) {
                              onChangeQty(entry.productId, 0);
                            } else {
                              onChangeQty(entry.productId, Math.min(product.stockQuantity, parsed));
                            }
                          }}
                          aria-label={copy.qtyLabel}
                          className="w-12 text-center text-sm font-extrabold text-[#0F2942] tabular-nums bg-transparent focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#059669] rounded"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onChangeQty(
                              entry.productId,
                              Math.min(product.stockQuantity, entry.quantity + 1)
                            )
                          }
                          disabled={entry.quantity >= product.stockQuantity}
                          className="w-8 h-8 rounded-md bg-[#059669] hover:bg-[#047857] disabled:opacity-40 text-white flex items-center justify-center cursor-pointer"
                          aria-label="Increase"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <span className="text-sm font-extrabold text-[#0F172A] tabular-nums">
                        {formatSAR(lineTotal, lang)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Summary Footer */}
        {cart.length > 0 && (
          <div className="border-t border-slate-200 p-4 sm:p-5 bg-[#F8FAFC] space-y-3 pb-safe">
            {!calc.valid && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900">
                {lang === 'ar' ? calc.errorAr : calc.errorEn}
              </div>
            )}

            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>{copy.subtotalLabel}</span>
                <span className="font-bold text-[#0F172A] tabular-nums">
                  {formatSAR(calc.subtotal, lang)}
                </span>
              </div>
              {calc.discountAmount > 0 && (
                <div
                  className="flex justify-between text-[#059669] font-bold"
                  data-testid="cart-vip-discount-row"
                >
                  <span>{copy.vipDiscountLabel(calc.discountPercent)}</span>
                  <span className="tabular-nums">-{formatSAR(calc.discountAmount, lang)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>{copy.morningDeliveryLabel}</span>
                <span className="font-bold text-[#059669] tabular-nums">
                  {calc.deliveryFee === 0 ? copy.freeLabel : formatSAR(calc.deliveryFee, lang)}
                </span>
              </div>
              {config.zatcaComplianceType === 'phase_1' && (
                <div className="flex justify-between text-xs text-slate-500">
                  <span>
                    {config.pricesIncludeVat ? copy.vatIncludedLabel : copy.vatLabel}
                  </span>
                  <span className="font-semibold tabular-nums">{formatSAR(calc.vatAmount, lang)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-slate-200 text-base font-extrabold text-[#0F2942]">
                <span>{copy.grandTotalLabel}</span>
                <span className="tabular-nums">{formatSAR(calc.grandTotal, lang)}</span>
              </div>
            </div>

            <button
              type="button"
              disabled={!calc.valid || !config.isAcceptingOrders}
              onClick={onProceedCheckout}
              className="w-full py-3.5 px-5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-colors cursor-pointer min-h-[48px]"
              data-testid="proceed-checkout-btn"
            >
              <span>{copy.cartCheckoutCta}</span>
              <DirArrow className="w-4 h-4" />
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};
