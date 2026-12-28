import React, { useState } from 'react';
import { Save, CheckCircle2, Clock } from 'lucide-react';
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
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveConfig({ ...draft, updatedAt: new Date().toISOString() });
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
    } finally {
      setSaving(false);
    }
  };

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
              ? 'يظهر موعد الإغلاق والتنبيه مباشرة في أعلى صفحة الطلب للمطاعم.'
              : 'Cutoff time and banner message display immediately at the top of the ordering page.'}
          </p>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white text-sm font-bold cursor-pointer min-h-[44px]"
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
      </div>

      {/* Cutoff & Banner Section */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'وقت إغلاق الطلبات اليومي (24 ساعة)' : 'Daily Cutoff Time (24h)'}
          </span>
          <input
            type="time"
            value={draft.cutoffTime}
            onChange={(e) => setDraft({ ...draft, cutoffTime: e.target.value })}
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
            onChange={(e) => setDraft({ ...draft, deliveryTime: e.target.value })}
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
            onChange={(e) => setDraft({ ...draft, bannerNoticeAr: e.target.value })}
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
            onChange={(e) => setDraft({ ...draft, bannerNoticeEn: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
          />
        </label>
      </div>

      {/* Store Status, WhatsApp, Delivery Fee */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-100 text-xs">
        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'رقم واتساب استقبال الطلبات' : 'Order WhatsApp Number'}
          </span>
          <input
            type="tel"
            dir="ltr"
            value={draft.whatsappNumber}
            onChange={(e) => setDraft({ ...draft, whatsappNumber: e.target.value })}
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
            onChange={(e) => setDraft({ ...draft, deliveryFee: Math.max(0, Number(e.target.value) || 0) })}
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
              setDraft({ ...draft, freeDeliveryThreshold: Math.max(0, Number(e.target.value) || 0) })
            }
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm tabular-nums"
          />
        </label>
      </div>

      {/* ZATCA & Bank Details */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-100 text-xs">
        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'الرقم الضريبي (ZATCA VAT)' : 'ZATCA VAT Number'}
          </span>
          <input
            type="text"
            dir="ltr"
            value={draft.vatNumber}
            onChange={(e) => setDraft({ ...draft, vatNumber: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm tabular-nums"
          />
        </label>

        <label className="block space-y-1">
          <span className="font-bold text-slate-700">
            {lang === 'ar' ? 'رقم الآيبان للتحويل البنكي (IBAN)' : 'Bank Transfer IBAN'}
          </span>
          <input
            type="text"
            dir="ltr"
            value={draft.bankIban}
            onChange={(e) => setDraft({ ...draft, bankIban: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-latin tabular-nums"
          />
        </label>

        <label className="inline-flex items-center gap-2.5 sm:col-span-2 pt-1 cursor-pointer">
          <input
            type="checkbox"
            checked={draft.isAcceptingOrders}
            onChange={(e) => setDraft({ ...draft, isAcceptingOrders: e.target.checked })}
            className="w-4 h-4 accent-[#059669]"
          />
          <span className="text-sm font-bold text-[#0F2942]">
            {lang === 'ar'
              ? 'استقبال الطلبات مفتوح حالياً للمطاعم'
              : 'Store is currently open for restaurant orders'}
          </span>
        </label>
      </div>
    </form>
  );
};
