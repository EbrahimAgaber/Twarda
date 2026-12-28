import React from 'react';

interface TawridaLogoProps {
  variant?: 'horizontal' | 'icon' | 'monochrome';
  theme?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Tawrida (توريدة) brand emblem: rounded isometric supply crate fused with a
 * forward delivery arrow and fresh leaf motif.
 * - `horizontal`: Bilingual lockup for header & splash
 * - `icon`: Square mark only (Deep Navy or Supply Green)
 * - `monochrome`: Pure black (#000000) lockup for A4 & 80mm thermal invoices
 */
export const TawridaLogo: React.FC<TawridaLogoProps> = React.memo(
  ({ variant = 'horizontal', theme = 'dark', size = 'md', className = '' }) => {
    const isMono = variant === 'monochrome';
    const isDarkHeader = theme === 'dark' && !isMono;

    const iconSize = size === 'sm' ? 32 : size === 'lg' ? 46 : 38;

    const cratePrimary = isMono ? '#000000' : isDarkHeader ? '#FFFFFF' : '#0F2942';
    const crateAccent = isMono ? '#000000' : '#059669';
    const amberAccent = isMono ? '#000000' : '#F59E0B';
    const wordmarkAr = isMono ? '#000000' : isDarkHeader ? '#FFFFFF' : '#0F2942';
    const wordmarkEn = isMono ? '#000000' : isDarkHeader ? '#34D399' : '#059669';

    const mark = (
      <svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Top crate face */}
        <path
          d="M32 6L54 18.5L32 31L10 18.5L32 6Z"
          fill={isMono ? 'none' : isDarkHeader ? '#1E3A5F' : '#0F2942'}
          stroke={cratePrimary}
          strokeWidth={isMono ? '3.5' : '2.2'}
          strokeLinejoin="round"
        />
        {/* Crate tape stripe across top */}
        <path
          d="M21 12.2L43 24.8"
          stroke={isMono ? '#000000' : isDarkHeader ? '#0F2942' : '#F8FAFC'}
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        {/* Left crate face with leaf cutout */}
        <path
          d="M10 21.5L30.5 33.2V56L10 44.2V21.5Z"
          fill={isMono ? 'none' : isDarkHeader ? '#163554' : '#0F2942'}
          stroke={cratePrimary}
          strokeWidth={isMono ? '3.5' : '2'}
          strokeLinejoin="round"
        />
        {/* Leaf motif */}
        <path
          d="M15.5 31.5C22.2 32.2 26.8 36.8 27.2 44.5C20.4 43.8 15.8 39 15.5 31.5Z"
          fill={isMono ? '#000000' : '#FFFFFF'}
        />
        <path
          d="M17.5 33.5C21.2 36.8 23.8 40.5 26 44.8"
          stroke={isMono ? '#FFFFFF' : '#0F2942'}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        {/* Right crate face in Supply Green */}
        <path
          d="M54 21.5L33.5 33.2V56L54 44.2V21.5Z"
          fill={isMono ? 'none' : crateAccent}
          stroke={isMono ? '#000000' : crateAccent}
          strokeWidth={isMono ? '3.5' : '2'}
          strokeLinejoin="round"
        />
        {/* Harvest Amber speed ribbon */}
        {!isMono && (
          <path
            d="M36 48C41 42.5 47 39 53 38"
            stroke={amberAccent}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        )}
        {/* Forward supply arrow */}
        <path
          d="M33.5 49C37.5 38.5 44.5 33.5 53.5 31.5L51.5 26.5L60.5 31.8L53.8 40.2L53.2 35.4C45.8 37.2 40.2 41.2 35.8 50.5"
          fill={isMono ? '#000000' : isDarkHeader ? '#FFFFFF' : '#0F2942'}
        />
      </svg>
    );

    if (variant === 'icon') {
      return (
        <span
          className={`inline-flex items-center justify-center rounded-xl ${
            theme === 'dark' ? 'bg-[#0F2942]' : 'bg-[#059669]'
          } p-1.5 ${className}`}
        >
          {mark}
        </span>
      );
    }

    const arSize = size === 'sm' ? 'text-lg' : size === 'lg' ? 'text-2xl' : 'text-xl';
    const enSize = size === 'sm' ? 'text-[11px]' : size === 'lg' ? 'text-sm' : 'text-xs';

    return (
      <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
        {mark}
        <div className="flex flex-col leading-none">
          <span
            className={`${arSize} font-extrabold tracking-tight leading-none`}
            style={{ color: wordmarkAr }}
          >
            توريدة
          </span>
          <span
            className={`${enSize} font-latin font-bold tracking-wide uppercase mt-1 leading-none`}
            style={{ color: wordmarkEn }}
          >
            Tawrida
          </span>
        </div>
      </div>
    );
  }
);

TawridaLogo.displayName = 'TawridaLogo';
