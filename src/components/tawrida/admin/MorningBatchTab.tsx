import React, { useMemo, useState } from 'react';
import { Download, Printer, ClipboardList } from 'lucide-react';
import {
  type B2BOrder,
  type Lang,
  type OrderStatus,
  type ProductCategory,
  type StoreConfig,
} from '../../../types/tawrida';
import {
  aggregateMorningBatch,
  exportMorningBatchCsv,
  formatSAR,
  formatTime12h,
  getAllCategories,
  getCategoryLabel,
} from '../../../utils/tawridaLogic';
import { TawridaLogo } from '../TawridaLogo';

interface MorningBatchTabProps {
  orders: B2BOrder[];
  config: StoreConfig;
  lang: Lang;
}

export const MorningBatchTab: React.FC<MorningBatchTabProps> = ({ orders, config, lang }) => {
  const [batchDate, setBatchDate] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<ProductCategory | 'all'>('all');
  const [includeOutForDelivery, setIncludeOutForDelivery] = useState(false);

  const availableDates = useMemo(() => {
    const dates = new Set<string>();
    orders.forEach((o) => {
      if (o.status !== 'cancelled' && o.cutoffBatchDate) {
        dates.add(o.cutoffBatchDate);
      }
    });
    return Array.from(dates).sort().reverse();
  }, [orders]);

  const statuses: OrderStatus[] = includeOutForDelivery
    ? ['new', 'preparing', 'out_for_delivery']
    : ['new', 'preparing'];

  const batchItems = useMemo(
    () =>
      aggregateMorningBatch(orders, {
        batchDate,
        categoryFilter,
        includeStatuses: statuses,
      }),
    [orders, batchDate, categoryFilter, includeOutForDelivery]
  );

  const totalUnits = useMemo(
    () => batchItems.reduce((sum, item) => sum + item.totalQuantity, 0),
    [batchItems]
  );

  const totalWholesaleValue = useMemo(
    () => batchItems.reduce((sum, item) => sum + item.totalValue, 0),
    [batchItems]
  );

  const activeOrderCount = useMemo(() => {
    const statusSet = new Set(statuses);
    return orders.filter(
      (o) =>
        statusSet.has(o.status) &&
        (batchDate === 'all' || o.cutoffBatchDate === batchDate) &&
        (categoryFilter === 'all' || o.items.some((it) => it.category === categoryFilter))
    ).length;
  }, [orders, batchDate, categoryFilter, includeOutForDelivery]);

  const handleExportCsv = () => {
    const label = batchDate === 'all' ? 'active-morning-run' : batchDate;
    const csv = exportMorningBatchCsv(batchItems, label);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tawrida-morning-batch-${label}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const deliveryTimeFmt = formatTime12h(config.deliveryTime);

  return (
    <div className="space-y-4" data-testid="morning-batch-tab">
      {/* Controls Bar (Non-printable) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#0F2942] flex items-center gap-2">
              <ClipboardList className="w-5 h-5 text-[#059669]" />
              <span>
                {lang === 'ar'
                  ? 'كشف التجهيز الصباحي المجمّع للموردين'
                  : 'Morning Supplier Batch Packing Sheet'}
              </span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {lang === 'ar'
                ? 'يجمع كافة طلبات المطاعم الليلية في كميات إجمالية لكل صنف لتجهيز رحلة الفجر بسهولة.'
                : 'Aggregates all overnight restaurant orders into total wholesale quantities per SKU for one morning run.'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={batchItems.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-[#0F2942] text-xs sm:text-sm font-bold disabled:opacity-40 cursor-pointer min-h-[42px]"
              data-testid="batch-export-csv-btn"
            >
              <Download className="w-4 h-4 text-[#059669]" />
              <span>{lang === 'ar' ? 'تصدير CSV' : 'Export CSV'}</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              disabled={batchItems.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-bold disabled:opacity-40 cursor-pointer min-h-[42px]"
              data-testid="batch-print-btn"
            >
              <Printer className="w-4 h-4" />
              <span>{lang === 'ar' ? 'طباعة الكشف' : 'Print Sheet'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
          <select
            value={batchDate}
            onChange={(e) => setBatchDate(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-bold text-[#0F2942] bg-[#F8FAFC]"
          >
            <option value="all">
              {lang === 'ar' ? 'جميع الطلبات النشطة للتجهيز' : 'All Active Overnight Orders'}
            </option>
            {availableDates.map((d) => (
              <option key={d} value={d}>
                {lang === 'ar' ? `دفعة ${d}` : `Run ${d}`}
              </option>
            ))}
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-bold text-[#0F2942] bg-[#F8FAFC]"
          >
            <option value="all">{lang === 'ar' ? 'كل الأقسام' : 'All Categories'}</option>
            {getAllCategories(config).map((cat) => (
              <option key={cat.id} value={cat.id}>
                {lang === 'ar' ? cat.ar : cat.en}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeOutForDelivery}
              onChange={(e) => setIncludeOutForDelivery(e.target.checked)}
              className="accent-[#059669] w-4 h-4"
            />
            <span>
              {lang === 'ar' ? 'تضمين الطلبات الخارجة للتوصيل' : 'Include Out for Delivery'}
            </span>
          </label>
        </div>
      </div>

      {/* Printable Aggregated Packing Sheet */}
      <div className="tawrida-printable bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="space-y-1">
            <TawridaLogo variant="monochrome" size="sm" />
            <h3 className="text-base sm:text-lg font-extrabold text-[#0F2942] mt-1">
              {lang === 'ar' ? 'كشف تجميع الموردين — التوصيل الصباحي' : 'Morning Supplier Packing Sheet'}
            </h3>
            <p className="text-xs text-slate-600 tabular-nums">
              {lang === 'ar'
                ? `موعد الانطلاق: ${deliveryTimeFmt.ar} · الدفعة: ${batchDate === 'all' ? 'كل النشطة' : batchDate}`
                : `Dispatch: ${deliveryTimeFmt.en} · Run: ${batchDate === 'all' ? 'All Active' : batchDate}`}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="px-3 py-2 rounded-xl bg-[#F8FAFC] border border-slate-200">
              <span className="block text-[11px] font-semibold text-slate-500">
                {lang === 'ar' ? 'الطلبات' : 'Orders'}
              </span>
              <span className="text-base font-extrabold text-[#0F2942] tabular-nums">
                {activeOrderCount}
              </span>
            </div>
            <div className="px-3 py-2 rounded-xl bg-[#F8FAFC] border border-slate-200">
              <span className="block text-[11px] font-semibold text-slate-500">
                {lang === 'ar' ? 'إجمالي الوحدات' : 'Total Units'}
              </span>
              <span className="text-base font-extrabold text-[#059669] tabular-nums">
                {totalUnits}
              </span>
            </div>
            <div className="px-3 py-2 rounded-xl bg-[#F8FAFC] border border-slate-200">
              <span className="block text-[11px] font-semibold text-slate-500">
                {lang === 'ar' ? 'القيمة' : 'Value'}
              </span>
              <span className="text-base font-extrabold text-[#0F2942] tabular-nums">
                {formatSAR(totalWholesaleValue, lang)}
              </span>
            </div>
          </div>
        </div>

        {batchItems.length === 0 ? (
          <div className="py-10 text-center text-sm font-semibold text-slate-500">
            {lang === 'ar'
              ? 'لا توجد أصناف نشطة للتجهيز الصباحي في هذه الدفعة.'
              : 'No active items to pack for this batch.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b-2 border-slate-200 text-slate-600 text-xs font-bold">
                  <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'الصنف / SKU' : 'Product / SKU'}</th>
                  <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'القسم' : 'Category'}</th>
                  <th className="py-2.5 px-2 text-center">{lang === 'ar' ? 'الكمية الإجمالية' : 'Total Qty'}</th>
                  <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'توزيع المطاعم' : 'Restaurant Breakdown'}</th>
                  <th className="py-2.5 px-2 text-end">{lang === 'ar' ? 'القيمة' : 'Value'}</th>
                </tr>
              </thead>
              <tbody>
                {batchItems.map((item) => (
                  <tr
                    key={item.productId}
                    className="border-b border-slate-100 hover:bg-slate-50/70"
                    data-testid={`batch-row-${item.sku}`}
                  >
                    <td className="py-3 px-2">
                      <p className="font-bold text-[#0F172A]">
                        {lang === 'ar' ? item.nameAr : item.nameEn}
                      </p>
                      <p className="text-xs text-slate-500">
                        <bdi dir="ltr" className="font-latin">{item.sku}</bdi> · {item.packSpecsAr}
                      </p>
                    </td>
                    <td className="py-3 px-2 text-xs font-semibold text-slate-600">
                      {getCategoryLabel(item.category, config, lang)}
                    </td>
                    <td className="py-3 px-2 text-center">
                      <span className="text-base font-extrabold text-[#059669] tabular-nums">
                        {item.totalQuantity}
                      </span>{' '}
                      <span className="text-xs font-bold text-[#0F2942]">
                        {lang === 'ar' ? item.unitLabelAr : item.unitLabelEn}
                      </span>
                    </td>
                    <td className="py-3 px-2 text-xs text-slate-700 leading-relaxed">
                      {item.restaurants.map((r, idx) => (
                        <span key={`${r.orderNumber}-${idx}`} className="inline-block me-2">
                          {r.restaurantName}{' '}
                          <strong className="tabular-nums text-[#0F2942]">({r.quantity})</strong>
                          {idx < item.restaurants.length - 1 ? ' · ' : ''}
                        </span>
                      ))}
                    </td>
                    <td className="py-3 px-2 text-end font-bold text-[#0F172A] tabular-nums whitespace-nowrap">
                      {formatSAR(item.totalValue, lang)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
