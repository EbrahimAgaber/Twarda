import React, { useEffect, useRef, useState } from 'react';
import { ShoppingBag, ShieldCheck, Globe, ClipboardList, Check } from 'lucide-react';
import type { Lang } from '../../types/tawrida';
import {
  formatShopperPrice,
  getShopperCopy,
  getShopperLangMeta,
  SHOPPER_LANGUAGES,
  type ShopperLang,
} from '../../utils/shopperI18n';
import { TawridaLogo } from './TawridaLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface TawridaHeaderProps {
  lang: Lang;
  shopperLang?: ShopperLang;
  onSelectShopperLang?: (next: ShopperLang) => void;
  onToggleLang: () => void;
  cartCount: number;
  cartSubtotal: number;
  onOpenCart: () => void;
  onOpenCustomerPortal: () => void;
  onNavigateAdmin: () => void;
  onNavigateHome: () => void;
}

export const TawridaHeader: React.FC<TawridaHeaderProps> = ({
  lang,
  shopperLang,
  onSelectShopperLang,
  onToggleLang,
  cartCount,
  cartSubtotal,
  onOpenCart,
  onOpenCustomerPortal,
  onNavigateAdmin,
  onNavigateHome,
}) => {
  const activeLang: ShopperLang = shopperLang || lang;
  const copy = getShopperCopy(activeLang);
  const currentMeta = getShopperLangMeta(activeLang);

  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!langMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [langMenuOpen]);

  return (
    <header className="fixed top-0 inset-x-0 z-40 bg-[#0F2942] text-white border-b border-white/10 pt-safe no-print">
      <div className="max-w-7xl mx-auto px-3 sm:px-5 h-15 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
        {/* Zone 1: Brand Lockup */}
        <button
          type="button"
          onClick={onNavigateHome}
          className="text-start cursor-pointer hover:opacity-95 transition-opacity shrink-0"
          aria-label={lang === 'ar' ? 'توريدة الرئيسية' : 'Tawrida Home'}
        >
          <TawridaLogo variant="horizontal" theme="dark" size="sm" />
        </button>

        {/* Zone 2 & 3: Utility Links + Primary Cart CTA */}
        <div className="flex items-center gap-1 sm:gap-2.5 min-w-0">
          <nav className="flex items-center gap-0.5 sm:gap-1.5 min-w-0" aria-label="Primary utility navigation">
            <button
              type="button"
              onClick={onOpenCustomerPortal}
              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-2 rounded-lg text-xs font-bold text-white/95 hover:bg-white/10 transition-colors cursor-pointer min-h-[38px] shrink-0"
              data-testid="open-customer-portal-btn"
            >
              <ClipboardList className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
              <span>{copy.ordersBtn}</span>
            </button>

            {/* 5-Language Kitchen Staff Selector */}
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => {
                  if (onSelectShopperLang) {
                    setLangMenuOpen((prev) => !prev);
                  } else {
                    onToggleLang();
                  }
                }}
                className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-2 rounded-lg text-xs font-extrabold text-white/95 hover:bg-white/10 transition-colors cursor-pointer min-h-[38px] shrink-0"
                data-testid="lang-toggle"
                aria-expanded={langMenuOpen}
                aria-haspopup="menu"
              >
                <Globe className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                <span>{currentMeta.shortLabel}</span>
              </button>

              {langMenuOpen && onSelectShopperLang && (
                <div
                  role="menu"
                  className="absolute top-full end-0 mt-1.5 w-44 rounded-xl bg-white border border-slate-200 shadow-xl py-1.5 z-50 text-[#0F172A]"
                  data-testid="lang-picker-menu"
                >
                  {SHOPPER_LANGUAGES.map((item) => {
                    const selected = item.code === activeLang;
                    return (
                      <button
                        key={item.code}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onSelectShopperLang(item.code);
                          setLangMenuOpen(false);
                        }}
                        className={`w-full px-3.5 py-2.5 text-sm font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                          selected
                            ? 'bg-emerald-50 text-[#059669]'
                            : 'hover:bg-slate-50 text-[#0F2942]'
                        }`}
                        data-testid={`lang-option-${item.code}`}
                      >
                        <span>{item.nativeLabel}</span>
                        {selected && <Check className="w-4 h-4 text-[#059669]" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onNavigateAdmin}
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-2 rounded-lg text-xs font-semibold text-white/85 hover:text-white hover:bg-white/10 transition-colors cursor-pointer min-h-[38px] shrink-0"
              data-testid="nav-admin-btn"
              aria-label={copy.adminBtn}
            >
              <ShieldCheck className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#F59E0B] shrink-0" />
              <span className="hidden sm:inline">{copy.adminBtn}</span>
            </button>

            <PWAInstallButton lang={lang} />
          </nav>

          {/* Single Primary Cart CTA */}
          <button
            type="button"
            onClick={onOpenCart}
            className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-extrabold text-xs sm:text-sm transition-colors cursor-pointer min-h-[42px] shrink-0"
            data-testid="open-cart-btn"
            aria-label={copy.cartBtn}
          >
            <ShoppingBag className="w-4 h-4 shrink-0" />
            <span className="tabular-nums hidden sm:inline">
              {cartCount > 0 ? `${cartCount} · ${formatShopperPrice(cartSubtotal, activeLang)}` : copy.cartBtn}
            </span>
            {cartCount > 0 && (
              <span className="sm:hidden px-1.5 py-0.5 rounded-md bg-white text-[#059669] text-xs font-extrabold tabular-nums">
                {cartCount}
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
};
