import React, { useMemo, useState } from 'react';
import { X, Printer, MessageCircle, Copy, Check, FileText } from 'lucide-react';
import type { CreditAccount, Lang, StoreConfig } from '../../../types/tawrida';
import { formatSAR, normalizePhoneKey } from '../../../utils/tawridaLogic';
import { TawridaLogo } from '../TawridaLogo';

interface CreditStatementModalProps {
  account: CreditAccount | null;
  config: StoreConfig;
  lang: Lang;
  onClose: () => void;
}

export const CreditStatementModal: React.FC<CreditStatementModalProps> = ({
  account,
  config,
  lang,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  const statementSummary = useMemo(() => {
    if (!account) return null;
    const ledger = Array.isArray(account.ledger) ? account.ledger : [];
    const totalCharged = ledger
      .filter((e) => e.type === 'charge')
      .reduce((sum, e) => sum + (e.amount || 0), 0);
    const totalPaid = ledger
      .filter((e) => e.type === 'payment')
      .reduce((sum, e) => sum + (e.amount || 0), 0);
    const remaining = Math.max(0, account.creditLimit - account.currentBalance);
    const utilPct =
      account.creditLimit > 0
        ? Math.min(100, Math.round((account.currentBalance / account.creditLimit) * 100))
        : 0;
    const issuedDate = new Date().toLocaleDateString(lang === 'ar' ? 'ar-SA' : 'en-US', {
      timeZone: 'Asia/Riyadh',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
    return { ledger, totalCharged, totalPaid, remaining, utilPct, issuedDate };
  }, [account, lang]);

  if (!account || !statementSummary) return null;

  const waText = (() => {
    const storeName = lang === 'ar' ? config.storeNameAr : config.storeNameEn;
    const recentLines = statementSummary.ledger.slice(0, 8).map((entry) => {
      const dateStr = new Date(entry.createdAt).toLocaleDateString('en-CA', {
        timeZone: 'Asia/Riyadh',
      });
      const sign = entry.type === 'charge' ? '+' : '-';
      const label = entry.note || (entry.type === 'charge' ? 'Charge' : 'Payment');
      return `${dateStr} | ${sign}${formatSAR(entry.amount, lang)} | ${label}`;
    });

    if (lang === 'ar') {
      return [
        `كشف حساب آجل — ${storeName}`,
        `المطعم: ${account.restaurantName}`,
        `تاريخ الإصدار: ${statementSummary.issuedDate}`,
        `الرصيد المستحق حالياً: ${formatSAR(account.currentBalance, 'ar')}`,
        `سقف الائتمان: ${formatSAR(account.creditLimit, 'ar')}`,
        `الرصيد المتاح: ${formatSAR(statementSummary.remaining, 'ar')}`,
        ...(config.bankIban?.trim()
          ? [`التحويل البنكي (${config.bankName || 'IBAN'}): ${config.bankIban.trim()}`]
          : []),
        ...(recentLines.length ? ['\nآخر الحركات:', ...recentLines] : []),
      ].join('\n');
    }

    return [
      `Monthly Tab Statement — ${storeName}`,
      `Client: ${account.restaurantName}`,
      `Issued: ${statementSummary.issuedDate}`,
      `Current Balance Due: ${formatSAR(account.currentBalance, 'en')}`,
      `Credit Limit: ${formatSAR(account.creditLimit, 'en')}`,
      `Available Credit: ${formatSAR(statementSummary.remaining, 'en')}`,
      ...(config.bankIban?.trim()
        ? [`Bank IBAN (${config.bankName || 'Bank'}): ${config.bankIban.trim()}`]
        : []),
      ...(recentLines.length ? ['\nRecent Entries:', ...recentLines] : []),
    ].join('\n');
  })();

  const phoneKey = normalizePhoneKey(account.contactPhone);
  const waUrl = `https://wa.me/${phoneKey}?text=${encodeURIComponent(waText)}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(waText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto tawrida-print-shell"
      role="dialog"
      aria-modal="true"
      data-testid="credit-statement-modal"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92dvh] overflow-y-auto tawrida-printable">
        {/* Action Bar (hidden on print) */}
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 no-print">
          <div className="flex items-center gap-2 font-extrabold text-[#0F2942] text-sm">
            <FileText className="w-4 h-4 text-[#059669]" />
            <span>{lang === 'ar' ? 'كشف حساب المطعم الشهري' : 'Client Monthly Statement'}</span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-bold text-[#0F2942] cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#059669]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? (lang === 'ar' ? 'تم النسخ' : 'Copied') : (lang === 'ar' ? 'نسخ' : 'Copy')}</span>
            </button>

            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold"
              data-testid="statement-whatsapp-btn"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'إرسال واتساب' : 'Send WhatsApp'}</span>
            </a>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] text-white text-xs font-bold cursor-pointer"
              data-testid="statement-print-btn"
            >
              <Printer className="w-3.5 h-3.5 text-[#34D399]" />
              <span>{lang === 'ar' ? 'طباعة' : 'Print'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
              aria-label="Close statement"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Statement Body */}
        <div className="p-5 sm:p-7 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="space-y-1">
              <TawridaLogo variant="monochrome" size="sm" />
              <h2 className="text-lg font-extrabold text-[#0F2942] mt-1">
                {lang === 'ar' ? 'كشف حساب شهري (آجل VIP)' : 'Monthly Tab Account Statement'}
              </h2>
              <p className="text-xs text-slate-500 tabular-nums">
                {lang === 'ar'
                  ? `تاريخ الإصدار: ${statementSummary.issuedDate}`
                  : `Issued: ${statementSummary.issuedDate}`}
              </p>
            </div>
            <div className="text-start sm:text-end space-y-0.5 text-xs">
              <p className="text-sm font-extrabold text-[#0F172A]">{account.restaurantName}</p>
              <p className="text-slate-600 tabular-nums" dir="ltr">
                {account.contactPhone}
              </p>
              {account.notes && <p className="text-slate-500">{account.notes}</p>}
            </div>
          </div>

          {/* Summary KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
              <span className="block text-[11px] font-semibold text-amber-900">
                {lang === 'ar' ? 'المستحق حالياً' : 'Balance Due'}
              </span>
              <strong className="text-base font-extrabold text-[#0F2942] tabular-nums">
                {formatSAR(account.currentBalance, lang)}
              </strong>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="block text-[11px] font-semibold text-slate-500">
                {lang === 'ar' ? 'سقف الائتمان' : 'Credit Limit'}
              </span>
              <strong className="text-base font-extrabold text-[#0F2942] tabular-nums">
                {formatSAR(account.creditLimit, lang)}
              </strong>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
              <span className="block text-[11px] font-semibold text-[#047857]">
                {lang === 'ar' ? 'الرصيد المتاح' : 'Available'}
              </span>
              <strong className="text-base font-extrabold text-[#047857] tabular-nums">
                {formatSAR(statementSummary.remaining, lang)}
              </strong>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="block text-[11px] font-semibold text-slate-500">
                {lang === 'ar' ? 'إجمالي السداد' : 'Total Paid'}
              </span>
              <strong className="text-base font-extrabold text-[#0F2942] tabular-nums">
                {formatSAR(statementSummary.totalPaid, lang)}
              </strong>
            </div>
          </div>

          {/* Bank Transfer Details when configured */}
          {config.bankIban?.trim() && (
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 text-xs flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-[#0F2942]">
                {lang === 'ar' ? 'بيانات التحويل البنكي للسداد:' : 'Bank Transfer Details:'}
              </span>
              <span className="font-latin font-bold text-slate-700" dir="ltr">
                {config.bankName ? `${config.bankName} · ` : ''}
                {config.bankIban}
              </span>
            </div>
          )}

          {/* Ledger Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-extrabold">
                <tr>
                  <th className="text-start px-3 py-2.5">{lang === 'ar' ? 'التاريخ' : 'Date'}</th>
                  <th className="text-start px-3 py-2.5">{lang === 'ar' ? 'البيان' : 'Description'}</th>
                  <th className="text-center px-3 py-2.5">{lang === 'ar' ? 'النوع' : 'Type'}</th>
                  <th className="text-end px-3 py-2.5">{lang === 'ar' ? 'المبلغ' : 'Amount'}</th>
                  <th className="text-end px-3 py-2.5">{lang === 'ar' ? 'الرصيد بعد' : 'Balance After'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {statementSummary.ledger.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500 font-semibold">
                      {lang === 'ar' ? 'لا توجد حركات مسجلة بعد.' : 'No ledger entries recorded yet.'}
                    </td>
                  </tr>
                ) : (
                  statementSummary.ledger.map((entry) => (
                    <tr key={entry.id}>
                      <td className="px-3 py-2.5 text-slate-600 tabular-nums whitespace-nowrap">
                        {new Date(entry.createdAt).toLocaleDateString('en-CA', {
                          timeZone: 'Asia/Riyadh',
                        })}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-[#0F172A]">
                        {entry.note ||
                          (entry.type === 'charge'
                            ? lang === 'ar'
                              ? 'طلب توريد آجل'
                              : 'Credit order charge'
                            : lang === 'ar'
                              ? 'سداد دفعة'
                              : 'Payment received')}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            entry.type === 'charge'
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-emerald-50 text-[#059669]'
                          }`}
                        >
                          {entry.type === 'charge'
                            ? lang === 'ar'
                              ? 'قيد'
                              : 'Charge'
                            : lang === 'ar'
                              ? 'سداد'
                              : 'Payment'}
                        </span>
                      </td>
                      <td
                        className={`px-3 py-2.5 text-end font-extrabold tabular-nums whitespace-nowrap ${
                          entry.type === 'charge' ? 'text-[#B45309]' : 'text-[#059669]'
                        }`}
                      >
                        {entry.type === 'charge' ? '+' : '-'}
                        {formatSAR(entry.amount, lang)}
                      </td>
                      <td className="px-3 py-2.5 text-end font-bold text-[#0F2942] tabular-nums whitespace-nowrap">
                        {formatSAR(entry.balanceAfter, lang)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
