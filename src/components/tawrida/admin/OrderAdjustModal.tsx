import React, { useMemo, useState } from 'react';
import { X, Scale, FileText, AlertTriangle, Check } from 'lucide-react';
import type { B2BOrder, Lang, StoreConfig } from '../../../types/tawrida';
import {
  formatSAR,
  recalculateAdjustedOrder,
  type AdjustedOrderItemInput,
} from '../../../utils/tawridaLogic';

interface OrderAdjustModalProps {
  order: B2BOrder;
  config: StoreConfig;
  lang: Lang;
  onClose: () => void;
  onSaveAdjustment: (
    orderId: string,
    payload: { items: AdjustedOrderItemInput[]; adjustmentNote?: string },
    openInvoiceAfter: boolean
  ) => Promise<void>;
}

interface DraftRow {
  productId: string;
  sku: string;
  nameAr: string;
  nameEn: string;
  unitLabelAr: string;
  unitLabelEn: string;
  originalQty: number;
  originalUnitPrice: number;
  quantity: string;
  unitPrice: string;
}

export const OrderAdjustModal: React.FC<OrderAdjustModalProps> = ({
  order,
  config,
  lang,
  onClose,
  onSaveAdjustment,
}) => {
  const [rows, setRows] = useState<DraftRow[]>(() =>
    order.items.map((item) => ({
      productId: item.productId,
      sku: item.sku,
      nameAr: item.nameAr,
      nameEn: item.nameEn,
      unitLabelAr: item.unitLabelAr,
      unitLabelEn: item.unitLabelEn,
      originalQty: item.quantity,
      originalUnitPrice: item.unitPrice,
      quantity: String(item.quantity),
      unitPrice: String(item.unitPrice),
    }))
  );
  const [note, setNote] = useState(order.adjustmentNote || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const edits: AdjustedOrderItemInput[] = useMemo(
    () =>
      rows.map((r) => ({
        productId: r.productId,
        quantity: Math.max(0, Number(r.quantity) || 0),
        unitPrice: Math.max(0, Number(r.unitPrice) || 0),
      })),
    [rows]
  );

  const preview = useMemo(
    () => recalculateAdjustedOrder(order, edits, config, note),
    [order, edits, config, note]
  );

  const handleSubmit = async (openInvoiceAfter: boolean) => {
    if (!preview.valid) {
      setError(lang === 'ar' ? preview.errorAr || '' : preview.errorEn || '');
      return;
    }
    setError('');
    setSaving(true);
    try {
      await onSaveAdjustment(
        order.id,
        {
          items: edits,
          adjustmentNote: note.trim() || undefined,
        },
        openInvoiceAfter
      );
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر حفظ تعديل الطلب.'
            : 'Could not save order adjustment.'
      );
    } finally {
      setSaving(false);
    }
  };

  const diff = preview.updatedOrder
    ? Math.round((preview.updatedOrder.grandTotal - order.grandTotal) * 100) / 100
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-4 no-print"
      onClick={onClose}
      data-testid="order-adjust-modal-backdrop"
    >
      <div
        className="bg-white rounded-2xl max-w-2xl w-full border border-slate-200 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
        data-testid="order-adjust-modal"
      >
        {/* Header */}
        <div className="px-5 py-4 bg-[#0F2942] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Scale className="w-5 h-5 text-[#F59E0B] shrink-0" />
            <div className="min-w-0">
              <h3 className="font-extrabold text-sm sm:text-base truncate">
                {lang === 'ar'
                  ? `تعديل كميات الفجر وإعادة احتساب الفاتورة (#${order.orderNumber})`
                  : `5 AM Short-Ship & Invoice Adjustment (#${order.orderNumber})`}
              </h3>
              <p className="text-[11px] text-white/75 truncate">
                {order.restaurantName} ·{' '}
                {order.paymentStatus === 'on_tab'
                  ? lang === 'ar'
                    ? 'مسجل على الآجل (يُعدَّل الرصيد تلقائياً)'
                    : 'On Monthly Tab (balance auto-adjusted)'
                  : lang === 'ar'
                    ? 'يعيد احتساب الضريبة والمخزون ورمز ZATCA QR تلقائياً'
                    : 'Auto-recalculates VAT, stock, and ZATCA QR'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs sm:text-sm">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Editable Line Items */}
          <div className="space-y-2.5">
            {rows.map((row, idx) => {
              const qtyNum = Math.max(0, Number(row.quantity) || 0);
              const priceNum = Math.max(0, Number(row.unitPrice) || 0);
              const lineTotal = Math.round(qtyNum * priceNum * 100) / 100;
              const isDropped = qtyNum === 0;
              const changed =
                qtyNum !== row.originalQty || priceNum !== row.originalUnitPrice;

              return (
                <div
                  key={row.productId}
                  className={`p-3 rounded-xl border transition-colors ${
                    isDropped
                      ? 'bg-rose-50/60 border-rose-200'
                      : changed
                        ? 'bg-amber-50/60 border-amber-300'
                        : 'bg-[#F8FAFC] border-slate-200'
                  }`}
                  data-testid={`adjust-row-${row.sku}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="min-w-0">
                      <p
                        className={`font-bold text-[#0F172A] ${
                          isDropped ? 'line-through text-slate-400' : ''
                        }`}
                      >
                        {lang === 'ar' ? row.nameAr : row.nameEn}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {lang === 'ar'
                          ? `الأصلي: ${row.originalQty} ${row.unitLabelAr} × ${row.originalUnitPrice} ر.س`
                          : `Original: ${row.originalQty} ${row.unitLabelEn} × ${row.originalUnitPrice} SAR`}
                      </p>
                    </div>
                    <span className="font-extrabold text-[#0F2942] tabular-nums">
                      {isDropped
                        ? lang === 'ar'
                          ? 'محذوف (نفد بالسوق)'
                          : 'Removed (Short-shipped)'
                        : formatSAR(lineTotal, lang)}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 items-end">
                    <label className="block space-y-1 min-w-0">
                      <span className="text-[11px] font-bold text-slate-600">
                        {lang === 'ar'
                          ? `الكمية المسلمة (${row.unitLabelAr})`
                          : `Delivered Qty (${row.unitLabelEn})`}
                      </span>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        value={row.quantity}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, quantity: e.target.value } : r
                            )
                          )
                        }
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-bold text-center tabular-nums"
                        data-testid={`adjust-qty-${row.sku}`}
                      />
                    </label>

                    <label className="block space-y-1 min-w-0">
                      <span className="text-[11px] font-bold text-slate-600">
                        {lang === 'ar' ? 'سعر الوحدة (ر.س)' : 'Unit Price (SAR)'}
                      </span>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        value={row.unitPrice}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, unitPrice: e.target.value } : r
                            )
                          )
                        }
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-bold text-center tabular-nums"
                        data-testid={`adjust-price-${row.sku}`}
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() =>
                        setRows((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? { ...r, quantity: isDropped ? String(r.originalQty) : '0' }
                              : r
                          )
                        )
                      }
                      className={`col-span-2 sm:col-span-1 px-2.5 py-2 rounded-lg text-xs font-bold border cursor-pointer min-h-[38px] ${
                        isDropped
                          ? 'bg-white border-slate-300 text-[#0F2942]'
                          : 'bg-white border-rose-300 text-rose-700 hover:bg-rose-50'
                      }`}
                    >
                      {isDropped
                        ? lang === 'ar'
                          ? 'استعادة'
                          : 'Restore'
                        : lang === 'ar'
                          ? 'غير متوفر (0)'
                          : 'Short (0)'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Adjustment Reason Note */}
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">
              {lang === 'ar'
                ? 'سبب التعديل (يظهر في سجل الطلب والفاتورة)'
                : 'Adjustment Note (shown on order record)'}
            </span>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'مثال: تعديل وزن الخضار بسوق الفجر / نقص كرتون واحد'
                  : 'e.g. 5 AM market produce weight adjustment / 1 carton short'
              }
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-[#F8FAFC] text-xs font-semibold"
              data-testid="adjust-note-input"
            />
          </label>

          {/* Live Recalculation Summary */}
          {preview.valid && preview.updatedOrder ? (
            <div className="p-3.5 rounded-xl bg-[#0F2942]/5 border border-[#0F2942]/15 space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between text-slate-600">
                <span>{lang === 'ar' ? 'الإجمالي السابق' : 'Original Grand Total'}</span>
                <span className="font-bold">{formatSAR(order.grandTotal, lang)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>{lang === 'ar' ? 'المجموع الفرعي الجديد' : 'New Subtotal'}</span>
                <span className="font-bold">
                  {formatSAR(preview.updatedOrder.subtotal, lang)}
                </span>
              </div>
              {preview.updatedOrder.deliveryFee > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>{lang === 'ar' ? 'رسوم التوصيل' : 'Delivery Fee'}</span>
                  <span className="font-bold">
                    {formatSAR(preview.updatedOrder.deliveryFee, lang)}
                  </span>
                </div>
              )}
              {preview.updatedOrder.vatAmount > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>
                    {lang === 'ar'
                      ? `ضريبة القيمة المضافة (${Math.round((config.vatRate || 0.15) * 100)}%)`
                      : `Recalculated VAT (${Math.round((config.vatRate || 0.15) * 100)}%)`}
                  </span>
                  <span className="font-bold">
                    {formatSAR(preview.updatedOrder.vatAmount, lang)}
                  </span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-slate-300/70 text-sm font-extrabold text-[#0F2942]">
                <span>{lang === 'ar' ? 'الإجمالي الجديد للفاتورة' : 'New Invoice Total'}</span>
                <div className="flex items-center gap-2">
                  <span data-testid="adjust-new-total">
                    {formatSAR(preview.updatedOrder.grandTotal, lang)}
                  </span>
                  {diff !== 0 && (
                    <span
                      className={`text-xs font-extrabold ${
                        diff < 0 ? 'text-[#059669]' : 'text-[#B45309]'
                      }`}
                    >
                      ({diff > 0 ? '+' : ''}
                      {diff.toFixed(2)})
                    </span>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold">
              {lang === 'ar' ? preview.errorAr : preview.errorEn}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-[#F8FAFC] border-t border-slate-200 flex flex-wrap items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 cursor-pointer"
          >
            {lang === 'ar' ? 'إلغاء' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={saving || !preview.valid}
            onClick={() => handleSubmit(false)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] disabled:opacity-40 text-white text-xs font-bold cursor-pointer min-h-[42px]"
            data-testid="adjust-save-btn"
          >
            <Check className="w-4 h-4 text-[#34D399]" />
            <span>{lang === 'ar' ? 'حفظ التعديل' : 'Save Adjustment'}</span>
          </button>
          <button
            type="button"
            disabled={saving || !preview.valid}
            onClick={() => handleSubmit(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-40 text-white text-xs font-bold cursor-pointer min-h-[42px]"
            data-testid="adjust-save-and-invoice-btn"
          >
            <FileText className="w-4 h-4" />
            <span>
              {lang === 'ar' ? 'حفظ وإعادة إصدار فاتورة ZATCA' : 'Save & Open Updated Invoice'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
