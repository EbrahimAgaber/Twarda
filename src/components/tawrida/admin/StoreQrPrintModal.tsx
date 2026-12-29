import React, { useEffect, useState } from 'react';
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
} from 'lucide-react';
import type { Lang, StoreConfig } from '../../../types/tawrida';
import { formatSAR } from '../../../utils/tawridaLogic';
import { TawridaLogo } from '../TawridaLogo';

export interface QrPrintTarget {
  url: string;
  labelAr: string;
  labelEn: string;
  vipRestaurantName?: string;
  vipCreditLimit?: number;
  initialFormat?: 'a4' | 'standee';
}

interface StoreQrPrintModalProps {
  target: QrPrintTarget | null;
  config: StoreConfig;
  lang: Lang;
  onClose: () => void;
}

export const StoreQrPrintModal: React.FC<StoreQrPrintModalProps> = ({
  target,
  config,
  lang,
  onClose,
}) => {
  const [paperFormat, setPaperFormat] = useState<'a4' | 'standee'>(
    target?.initialFormat || 'a4'
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (target?.initialFormat) {
      setPaperFormat(target.initialFormat);
    }
  }, [target]);

  useEffect(() => {
    if (!target?.url) return;
    let active = true;
    QRCode.toDataURL(target.url, {
      width: 640,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: { dark: '#0F2942', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [target?.url]);

  if (!target) return null;

  const isStandee = paperFormat === 'standee';
  const isVip = Boolean(target.vipRestaurantName);
  const displayUrl = target.url.replace(/^https?:\/\//i, '');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(target.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleDownloadPng = () => {
    if (!qrDataUrl) return;
    const slug = target.vipRestaurantName
      ? `tawrida-vip-qr-${target.vipRestaurantName.replace(/\s+/g, '-').slice(0, 30)}`
      : 'tawrida-store-qr';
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
        className="tawrida-print-shell bg-slate-100 rounded-2xl w-full max-w-3xl max-h-[95vh] flex flex-col overflow-hidden shadow-2xl border border-slate-300 print:max-w-none print:max-h-none print:overflow-visible print:bg-white print:border-0 print:shadow-none print:rounded-none"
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
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold cursor-pointer"
              data-testid="qr-print-btn"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'طباعة / PDF' : 'Print / PDF'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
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
              <p className={`${isStandee ? 'text-xs' : 'text-sm'} text-white/85 font-semibold`}>
                {lang === 'ar'
                  ? `توريد مستلزمات المطاعم والمقاهي بالجملة · ${config.cityAr}`
                  : `Wholesale Restaurant & Café Supply · ${config.cityEn}`}
              </p>
              {isVip && (
                <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-400 text-[#0F2942] text-xs font-extrabold mt-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'ar'
                      ? `رابط VIP خاص — ${target.vipRestaurantName}`
                      : `Exclusive VIP Link — ${target.vipRestaurantName}`}
                  </span>
                </div>
              )}
            </div>

            {/* Center QR & Call to Action */}
            <div
              className={`flex-1 flex flex-col items-center justify-center text-center ${
                isStandee ? 'px-6 py-6 gap-4' : 'px-10 py-10 gap-6'
              }`}
            >
              <div className="space-y-1.5">
                <h1
                  className={`font-extrabold text-[#0F2942] tracking-tight ${
                    isStandee ? 'text-xl' : 'text-3xl'
                  }`}
                >
                  {lang === 'ar'
                    ? 'امسح الكود واطلب مستلزمات مطعمك فوراً'
                    : 'Scan to Order Wholesale Supplies'}
                </h1>
                <p className={`text-slate-600 font-semibold ${isStandee ? 'text-xs' : 'text-base'}`}>
                  {lang === 'ar'
                    ? 'بدون كلمة مرور · توصيل صباحي مباشر لباب المطبخ'
                    : 'No password required · Direct morning kitchen delivery'}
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
                    alt="Tawrida QR Code"
                    className={isStandee ? 'w-48 h-48 object-contain' : 'w-64 h-64 object-contain'}
                  />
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

              {/* VIP Credit Note (only for VIP links) */}
              {isVip && typeof target.vipCreditLimit === 'number' && target.vipCreditLimit > 0 && (
                <div className="px-4 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900 tabular-nums">
                  {lang === 'ar'
                    ? `يشمل صلاحية الطلب بالآجل الشهري حتى ${formatSAR(target.vipCreditLimit, 'ar')}`
                    : `Includes VIP Monthly Credit up to ${formatSAR(target.vipCreditLimit, 'en')}`}
                </div>
              )}

              {/* Category Highlights (A4 only for clean spaciousness) */}
              {!isStandee && (
                <div className="grid grid-cols-3 gap-3 w-full max-w-xl pt-2">
                  {[
                    { ar: 'التغليف والمستهلكات', en: 'Disposables & Packaging' },
                    { ar: 'المنظفات والتعقيم', en: 'Cleaning & Hygiene' },
                    { ar: 'الخضار والفواكه الطازجة', en: 'Fresh Produce' },
                  ].map((item) => (
                    <div
                      key={item.en}
                      className="px-3 py-3 rounded-xl bg-[#F8FAFC] border border-slate-200 text-xs sm:text-sm font-extrabold text-[#0F2942]"
                    >
                      {lang === 'ar' ? item.ar : item.en}
                    </div>
                  ))}
                </div>
              )}

              {/* Delivery Cutoff Notice */}
              <div
                className={`w-full max-w-xl rounded-xl bg-emerald-50 border border-emerald-200 text-[#0F2942] flex items-center justify-center gap-2 font-bold ${
                  isStandee ? 'px-3 py-2 text-[11px]' : 'px-5 py-3 text-sm'
                }`}
              >
                <Clock className="w-4 h-4 text-[#059669] shrink-0" />
                <span>{lang === 'ar' ? config.bannerNoticeAr : config.bannerNoticeEn}</span>
              </div>
            </div>

            {/* Footer Strip */}
            <div
              className={`bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 ${
                isStandee ? 'px-5 py-3 text-xs' : 'px-10 py-5 text-sm'
              }`}
            >
              {config.supportPhone && (
                <div className="inline-flex items-center gap-1.5 font-extrabold text-[#0F2942] tabular-nums">
                  <Phone className="w-4 h-4 text-[#059669]" />
                  <span dir="ltr">{config.supportPhone}</span>
                </div>
              )}
              <div className="font-latin font-bold text-[#059669] truncate max-w-[260px]" dir="ltr">
                {displayUrl}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
