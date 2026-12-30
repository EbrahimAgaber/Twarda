import React, { useMemo, useState } from 'react';
import {
  X,
  ClipboardPaste,
  CheckCircle2,
  AlertTriangle,
  Minus,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { CartEntry, Lang, PantryListItem, WholesaleProduct } from '../../types/tawrida';
import { formatSAR, getEffectivePrice, normalizeArabicText } from '../../utils/tawridaLogic';
import {
  parseAndMatchQuickList,
  type QuickListMatchedLine,
} from '../../utils/kitchenListLogic';

interface PasteWhatsAppListModalProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  products: WholesaleProduct[];
  onApplyToCart: (entries: CartEntry[], saveToMyList: PantryListItem[]) => void;
}

interface EditableMatchRow extends QuickListMatchedLine {
  selectedProductId: string | null;
}

const SAMPLE_AR = `بصل 2
بطاطس 2
خيار 3
خس 3
طماطم 2
فلفل رومي أخضر 2
بقدونس 5
ليمون 2
برتقال 1`;

const SAMPLE_EN = `Onion 2
Potato 2
Cucumber 3
Lettuce 3
Tomato 2
Green Bell Pepper 2
Parsley 5
Lemon 2
Orange 1`;

export const PasteWhatsAppListModal: React.FC<PasteWhatsAppListModalProps> = ({
  open,
  onClose,
  lang,
  products,
  onApplyToCart,
}) => {
  const [rawText, setRawText] = useState('');
  const [rows, setRows] = useState<EditableMatchRow[] | null>(null);
  const [saveToKitchenList, setSaveToKitchenList] = useState(true);
  const [pickingRowId, setPickingRowId] = useState<string | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');

  const activeProducts = useMemo(() => products.filter((p) => p.active), [products]);
  const productMap = useMemo(() => new Map(activeProducts.map((p) => [p.id, p])), [activeProducts]);

  const pickerResults = useMemo(() => {
    const q = normalizeArabicText(pickerSearch);
    if (!q) return activeProducts.slice(0, 12);
    const tokens = q.split(/\s+/).filter(Boolean);
    return activeProducts
      .filter((p) => {
        const hay = normalizeArabicText(`${p.nameAr} ${p.nameEn} ${p.sku} ${p.packSpecsAr}`);
        return tokens.every((t) => hay.includes(t));
      })
      .slice(0, 15);
  }, [activeProducts, pickerSearch]);

  if (!open) return null;

  const handleAnalyze = (textOverride?: string) => {
    const src = textOverride !== undefined ? textOverride : rawText;
    const result = parseAndMatchQuickList(src, activeProducts);
    setRows(
      result.lines.map((line) => ({
        ...line,
        selectedProductId: line.matchedProduct ? line.matchedProduct.id : null,
      }))
    );
    setPickingRowId(null);
    setPickerSearch('');
  };

  const handleUpdateQty = (rowId: string, nextQty: number) => {
    setRows((prev) =>
      prev
        ? prev.map((r) => (r.id === rowId ? { ...r, quantity: Math.max(1, nextQty) } : r))
        : prev
    );
  };

  const handleSelectProduct = (rowId: string, productId: string) => {
    const prod = productMap.get(productId) || null;
    setRows((prev) =>
      prev
        ? prev.map((r) =>
            r.id === rowId
              ? {
                  ...r,
                  selectedProductId: productId,
                  matchedProduct: prod,
                  confidence: prod ? 'exact' : 'none',
                  quantity: prod ? Math.max(prod.moq || 1, r.quantity) : r.quantity,
                }
              : r
          )
        : prev
    );
    setPickingRowId(null);
    setPickerSearch('');
  };

  const handleRemoveRow = (rowId: string) => {
    setRows((prev) => (prev ? prev.filter((r) => r.id !== rowId) : prev));
  };

  const matchedRows = (rows || []).filter((r) => {
    if (!r.selectedProductId) return false;
    const p = productMap.get(r.selectedProductId);
    return Boolean(p && p.active && p.inStock && p.stockQuantity > 0);
  });

  const estimatedSubtotal = matchedRows.reduce((sum, r) => {
    const p = r.selectedProductId ? productMap.get(r.selectedProductId) : null;
    if (!p) return sum;
    const qty = Math.min(p.stockQuantity, Math.max(p.moq || 1, r.quantity));
    return sum + getEffectivePrice(p, qty) * qty;
  }, 0);

  const handleConfirmAdd = () => {
    if (matchedRows.length === 0) return;

    // Merge duplicate selected products cleanly
    const cartByProd = new Map<string, number>();
    const pantryByProd = new Map<string, PantryListItem>();

    for (const r of matchedRows) {
      if (!r.selectedProductId) continue;
      const p = productMap.get(r.selectedProductId);
      if (!p) continue;
      const qty = Math.min(p.stockQuantity, Math.max(p.moq || 1, r.quantity));
      cartByProd.set(p.id, Math.min(p.stockQuantity, (cartByProd.get(p.id) || 0) + qty));
      pantryByProd.set(p.id, {
        productId: p.id,
        defaultQty: qty,
        ...(r.orderCount !== undefined ? { orderCount: r.orderCount } : {}),
        ...(r.orderFrequencyPercent !== undefined
          ? { orderFrequencyPercent: r.orderFrequencyPercent }
          : {}),
      });
    }

    const cartEntries: CartEntry[] = Array.from(cartByProd.entries()).map(([productId, quantity]) => ({
      productId,
      quantity,
    }));
    const pantryItems: PantryListItem[] = saveToKitchenList
      ? Array.from(pantryByProd.values())
      : [];

    onApplyToCart(cartEntries, pantryItems);
    setRawText('');
    setRows(null);
    onClose();
  };

  const handleReset = () => {
    setRows(null);
    setPickingRowId(null);
    setPickerSearch('');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/60 flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'الصق قائمة الواتساب للطلب السريع' : 'Paste WhatsApp List'}
      data-testid="paste-whatsapp-modal"
    >
      <div className="bg-white w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl max-h-[92dvh] flex flex-col overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-[#0F2942] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
              <ClipboardPaste className="w-4 h-4 text-[#34D399]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold truncate">
                {lang === 'ar'
                  ? 'الصق قائمة مطعمك (واتساب أو إكسل)'
                  : 'Paste Your Kitchen List (WhatsApp or CSV)'}
              </h2>
              <p className="text-[11px] text-white/75 truncate">
                {lang === 'ar'
                  ? 'نطابق الأصناف تلقائياً مع الكتالوج وتضيفها للسلة بضغطة واحدة'
                  : 'Auto-matches items to live SKUs so you add your whole list in 1 tap'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-white/15 cursor-pointer shrink-0"
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {rows === null ? (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="whatsapp-list-textarea"
                    className="text-xs sm:text-sm font-bold text-[#0F2942]"
                  >
                    {lang === 'ar'
                      ? 'اكتب أو الصق الأصناف (صنف في كل سطر مع الكمية اختيارياً):'
                      : 'Type or paste your list (one item per line, optional quantity):'}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const sample = lang === 'ar' ? SAMPLE_AR : SAMPLE_EN;
                      setRawText(sample);
                    }}
                    className="text-[11px] font-bold text-[#059669] hover:text-[#047857] cursor-pointer whitespace-nowrap"
                    data-testid="paste-sample-btn"
                  >
                    {lang === 'ar' ? 'تجربة مثال جاهز' : 'Try sample'}
                  </button>
                </div>
                <textarea
                  id="whatsapp-list-textarea"
                  rows={8}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder={lang === 'ar' ? SAMPLE_AR : SAMPLE_EN}
                  className="w-full p-3.5 rounded-xl border border-slate-300 bg-[#F8FAFC] focus:bg-white text-sm font-medium text-[#0F172A] leading-relaxed"
                  data-testid="paste-list-textarea"
                />
                <p className="text-[11px] text-slate-500">
                  {lang === 'ar'
                    ? 'يدعم قوائم الواتساب العادية (مثال: "خيار 3" أو "بصل، طماطم، خس") وحتى جداول CSV.'
                    : 'Supports regular WhatsApp lists (e.g. "Cucumber 3" or comma-separated) as well as CSV tables.'}
                </p>
              </div>

              <button
                type="button"
                disabled={!rawText.trim()}
                onClick={() => handleAnalyze()}
                className="w-full py-3.5 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-40 text-white font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer min-h-[48px]"
                data-testid="analyze-pasted-list-btn"
              >
                <Sparkles className="w-4 h-4" />
                <span>
                  {lang === 'ar'
                    ? 'مطابقة الأصناف مع الكتالوج الآن'
                    : 'Match Items Against Live Catalog'}
                </span>
              </button>
            </>
          ) : (
            <>
              {/* Match Summary Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 text-xs">
                <div className="flex items-center gap-3 font-bold">
                  <span className="inline-flex items-center gap-1 text-[#059669]">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {lang === 'ar'
                        ? `تمت مطابقة ${matchedRows.length} من ${rows.length}`
                        : `Matched ${matchedRows.length} of ${rows.length}`}
                    </span>
                  </span>
                  {rows.length - matchedRows.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-amber-700">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>
                        {lang === 'ar'
                          ? `${rows.length - matchedRows.length} يحتاج اختيار`
                          : `${rows.length - matchedRows.length} needs pick`}
                      </span>
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleReset}
                  className="text-xs font-bold text-[#0F2942] hover:text-[#059669] underline cursor-pointer"
                >
                  {lang === 'ar' ? 'تعديل النص' : 'Edit Text'}
                </button>
              </div>

              {/* Matched Rows */}
              <div className="space-y-2" data-testid="matched-quick-list">
                {rows.map((row) => {
                  const selectedProd = row.selectedProductId
                    ? productMap.get(row.selectedProductId) || null
                    : null;
                  const outOfStock =
                    selectedProd && (!selectedProd.inStock || selectedProd.stockQuantity <= 0);
                  const isPicking = pickingRowId === row.id;

                  return (
                    <div
                      key={row.id}
                      className={`p-3 rounded-xl border space-y-2 ${
                        !selectedProd || outOfStock
                          ? 'bg-amber-50/60 border-amber-200'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                            <span className="truncate font-semibold">
                              {lang === 'ar' ? `من قائمتك: "${row.queryName}"` : `From list: "${row.queryName}"`}
                            </span>
                            {typeof row.orderFrequencyPercent === 'number' &&
                              row.orderFrequencyPercent > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold tabular-nums shrink-0">
                                  {row.orderFrequencyPercent}%
                                </span>
                              )}
                          </div>

                          {selectedProd ? (
                            <div className="mt-0.5 flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-extrabold text-[#0F172A]">
                                {lang === 'ar' ? selectedProd.nameAr : selectedProd.nameEn}
                              </span>
                              <span className="text-xs font-bold text-[#059669] tabular-nums">
                                {formatSAR(getEffectivePrice(selectedProd, row.quantity), lang)} /{' '}
                                {lang === 'ar' ? selectedProd.unitLabelAr : selectedProd.unitLabelEn}
                              </span>
                              {outOfStock && (
                                <span className="text-[11px] font-bold text-rose-700">
                                  {lang === 'ar' ? 'نفد المخزون' : 'Out of stock'}
                                </span>
                              )}
                            </div>
                          ) : (
                            <p className="mt-0.5 text-xs font-bold text-amber-800">
                              {lang === 'ar'
                                ? 'لم نجد مطابقة تلقائية — اختر الصنف يدوياً أو احذفه'
                                : 'No automatic match — pick manually or remove'}
                            </p>
                          )}
                        </div>

                        {/* Qty stepper + remove */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          {selectedProd && !outOfStock && (
                            <div className="flex items-center gap-1 bg-[#F8FAFC] border border-slate-200 rounded-lg p-0.5">
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateQty(row.id, Math.max(selectedProd.moq || 1, row.quantity - 1))
                                }
                                className="w-7 h-7 rounded bg-white border border-slate-200 flex items-center justify-center text-[#0F2942] cursor-pointer"
                                aria-label="Decrease"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="w-7 text-center text-xs font-extrabold tabular-nums text-[#0F172A]">
                                {row.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateQty(
                                    row.id,
                                    Math.min(selectedProd.stockQuantity, row.quantity + 1)
                                  )
                                }
                                className="w-7 h-7 rounded bg-[#059669] text-white flex items-center justify-center cursor-pointer"
                                aria-label="Increase"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => handleRemoveRow(row.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            aria-label={lang === 'ar' ? 'حذف السطر' : 'Remove line'}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* 1-Tap Variant Switcher (when multiple matching SKUs exist) + Manual Pick button */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {row.candidates.length > 1 &&
                          row.candidates.slice(0, 4).map((cand) => {
                            const active = cand.id === row.selectedProductId;
                            return (
                              <button
                                key={cand.id}
                                type="button"
                                onClick={() => handleSelectProduct(row.id, cand.id)}
                                className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[#0F2942] text-white border-[#0F2942]'
                                    : 'bg-[#F8FAFC] text-slate-700 border-slate-200 hover:border-slate-300'
                                }`}
                              >
                                {lang === 'ar' ? cand.nameAr : cand.nameEn} ·{' '}
                                {formatSAR(getEffectivePrice(cand, 1), lang)}
                              </button>
                            );
                          })}
                        <button
                          type="button"
                          onClick={() => {
                            setPickingRowId(isPicking ? null : row.id);
                            setPickerSearch(row.queryName);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold text-[#059669] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 cursor-pointer"
                        >
                          <Search className="w-3 h-3" />
                          <span>
                            {selectedProd
                              ? lang === 'ar'
                                ? 'تغيير الصنف'
                                : 'Swap SKU'
                              : lang === 'ar'
                                ? 'اختر من الكتالوج'
                                : 'Pick from catalog'}
                          </span>
                        </button>
                      </div>

                      {/* Inline Manual Catalog Picker */}
                      {isPicking && (
                        <div className="pt-2 border-t border-slate-200 space-y-2">
                          <input
                            type="text"
                            value={pickerSearch}
                            onChange={(e) => setPickerSearch(e.target.value)}
                            placeholder={lang === 'ar' ? 'ابحث في الكتالوج...' : 'Search catalog...'}
                            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium bg-white"
                            autoFocus
                          />
                          <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg bg-white">
                            {pickerResults.length === 0 ? (
                              <p className="p-2.5 text-xs text-slate-500 text-center">
                                {lang === 'ar' ? 'لا توجد نتائج مطابقة' : 'No matching items'}
                              </p>
                            ) : (
                              pickerResults.map((cand) => (
                                <button
                                  key={cand.id}
                                  type="button"
                                  onClick={() => handleSelectProduct(row.id, cand.id)}
                                  className="w-full px-3 py-2 text-start hover:bg-emerald-50 flex items-center justify-between gap-2 text-xs cursor-pointer"
                                >
                                  <span className="font-bold text-[#0F172A] truncate">
                                    {lang === 'ar' ? cand.nameAr : cand.nameEn}
                                  </span>
                                  <span className="font-bold text-[#059669] tabular-nums shrink-0">
                                    {formatSAR(getEffectivePrice(cand, 1), lang)} /{' '}
                                    {lang === 'ar' ? cand.unitLabelAr : cand.unitLabelEn}
                                  </span>
                                </button>
                              ))
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Save to My Kitchen List checkbox */}
              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveToKitchenList}
                  onChange={(e) => setSaveToKitchenList(e.target.checked)}
                  className="w-4 h-4 accent-[#059669] rounded"
                />
                <span className="text-xs sm:text-sm font-bold text-[#0F2942]">
                  {lang === 'ar'
                    ? 'حفظ هذه الأصناف في "قائمتي السريعة" لطلبها في 3 نقرات مستقبلاً'
                    : 'Save these items to "My Kitchen Sheet" for 3-click ordering next time'}
                </span>
              </label>
            </>
          )}
        </div>

        {/* Footer CTA when matched */}
        {rows !== null && (
          <div className="px-4 sm:px-5 py-3.5 bg-white border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
            <div className="text-xs">
              <span className="block text-slate-500 font-semibold">
                {lang === 'ar' ? 'الإجمالي التقديري' : 'Estimated Total'}
              </span>
              <span className="text-base font-extrabold text-[#0F2942] tabular-nums">
                {formatSAR(estimatedSubtotal, lang)}
              </span>
            </div>
            <button
              type="button"
              disabled={matchedRows.length === 0}
              onClick={handleConfirmAdd}
              className="flex-1 sm:flex-none px-5 py-3 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-40 text-white font-extrabold text-sm cursor-pointer min-h-[46px]"
              data-testid="confirm-pasted-list-add-btn"
            >
              {lang === 'ar'
                ? `إضافة ${matchedRows.length} أصناف للسلة`
                : `Add ${matchedRows.length} Items to Cart`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
