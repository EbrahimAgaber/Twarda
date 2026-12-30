import React, { useMemo } from 'react';
import {
  TrendingUp,
  Banknote,
  ReceiptText,
  AlertTriangle,
  Package,
  CreditCard,
  Wallet,
  Building2,
  ArrowUpRight,
} from 'lucide-react';
import type { B2BOrder, Lang, PaymentMethod, WholesaleProduct } from '../../../types/tawrida';
import { computeAdminAnalytics } from '../../../utils/analyticsLogic';
import { formatSAR } from '../../../utils/tawridaLogic';

interface AdminAnalyticsTabProps {
  orders: B2BOrder[];
  products: WholesaleProduct[];
  lang: Lang;
  onJumpToCatalog: () => void;
}

const PAYMENT_LABELS: Record<
  PaymentMethod,
  { ar: string; en: string; colorClass: string; icon: React.ReactNode }
> = {
  cod: {
    ar: 'الدفع عند الاستلام',
    en: 'Cash on Delivery',
    colorClass: 'bg-[#0F2942]',
    icon: <Banknote className="w-4 h-4 text-[#0F2942]" />,
  },
  bank_transfer: {
    ar: 'تحويل بنكي',
    en: 'Bank Transfer',
    colorClass: 'bg-sky-600',
    icon: <Building2 className="w-4 h-4 text-sky-600" />,
  },
  monthly_tab: {
    ar: 'آجل شهري (VIP)',
    en: 'Monthly Tab (VIP)',
    colorClass: 'bg-[#059669]',
    icon: <CreditCard className="w-4 h-4 text-[#059669]" />,
  },
};

export const AdminAnalyticsTab: React.FC<AdminAnalyticsTabProps> = ({
  orders,
  products,
  lang,
  onJumpToCatalog,
}) => {
  const analytics = useMemo(
    () => computeAdminAnalytics(orders, products),
    [orders, products]
  );

  const maxDayRevenue = useMemo(
    () => Math.max(1, ...analytics.last7Days.map((d) => d.revenue)),
    [analytics.last7Days]
  );

  const formatMargin = (pct: number | null) => {
    if (pct === null) return lang === 'ar' ? 'أضف التكلفة' : 'Set cost';
    return `${pct.toFixed(1)}%`;
  };

  const marginBadgeTone = (pct: number | null) => {
    if (pct === null) return 'bg-slate-100 text-slate-600';
    if (pct >= 20) return 'bg-emerald-50 text-[#059669]';
    if (pct >= 10) return 'bg-amber-50 text-[#B45309]';
    return 'bg-rose-50 text-rose-700';
  };

  return (
    <section className="space-y-4 sm:space-y-5" data-testid="admin-analytics-tab">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-[#0F2942]">
            {lang === 'ar'
              ? 'ملخص الإيرادات وهوامش الربح المباشر'
              : 'Live Revenue & Profit Margin Dashboard'}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            {lang === 'ar'
              ? 'يُحدّث تلقائياً بتوقيت الرياض من جميع الطلبات النشطة وأسعار التكلفة المسجلة للأصناف.'
              : 'Updates live in Riyadh time from active orders and each SKU’s wholesale cost price.'}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-bold tabular-nums">
          <span className="px-3 py-1.5 rounded-xl bg-slate-100 text-[#0F2942]">
            {lang === 'ar'
              ? `تغطية التكلفة: ${analytics.costCoveragePercent}%`
              : `Cost coverage: ${analytics.costCoveragePercent}%`}
          </span>
        </div>
      </div>

      {/* Primary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>{lang === 'ar' ? 'إيرادات اليوم' : "Today's Revenue"}</span>
            <Wallet className="w-4 h-4 text-[#059669]" />
          </div>
          <p
            className="text-lg sm:text-2xl font-extrabold text-[#0F2942] tabular-nums"
            data-testid="kpi-today-revenue"
          >
            {formatSAR(analytics.todayRevenue, lang)}
          </p>
          <p className="text-[11px] font-semibold text-slate-500 tabular-nums">
            {lang === 'ar'
              ? `${analytics.todayOrdersCount} طلب اليوم`
              : `${analytics.todayOrdersCount} orders today`}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>{lang === 'ar' ? 'صافي ربح اليوم (تقديري)' : "Today's Est. Profit"}</span>
            <TrendingUp className="w-4 h-4 text-[#059669]" />
          </div>
          <p
            className="text-lg sm:text-2xl font-extrabold text-[#059669] tabular-nums"
            data-testid="kpi-today-profit"
          >
            {formatSAR(analytics.todayEstimatedProfit, lang)}
          </p>
          <span
            className={`inline-flex px-2 py-0.5 rounded-lg text-[11px] font-extrabold tabular-nums ${marginBadgeTone(
              analytics.todayMarginPercent
            )}`}
          >
            {lang === 'ar'
              ? `هامش اليوم: ${formatMargin(analytics.todayMarginPercent)}`
              : `Margin: ${formatMargin(analytics.todayMarginPercent)}`}
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>{lang === 'ar' ? 'مبيعات آخر 7 أيام' : '7-Day Revenue'}</span>
            <ReceiptText className="w-4 h-4 text-[#0F2942]" />
          </div>
          <p className="text-lg sm:text-2xl font-extrabold text-[#0F2942] tabular-nums">
            {formatSAR(analytics.last7DaysRevenue, lang)}
          </p>
          <p className="text-[11px] font-semibold text-slate-500 tabular-nums">
            {lang === 'ar'
              ? `الربح التقديري: ${formatSAR(analytics.last7DaysEstimatedProfit, 'ar')}`
              : `Est. profit: ${formatSAR(analytics.last7DaysEstimatedProfit, 'en')}`}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>{lang === 'ar' ? 'متوسط قيمة الطلب' : 'Avg. Order Value'}</span>
            <Package className="w-4 h-4 text-[#F59E0B]" />
          </div>
          <p className="text-lg sm:text-2xl font-extrabold text-[#0F2942] tabular-nums">
            {formatSAR(analytics.averageOrderValue, lang)}
          </p>
          <p className="text-[11px] font-semibold text-slate-500 tabular-nums">
            {lang === 'ar'
              ? `إجمالي ${analytics.totalOrdersCount} طلب نشط`
              : `${analytics.totalOrdersCount} active orders total`}
          </p>
        </div>
      </div>

      {/* Margin / Inventory Action Banner */}
      {(analytics.productsMissingCostCount > 0 ||
        analytics.outOfStockCount > 0 ||
        analytics.lowStockCount > 0) && (
        <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <AlertTriangle className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-[#0F172A] space-y-0.5">
              <p className="font-extrabold">
                {lang === 'ar' ? 'تنبيهات الربحية والمخزون' : 'Margin & Stock Alerts'}
              </p>
              <p className="text-xs text-slate-700 tabular-nums">
                {lang === 'ar'
                  ? [
                      analytics.productsMissingCostCount > 0
                        ? `${analytics.productsMissingCostCount} صنف بدون سعر تكلفة`
                        : '',
                      analytics.lowStockCount > 0
                        ? `${analytics.lowStockCount} صنف منخفض المخزون`
                        : '',
                      analytics.outOfStockCount > 0
                        ? `${analytics.outOfStockCount} صنف نفد`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : [
                      analytics.productsMissingCostCount > 0
                        ? `${analytics.productsMissingCostCount} SKUs missing cost price`
                        : '',
                      analytics.lowStockCount > 0
                        ? `${analytics.lowStockCount} low stock`
                        : '',
                      analytics.outOfStockCount > 0
                        ? `${analytics.outOfStockCount} out of stock`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onJumpToCatalog}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F2942] hover:bg-[#1a3a5c] text-white text-xs font-bold cursor-pointer shrink-0 min-h-[38px]"
          >
            <span>{lang === 'ar' ? 'تحديث في الكتالوج' : 'Update in Catalog'}</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* 7-Day Revenue vs Profit Bar Chart */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-[#0F2942]">
                {lang === 'ar' ? 'أداء آخر 7 أيام (الإيرادات مقابل الربح)' : 'Last 7 Days (Revenue vs Profit)'}
              </h3>
              <p className="text-[11px] text-slate-500">
                {lang === 'ar' ? 'بتوقيت المملكة العربية السعودية' : 'Saudi local day (Asia/Riyadh)'}
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-bold">
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#0F2942]" />
                {lang === 'ar' ? 'الإيرادات' : 'Revenue'}
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#059669]" />
                {lang === 'ar' ? 'الربح' : 'Profit'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-2 sm:gap-3 items-end h-44 pt-4">
            {analytics.last7Days.map((day) => {
              const revPct = day.revenue > 0 ? Math.max(6, Math.round((day.revenue / maxDayRevenue) * 100)) : 2;
              const profPct =
                day.profit > 0 ? Math.max(4, Math.round((day.profit / maxDayRevenue) * 100)) : 0;
              return (
                <div
                  key={day.dateKey}
                  className="flex flex-col items-center gap-1.5 h-full justify-end group"
                  title={`${day.dateKey}: ${formatSAR(day.revenue, lang)} | ${lang === 'ar' ? 'ربح' : 'Profit'}: ${formatSAR(day.profit, lang)}`}
                >
                  <span className="text-[10px] font-bold text-slate-500 tabular-nums opacity-80 group-hover:opacity-100 group-hover:text-[#0F2942]">
                    {day.revenue > 0 ? Math.round(day.revenue) : '0'}
                  </span>
                  <div className="w-full flex items-end justify-center gap-1 h-28 bg-slate-50 rounded-lg px-1 pt-2">
                    <div
                      className={`w-1/2 max-w-[18px] rounded-t-md transition-all ${
                        day.revenue > 0 ? 'bg-[#0F2942]' : 'bg-slate-200'
                      }`}
                      style={{ height: `${revPct}%` }}
                    />
                    {profPct > 0 && (
                      <div
                        className="w-1/2 max-w-[18px] rounded-t-md bg-[#059669] transition-all"
                        style={{ height: `${profPct}%` }}
                      />
                    )}
                  </div>
                  <span className="text-[10px] sm:text-xs font-bold text-slate-600 truncate max-w-full">
                    {lang === 'ar' ? day.labelAr : day.labelEn}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Payment Method Breakdown */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
          <h3 className="text-sm sm:text-base font-extrabold text-[#0F2942]">
            {lang === 'ar' ? 'توزيع طرق الدفع' : 'Payment Breakdown'}
          </h3>
          <div className="space-y-4">
            {analytics.paymentBreakdown.map((row) => {
              const meta = PAYMENT_LABELS[row.method];
              return (
                <div key={row.method} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-bold text-[#0F172A]">
                      {meta.icon}
                      <span>{lang === 'ar' ? meta.ar : meta.en}</span>
                    </span>
                    <span className="font-extrabold text-[#0F2942] tabular-nums">
                      {row.sharePercent}%
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${meta.colorClass}`}
                      style={{ width: `${Math.max(row.revenue > 0 ? 4 : 0, row.sharePercent)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                    <span>
                      {lang === 'ar' ? `${row.ordersCount} طلب` : `${row.ordersCount} orders`}
                    </span>
                    <span className="font-bold text-slate-700">
                      {formatSAR(row.revenue, lang)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Top Selling & Most Profitable SKUs */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <h3 className="text-sm sm:text-base font-extrabold text-[#0F2942]">
            {lang === 'ar' ? 'الأصناف الأعلى مبيعاً وربحية' : 'Top Selling & Profitable SKUs'}
          </h3>
          <span className="text-xs font-bold text-slate-500 tabular-nums">
            {lang === 'ar'
              ? `إجمالي الإيرادات: ${formatSAR(analytics.totalRevenue, 'ar')}`
              : `Total revenue: ${formatSAR(analytics.totalRevenue, 'en')}`}
          </span>
        </div>

        {analytics.topProducts.length === 0 ? (
          <div className="p-8 text-center text-xs sm:text-sm text-slate-500 font-semibold">
            {lang === 'ar'
              ? 'ستظهر إحصائيات المبيعات وهوامش الربح هنا بمجرد استلام أول طلب من المطاعم.'
              : 'Sales and profit margin rankings will appear here after your first restaurant order.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-slate-50 text-slate-600 text-[11px] font-extrabold border-b border-slate-200">
                <tr>
                  <th className="text-start px-4 py-2.5">{lang === 'ar' ? 'الصنف' : 'Item'}</th>
                  <th className="text-center px-3 py-2.5">{lang === 'ar' ? 'الكمية المباعة' : 'Qty Sold'}</th>
                  <th className="text-end px-3 py-2.5">{lang === 'ar' ? 'الإيرادات' : 'Revenue'}</th>
                  <th className="text-end px-3 py-2.5">{lang === 'ar' ? 'الربح التقديري' : 'Est. Profit'}</th>
                  <th className="text-end px-4 py-2.5">{lang === 'ar' ? 'الهامش' : 'Margin'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analytics.topProducts.map((item) => (
                  <tr key={item.productId} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-bold text-[#0F172A]">
                      {lang === 'ar' ? item.nameAr : item.nameEn}
                    </td>
                    <td className="px-3 py-3 text-center font-semibold text-slate-700 tabular-nums">
                      {item.quantitySold}{' '}
                      <span className="text-[11px] text-slate-500">
                        {lang === 'ar' ? item.unitLabelAr : item.unitLabelEn}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-end font-extrabold text-[#0F2942] tabular-nums">
                      {formatSAR(item.revenue, lang)}
                    </td>
                    <td className="px-3 py-3 text-end font-bold text-[#059669] tabular-nums">
                      {item.hasCost ? formatSAR(item.estimatedProfit, lang) : '—'}
                    </td>
                    <td className="px-4 py-3 text-end">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-lg text-[11px] font-extrabold tabular-nums ${marginBadgeTone(
                          item.marginPercent
                        )}`}
                      >
                        {formatMargin(item.marginPercent)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
