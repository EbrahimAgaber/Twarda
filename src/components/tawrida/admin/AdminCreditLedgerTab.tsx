import React, { useMemo, useState } from 'react';
import {
  BookOpenCheck,
  Plus,
  Banknote,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  QrCode,
  ListChecks,
  FileText,
  MessageCircle,
  RefreshCw,
} from 'lucide-react';
import type {
  B2BOrder,
  CreditAccount,
  Lang,
  RestaurantKitchenList,
  StoreConfig,
} from '../../../types/tawrida';
import { formatSAR, normalizePhoneKey, resolvePublicBaseUrl } from '../../../utils/tawridaLogic';
import type { QrPrintTarget } from './StoreQrPrintModal';
import type { RestaurantListTarget } from './AdminRestaurantListModal';

interface AdminCreditLedgerTabProps {
  accounts: CreditAccount[];
  kitchenLists?: Record<string, RestaurantKitchenList>;
  orders?: B2BOrder[];
  config?: StoreConfig;
  lang: Lang;
  onUpsertAccount: (payload: {
    id?: string;
    restaurantName: string;
    contactPhone: string;
    creditLimit: number;
    discountPercent?: number;
    active: boolean;
    notes?: string;
    regenerateVipToken?: boolean;
  }) => Promise<void>;
  onRecordPayment: (accountId: string, payload: { amount: number; note?: string }) => Promise<void>;
  onOpenQrPrint?: (target: QrPrintTarget) => void;
  onOpenKitchenList?: (target: RestaurantListTarget) => void;
  onOpenStatement?: (account: CreditAccount) => void;
}

export const AdminCreditLedgerTab: React.FC<AdminCreditLedgerTabProps> = ({
  accounts,
  kitchenLists = {},
  orders = [],
  config,
  lang,
  onUpsertAccount,
  onRecordPayment,
  onOpenQrPrint,
  onOpenKitchenList,
  onOpenStatement,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [restaurantName, setRestaurantName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [creditLimit, setCreditLimit] = useState('1000');
  const [discountPercent, setDiscountPercent] = useState('0');
  const [notes, setNotes] = useState('');

  const [paymentDrafts, setPaymentDrafts] = useState<Record<string, { amount: string; note: string }>>({});
  const [discountDrafts, setDiscountDrafts] = useState<Record<string, string>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string>('');

  const storeOrigin = useMemo(() => resolvePublicBaseUrl(config), [config]);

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

  const totalOutstanding = useMemo(
    () => accounts.reduce((sum, a) => sum + (a.currentBalance || 0), 0),
    [accounts]
  );

  const standaloneLists = useMemo(() => {
    const accountPhones = new Set(accounts.map((a) => normalizePhoneKey(a.contactPhone)));
    return Object.values(kitchenLists).filter(
      (list) => list.items?.length > 0 && !accountPhones.has(list.normalizedPhone)
    );
  }, [accounts, kitchenLists]);

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (restaurantName.trim().length < 2) {
      setFormError(
        lang === 'ar'
          ? 'يرجى إدخال اسم مطعم صحيح (حرفان على الأقل).'
          : 'Please enter a valid restaurant name (at least 2 characters).'
      );
      return;
    }
    if (normalizePhoneKey(contactPhone).length < 8) {
      setFormError(
        lang === 'ar'
          ? 'يرجى إدخال رقم جوال صحيح (8 أرقام على الأقل).'
          : 'Please enter a valid phone number (at least 8 digits).'
      );
      return;
    }
    setBusyId('new');
    try {
      await onUpsertAccount({
        restaurantName: restaurantName.trim(),
        contactPhone: contactPhone.trim(),
        creditLimit: Math.max(100, Number(creditLimit) || 1000),
        discountPercent: Math.min(50, Math.max(0, Number(discountPercent) || 0)),
        active: true,
        notes: notes.trim() || undefined,
      });
      setRestaurantName('');
      setContactPhone('');
      setCreditLimit('1000');
      setDiscountPercent('0');
      setNotes('');
      setFormError('');
      setShowAddForm(false);
    } catch {
      // AdminDashboard surfaces the error banner
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyVipLink = async (acc: CreditAccount) => {
    if (!acc.vipToken) return;
    try {
      await navigator.clipboard.writeText(`${storeOrigin}/?vip=${encodeURIComponent(acc.vipToken)}`);
      setCopiedId(acc.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === acc.id ? null : prev)), 2000);
    } catch {
      // ignore
    }
  };

  const handlePaymentSubmit = async (accountId: string) => {
    const draft = paymentDrafts[accountId];
    const amount = Number(draft?.amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) return;
    setBusyId(accountId);
    try {
      await onRecordPayment(accountId, { amount, note: draft?.note?.trim() || undefined });
      setPaymentDrafts((prev) => {
        const copy = { ...prev };
        delete copy[accountId];
        return copy;
      });
    } catch {
      // AdminDashboard surfaces the error banner
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4" data-testid="admin-credit-tab">
      {/* KPI Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base sm:text-lg font-extrabold text-[#0F2942] flex items-center gap-2">
            <BookOpenCheck className="w-5 h-5 text-[#D97706]" />
            <span>
              {lang === 'ar'
                ? 'دفتر الآجل الشهري (روابط VIP المعتمدة)'
                : 'Approved VIP Monthly-Tab Credit Ledger'}
            </span>
          </h2>
          <p className="text-xs text-slate-500">
            {lang === 'ar'
              ? 'متابعة أرصدة المطاعم المعتمدة ونسخ روابط VIP الخاصة بها وتسجيل دفعات السداد.'
              : 'Track balances for VIP monthly-tab restaurants, copy VIP links, and log repayments.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="px-4 py-2 rounded-xl bg-amber-50 border border-amber-200 text-center">
            <span className="block text-[11px] font-semibold text-amber-900">
              {lang === 'ar' ? 'إجمالي المبالغ غير المسددة' : 'Total Unpaid Balances'}
            </span>
            <span className="text-lg font-extrabold text-[#0F2942] tabular-nums">
              {formatSAR(totalOutstanding, lang)}
            </span>
          </div>

          {onOpenKitchenList && (
            <button
              type="button"
              onClick={() =>
                onOpenKitchenList({
                  restaurantName: '',
                  contactPhone: '',
                  initialItems: [],
                  editablePhone: true,
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:border-[#059669] text-[#0F2942] text-xs sm:text-sm font-bold cursor-pointer min-h-[44px]"
              data-testid="admin-new-kitchen-list-btn"
            >
              <ListChecks className="w-4 h-4 text-[#059669]" />
              <span>{lang === 'ar' ? 'قائمة توريد لمطعم' : 'Assign Kitchen List'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-bold cursor-pointer min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>{lang === 'ar' ? 'اعتماد مطعم جديد' : 'Approve Restaurant'}</span>
          </button>
        </div>
      </div>

      {/* Add Account / VIP Link Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddAccount}
          className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4"
          data-testid="credit-add-vip-form"
        >
          {restaurantTotals.length > 0 && (
            <div className="space-y-2 pb-3 border-b border-slate-100">
              <span className="block text-xs font-bold text-slate-600">
                {lang === 'ar'
                  ? 'اختيار سريع من المطاعم التي طلبت سابقاً:'
                  : 'Quick-select from ordering restaurants:'}
              </span>
              <div className="flex flex-wrap gap-2">
                {restaurantTotals.map((r) => (
                  <button
                    key={`${r.contactPhone}-${r.restaurantName}`}
                    type="button"
                    onClick={() => {
                      setRestaurantName(r.restaurantName);
                      setContactPhone(r.contactPhone);
                      setCreditLimit(String(Math.max(1000, Math.ceil(r.totalSpent / 100) * 100)));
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

          {formError && (
            <div
              role="alert"
              className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold"
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <label className="block space-y-1 text-xs">
            <span className="font-bold text-slate-700">{lang === 'ar' ? 'اسم المطعم *' : 'Restaurant *'}</span>
            <input
              type="text"
              required
              minLength={2}
              value={restaurantName}
              onChange={(e) => {
                setRestaurantName(e.target.value);
                if (formError) setFormError('');
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300"
            />
          </label>
          <label className="block space-y-1 text-xs">
            <span className="font-bold text-slate-700">{lang === 'ar' ? 'رقم الجوال *' : 'Phone *'}</span>
            <input
              type="tel"
              dir="ltr"
              required
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              placeholder="05XXXXXXXX"
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 tabular-nums"
            />
          </label>
          <label className="block space-y-1 text-xs">
            <span className="font-bold text-slate-700">{lang === 'ar' ? 'سقف الائتمان (ر.س)' : 'Credit Limit (SAR)'}</span>
            <input
              type="number"
              min="100"
              step="100"
              required
              value={creditLimit}
              onChange={(e) => setCreditLimit(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 tabular-nums"
            />
          </label>
          <label className="block space-y-1 text-xs">
            <span className="font-bold text-slate-700">
              {lang === 'ar' ? 'خصم خاص VIP (%)' : 'VIP Discount (%)'}
            </span>
            <input
              type="number"
              min="0"
              max="50"
              step="0.5"
              value={discountPercent}
              onChange={(e) => setDiscountPercent(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 tabular-nums"
              data-testid="credit-new-discount-input"
            />
          </label>
          <label className="block space-y-1 text-xs sm:col-span-3">
            <span className="font-bold text-slate-700">
              {lang === 'ar' ? 'ملاحظات (اختياري)' : 'Notes (optional)'}
            </span>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={
                lang === 'ar' ? 'مثال: سداد كل يوم 1 ميلادي' : 'e.g. Settles on 1st of each month'
              }
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300"
            />
          </label>
          <button
            type="submit"
            disabled={busyId === 'new'}
            className="py-2.5 px-4 rounded-xl bg-[#0F2942] text-white text-xs sm:text-sm font-bold cursor-pointer min-h-[42px]"
          >
            {lang === 'ar' ? 'حفظ وإنشاء رابط VIP' : 'Save & Generate VIP Link'}
          </button>
          </div>
        </form>
      )}

      {/* Accounts List */}
      <div className="space-y-3">
        {accounts.length === 0 && (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
            {lang === 'ar'
              ? 'لا توجد مطاعم معتمدة للآجل الشهري حالياً. اضغط "اعتماد مطعم جديد" أو أنشئ رابط VIP من الإعدادات.'
              : 'No approved monthly-tab restaurants yet. Click "Approve Restaurant" or generate a VIP link in Settings.'}
          </div>
        )}
        {accounts.map((acc) => {
          const remaining = Math.max(0, acc.creditLimit - acc.currentBalance);
          const isOverLimit = acc.creditLimit > 0 && acc.currentBalance > acc.creditLimit;
          const utilPct =
            acc.creditLimit > 0 ? Math.min(100, Math.round((acc.currentBalance / acc.creditLimit) * 100)) : 0;
          const isNearLimit = !isOverLimit && acc.creditLimit > 0 && utilPct >= 80;
          const draft = paymentDrafts[acc.id] || { amount: '', note: '' };
          const isExpanded = expandedId === acc.id;
          const vipUrl = acc.vipToken ? `${storeOrigin}/?vip=${encodeURIComponent(acc.vipToken)}` : '';

          return (
            <article
              key={acc.id}
              className={`bg-white border rounded-2xl p-4 sm:p-5 space-y-3 ${
                !acc.active
                  ? 'border-slate-300 opacity-75'
                  : isOverLimit
                    ? 'border-rose-300 bg-rose-50/30'
                    : 'border-slate-200'
              }`}
              data-testid={`credit-account-${acc.id}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-extrabold text-[#0F172A]">{acc.restaurantName}</h3>
                    {!acc.active && (
                      <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[11px] font-extrabold">
                        {lang === 'ar' ? 'موقوف' : 'Suspended'}
                      </span>
                    )}
                    {isOverLimit && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[11px] font-extrabold">
                        {lang === 'ar' ? 'تجاوز الحد الائتماني' : 'Over Limit'}
                      </span>
                    )}
                    {isNearLimit && (
                      <span
                        className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-extrabold"
                        data-testid={`credit-near-limit-${acc.id}`}
                      >
                        {lang === 'ar' ? `قريب من الحد (${utilPct}%)` : `Near Limit (${utilPct}%)`}
                      </span>
                    )}
                    {Number(acc.discountPercent || 0) > 0 && (
                      <span
                        className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-extrabold tabular-nums"
                        data-testid={`credit-discount-badge-${acc.id}`}
                      >
                        {lang === 'ar' ? `خصم ${acc.discountPercent}%` : `-${acc.discountPercent}% VIP`}
                      </span>
                    )}
                    {vipUrl && (
                      <button
                        type="button"
                        onClick={() => handleCopyVipLink(acc)}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-50 border border-amber-300 hover:bg-amber-100 text-[11px] font-bold text-amber-900 cursor-pointer"
                      >
                        {copiedId === acc.id ? (
                          <Check className="w-3 h-3 text-[#059669]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>
                          {copiedId === acc.id
                            ? lang === 'ar'
                              ? 'تم نسخ رابط VIP'
                              : 'VIP Link Copied'
                            : lang === 'ar'
                              ? 'نسخ رابط VIP'
                              : 'Copy VIP Link'}
                        </span>
                      </button>
                    )}
                    {vipUrl && (() => {
                      const cleanWaPhone = normalizePhoneKey(acc.contactPhone);
                      const waMsg =
                        lang === 'ar'
                          ? `مرحباً ${acc.restaurantName}، تم تفعيل رابط VIP الخاص بكم في توريدة مع صلاحية الطلب بالآجل حتى ${formatSAR(acc.creditLimit, 'ar')}${Number(acc.discountPercent || 0) > 0 ? ` وخصم ${acc.discountPercent}%` : ''}:\n${vipUrl}`
                          : `Hello ${acc.restaurantName}, your Tawrida VIP ordering link with ${formatSAR(acc.creditLimit, 'en')} monthly credit${Number(acc.discountPercent || 0) > 0 ? ` and ${acc.discountPercent}% discount` : ''} is ready:\n${vipUrl}`;
                      const waHref = cleanWaPhone
                        ? `https://wa.me/${cleanWaPhone}?text=${encodeURIComponent(waMsg)}`
                        : `https://wa.me/?text=${encodeURIComponent(waMsg)}`;
                      return (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-[11px] font-bold text-emerald-800"
                          data-testid={`credit-whatsapp-${acc.id}`}
                        >
                          <MessageCircle className="w-3 h-3" />
                          <span>{lang === 'ar' ? 'واتساب' : 'WhatsApp'}</span>
                        </a>
                      );
                    })()}
                    {vipUrl && onOpenQrPrint && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenQrPrint({
                            url: vipUrl,
                            labelAr: `رابط VIP — ${acc.restaurantName}`,
                            labelEn: `VIP Link — ${acc.restaurantName}`,
                            vipRestaurantName: acc.restaurantName,
                            vipCreditLimit: acc.creditLimit,
                            vipDiscountPercent: acc.discountPercent,
                            vipToken: acc.vipToken,
                            initialMode: 'vip',
                            initialFormat: 'a4',
                          })
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-[#0F2942] cursor-pointer"
                      >
                        <QrCode className="w-3 h-3 text-[#059669]" />
                        <span>QR</span>
                      </button>
                    )}
                    {vipUrl && (
                      <button
                        type="button"
                        disabled={busyId === acc.id}
                        onClick={async () => {
                          setBusyId(acc.id);
                          try {
                            await onUpsertAccount({
                              id: acc.id,
                              restaurantName: acc.restaurantName,
                              contactPhone: acc.contactPhone,
                              creditLimit: acc.creditLimit,
                              discountPercent: acc.discountPercent,
                              active: acc.active,
                              notes: acc.notes,
                              regenerateVipToken: true,
                            });
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        title={
                          lang === 'ar'
                            ? 'تجديد الرابط (يلغي الرابط السابق)'
                            : 'Rotate link (revokes old link)'
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-600 cursor-pointer"
                        data-testid={`credit-rotate-vip-${acc.id}`}
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>{lang === 'ar' ? 'تجديد' : 'Rotate'}</span>
                      </button>
                    )}
                    {onOpenKitchenList && (() => {
                      const normPhone = normalizePhoneKey(acc.contactPhone);
                      const assigned = kitchenLists[normPhone];
                      const count = assigned?.items?.length || 0;
                      return (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenKitchenList({
                              restaurantName: acc.restaurantName,
                              contactPhone: acc.contactPhone,
                              initialItems: assigned?.items || [],
                            })
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                            count > 0
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                              : 'bg-slate-50 border-slate-200 text-[#0F2942] hover:bg-slate-100'
                          }`}
                          data-testid={`edit-kitchen-list-${acc.id}`}
                        >
                          <ListChecks className="w-3 h-3 text-[#059669]" />
                          <span>
                            {lang === 'ar'
                              ? count > 0
                                ? `قائمة التوريد (${count})`
                                : 'إعداد قائمة توريد'
                              : count > 0
                                ? `Kitchen List (${count})`
                                : 'Set Kitchen List'}
                          </span>
                        </button>
                      );
                    })()}
                    {onOpenStatement && (
                      <button
                        type="button"
                        onClick={() => onOpenStatement(acc)}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-bold text-[#0F2942] cursor-pointer"
                        data-testid={`credit-statement-${acc.id}`}
                      >
                        <FileText className="w-3 h-3 text-[#0F2942]" />
                        <span>{lang === 'ar' ? 'كشف حساب' : 'Statement'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyId === acc.id}
                      onClick={async () => {
                        setBusyId(acc.id);
                        try {
                          await onUpsertAccount({
                            id: acc.id,
                            restaurantName: acc.restaurantName,
                            contactPhone: acc.contactPhone,
                            creditLimit: acc.creditLimit,
                            discountPercent: acc.discountPercent,
                            active: !acc.active,
                            notes: acc.notes,
                          });
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="px-2 py-0.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-600 cursor-pointer"
                    >
                      {acc.active
                        ? lang === 'ar'
                          ? 'إيقاف مؤقت'
                          : 'Suspend'
                        : lang === 'ar'
                          ? 'تفعيل'
                          : 'Activate'}
                    </button>
                  </div>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {acc.contactPhone} · {lang === 'ar' ? 'الحد الشهري:' : 'Limit:'}{' '}
                    <strong className="text-[#0F2942]">{formatSAR(acc.creditLimit, lang)}</strong> ·{' '}
                    {lang === 'ar' ? 'المتبقي:' : 'Available:'}{' '}
                    <strong className={isOverLimit ? 'text-rose-600' : 'text-[#059669]'}>
                      {formatSAR(remaining, lang)}
                    </strong>
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                    <span className="font-bold text-slate-600">
                      {lang === 'ar' ? 'نسبة خصم VIP (%):' : 'VIP Discount (%):'}
                    </span>
                    <input
                      type="number"
                      min="0"
                      max="50"
                      step="0.5"
                      value={discountDrafts[acc.id] ?? String(acc.discountPercent || 0)}
                      onChange={(e) =>
                        setDiscountDrafts((prev) => ({ ...prev, [acc.id]: e.target.value }))
                      }
                      className="w-16 px-2 py-1 rounded-lg border border-slate-300 bg-white font-bold tabular-nums text-center"
                      data-testid={`credit-discount-input-${acc.id}`}
                    />
                    <button
                      type="button"
                      disabled={busyId === acc.id}
                      onClick={async () => {
                        const rawVal = discountDrafts[acc.id] ?? String(acc.discountPercent || 0);
                        const nextPct = Math.min(50, Math.max(0, Number(rawVal) || 0));
                        setBusyId(acc.id);
                        try {
                          await onUpsertAccount({
                            id: acc.id,
                            restaurantName: acc.restaurantName,
                            contactPhone: acc.contactPhone,
                            creditLimit: acc.creditLimit,
                            discountPercent: nextPct,
                            active: acc.active,
                            notes: acc.notes,
                          });
                          setDiscountDrafts((prev) => {
                            const copy = { ...prev };
                            delete copy[acc.id];
                            return copy;
                          });
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#0F2942] hover:bg-[#173A5C] text-white font-bold cursor-pointer"
                      data-testid={`credit-save-discount-${acc.id}`}
                    >
                      {lang === 'ar' ? 'حفظ الخصم' : 'Save %'}
                    </button>
                  </div>
                  {acc.notes && <p className="text-xs text-slate-500">{acc.notes}</p>}
                </div>

                <div className="text-end">
                  <span className="block text-[11px] font-semibold text-slate-500">
                    {lang === 'ar' ? 'الرصيد المستحق' : 'Unpaid Balance'}
                  </span>
                  <span
                    className={`text-lg font-extrabold tabular-nums ${
                      isOverLimit
                        ? 'text-rose-600'
                        : acc.currentBalance > 0
                          ? 'text-amber-700'
                          : 'text-[#059669]'
                    }`}
                  >
                    {formatSAR(acc.currentBalance, lang)}
                  </span>
                </div>
              </div>

              {/* Credit Utilization Bar */}
              {acc.creditLimit > 0 && (
                <div className="space-y-1" data-testid={`credit-utilization-${acc.id}`}>
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                    <span>
                      {lang === 'ar' ? 'نسبة استخدام الحد الائتماني' : 'Credit Limit Utilization'}
                    </span>
                    <span
                      className={`font-extrabold tabular-nums ${
                        isOverLimit
                          ? 'text-rose-600'
                          : isNearLimit
                            ? 'text-amber-700'
                            : 'text-[#059669]'
                      }`}
                    >
                      {utilPct}%
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        isOverLimit
                          ? 'bg-rose-500'
                          : isNearLimit
                            ? 'bg-amber-500'
                            : 'bg-[#059669]'
                      }`}
                      style={{ width: `${utilPct}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Record Repayment Bar */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={draft.amount}
                  onChange={(e) =>
                    setPaymentDrafts((prev) => ({
                      ...prev,
                      [acc.id]: { ...draft, amount: e.target.value },
                    }))
                  }
                  placeholder={lang === 'ar' ? 'مبلغ السداد (ر.س)' : 'Payment amount (SAR)'}
                  className="w-full sm:w-40 px-3 py-2 rounded-xl border border-slate-300 text-sm sm:text-xs font-bold tabular-nums"
                />
                {acc.currentBalance > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPaymentDrafts((prev) => ({
                        ...prev,
                        [acc.id]: { ...draft, amount: acc.currentBalance.toFixed(2) },
                      }))
                    }
                    className="px-2.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-[11px] font-bold cursor-pointer min-h-[38px]"
                  >
                    {lang === 'ar' ? 'كامل الرصيد' : 'Full Balance'}
                  </button>
                )}
                <input
                  type="text"
                  value={draft.note}
                  onChange={(e) =>
                    setPaymentDrafts((prev) => ({
                      ...prev,
                      [acc.id]: { ...draft, note: e.target.value },
                    }))
                  }
                  placeholder={lang === 'ar' ? 'مرجع الحوالة / ملاحظة' : 'Transfer ref / note'}
                  className="flex-1 min-w-[140px] px-3 py-2 rounded-xl border border-slate-300 text-sm sm:text-xs"
                />
                <button
                  type="button"
                  disabled={busyId === acc.id || !draft.amount}
                  onClick={() => handlePaymentSubmit(acc.id)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-40 text-white text-xs font-bold cursor-pointer min-h-[38px]"
                >
                  <Banknote className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'تسجيل سداد' : 'Log Payment'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : acc.id)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-[#0F2942] hover:bg-slate-50 cursor-pointer"
                >
                  <span>
                    {lang === 'ar'
                      ? `سجل الحركات (${acc.ledger?.length || 0})`
                      : `Ledger (${acc.ledger?.length || 0})`}
                  </span>
                  {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>

              {isExpanded && acc.ledger && acc.ledger.length > 0 && (
                <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-3 space-y-1.5 text-xs">
                  {acc.ledger.map((entry) => (
                    <div key={entry.id} className="flex items-center justify-between gap-2">
                      <div>
                        <span
                          className={`font-bold ${
                            entry.type === 'payment' ? 'text-[#059669]' : 'text-amber-800'
                          }`}
                        >
                          {entry.type === 'payment'
                            ? lang === 'ar'
                              ? 'دفعة سداد'
                              : 'Payment'
                            : lang === 'ar'
                              ? 'فاتورة آجل'
                              : 'Credit Charge'}
                        </span>
                        {entry.note && <span className="text-slate-500 ms-1.5">· {entry.note}</span>}
                      </div>
                      <span className="font-bold tabular-nums text-[#0F172A]">
                        {entry.type === 'payment' ? '-' : '+'}
                        {formatSAR(entry.amount, lang)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Standalone Restaurant Quick-Order Lists (Non-VIP Cash/Transfer Regulars) */}
      {standaloneLists.length > 0 && onOpenKitchenList && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm sm:text-base font-extrabold text-[#0F2942] flex items-center gap-2">
              <ListChecks className="w-4 h-4 text-[#059669]" />
              <span>
                {lang === 'ar'
                  ? `قوائم التوريد السريعة لمطاعم أخرى (${standaloneLists.length})`
                  : `Quick Kitchen Lists for Other Restaurants (${standaloneLists.length})`}
              </span>
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {standaloneLists.map((list) => (
              <div
                key={list.normalizedPhone}
                className="flex items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-[#F8FAFC]"
              >
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[#0F172A] truncate">
                    {list.restaurantName}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums" dir="ltr">
                    {list.normalizedPhone} · {list.items.length}{' '}
                    {lang === 'ar' ? 'أصناف' : 'items'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onOpenKitchenList({
                      restaurantName: list.restaurantName,
                      contactPhone: list.normalizedPhone,
                      initialItems: list.items,
                    })
                  }
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:border-[#059669] text-xs font-bold text-[#0F2942] cursor-pointer shrink-0"
                >
                  {lang === 'ar' ? 'تعديل القائمة' : 'Edit List'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
