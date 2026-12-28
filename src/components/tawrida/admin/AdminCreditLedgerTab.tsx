import React, { useMemo, useState } from 'react';
import { BookOpenCheck, Plus, Banknote, ChevronDown, ChevronUp } from 'lucide-react';
import type { CreditAccount, Lang } from '../../../types/tawrida';
import { formatSAR } from '../../../utils/tawridaLogic';

interface AdminCreditLedgerTabProps {
  accounts: CreditAccount[];
  lang: Lang;
  onUpsertAccount: (payload: {
    id?: string;
    restaurantName: string;
    contactPhone: string;
    creditLimit: number;
    active: boolean;
    notes?: string;
  }) => Promise<void>;
  onRecordPayment: (accountId: string, payload: { amount: number; note?: string }) => Promise<void>;
}

export const AdminCreditLedgerTab: React.FC<AdminCreditLedgerTabProps> = ({
  accounts,
  lang,
  onUpsertAccount,
  onRecordPayment,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [restaurantName, setRestaurantName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [creditLimit, setCreditLimit] = useState('5000');
  const [notes, setNotes] = useState('');

  const [paymentDrafts, setPaymentDrafts] = useState<Record<string, { amount: string; note: string }>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const totalOutstanding = useMemo(
    () => accounts.reduce((sum, a) => sum + (a.currentBalance || 0), 0),
    [accounts]
  );

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurantName.trim() || !contactPhone.trim()) return;
    setBusyId('new');
    try {
      await onUpsertAccount({
        restaurantName: restaurantName.trim(),
        contactPhone: contactPhone.trim(),
        creditLimit: Math.max(500, Number(creditLimit) || 5000),
        active: true,
        notes: notes.trim() || undefined,
      });
      setRestaurantName('');
      setContactPhone('');
      setCreditLimit('5000');
      setNotes('');
      setShowAddForm(false);
    } finally {
      setBusyId(null);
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
                ? 'دفتر الآجل الشهري (المطاعم المعتمدة فقط)'
                : 'Approved Monthly-Tab Credit Ledger'}
            </span>
          </h2>
          <p className="text-xs text-slate-500">
            {lang === 'ar'
              ? 'متابعة أرصدة المطاعم المعتمدة وتسجيل دفعات السداد الشهرية.'
              : 'Track unpaid balances for verified monthly-tab restaurants and log repayments.'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="px-4 py-2 rounded-xl bg-amber-50 border border-amber-200 text-center">
            <span className="block text-[11px] font-semibold text-amber-900">
              {lang === 'ar' ? 'إجمالي المبالغ غير المسددة' : 'Total Unpaid Balances'}
            </span>
            <span className="text-lg font-extrabold text-[#0F2942] tabular-nums">
              {formatSAR(totalOutstanding, lang)}
            </span>
          </div>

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
              min="500"
              step="100"
              required
              value={creditLimit}
              onChange={(e) => setCreditLimit(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 tabular-nums"
            />
          </label>
          <button
            type="submit"
            disabled={busyId === 'new'}
            className="py-2.5 px-4 rounded-xl bg-[#0F2942] text-white text-xs sm:text-sm font-bold cursor-pointer min-h-[42px]"
          >
            {lang === 'ar' ? 'حفظ واعتماد' : 'Save & Approve'}
          </button>
        </form>
      )}

      {/* Accounts List */}
      <div className="space-y-3">
        {accounts.map((acc) => {
          const remaining = Math.max(0, acc.creditLimit - acc.currentBalance);
          const draft = paymentDrafts[acc.id] || { amount: '', note: '' };
          const isExpanded = expandedId === acc.id;

          return (
            <article
              key={acc.id}
              className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3"
              data-testid={`credit-account-${acc.id}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <h3 className="text-base font-extrabold text-[#0F172A]">{acc.restaurantName}</h3>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {acc.contactPhone} · {lang === 'ar' ? 'الحد الشهري:' : 'Limit:'}{' '}
                    <strong className="text-[#0F2942]">{formatSAR(acc.creditLimit, lang)}</strong> ·{' '}
                    {lang === 'ar' ? 'المتبقي:' : 'Available:'}{' '}
                    <strong className="text-[#059669]">{formatSAR(remaining, lang)}</strong>
                  </p>
                  {acc.notes && <p className="text-xs text-slate-500">{acc.notes}</p>}
                </div>

                <div className="text-end">
                  <span className="block text-[11px] font-semibold text-slate-500">
                    {lang === 'ar' ? 'الرصيد المستحق' : 'Unpaid Balance'}
                  </span>
                  <span
                    className={`text-lg font-extrabold tabular-nums ${
                      acc.currentBalance > 0 ? 'text-amber-700' : 'text-[#059669]'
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
                  min="1"
                  step="1"
                  value={draft.amount}
                  onChange={(e) =>
                    setPaymentDrafts((prev) => ({
                      ...prev,
                      [acc.id]: { ...draft, amount: e.target.value },
                    }))
                  }
                  placeholder={lang === 'ar' ? 'مبلغ السداد (ر.س)' : 'Payment amount (SAR)'}
                  className="w-40 px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
                />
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
                  className="flex-1 min-w-[160px] px-3 py-2 rounded-xl border border-slate-300 text-xs"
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
    </div>
  );
};
