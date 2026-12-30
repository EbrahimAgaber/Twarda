import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Printer,
  ClipboardList,
  Check,
  Copy,
  RotateCcw,
  CheckCheck,
  Save,
  Loader2,
  TrendingUp,
} from 'lucide-react';
import {
  type B2BOrder,
  type Lang,
  type OrderStatus,
  type ProductCategory,
  type StoreConfig,
  type WholesaleProduct,
} from '../../../types/tawrida';
import {
  aggregateMorningBatch,
  computeBatchMarketProfit,
  exportMorningBatchCsv,
  formatSAR,
  formatTime12h,
  getAllCategories,
  getCategoryLabel,
  normalizeArabicDigits,
} from '../../../utils/tawridaLogic';
import { TawridaLogo } from '../TawridaLogo';

interface MorningBatchTabProps {
  orders: B2BOrder[];
  config: StoreConfig;
  lang: Lang;
  products?: WholesaleProduct[];
  onSaveProduct?: (product: WholesaleProduct) => Promise<void>;
}

const PICKED_STORAGE_PREFIX = 'tawrida_batch_picked_v1_';
const COSTS_STORAGE_PREFIX = 'tawrida_batch_costs_v1_';

function readCostMap(batchKey: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(`${COSTS_STORAGE_PREFIX}${batchKey}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' || typeof v === 'number') out[k] = String(v);
    }
    return out;
  } catch {
    return {};
  }
}

function readPickedSet(batchKey: string): Set<string> {
  try {
    const raw = localStorage.getItem(`${PICKED_STORAGE_PREFIX}${batchKey}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export const MorningBatchTab: React.FC<MorningBatchTabProps> = ({
  orders,
  config,
  lang,
  products = [],
  onSaveProduct,
}) => {
  const [batchDate, setBatchDate] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<ProductCategory | 'all'>('all');
  const [includeOutForDelivery, setIncludeOutForDelivery] = useState(false);
  const [pickedIds, setPickedIds] = useState<Set<string>>(() => readPickedSet('all'));
  const [actualCosts, setActualCosts] = useState<Record<string, string>>(() => readCostMap('all'));
  const [savingCosts, setSavingCosts] = useState(false);
  const [savedCostsNotice, setSavedCostsNotice] = useState('');
  const [copiedSupplier, setCopiedSupplier] = useState(false);

  useEffect(() => {
    setPickedIds(readPickedSet(batchDate));
    setActualCosts(readCostMap(batchDate));
  }, [batchDate]);

  useEffect(() => {
    try {
      localStorage.setItem(
        `${PICKED_STORAGE_PREFIX}${batchDate}`,
        JSON.stringify(Array.from(pickedIds))
      );
    } catch {
      // ignore storage quota
    }
  }, [batchDate, pickedIds]);

  useEffect(() => {
    try {
      localStorage.setItem(`${COSTS_STORAGE_PREFIX}${batchDate}`, JSON.stringify(actualCosts));
    } catch {
      // ignore storage quota
    }
  }, [batchDate, actualCosts]);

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

  const productById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const catalogCostByProductId = useMemo(() => {
    const map: Record<string, number | undefined> = {};
    for (const p of products) {
      if (typeof p.costPrice === 'number' && Number.isFinite(p.costPrice) && p.costPrice >= 0) {
        map[p.id] = p.costPrice;
      }
    }
    return map;
  }, [products]);

  const marketProfit = useMemo(
    () => computeBatchMarketProfit(batchItems, actualCosts, catalogCostByProductId),
    [batchItems, actualCosts, catalogCostByProductId]
  );

  const handleCostChange = (productId: string, rawVal: string) => {
    const cleaned = normalizeArabicDigits(rawVal).replace(/[^\d.]/g, '');
    setActualCosts((prev) => ({ ...prev, [productId]: cleaned }));
  };

  const modifiedCostCount = useMemo(() => {
    let count = 0;
    for (const item of batchItems) {
      const raw = actualCosts[item.productId];
      if (!raw || !raw.trim()) continue;
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0) continue;
      const prod = productById.get(item.productId);
      if (!prod) continue;
      if (Math.abs((prod.costPrice ?? -1) - num) >= 0.005) {
        count += 1;
      }
    }
    return count;
  }, [batchItems, actualCosts, productById]);

  const handleSaveCatalogCosts = async () => {
    if (!onSaveProduct) return;
    setSavingCosts(true);
    setSavedCostsNotice('');
    let updated = 0;
    try {
      for (const item of batchItems) {
        const raw = actualCosts[item.productId];
        if (!raw || !raw.trim()) continue;
        const num = Math.round(Number(raw) * 100) / 100;
        if (!Number.isFinite(num) || num < 0) continue;
        const prod = productById.get(item.productId);
        if (!prod) continue;
        if (Math.abs((prod.costPrice ?? -1) - num) >= 0.005) {
          await onSaveProduct({ ...prod, costPrice: num });
          updated += 1;
        }
      }
      setSavedCostsNotice(
        lang === 'ar'
          ? updated > 0
            ? `تم تحديث تكلفة ${updated} صنف في الكتالوج ✓`
            : 'كل التكاليف مطابقة للكتالوج بالفعل.'
          : updated > 0
            ? `Updated catalog cost for ${updated} SKU(s) ✓`
            : 'All costs already match the catalog.'
      );
      window.setTimeout(() => setSavedCostsNotice(''), 3000);
    } finally {
      setSavingCosts(false);
    }
  };

  const pickedCount = useMemo(
    () => batchItems.filter((item) => pickedIds.has(item.productId)).length,
    [batchItems, pickedIds]
  );
  const pickProgressPct =
    batchItems.length > 0 ? Math.round((pickedCount / batchItems.length) * 100) : 0;

  const activeOrderCount = useMemo(() => {
    const statusSet = new Set(statuses);
    return orders.filter(
      (o) =>
        statusSet.has(o.status) &&
        (batchDate === 'all' || o.cutoffBatchDate === batchDate) &&
        (categoryFilter === 'all' || o.items.some((it) => it.category === categoryFilter))
    ).length;
  }, [orders, batchDate, categoryFilter, includeOutForDelivery]);

  const togglePicked = (productId: string) => {
    setPickedIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  };

  const handleMarkAllPicked = () => {
    setPickedIds((prev) => {
      const next = new Set(prev);
      for (const item of batchItems) next.add(item.productId);
      return next;
    });
  };

  const handleResetChecklist = () => {
    setPickedIds((prev) => {
      const next = new Set(prev);
      for (const item of batchItems) next.delete(item.productId);
      return next;
    });
  };

  const handleCopySupplierMessage = async () => {
    const pending = batchItems.filter((item) => !pickedIds.has(item.productId));
    const listToSend = pending.length > 0 ? pending : batchItems;
    const label = batchDate === 'all' ? (lang === 'ar' ? 'رحلة الصباح الحالية' : 'Current Morning Run') : batchDate;
    const lines = listToSend.map((item) =>
      lang === 'ar'
        ? `• ${item.nameAr}: ${item.totalQuantity} ${item.unitLabelAr}`
        : `• ${item.nameEn}: ${item.totalQuantity} ${item.unitLabelEn}`
    );
    const header =
      lang === 'ar'
        ? `طلب شراء الموردين — ${config.storeNameAr} (${label})\n`
        : `Supplier Purchase List — ${config.storeNameEn} (${label})\n`;
    const msg = `${header}${lines.join('\n')}`;
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedSupplier(true);
      window.setTimeout(() => setCopiedSupplier(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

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
                ? 'يجمع كافة طلبات المطاعم الليلية مع قائمة تحقق تفاعلية تحفظ التقدم أثناء التجهيز في السوق.'
                : 'Aggregates overnight restaurant orders with a persistent picking checklist for the morning market run.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopySupplierMessage}
              disabled={batchItems.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs sm:text-sm font-bold disabled:opacity-40 cursor-pointer min-h-[42px]"
              data-testid="batch-copy-supplier-btn"
            >
              {copiedSupplier ? (
                <Check className="w-4 h-4 text-[#059669]" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              <span>
                {copiedSupplier
                  ? lang === 'ar'
                    ? 'تم نسخ قائمة المورد'
                    : 'Supplier List Copied'
                  : lang === 'ar'
                    ? 'نسخ للواتساب (مورد)'
                    : 'Copy Supplier PO'}
              </span>
            </button>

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

        {/* Live Picking Progress Bar */}
        {batchItems.length > 0 && (
          <div
            className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3"
            data-testid="batch-picking-progress"
          >
            <div className="flex-1 min-w-[200px] space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="text-[#0F2942]">
                  {lang === 'ar'
                    ? `تقدّم التجهيز: ${pickedCount} من ${batchItems.length} صنف`
                    : `Picking progress: ${pickedCount} / ${batchItems.length} SKUs`}
                </span>
                <span
                  className={`tabular-nums font-extrabold ${
                    pickProgressPct === 100 ? 'text-[#059669]' : 'text-slate-600'
                  }`}
                >
                  {pickProgressPct}%
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    pickProgressPct === 100 ? 'bg-[#059669]' : 'bg-[#0F2942]'
                  }`}
                  style={{ width: `${pickProgressPct}%` }}
                />
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {pickedCount < batchItems.length && (
                <button
                  type="button"
                  onClick={handleMarkAllPicked}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#059669] text-xs font-bold cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'تحديد الكل' : 'Check All'}</span>
                </button>
              )}
              {pickedCount > 0 && (
                <button
                  type="button"
                  onClick={handleResetChecklist}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'إعادة ضبط' : 'Reset'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* 4 AM Market Purchase Cost & Live Profit Summary (Non-printable) */}
        {batchItems.length > 0 && (
          <div
            className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3"
            data-testid="batch-market-profit-bar"
          >
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 flex-1 min-w-[260px]">
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2">
                <span className="block text-[10px] font-bold text-slate-500">
                  {lang === 'ar' ? 'مصروف السوق' : 'Market Spend'}
                </span>
                <span
                  className="text-sm font-extrabold text-[#0F2942] tabular-nums"
                  data-testid="batch-market-spend"
                >
                  {formatSAR(marketProfit.totalMarketSpend, lang)}
                </span>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2">
                <span className="block text-[10px] font-bold text-slate-500">
                  {lang === 'ar' ? 'إيراد الدفعة' : 'Batch Revenue'}
                </span>
                <span className="text-sm font-extrabold text-[#0F2942] tabular-nums">
                  {formatSAR(marketProfit.totalBatchRevenue, lang)}
                </span>
              </div>
              <div
                className={`rounded-xl border px-3 py-2 ${
                  marketProfit.estimatedProfit < 0
                    ? 'bg-rose-50 border-rose-200'
                    : 'bg-emerald-50 border-emerald-200'
                }`}
              >
                <span className="block text-[10px] font-bold text-slate-600 flex items-center gap-1">
                  <TrendingUp className="w-3 h-3" />
                  {lang === 'ar' ? 'الربح التقديري' : 'Est. Profit'}
                </span>
                <span
                  className={`text-sm font-extrabold tabular-nums ${
                    marketProfit.estimatedProfit < 0 ? 'text-rose-700' : 'text-[#047857]'
                  }`}
                  data-testid="batch-est-profit"
                >
                  {formatSAR(marketProfit.estimatedProfit, lang)}
                </span>
              </div>
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2">
                <span className="block text-[10px] font-bold text-amber-800">
                  {lang === 'ar' ? 'هامش الربح' : 'Margin %'}
                </span>
                <span
                  className="text-sm font-extrabold text-amber-900 tabular-nums"
                  data-testid="batch-margin-pct"
                >
                  {marketProfit.marginPercent !== null
                    ? `${marketProfit.marginPercent.toFixed(1)}%`
                    : '—'}
                  <span className="text-[10px] font-bold text-amber-700 ms-1">
                    ({marketProfit.pricedSkuCount}/{marketProfit.totalSkuCount})
                  </span>
                </span>
              </div>
            </div>

            {onSaveProduct && (
              <div className="flex flex-col items-end gap-1 shrink-0">
                <button
                  type="button"
                  disabled={savingCosts || modifiedCostCount === 0}
                  onClick={() => void handleSaveCatalogCosts()}
                  data-testid="batch-save-costs-btn"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] disabled:opacity-40 text-white text-xs font-extrabold cursor-pointer min-h-[38px]"
                >
                  {savingCosts ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5 text-[#34D399]" />
                  )}
                  <span>
                    {lang === 'ar'
                      ? `تحديث تكلفة الكتالوج${modifiedCostCount > 0 ? ` (${modifiedCostCount})` : ''}`
                      : `Update Catalog Costs${modifiedCostCount > 0 ? ` (${modifiedCostCount})` : ''}`}
                  </span>
                </button>
                {savedCostsNotice && (
                  <span className="text-[11px] font-bold text-[#059669]">
                    {savedCostsNotice}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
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
                  <th className="py-2.5 px-2 text-center w-10">{lang === 'ar' ? 'تم' : 'Done'}</th>
                  <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'الصنف / SKU' : 'Product / SKU'}</th>
                  <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'القسم' : 'Category'}</th>
                  <th className="py-2.5 px-2 text-center">{lang === 'ar' ? 'الكمية الإجمالية' : 'Total Qty'}</th>
                  <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'توزيع المطاعم' : 'Restaurant Breakdown'}</th>
                  <th className="py-2.5 px-2 text-center no-print">{lang === 'ar' ? 'تكلفة الشراء / وحدة' : 'Cost / Unit'}</th>
                  <th className="py-2.5 px-2 text-end">{lang === 'ar' ? 'القيمة' : 'Value'}</th>
                </tr>
              </thead>
              <tbody>
                {batchItems.map((item) => {
                  const isPicked = pickedIds.has(item.productId);
                  return (
                    <tr
                      key={item.productId}
                      onClick={() => togglePicked(item.productId)}
                      className={`border-b border-slate-100 cursor-pointer transition-colors ${
                        isPicked ? 'bg-emerald-50/55 opacity-75' : 'hover:bg-slate-50/70'
                      }`}
                      data-testid={`batch-row-${item.sku}`}
                    >
                      <td className="py-3 px-2 text-center" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => togglePicked(item.productId)}
                          aria-label={
                            isPicked
                              ? lang === 'ar'
                                ? 'إلغاء تجهيز الصنف'
                                : 'Uncheck picked item'
                              : lang === 'ar'
                                ? 'تحديد كـ مجهّز'
                                : 'Mark item picked'
                          }
                          aria-pressed={isPicked}
                          className={`w-6 h-6 rounded-md border flex items-center justify-center mx-auto cursor-pointer transition-colors ${
                            isPicked
                              ? 'bg-[#059669] border-[#059669] text-white'
                              : 'bg-white border-slate-300 hover:border-[#059669]'
                          }`}
                          data-testid={`batch-check-${item.sku}`}
                        >
                          {isPicked && <Check className="w-4 h-4 stroke-[3]" />}
                        </button>
                      </td>
                      <td className="py-3 px-2">
                        <p className={`font-bold text-[#0F172A] ${isPicked ? 'line-through' : ''}`}>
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
                      <td
                        className="py-3 px-2 text-center no-print"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="text"
                          inputMode="decimal"
                          dir="ltr"
                          value={actualCosts[item.productId] ?? ''}
                          onChange={(e) => handleCostChange(item.productId, e.target.value)}
                          placeholder={
                            catalogCostByProductId[item.productId] !== undefined
                              ? String(catalogCostByProductId[item.productId])
                              : '0.00'
                          }
                          aria-label={
                            lang === 'ar'
                              ? `تكلفة شراء ${item.nameAr}`
                              : `Market cost for ${item.nameEn}`
                          }
                          data-testid={`batch-cost-input-${item.sku}`}
                          className="w-20 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-center text-xs font-extrabold text-[#0F2942] tabular-nums focus:border-[#059669] focus:outline-none"
                        />
                      </td>
                      <td className="py-3 px-2 text-end font-bold text-[#0F172A] tabular-nums whitespace-nowrap">
                        {formatSAR(item.totalValue, lang)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
