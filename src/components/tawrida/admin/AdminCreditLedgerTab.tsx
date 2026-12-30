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
} from 'lucide-react';
import type {
  CreditAccount,
  Lang,
  RestaurantKitchenList,
} from '../../../types/tawrida';
import { formatSAR, normalizePhoneKey } from '../../../utils/tawridaLogic';
import type { QrPrintTarget } from './StoreQrPrintModal';
import type { RestaurantListTarget } from './AdminRestaurantListModal';

interface AdminCreditLedgerTabProps {
  accounts: CreditAccount[];
  kitchenLists?: Record<string, RestaurantKitchenList>;
  lang: Lang;
  onUpsertAccount: (payload: {
    id?: string;
    restaurantName: string;
    contactPhone: string;
    creditLimit: number;
    active: boolean;
    notes?: string;
    regenerateVipToken?: boolean;
  }) => Promise<void>;
  onRecordPayment: (accountId: string, payload: { amount: number; note?: string }) => Promise<void>;
  onOpenQrPrint?: (target: QrPrintTarget) => void;
  onOpenKitchenList?: (target: RestaurantListTarget) => void;
}

export const AdminCreditLedgerTab: React.FC<AdminCreditLedgerTabProps> = ({
  accounts,
  kitchenLists = {},
  lang,
  onUpsertAccount,
  onRecordPayment,
  onOpenQrPrint,
  onOpenKitchenList,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [restaurantName, setRestaurantName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [creditLimit, setCreditLimit] = useState('1000');
  const [notes, setNotes] = useState('');

  const [paymentDrafts, setPaymentDrafts] = useState<Record<string, { amount: string; note: string }>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const storeOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://tawrida.cloud.run';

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
    if (!restaurantName.trim() || !contactPhone.trim()) return;
    setBusyId('new');
    try {
      await onUpsertAccount({
        restaurantName: restaurantName.trim(),
        contactPhone: contactPhone.trim(),
        creditLimit: Math.max(100, Number(creditLimit) || 1000),
        active: true,
        notes: notes.trim() || undefined,
      });
      setRestaurantName('');
      setContactPhone('');
      setCreditLimit('1000');
      setNotes('');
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

      {/* Add Account Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddAccount}
          className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <label className="block space-y-1 text-xs">
            <span className="font-bold text-slate-700">{lang === 'ar' ? 'اسم المطعم *' : 'Restaurant *'}</span>
            <input
              type="text"
              required
              value={restaurantName}
              onChange={(e) => setRestaurantName(e.target.value)}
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
                            initialFormat: 'a4',
                          })
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-[#0F2942] cursor-pointer"
                      >
                        <QrCode className="w-3 h-3 text-[#059669]" />
                        <span>QR</span>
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
