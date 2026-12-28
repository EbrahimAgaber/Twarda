import React, { useEffect, useState } from 'react';
import { Save, CheckCircle2, Clock, AlertCircle } from 'lucide-react';
import type { Lang, StoreConfig } from '../../../types/tawrida';

interface AdminSettingsTabProps {
  config: StoreConfig;
  lang: Lang;
  onSaveConfig: (next: StoreConfig) => Promise<void>;
}

export const AdminSettingsTab: React.FC<AdminSettingsTabProps> = ({
  config,
  lang,
  onSaveConfig,
}) => {
  const [draft, setDraft] = useState<StoreConfig>(config);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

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
    <form
      onSubmit={handleSubmit}
      className="bg-white border border-slate-200 rounded-2xl p-5 space-y-6"
      data-testid="admin-settings-tab"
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

      {/* Cutoff & Banner Section */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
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
  );
};
