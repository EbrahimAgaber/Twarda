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
  Sparkles,
  RefreshCw,
  MessageCircle,
  Link2,
} from 'lucide-react';
import type { B2BOrder, CreditAccount, Lang, StoreConfig } from '../../../types/tawrida';
import { formatSAR, normalizePhoneKey } from '../../../utils/tawridaLogic';
import type { QrPrintTarget } from './StoreQrPrintModal';

interface AdminSettingsTabProps {
  config: StoreConfig;
  lang: Lang;
  creditAccounts: CreditAccount[];
  orders: B2BOrder[];
  onSaveConfig: (next: StoreConfig) => Promise<void>;
  onUpsertCredit: (payload: {
    id?: string;
    restaurantName: string;
    contactPhone: string;
    creditLimit: number;
    active: boolean;
    notes?: string;
    regenerateVipToken?: boolean;
  }) => Promise<void>;
  onOpenQrPrint: (target: QrPrintTarget) => void;
}

export const AdminSettingsTab: React.FC<AdminSettingsTabProps> = ({
  config,
  lang,
  creditAccounts,
  orders,
  onSaveConfig,
  onUpsertCredit,
  onOpenQrPrint,
}) => {
  const [draft, setDraft] = useState<StoreConfig>(config);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  // Storefront QR preview state
  const storeUrl = typeof window !== 'undefined' ? window.location.origin : 'https://tawrida.cloud.run';
  const [storeQrUrl, setStoreQrUrl] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // VIP Link generator state
  const [vipName, setVipName] = useState('');
  const [vipPhone, setVipPhone] = useState('');
  const [vipLimit, setVipLimit] = useState('1000');
  const [vipNotes, setVipNotes] = useState('');
  const [vipBusy, setVipBusy] = useState(false);
  const [vipError, setVipError] = useState('');
  const [vipSuccessUrl, setVipSuccessUrl] = useState('');

  useEffect(() => {
    let active = true;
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

  // Summarize restaurants from order history so the owner can grant VIP links in 1 tap
  const restaurantTotals = useMemo(() => {
    const map = new Map<
      string,
      { restaurantName: string; contactPhone: string; totalSpent: number; orderCount: number }
    >();
    for (const order of orders) {
      if (order.status === 'cancelled') continue;
      const key = normalizePhoneKey(order.contactPhone) || order.restaurantName.trim().toLowerCase();
      if (!key) continue;
      const prev = map.get(key);
      if (prev) {
        prev.totalSpent = Math.round((prev.totalSpent + (order.grandTotal || 0)) * 100) / 100;
        prev.orderCount += 1;
      } else {
        map.set(key, {
          restaurantName: order.restaurantName,
          contactPhone: order.contactPhone,
          totalSpent: Math.round((order.grandTotal || 0) * 100) / 100,
          orderCount: 1,
        });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.totalSpent - a.totalSpent)
      .slice(0, 8);
  }, [orders]);

  const buildVipUrl = (token?: string) => (token ? `${storeUrl}/?vip=${encodeURIComponent(token)}` : '');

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

  const handleGenerateVipLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setVipError('');
    setVipSuccessUrl('');
    const cleanName = vipName.trim();
    const cleanPhone = vipPhone.trim();
    const limitNum = Math.max(100, Number(vipLimit) || 1000);
    if (!cleanName || !cleanPhone) {
      setVipError(
        lang === 'ar'
          ? 'يرجى إدخال اسم المطعم ورقم الجوال.'
          : 'Please enter both restaurant name and phone number.'
      );
      return;
    }
    setVipBusy(true);
    try {
      await onUpsertCredit({
        restaurantName: cleanName,
        contactPhone: cleanPhone,
        creditLimit: limitNum,
        active: true,
        notes: vipNotes.trim() || undefined,
      });
      setVipName('');
      setVipPhone('');
      setVipLimit('1000');
      setVipNotes('');
      setVipSuccessUrl(cleanName);
    } catch (err) {
      setVipError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر إنشاء رابط VIP.'
            : 'Could not generate VIP link.'
      );
    } finally {
      setVipBusy(false);
    }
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
      {/* 1. VIP Credit Links Generator */}
      <section
        className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5"
        data-testid="settings-vip-links-section"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-extrabold text-[#0F2942] flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#F59E0B]" />
              <span>
                {lang === 'ar'
                  ? 'روابط VIP للآجل الشهري (مخصص للمطاعم المعتمدة)'
                  : 'VIP Monthly Credit Links'}
              </span>
            </h2>
            <p className="text-xs text-slate-500">
              {lang === 'ar'
                ? 'خيار الدفع الآجل مخفي تماماً عن المطاعم العادية ولا يظهر إلا للمطعم الذي يفتح رابطه الخاص (VIP) وبحد الطلبات المعتمد له.'
                : 'Credited (monthly tab) checkout is completely hidden unless a restaurant opens its private VIP link, capped to its approved amount.'}
            </p>
          </div>
        </div>

        {/* Quick-select from restaurants that have ordered */}
        {restaurantTotals.length > 0 && (
          <div className="space-y-2">
            <span className="block text-xs font-bold text-slate-600">
              {lang === 'ar'
                ? 'اختيار سريع من المطاعم التي طلبت سابقاً (مع إجمالي طلباتها):'
                : 'Quick-select from ordering restaurants (with total spend):'}
            </span>
            <div className="flex flex-wrap gap-2">
              {restaurantTotals.map((r) => (
                <button
                  key={`${r.contactPhone}-${r.restaurantName}`}
                  type="button"
                  onClick={() => {
                    setVipName(r.restaurantName);
                    setVipPhone(r.contactPhone);
                    setVipLimit(String(Math.max(1000, Math.ceil(r.totalSpent / 100) * 100)));
                    setVipError('');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-amber-50 border border-slate-200 hover:border-amber-300 text-xs font-bold text-[#0F2942] cursor-pointer transition-colors"
                >
                  <span>{r.restaurantName}</span>
                  <span className="text-[11px] font-extrabold text-[#059669] tabular-nums">
                    ({formatSAR(r.totalSpent, lang)})
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Generate VIP Link Form */}
        <form
          onSubmit={handleGenerateVipLink}
          className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end bg-[#F8FAFC] border border-slate-200 rounded-xl p-4"
        >
          <label className="block space-y-1 text-xs">
            <span className="font-bold text-slate-700">
              {lang === 'ar' ? 'اسم المطعم *' : 'Restaurant Name *'}
            </span>
            <input
              type="text"
              required
              value={vipName}
              onChange={(e) => setVipName(e.target.value)}
              placeholder={lang === 'ar' ? 'مثال: مطعم النخيل' : 'e.g. Restaurant X'}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm"
              data-testid="vip-restaurant-name-input"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-bold text-slate-700">
              {lang === 'ar' ? 'رقم الجوال *' : 'Phone Number *'}
            </span>
            <input
              type="tel"
              dir="ltr"
              required
              value={vipPhone}
              onChange={(e) => setVipPhone(e.target.value)}
              placeholder="05XXXXXXXX"
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm tabular-nums"
              data-testid="vip-phone-input"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-bold text-slate-700">
              {lang === 'ar' ? 'إجمالي سقف الآجل (ر.س) *' : 'Approved Credit Limit (SAR) *'}
            </span>
            <input
              type="number"
              min="100"
              step="100"
              required
              value={vipLimit}
              onChange={(e) => setVipLimit(e.target.value)}
              placeholder="1000"
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold tabular-nums"
              data-testid="vip-limit-input"
            />
          </label>

          <button
            type="submit"
            disabled={vipBusy}
            className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] disabled:opacity-50 text-white text-xs sm:text-sm font-bold cursor-pointer min-h-[44px]"
            data-testid="generate-vip-link-btn"
          >
            <Link2 className="w-4 h-4 text-[#F59E0B]" />
            <span>
              {vipBusy
                ? lang === 'ar'
                  ? 'جاري الإنشاء...'
                  : 'Generating...'
                : lang === 'ar'
                  ? 'إنشاء رابط VIP'
                  : 'Generate VIP Link'}
            </span>
          </button>

          <label className="block space-y-1 text-xs sm:col-span-4">
            <span className="font-bold text-slate-700">
              {lang === 'ar' ? 'ملاحظة داخلية (اختياري)' : 'Internal Note (optional)'}
            </span>
            <input
              type="text"
              value={vipNotes}
              onChange={(e) => setVipNotes(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'مثال: معتمد بعد وصول طلباته إلى 1000 ر.س'
                  : 'e.g. Granted VIP after reaching 1,000 SAR order total'
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
            />
          </label>
        </form>

        {vipError && (
          <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{vipError}</span>
          </div>
        )}

        {vipSuccessUrl && (
          <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#059669]" />
            <span>
              {lang === 'ar'
                ? `تم إنشاء رابط VIP بنجاح لمطعم "${vipSuccessUrl}" — يمكنك نسخه أو إرساله عبر الواتساب أدناه.`
                : `VIP link generated for "${vipSuccessUrl}" — copy or share via WhatsApp below.`}
            </span>
          </div>
        )}

        {/* Active / Generated VIP Links List */}
        {creditAccounts.length > 0 ? (
          <div className="space-y-2.5">
            {creditAccounts.map((acc) => {
              const vipUrl = buildVipUrl(acc.vipToken);
              const remaining = Math.max(0, acc.creditLimit - acc.currentBalance);
              const cleanWaPhone = normalizePhoneKey(acc.contactPhone);
              const waMessage =
                lang === 'ar'
                  ? `مرحباً ${acc.restaurantName}، تم تفعيل رابط VIP الخاص بكم في توريدة مع صلاحية الطلب بالآجل حتى ${formatSAR(acc.creditLimit, 'ar')}:\n${vipUrl}`
                  : `Hello ${acc.restaurantName}, your Tawrida VIP ordering link with ${formatSAR(acc.creditLimit, 'en')} monthly credit is ready:\n${vipUrl}`;
              const waHref = cleanWaPhone
                ? `https://wa.me/${cleanWaPhone}?text=${encodeURIComponent(waMessage)}`
                : `https://wa.me/?text=${encodeURIComponent(waMessage)}`;

              return (
                <div
                  key={acc.id}
                  className={`p-3.5 rounded-xl border flex flex-col gap-2.5 ${
                    acc.active
                      ? 'bg-white border-slate-200'
                      : 'bg-slate-50 border-slate-200 opacity-75'
                  }`}
                  data-testid={`settings-vip-row-${acc.id}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[11px] font-extrabold">
                        VIP
                      </span>
                      <span className="font-extrabold text-sm text-[#0F2942]">
                        {acc.restaurantName}
                      </span>
                      <span className="text-xs text-slate-500 tabular-nums" dir="ltr">
                        {acc.contactPhone}
                      </span>
                      {!acc.active && (
                        <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[11px] font-bold">
                          {lang === 'ar' ? 'موقوف' : 'Suspended'}
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-bold tabular-nums text-slate-600">
                      {lang === 'ar' ? 'الحد:' : 'Limit:'}{' '}
                      <span className="text-[#0F2942]">{formatSAR(acc.creditLimit, lang)}</span> ·{' '}
                      {lang === 'ar' ? 'المتبقي:' : 'Left:'}{' '}
                      <span className="text-[#059669]">{formatSAR(remaining, lang)}</span>
                    </div>
                  </div>

                  {vipUrl && (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        dir="ltr"
                        value={vipUrl}
                        onFocus={(e) => e.currentTarget.select()}
                        className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-latin text-slate-700"
                      />
                      <button
                        type="button"
                        onClick={() => handleCopyText(acc.id, vipUrl)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold cursor-pointer"
                      >
                        {copiedKey === acc.id ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {copiedKey === acc.id
                            ? lang === 'ar'
                              ? 'تم النسخ'
                              : 'Copied'
                            : lang === 'ar'
                              ? 'نسخ'
                              : 'Copy'}
                        </span>
                      </button>
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-800 text-xs font-bold"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'واتساب' : 'WhatsApp'}</span>
                      </a>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenQrPrint({
                            url: vipUrl,
                            labelAr: `رابط VIP — ${acc.restaurantName}`,
                            labelEn: `VIP Link — ${acc.restaurantName}`,
                            vipRestaurantName: acc.restaurantName,
                            vipCreditLimit: acc.creditLimit,
                            initialFormat: 'a4',
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-[#0F2942] text-xs font-bold cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5 text-[#059669]" />
                        <span>{lang === 'ar' ? 'طباعة QR' : 'Print QR'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void onUpsertCredit({
                            id: acc.id,
                            restaurantName: acc.restaurantName,
                            contactPhone: acc.contactPhone,
                            creditLimit: acc.creditLimit,
                            active: acc.active,
                            notes: acc.notes,
                            regenerateVipToken: true,
                          })
                        }
                        title={lang === 'ar' ? 'تجديد الرابط (يلغي الرابط السابق)' : 'Regenerate link (revokes old link)'}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 text-xs font-bold cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">
                          {lang === 'ar' ? 'تجديد' : 'Rotate'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void onUpsertCredit({
                            id: acc.id,
                            restaurantName: acc.restaurantName,
                            contactPhone: acc.contactPhone,
                            creditLimit: acc.creditLimit,
                            active: !acc.active,
                            notes: acc.notes,
                          })
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 text-xs font-bold cursor-pointer"
                      >
                        {acc.active
                          ? lang === 'ar'
                            ? 'إيقاف'
                            : 'Pause'
                          : lang === 'ar'
                            ? 'تفعيل'
                            : 'Resume'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-500 text-center py-2">
            {lang === 'ar'
              ? 'لم يتم إنشاء أي رابط VIP بعد. أدخل اسم المطعم ورقم الجوال وسقف الآجل (مثلاً 1000 ر.س) أعلاه.'
              : 'No VIP links yet. Enter a restaurant name, phone, and approved credit limit (e.g. 1,000 SAR) above.'}
          </p>
        )}
      </section>

      {/* 2. Storefront QR Code & Printable Distribution (A4 / Standee) */}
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
    </div>
  );
};
