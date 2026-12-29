import React from 'react';
import { ShoppingBag, ShieldCheck, Globe, ClipboardList } from 'lucide-react';
import type { Lang } from '../../types/tawrida';
import { formatSAR } from '../../utils/tawridaLogic';
import { TawridaLogo } from './TawridaLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface TawridaHeaderProps {
  lang: Lang;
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
  onToggleLang,
  cartCount,
  cartSubtotal,
  onOpenCart,
  onOpenCustomerPortal,
  onNavigateAdmin,
  onNavigateHome,
}) => {
  return (
    <header className="fixed top-0 inset-x-0 z-40 bg-[#0F2942] text-white border-b border-white/10 pt-safe no-print overflow-x-clip">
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

        {/* Zone 2 & 3: Utility Links + Primary Cart CTA grouped cleanly */}
        <div className="flex items-center gap-1 sm:gap-2.5 min-w-0">
          <nav className="flex items-center gap-0.5 sm:gap-1.5 min-w-0" aria-label="Primary utility navigation">
            <button
              type="button"
              onClick={onOpenCustomerPortal}
              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-2 rounded-lg text-xs font-bold text-white/95 hover:bg-white/10 transition-colors cursor-pointer min-h-[38px] shrink-0"
              data-testid="open-customer-portal-btn"
            >
              <ClipboardList className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
              <span>{lang === 'ar' ? 'طلباتي' : 'Orders'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleLang}
              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-2 rounded-lg text-xs font-bold text-white/90 hover:bg-white/10 transition-colors cursor-pointer min-h-[38px] shrink-0"
              data-testid="lang-toggle"
            >
              <Globe className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
              <span className="font-latin">{lang === 'ar' ? 'EN' : 'عربي'}</span>
            </button>

            <button
              type="button"
              onClick={onNavigateAdmin}
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-2 rounded-lg text-xs font-semibold text-white/85 hover:text-white hover:bg-white/10 transition-colors cursor-pointer min-h-[38px] shrink-0"
              data-testid="nav-admin-btn"
              aria-label={lang === 'ar' ? 'لوحة الإدارة' : 'Owner Admin'}
            >
              <ShieldCheck className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#F59E0B] shrink-0" />
              <span className="hidden sm:inline">
                {lang === 'ar' ? 'لوحة الإدارة' : 'Owner Admin'}
              </span>
            </button>

            <PWAInstallButton lang={lang} />
          </nav>

          {/* Single Primary Cart CTA (compact badge on mobile, full subtotal on sm+) */}
          <button
            type="button"
            onClick={onOpenCart}
            className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-xs sm:text-sm transition-colors cursor-pointer min-h-[40px] sm:min-h-[42px] shrink-0"
            data-testid="open-cart-btn"
            aria-label={lang === 'ar' ? 'فتح السلة' : 'Open Cart'}
          >
            <ShoppingBag className="w-4 h-4 shrink-0" />
            <span className="tabular-nums hidden sm:inline">
              {cartCount > 0
                ? `${cartCount} · ${formatSAR(cartSubtotal, lang)}`
                : lang === 'ar'
                  ? 'السلة'
                  : 'Cart'}
            </span>
            {cartCount > 0 && (
              <span className="sm:hidden text-xs font-extrabold tabular-nums">
                {cartCount}
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
};
