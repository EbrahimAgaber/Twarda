import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Save,
  CheckCircle2,
  Clock,
  AlertCircle,
  QrCode,
  FileText,
  RectangleVertical,
  Download,
  Copy,
  Check,
  AlertTriangle,
  Globe,
  BookOpenCheck,
} from 'lucide-react';
import type { Lang, StoreConfig } from '../../../types/tawrida';
import { isDevOrLocalUrl, resolvePublicBaseUrl } from '../../../utils/tawridaLogic';
import type { QrPrintTarget } from './StoreQrPrintModal';

interface AdminSettingsTabProps {
  config: StoreConfig;
  lang: Lang;
  onSaveConfig: (next: StoreConfig) => Promise<void>;
  onOpenQrPrint: (target: QrPrintTarget) => void;
  onOpenCreditLedger?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export const AdminSettingsTab: React.FC<AdminSettingsTabProps> = ({
  config,
  lang,
  onSaveConfig,
  onOpenQrPrint,
  onOpenCreditLedger,
  onDirtyChange,
}) => {
  const [draft, setDraft] = useState<StoreConfig>(config);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  // Storefront QR preview state (prefers configured publicStoreUrl over dev/local origin)
  const storeUrl = useMemo(() => resolvePublicBaseUrl(draft), [draft.publicStoreUrl]);
  const isDevHostUrl = useMemo(() => isDevOrLocalUrl(storeUrl), [storeUrl]);
  const [storeQrUrl, setStoreQrUrl] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    let active = true;
    setStoreQrUrl('');
    QRCode.toDataURL(storeUrl, {
      width: 512,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: { dark: '#0F2942', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setStoreQrUrl(url);
      })
      .catch(() => {
        if (active) setStoreQrUrl('');
      });
    return () => {
      active = false;
    };
  }, [storeUrl]);

  const handleCopyText = async (key: string, text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // ignore
    }
  };

  const handleDownloadStoreQr = () => {
    if (!storeQrUrl) return;
    const link = document.createElement('a');
    link.href = storeQrUrl;
    link.download = 'tawrida-store-qr.png';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Sync external live updates only when the owner has no unsaved local edits
  useEffect(() => {
    if (!dirty) {
      setDraft(config);
    }
  }, [config, dirty]);

  const updateDraft = (patch: Partial<StoreConfig>) => {
    setDirty(true);
    setError('');
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await onSaveConfig({ ...draft, updatedAt: new Date().toISOString() });
      setDirty(false);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر حفظ الإعدادات. يرجى المحاولة مرة أخرى.'
            : 'Failed to save settings. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  const saveButton = (
    <button
      type="submit"
      disabled={saving}
      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white text-sm font-bold cursor-pointer min-h-[44px]"
      data-testid="save-settings-btn"
    >
      {saved ? <CheckCircle2 className="w-4 h-4" /> : <Save className="w-4 h-4" />}
      <span>
        {saving
          ? lang === 'ar'
            ? 'جاري الحفظ...'
            : 'Saving...'
          : saved
            ? lang === 'ar'
              ? 'تم الحفظ'
              : 'Saved'
            : lang === 'ar'
              ? 'حفظ الإعدادات'
              : 'Save Settings'}
      </span>
    </button>
  );

  return (
    <div className="space-y-5" data-testid="admin-settings-tab">
      {/* Compact redirect hint for VIP Links moved to Credit Ledger */}
      {onOpenCreditLedger && (
        <div className="bg-amber-50/70 border border-amber-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-amber-950 inline-flex items-center gap-2">
            <BookOpenCheck className="w-4 h-4 text-[#D97706] shrink-0" />
            <span>
              {lang === 'ar'
                ? 'تم نقل إدارة روابط VIP للآجل الشهري إلى تبويب دفتر الآجل لتجميعها في مكان واحد.'
                : 'VIP monthly credit links now live in the Credit Ledger tab so everything is in one place.'}
            </span>
          </span>
          <button
            type="button"
            onClick={onOpenCreditLedger}
            className="px-3 py-1.5 rounded-lg bg-[#0F2942] hover:bg-[#173A5C] text-white font-bold cursor-pointer shrink-0"
            data-testid="settings-open-credit-ledger-btn"
          >
            {lang === 'ar' ? 'فتح دفتر الآجل' : 'Open Credit Ledger'}
          </button>
        </div>
      )}

      {/* 1. Storefront QR Code & Printable Distribution (A4 / Standee) */}
      <section
        className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
        data-testid="settings-qr-section"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 flex-1 min-w-[240px]">
            <h2 className="text-base sm:text-lg font-extrabold text-[#0F2942] flex items-center gap-2">
              <QrCode className="w-5 h-5 text-[#059669]" />
              <span>
                {lang === 'ar'
                  ? 'رمز QR للمتجر وطباعة البوستر (A4 / ستاندي)'
                  : 'Storefront QR Code & Print Distribution (A4 / Standee)'}
              </span>
            </h2>
            <p className="text-xs text-slate-500">
              {lang === 'ar'
                ? 'اطبع ورقة A4 أو ستاندي طاولة جاهز لتوزيعه على المطاعم والمقاهي للطلب المباشر عبر الكاميرا.'
                : 'Generate print-ready A4 posters or tabletop standee cards to distribute to restaurants for instant ordering.'}
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onOpenQrPrint({
                    url: storeUrl,
                    labelAr: 'رابط متجر توريدة الرئيسي',
                    labelEn: 'Tawrida Main Storefront',
                    initialFormat: 'a4',
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] text-white text-xs sm:text-sm font-bold cursor-pointer min-h-[42px]"
                data-testid="open-qr-a4-btn"
              >
                <FileText className="w-4 h-4 text-[#34D399]" />
                <span>{lang === 'ar' ? 'معاينة وطباعة ورق A4' : 'Generate A4 Poster'}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onOpenQrPrint({
                    url: storeUrl,
                    labelAr: 'رابط متجر توريدة الرئيسي',
                    labelEn: 'Tawrida Main Storefront',
                    initialFormat: 'standee',
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-bold cursor-pointer min-h-[42px]"
                data-testid="open-qr-standee-btn"
              >
                <RectangleVertical className="w-4 h-4" />
                <span>{lang === 'ar' ? 'معاينة وطباعة ستاندي' : 'Generate Standee Card'}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadStoreQr}
                disabled={!storeQrUrl}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 disabled:opacity-40 text-[#0F2942] text-xs font-bold cursor-pointer min-h-[42px]"
              >
                <Download className="w-4 h-4 text-[#059669]" />
                <span>{lang === 'ar' ? 'تحميل صورة QR' : 'Download QR PNG'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleCopyText('store-url', storeUrl)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-[#0F2942] text-xs font-bold cursor-pointer min-h-[42px]"
              >
                {copiedKey === 'store-url' ? (
                  <Check className="w-4 h-4 text-[#059669]" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                <span>
                  {copiedKey === 'store-url'
                    ? lang === 'ar'
                      ? 'تم نسخ الرابط'
                      : 'Link Copied'
                    : lang === 'ar'
                      ? 'نسخ رابط المتجر'
                      : 'Copy Store Link'}
                </span>
              </button>
            </div>
          </div>

          {storeQrUrl && (
            <div className="p-2.5 rounded-2xl border-2 border-[#059669]/30 bg-white shrink-0">
              <img
                src={storeQrUrl}
                alt="Storefront QR preview"
                className="w-24 h-24 sm:w-28 sm:h-28 object-contain"
              />
            </div>
          )}
        </div>

        {/* Live Encoded Public Storefront URL Control */}
        <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="public-store-url-input"
              className="font-bold text-[#0F2942] inline-flex items-center gap-1.5"
            >
              <Globe className="w-3.5 h-3.5 text-[#059669]" />
              <span>
                {lang === 'ar'
                  ? 'رابط المتجر العام لرموز QR والروابط المشتركة'
                  : 'Public Storefront URL (used in QR codes & shared links)'}
              </span>
            </label>
            <span className="font-latin text-[11px] font-bold text-[#059669]" dir="ltr">
              {storeUrl}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="public-store-url-input"
              type="url"
              dir="ltr"
              value={draft.publicStoreUrl || ''}
              onChange={(e) => updateDraft({ publicStoreUrl: e.target.value })}
              placeholder={
                lang === 'ar'
                  ? 'مثال: https://your-store.com (اتركه فارغاً لاستخدام الرابط الحالي)'
                  : 'e.g. https://your-store.com (leave blank to use current host)'
              }
              className="flex-1 min-w-[240px] px-3.5 py-2 rounded-xl border border-slate-300 bg-[#F8FAFC] text-sm font-latin"
              data-testid="public-store-url-input"
            />
            <button
              type="button"
              onClick={async () => {
                setSaving(true);
                setError('');
                try {
                  await onSaveConfig({ ...draft, updatedAt: new Date().toISOString() });
                  setDirty(false);
                  setSaved(true);
                  window.setTimeout(() => setSaved(false), 2500);
                } catch (err) {
                  setError(
                    err instanceof Error
                      ? err.message
                      : lang === 'ar'
                        ? 'تعذر حفظ الرابط العام.'
                        : 'Failed to save public URL.'
                  );
                } finally {
                  setSaving(false);
                }
              }}
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] disabled:opacity-50 text-white text-xs font-bold cursor-pointer min-h-[38px]"
              data-testid="save-public-url-btn"
            >
              {lang === 'ar' ? 'حفظ الرابط وتحديث QR' : 'Save URL & Refresh QR'}
            </button>
          </div>
          {isDevHostUrl && (
            <div
              className="flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 font-bold"
              data-testid="settings-dev-url-warning"
            >
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                {lang === 'ar'
                  ? 'الرابط الحالي خاص ببيئة التطوير (ais-dev أو localhost). أدخل رابط المتجر العام/المنشور أعلاه قبل طباعة ملصقات QR أو إرسال روابط VIP للعملاء.'
                  : 'Currently encoding a dev/local URL (ais-dev or localhost). Enter your published/shared storefront URL above before printing QR posters or sending VIP links.'}
              </span>
            </div>
          )}
        </div>
      </section>

      {/* 3. General Store Configuration Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-2xl p-5 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#0F2942] flex items-center gap-2">
              <Clock className="w-5 h-5 text-[#F59E0B]" />
              <span>
                {lang === 'ar'
                  ? 'إعدادات موعد الإغلاق اليومي والفوترة'
                  : 'Cutoff Time, Delivery Notice & ZATCA Settings'}
              </span>
            </h2>
          <p className="text-xs text-slate-500">
            {lang === 'ar'
              ? 'يظهر موعد الإغلاق والتنبيه مباشرة في أعلى صفحة الطلب للمطاعم (بتوقيت السعودية).'
              : 'Cutoff time and banner message display immediately at the top of the ordering page (KSA time).'}
          </p>
        </div>

        {saveButton}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Brand Identity & Cutoff Schedule */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'اسم المتجر (عربي)' : 'Store Name (Arabic)'}
          </span>
          <input
            type="text"
            value={draft.storeNameAr}
            onChange={(e) => updateDraft({ storeNameAr: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold"
            data-testid="store-name-ar-input"
          />
        </label>

        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'اسم المتجر (إنجليزي)' : 'Store Name (English)'}
          </span>
          <input
            type="text"
            dir="ltr"
            value={draft.storeNameEn}
            onChange={(e) => updateDraft({ storeNameEn: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold"
            data-testid="store-name-en-input"
          />
        </label>

        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'وقت إغلاق الطلبات اليومي (24 ساعة)' : 'Daily Cutoff Time (24h)'}
          </span>
          <input
            type="time"
            value={draft.cutoffTime}
            onChange={(e) => updateDraft({ cutoffTime: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold tabular-nums"
          />
        </label>

        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'وقت التوصيل الصباحي (24 ساعة)' : 'Morning Delivery Time (24h)'}
          </span>
          <input
            type="time"
            value={draft.deliveryTime}
            onChange={(e) => updateDraft({ deliveryTime: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold tabular-nums"
          />
        </label>

        <label className="block space-y-1 sm:col-span-2">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'نص شريط التنبيه بالعربي' : 'Arabic Cutoff Banner Message'}
          </span>
          <input
            type="text"
            value={draft.bannerNoticeAr}
            onChange={(e) => updateDraft({ bannerNoticeAr: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
          />
        </label>

        <label className="block space-y-1 sm:col-span-2">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'نص شريط التنبيه بالإنجليزي' : 'English Cutoff Banner Message'}
          </span>
          <input
            type="text"
            dir="ltr"
            value={draft.bannerNoticeEn}
            onChange={(e) => updateDraft({ bannerNoticeEn: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
          />
        </label>
      </div>

      {/* Contact, City & Delivery Fees */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-slate-100 text-xs">
        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'رقم واتساب استقبال الطلبات' : 'Order WhatsApp Number'}
          </span>
          <input
            type="tel"
            dir="ltr"
            value={draft.whatsappNumber}
            onChange={(e) => updateDraft({ whatsappNumber: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm tabular-nums"
          />
        </label>

        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'رقم خدمة العملاء (الهاتف)' : 'Support Phone'}
          </span>
          <input
            type="tel"
            dir="ltr"
            value={draft.supportPhone}
            onChange={(e) => updateDraft({ supportPhone: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm tabular-nums"
          />
        </label>

        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'رسوم التوصيل (ر.س)' : 'Delivery Fee (SAR)'}
          </span>
          <input
            type="number"
            min="0"
            value={draft.deliveryFee}
            onChange={(e) => updateDraft({ deliveryFee: Math.max(0, Number(e.target.value) || 0) })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm tabular-nums"
          />
        </label>

        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'حد التوصيل المجاني (ر.س)' : 'Free Delivery Threshold (SAR)'}
          </span>
          <input
            type="number"
            min="0"
            value={draft.freeDeliveryThreshold}
            onChange={(e) =>
              updateDraft({ freeDeliveryThreshold: Math.max(0, Number(e.target.value) || 0) })
            }
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm tabular-nums"
          />
        </label>

        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'المدينة (عربي)' : 'City (Arabic)'}
          </span>
          <input
            type="text"
            value={draft.cityAr}
            onChange={(e) => updateDraft({ cityAr: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
          />
        </label>

        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'المدينة (إنجليزي)' : 'City (English)'}
          </span>
          <input
            type="text"
            dir="ltr"
            value={draft.cityEn}
            onChange={(e) => updateDraft({ cityEn: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
          />
        </label>
      </div>

      {/* ZATCA VAT Compliance & Commercial Registration */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-100 text-xs">
        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'وضع ضريبة القيمة المضافة (ZATCA)' : 'ZATCA / VAT Status'}
          </span>
          <select
            value={draft.zatcaComplianceType}
            onChange={(e) =>
              updateDraft({
                zatcaComplianceType:
                  e.target.value === 'phase_1' ? 'phase_1' : 'non_registered',
              })
            }
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold bg-white"
            data-testid="zatca-compliance-select"
          >
            <option value="non_registered">
              {lang === 'ar'
                ? 'غير مسجل في ضريبة القيمة المضافة (0%)'
                : 'Non-VAT Registered (0% VAT)'}
            </option>
            <option value="phase_1">
              {lang === 'ar'
                ? 'مسجل — الفوترة الإلكترونية المرحلة الأولى (15% VAT + QR)'
                : 'VAT Registered — ZATCA Phase 1 (15% VAT + QR)'}
            </option>
          </select>
        </label>

        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'الرقم الضريبي (15 رقم)' : 'ZATCA VAT Number (15 digits)'}
          </span>
          <input
            type="text"
            dir="ltr"
            placeholder="300000000000003"
            value={draft.vatNumber}
            onChange={(e) => updateDraft({ vatNumber: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm tabular-nums"
          />
        </label>

        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'رقم السجل التجاري (CR)' : 'Commercial Register (CR)'}
          </span>
          <input
            type="text"
            dir="ltr"
            value={draft.commercialRegister}
            onChange={(e) => updateDraft({ commercialRegister: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm tabular-nums"
          />
        </label>

        {draft.zatcaComplianceType === 'phase_1' && (
          <label className="inline-flex items-center gap-2.5 pt-6 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.pricesIncludeVat}
              onChange={(e) => updateDraft({ pricesIncludeVat: e.target.checked })}
              className="w-4 h-4 accent-[#059669]"
            />
            <span className="text-sm font-bold text-[#0F2942]">
              {lang === 'ar'
                ? 'أسعار الكتالوج شاملة الضريبة (15%)'
                : 'Catalog prices already include 15% VAT'}
            </span>
          </label>
        )}
      </div>

      {/* Bank Transfer Details */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-100 text-xs">
        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'اسم البنك للتحويل' : 'Bank Name'}
          </span>
          <input
            type="text"
            placeholder={lang === 'ar' ? 'مصرف الراجحي' : 'Al Rajhi Bank'}
            value={draft.bankName}
            onChange={(e) => updateDraft({ bankName: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
          />
        </label>

        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'اسم صاحب الحساب البنكي' : 'Bank Account Holder'}
          </span>
          <input
            type="text"
            value={draft.bankAccountHolder}
            onChange={(e) => updateDraft({ bankAccountHolder: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
          />
        </label>

        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'رقم الآيبان (IBAN)' : 'Bank Transfer IBAN'}
          </span>
          <input
            type="text"
            dir="ltr"
            placeholder="SA00 0000 0000 0000 0000 0000"
            value={draft.bankIban}
            onChange={(e) => updateDraft({ bankIban: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-latin tabular-nums"
          />
        </label>
      </div>

      {/* Store Open / Closed Status */}
      <div className="pt-4 border-t border-slate-100 space-y-3 text-xs">
        <label className="inline-flex items-center gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={draft.isAcceptingOrders}
            onChange={(e) => updateDraft({ isAcceptingOrders: e.target.checked })}
            className="w-4 h-4 accent-[#059669]"
          />
          <span className="text-sm font-bold text-[#0F2942]">
            {lang === 'ar'
              ? 'استقبال الطلبات مفتوح حالياً للمطاعم'
              : 'Store is currently open for restaurant orders'}
          </span>
        </label>

        {!draft.isAcceptingOrders && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="font-bold text-slate-700">
                {lang === 'ar' ? 'رسالة الإغلاق بالعربي' : 'Closed Notice (Arabic)'}
              </span>
              <input
                type="text"
                value={draft.closedMessageAr}
                onChange={(e) => updateDraft({ closedMessageAr: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-bold text-slate-700">
                {lang === 'ar' ? 'رسالة الإغلاق بالإنجليزي' : 'Closed Notice (English)'}
              </span>
              <input
                type="text"
                dir="ltr"
                value={draft.closedMessageEn}
                onChange={(e) => updateDraft({ closedMessageEn: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </label>
          </div>
        )}
      </div>

      {/* Bottom Save Bar for Mobile */}
      <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
        <span className="text-xs text-slate-500">
          {dirty
            ? lang === 'ar'
              ? 'لديك تغييرات غير محفوظة'
              : 'You have unsaved changes'
            : lang === 'ar'
              ? 'جميع الإعدادات محدثة'
              : 'All settings up to date'}
        </span>
        {saveButton}
      </div>
    </form>
    </div>
  );
};
