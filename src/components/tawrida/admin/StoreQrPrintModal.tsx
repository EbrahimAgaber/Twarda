import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Printer,
  Download,
  Copy,
  Check,
  X,
  FileText,
  RectangleVertical,
  Phone,
  Clock,
  Sparkles,
  AlertTriangle,
  Globe,
  Tag,
  Link2,
} from 'lucide-react';
import type { CreditAccount, Lang, StoreConfig } from '../../../types/tawrida';
import {
  buildStoreQrUrl,
  formatSAR,
  formatTime12h,
  getAllCategories,
  getPosterCategoryLabels,
  isDevOrLocalUrl,
  resolvePublicBaseUrl,
  type QrTargetMode,
} from '../../../utils/tawridaLogic';
import { TawridaLogo } from '../TawridaLogo';

export interface QrPrintTarget {
  url: string;
  labelAr: string;
  labelEn: string;
  vipRestaurantName?: string;
  vipCreditLimit?: number;
  vipDiscountPercent?: number;
  vipToken?: string;
  categoryId?: string;
  initialMode?: QrTargetMode;
  initialFormat?: 'a4' | 'standee';
}

interface StoreQrPrintModalProps {
  target: QrPrintTarget | null;
  config: StoreConfig;
  creditAccounts?: CreditAccount[];
  lang: Lang;
  onClose: () => void;
  onOpenSettings?: () => void;
}

export const StoreQrPrintModal: React.FC<StoreQrPrintModalProps> = ({
  target,
  config,
  creditAccounts = [],
  lang,
  onClose,
  onOpenSettings,
}) => {
  const [paperFormat, setPaperFormat] = useState<'a4' | 'standee'>(
    target?.initialFormat || 'a4'
  );
  const [targetMode, setTargetMode] = useState<QrTargetMode>('storefront');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [selectedVipId, setSelectedVipId] = useState<string>('');
  const [customUrlInput, setCustomUrlInput] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrError, setQrError] = useState(false);
  const [copied, setCopied] = useState(false);

  const categories = useMemo(() => getAllCategories(config), [config]);
  const posterCategories = useMemo(() => getPosterCategoryLabels(config, 6), [config]);
  const vipAccountsWithToken = useMemo(
    () => creditAccounts.filter((acc) => acc.active && Boolean(acc.vipToken)),
    [creditAccounts]
  );

  const publicBaseUrl = useMemo(() => resolvePublicBaseUrl(config), [config]);

  useEffect(() => {
    if (!target) return;
    if (target.initialFormat) {
      setPaperFormat(target.initialFormat);
    }
    if (target.initialMode) {
      setTargetMode(target.initialMode);
    } else if (target.vipRestaurantName || target.vipToken) {
      setTargetMode('vip');
      const matched = vipAccountsWithToken.find(
        (acc) =>
          (target.vipToken && acc.vipToken === target.vipToken) ||
          (target.vipRestaurantName && acc.restaurantName === target.vipRestaurantName)
      );
      setSelectedVipId(matched?.id || '');
    } else if (target.categoryId) {
      setTargetMode('category');
      setSelectedCategoryId(target.categoryId);
    } else {
      setTargetMode('storefront');
      setSelectedCategoryId(categories[0]?.id || '');
      setSelectedVipId('');
    }
    setCustomUrlInput(target.url || `${publicBaseUrl}/`);
  }, [target, categories, publicBaseUrl, vipAccountsWithToken]);

  const activeVipAccount = useMemo(() => {
    if (targetMode !== 'vip') return null;
    if (selectedVipId) {
      return vipAccountsWithToken.find((acc) => acc.id === selectedVipId) || null;
    }
    return null;
  }, [targetMode, selectedVipId, vipAccountsWithToken]);

  const activeVipInfo = useMemo(() => {
    if (targetMode !== 'vip') return null;
    if (activeVipAccount) {
      return {
        restaurantName: activeVipAccount.restaurantName,
        creditLimit: activeVipAccount.creditLimit,
        discountPercent: Number(activeVipAccount.discountPercent || 0),
        vipToken: activeVipAccount.vipToken,
      };
    }
    if (target?.vipRestaurantName) {
      return {
        restaurantName: target.vipRestaurantName,
        creditLimit: target.vipCreditLimit,
        discountPercent: Number(target.vipDiscountPercent || 0),
        vipToken: target.vipToken,
      };
    }
    return null;
  }, [targetMode, activeVipAccount, target]);

  const activeCategory = useMemo(() => {
    if (targetMode !== 'category') return null;
    return categories.find((c) => c.id === selectedCategoryId) || categories[0] || null;
  }, [targetMode, selectedCategoryId, categories]);

  const effectiveUrl = useMemo(() => {
    if (!target) return '';
    if (targetMode === 'custom') {
      return buildStoreQrUrl({
        baseUrl: publicBaseUrl,
        mode: 'custom',
        customUrl: customUrlInput,
      });
    }
    if (targetMode === 'vip') {
      if (activeVipInfo?.vipToken) {
        return buildStoreQrUrl({
          baseUrl: publicBaseUrl,
          mode: 'vip',
          vipToken: activeVipInfo.vipToken,
        });
      }
      return target.url;
    }
    if (targetMode === 'category' && activeCategory) {
      return buildStoreQrUrl({
        baseUrl: publicBaseUrl,
        mode: 'category',
        categoryId: activeCategory.id,
      });
    }
    return buildStoreQrUrl({
      baseUrl: publicBaseUrl,
      mode: 'storefront',
    });
  }, [target, targetMode, publicBaseUrl, customUrlInput, activeVipInfo, activeCategory]);

  useEffect(() => {
    if (!target || !effectiveUrl) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    setQrDataUrl('');
    setQrError(false);

    QRCode.toDataURL(effectiveUrl, {
      width: 640,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: { dark: '#0F2942', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) {
          setQrDataUrl('');
          setQrError(true);
        }
      });

    return () => {
      active = false;
    };
  }, [target, effectiveUrl]);

  if (!target) return null;

  const isStandee = paperFormat === 'standee';
  const isVip = Boolean(activeVipInfo?.restaurantName);
  const displayUrl = effectiveUrl.replace(/^https?:\/\//i, '');
  const showDevWarning = isDevOrLocalUrl(effectiveUrl);

  const cutoffFormatted = formatTime12h(config.cutoffTime);
  const deliveryFormatted = formatTime12h(config.deliveryTime);
  const bannerNotice = (lang === 'ar' ? config.bannerNoticeAr : config.bannerNoticeEn)?.trim();
  const storeName = (lang === 'ar' ? config.storeNameAr : config.storeNameEn)?.trim() || 'توريدة';
  const cityName = (lang === 'ar' ? config.cityAr : config.cityEn)?.trim();
  const vatEnabled = config.zatcaComplianceType === 'phase_1' && Boolean(config.vatNumber?.trim());

  const headlineAr = isVip
    ? 'امسح الكود للطلب بحسابك الخاص (VIP)'
    : activeCategory
      ? `امسح الكود لطلب ${activeCategory.ar} مباشرة`
      : 'امسح الكود واطلب مستلزمات مطعمك فوراً';
  const headlineEn = isVip
    ? 'Scan to Order with Your VIP Account'
    : activeCategory
      ? `Scan to Order ${activeCategory.en}`
      : 'Scan to Order Wholesale Supplies';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(effectiveUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleDownloadPng = () => {
    if (!qrDataUrl) return;
    const rawSlug = isVip
      ? `vip-${activeVipInfo?.restaurantName || 'client'}`
      : activeCategory
        ? `cat-${activeCategory.id}`
        : targetMode === 'custom'
          ? 'custom'
          : 'store';
    const slug = `tawrida-qr-${rawSlug.replace(/[^\w\u0600-\u06FF-]+/g, '-').slice(0, 32)}`;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `${slug}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div
      className="tawrida-print-shell fixed inset-0 z-50 bg-slate-900/65 flex items-center justify-center p-2 sm:p-4 overflow-y-auto print:static print:bg-white print:p-0 print:block print:overflow-visible"
      onClick={onClose}
      data-testid="qr-print-modal"
    >
      <div
        className="tawrida-print-shell bg-slate-100 rounded-2xl w-full max-w-4xl max-h-[95vh] flex flex-col overflow-hidden shadow-2xl border border-slate-300 print:max-w-none print:max-h-none print:overflow-visible print:bg-white print:border-0 print:shadow-none print:rounded-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Toolbar (Non-Printable) */}
        <div className="px-4 py-3 bg-[#0F2942] text-white flex flex-wrap items-center justify-between gap-2 no-print shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaperFormat('a4')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                !isStandee
                  ? 'bg-[#059669] text-white'
                  : 'bg-white/10 text-white/80 hover:bg-white/20'
              }`}
              data-testid="qr-format-a4"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'ورق A4' : 'A4 Poster'}</span>
            </button>
            <button
              type="button"
              onClick={() => setPaperFormat('standee')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                isStandee
                  ? 'bg-[#059669] text-white'
                  : 'bg-white/10 text-white/80 hover:bg-white/20'
              }`}
              data-testid="qr-format-standee"
            >
              <RectangleVertical className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'ستاندي طاولة' : 'Tabletop Standee'}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#34D399]" /> : <Copy className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">
                {copied ? (lang === 'ar' ? 'تم النسخ' : 'Copied') : lang === 'ar' ? 'نسخ الرابط' : 'Copy Link'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={!qrDataUrl}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
              data-testid="qr-download-png-btn"
            >
              <Download className="w-3.5 h-3.5 text-[#34D399]" />
              <span className="hidden sm:inline">{lang === 'ar' ? 'تحميل PNG' : 'Download PNG'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={!qrDataUrl}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#059669] hover:bg-[#047857] disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
              data-testid="qr-print-btn"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'طباعة / PDF' : 'Print / PDF'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
              aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Dynamic QR Target Controls (Non-Printable) */}
        <div className="px-4 py-3 bg-white border-b border-slate-200 space-y-2.5 no-print shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTargetMode('storefront')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                targetMode === 'storefront'
                  ? 'bg-[#0F2942] text-white border-[#0F2942]'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
              data-testid="qr-mode-storefront"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'المتجر الكامل' : 'Full Store'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTargetMode('category');
                if (!selectedCategoryId && categories[0]) setSelectedCategoryId(categories[0].id);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                targetMode === 'category'
                  ? 'bg-[#0F2942] text-white border-[#0F2942]'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
              data-testid="qr-mode-category"
            >
              <Tag className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'قسم محدد' : 'Category'}</span>
            </button>
            {(vipAccountsWithToken.length > 0 || target.vipRestaurantName) && (
              <button
                type="button"
                onClick={() => {
                  setTargetMode('vip');
                  if (!selectedVipId && vipAccountsWithToken[0] && !target.vipRestaurantName) {
                    setSelectedVipId(vipAccountsWithToken[0].id);
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                  targetMode === 'vip'
                    ? 'bg-amber-500 text-[#0F2942] border-amber-500'
                    : 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
                }`}
                data-testid="qr-mode-vip"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'رابط عميل VIP' : 'VIP Client'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setTargetMode('custom');
                if (!customUrlInput.trim()) setCustomUrlInput(effectiveUrl);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                targetMode === 'custom'
                  ? 'bg-[#0F2942] text-white border-[#0F2942]'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
              data-testid="qr-mode-custom"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'رابط مخصص' : 'Custom URL'}</span>
            </button>
          </div>

          {targetMode === 'category' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="font-bold text-slate-600" htmlFor="qr-category-select">
                {lang === 'ar' ? 'اختر القسم:' : 'Category:'}
              </label>
              <select
                id="qr-category-select"
                value={selectedCategoryId}
                onChange={(e) => setSelectedCategoryId(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-[#0F2942]"
                data-testid="qr-category-select"
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {lang === 'ar' ? cat.ar : cat.en}
                  </option>
                ))}
              </select>
            </div>
          )}

          {targetMode === 'vip' && vipAccountsWithToken.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="font-bold text-slate-600" htmlFor="qr-vip-select">
                {lang === 'ar' ? 'اختر عميل VIP:' : 'VIP Client:'}
              </label>
              <select
                id="qr-vip-select"
                value={selectedVipId}
                onChange={(e) => setSelectedVipId(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-[#0F2942]"
                data-testid="qr-vip-select"
              >
                {vipAccountsWithToken.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.restaurantName}
                    {Number(acc.discountPercent || 0) > 0 ? ` (-${acc.discountPercent}%)` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {targetMode === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="font-bold text-slate-600 shrink-0" htmlFor="qr-custom-url-input">
                {lang === 'ar' ? 'الرابط المشفّر:' : 'Encoded URL:'}
              </label>
              <input
                id="qr-custom-url-input"
                type="url"
                dir="ltr"
                value={customUrlInput}
                onChange={(e) => setCustomUrlInput(e.target.value)}
                placeholder="https://tawrida.sa/"
                className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-latin text-xs text-[#0F172A]"
                data-testid="qr-custom-url-input"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5">
            <span className="font-bold text-slate-500">
              {lang === 'ar' ? 'البيانات داخل الكود حالياً:' : 'Live encoded destination:'}
            </span>
            <span
              className="font-latin font-bold text-[#059669] truncate max-w-full"
              dir="ltr"
              data-testid="qr-encoded-url"
            >
              {effectiveUrl}
            </span>
          </div>

          {showDevWarning && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold"
              data-testid="qr-dev-url-warning"
            >
              <span className="inline-flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  {lang === 'ar'
                    ? 'تنبيه: هذا الرابط مؤقت/تطويري (ais-dev أو localhost) وقد لا يفتح عند عملائك. اضبط "رابط المتجر العام" في الإعدادات قبل الطباعة.'
                    : 'Warning: This QR points to a dev/local URL that customers cannot open. Set your Public Storefront URL in Settings before printing.'}
                </span>
              </span>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSettings();
                  }}
                  className="underline text-[#0F2942] font-extrabold cursor-pointer shrink-0"
                >
                  {lang === 'ar' ? 'فتح الإعدادات' : 'Open Settings'}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Printable Sheet Preview */}
        <div className="overflow-y-auto p-4 sm:p-6 flex justify-center print:p-0 print:overflow-visible">
          <div
            className={`tawrida-qr-poster bg-white text-[#0F172A] shadow-sm overflow-hidden flex flex-col justify-between ${
              isStandee
                ? 'tawrida-qr-standee w-full max-w-[396px] min-h-[560px] rounded-2xl border-2 border-dashed border-slate-300'
                : 'tawrida-qr-a4 w-full max-w-[740px] min-h-[960px] rounded-2xl border border-slate-200'
            }`}
          >
            {/* Brand Header Banner */}
            <div
              className={`bg-[#0F2942] text-white flex flex-col items-center text-center ${
                isStandee ? 'px-6 py-6 gap-2' : 'px-10 py-10 gap-3'
              }`}
            >
              <TawridaLogo variant="horizontal" theme="dark" size={isStandee ? 'md' : 'lg'} />
              <p className={`${isStandee ? 'text-xs' : 'text-sm'} text-white/90 font-bold`}>
                {storeName}
                {cityName ? ` · ${cityName}` : ''}
              </p>
              <p className={`${isStandee ? 'text-[11px]' : 'text-xs'} text-white/75 font-semibold`}>
                {lang === 'ar'
                  ? 'توريد مستلزمات المطاعم والمقاهي بالجملة'
                  : 'Wholesale Restaurant & Café Supply'}
              </p>
              {isVip && activeVipInfo && (
                <div
                  className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-400 text-[#0F2942] text-xs font-extrabold mt-1"
                  data-testid="qr-poster-vip-badge"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'ar'
                      ? `رابط VIP خاص — ${activeVipInfo.restaurantName}`
                      : `Exclusive VIP Link — ${activeVipInfo.restaurantName}`}
                  </span>
                </div>
              )}
              {!isVip && activeCategory && (
                <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-[#059669] text-white text-xs font-extrabold mt-1">
                  <Tag className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? activeCategory.ar : activeCategory.en}</span>
                </div>
              )}
            </div>

            {/* Center QR & Call to Action */}
            <div
              className={`flex-1 flex flex-col items-center justify-center text-center ${
                isStandee ? 'px-6 py-6 gap-4' : 'px-10 py-9 gap-5'
              }`}
            >
              <div className="space-y-1.5">
                <h1
                  className={`font-extrabold text-[#0F2942] tracking-tight ${
                    isStandee ? 'text-xl' : 'text-3xl'
                  }`}
                >
                  {lang === 'ar' ? headlineAr : headlineEn}
                </h1>
                <p className={`text-slate-600 font-semibold ${isStandee ? 'text-xs' : 'text-base'}`}>
                  {lang === 'ar'
                    ? `توصيل صباحي ${deliveryFormatted.ar} · بدون كلمة مرور`
                    : `Morning delivery ${deliveryFormatted.en} · No password required`}
                </p>
              </div>

              {/* QR Code Frame */}
              <div
                className={`bg-white border-4 border-[#059669] rounded-3xl shadow-sm flex flex-col items-center ${
                  isStandee ? 'p-4' : 'p-6'
                }`}
              >
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`${storeName} QR Code`}
                    className={isStandee ? 'w-48 h-48 object-contain' : 'w-64 h-64 object-contain'}
                    data-testid="qr-poster-image"
                  />
                ) : qrError ? (
                  <div
                    className={`bg-rose-50 rounded-xl flex items-center justify-center text-xs text-rose-700 font-bold px-3 ${
                      isStandee ? 'w-48 h-48' : 'w-64 h-64'
                    }`}
                  >
                    {lang === 'ar' ? 'الرابط غير صالح لتوليد QR' : 'Invalid URL for QR'}
                  </div>
                ) : (
                  <div
                    className={`bg-slate-100 rounded-xl flex items-center justify-center text-xs text-slate-400 ${
                      isStandee ? 'w-48 h-48' : 'w-64 h-64'
                    }`}
                  >
                    {lang === 'ar' ? 'جاري تجهيز رمز QR...' : 'Generating QR...'}
                  </div>
                )}
                <span className="mt-3 px-3 py-1 rounded-full bg-[#0F2942] text-white text-xs font-extrabold tracking-wide">
                  {lang === 'ar' ? 'وجّه كاميرا الجوال هنا' : 'Point Phone Camera Here'}
                </span>
              </div>

              {/* Dynamic VIP Perks (Credit Limit + Discount %) */}
              {isVip &&
                activeVipInfo &&
                ((typeof activeVipInfo.creditLimit === 'number' && activeVipInfo.creditLimit > 0) ||
                  activeVipInfo.discountPercent > 0) && (
                  <div
                    className="flex flex-wrap items-center justify-center gap-2 max-w-xl"
                    data-testid="qr-poster-vip-perks"
                  >
                    {typeof activeVipInfo.creditLimit === 'number' &&
                      activeVipInfo.creditLimit > 0 && (
                        <div className="px-4 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900 tabular-nums">
                          {lang === 'ar'
                            ? `سقف آجل شهري: ${formatSAR(activeVipInfo.creditLimit, 'ar')}`
                            : `Monthly Credit: ${formatSAR(activeVipInfo.creditLimit, 'en')}`}
                        </div>
                      )}
                    {activeVipInfo.discountPercent > 0 && (
                      <div className="px-4 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-extrabold text-emerald-800 tabular-nums">
                        {lang === 'ar'
                          ? `خصم خاص ${activeVipInfo.discountPercent}%`
                          : `${activeVipInfo.discountPercent}% VIP Discount`}
                      </div>
                    )}
                  </div>
                )}

              {/* Dynamic Category Highlights (A4 only, pulled live from store config) */}
              {!isStandee && !activeCategory && (
                <div
                  className={`grid gap-2.5 w-full max-w-xl pt-1 ${
                    posterCategories.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'
                  }`}
                  data-testid="qr-poster-categories"
                >
                  {posterCategories.map((item) => (
                    <div
                      key={item.id}
                      className="px-3 py-2.5 rounded-xl bg-[#F8FAFC] border border-slate-200 text-xs sm:text-sm font-extrabold text-[#0F2942] truncate"
                    >
                      {lang === 'ar' ? item.ar : item.en}
                    </div>
                  ))}
                </div>
              )}

              {/* Dynamic Delivery Cutoff Notice */}
              <div
                className={`w-full max-w-xl rounded-xl bg-emerald-50 border border-emerald-200 text-[#0F2942] flex items-center justify-center gap-2 font-bold ${
                  isStandee ? 'px-3 py-2 text-[11px]' : 'px-5 py-3 text-sm'
                }`}
              >
                <Clock className="w-4 h-4 text-[#059669] shrink-0" />
                <span>
                  {bannerNotice ||
                    (lang === 'ar'
                      ? `إغلاق الطلبات ${cutoffFormatted.ar} · التوصيل الصباحي ${deliveryFormatted.ar}`
                      : `Cutoff ${cutoffFormatted.en} · Delivery ${deliveryFormatted.en}`)}
                </span>
              </div>
            </div>

            {/* Dynamic Footer Strip */}
            <div
              className={`bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 ${
                isStandee ? 'px-5 py-3 text-xs' : 'px-10 py-4 text-xs sm:text-sm'
              }`}
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#0F2942] font-bold">
                {(config.supportPhone || config.whatsappNumber) && (
                  <div className="inline-flex items-center gap-1.5 font-extrabold tabular-nums">
                    <Phone className="w-4 h-4 text-[#059669]" />
                    <span dir="ltr">{config.supportPhone || config.whatsappNumber}</span>
                  </div>
                )}
                {!isStandee && config.commercialRegister?.trim() && (
                  <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                    {lang === 'ar'
                      ? `س.ت: ${config.commercialRegister}`
                      : `CR: ${config.commercialRegister}`}
                  </span>
                )}
                {!isStandee && vatEnabled && (
                  <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                    {lang === 'ar' ? `الضريبي: ${config.vatNumber}` : `VAT: ${config.vatNumber}`}
                  </span>
                )}
              </div>
              <div
                className="font-latin font-bold text-[#059669] truncate max-w-[260px]"
                dir="ltr"
                data-testid="qr-poster-display-url"
              >
                {displayUrl}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
