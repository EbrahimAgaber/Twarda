import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Printer, X, FileText, Receipt, MessageCircle } from 'lucide-react';
import type { B2BOrder, Lang, StoreConfig } from '../../types/tawrida';
import {
  generateNonRegisteredOrderQRPayload,
  generateZatcaTLVBase64,
} from '../../utils/zatca';
import {
  buildInvoiceWhatsAppMessage,
  createWhatsAppConfirmUrl,
  resolvePublicBaseUrl,
} from '../../utils/tawridaLogic';
import { buildInvoiceShareUrl } from '../../utils/firestoreSanitizers';
import { TawridaLogo } from './TawridaLogo';

interface TawridaInvoiceModalProps {
  order: B2BOrder | null;
  config: StoreConfig;
  lang: Lang;
  onClose: () => void;
}

export const TawridaInvoiceModal: React.FC<TawridaInvoiceModalProps> = ({
  order,
  config,
  lang,
  onClose,
}) => {
  const [paperFormat, setPaperFormat] = useState<'a4' | '80mm'>('a4');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  useEffect(() => {
    if (!order) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    setQrDataUrl('');

    const savedVatAmount = Math.max(0, Number(order.vatAmount) || 0);
    const savedGrandTotal = Math.max(0, Number(order.grandTotal) || 0);
    const isVatPhase1 =
      (savedVatAmount > 0 || config.zatcaComplianceType === 'phase_1') &&
      Boolean(config.vatNumber?.trim());
    const baseUrl = resolvePublicBaseUrl(config);

    const payload = isVatPhase1
      ? generateZatcaTLVBase64({
          sellerName: config.storeNameAr || 'توريدة',
          vatNumber: config.vatNumber.trim(),
          timestamp: order.createdAt || new Date().toISOString(),
          invoiceTotal: savedGrandTotal.toFixed(2),
          vatTotal: savedVatAmount.toFixed(2),
        })
      : generateNonRegisteredOrderQRPayload({
          storeName: config.storeNameAr || 'توريدة',
          orderId: order.orderNumber,
          grandTotal: savedGrandTotal,
          currency: 'SAR',
          trackingUrl: buildInvoiceShareUrl(baseUrl, order),
        });

    QRCode.toDataURL(payload, {
      width: 180,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [order, config]);

  if (!order) return null;

  const savedSubtotal = Math.max(0, Number(order.subtotal) || 0);
  const savedDiscountAmount = Math.max(0, Number(order.discountAmount) || 0);
  const savedDeliveryFee = Math.max(0, Number(order.deliveryFee) || 0);
  const savedVatAmount = Math.max(0, Number(order.vatAmount) || 0);
  const savedGrandTotal = Math.max(0, Number(order.grandTotal) || 0);
  const netBeforeVat = Math.max(0, Math.round((savedGrandTotal - savedVatAmount) * 100) / 100);
  const isVatPhase1 =
    (savedVatAmount > 0 || config.zatcaComplianceType === 'phase_1') &&
    Boolean(config.vatNumber?.trim());
  const vatPct = Math.round((config.vatRate || 0.15) * 100);
  const invoiceShareUrl = buildInvoiceShareUrl(resolvePublicBaseUrl(config), order);
  const whatsAppInvoiceHref = createWhatsAppConfirmUrl(
    order.contactPhone,
    buildInvoiceWhatsAppMessage(order, config, invoiceShareUrl, lang)
  );

  const paymentLabels: Record<B2BOrder['paymentMethod'], { ar: string; en: string }> = {
    cod: { ar: 'دفع عند الاستلام', en: 'Cash on Delivery' },
    bank_transfer: { ar: 'تحويل بنكي', en: 'Bank Transfer' },
    monthly_tab: { ar: 'آجل شهري معتمد', en: 'Approved Monthly Tab' },
  };

  const formattedDate = new Date(order.createdAt).toLocaleString(
    lang === 'ar' ? 'ar-SA' : 'en-GB',
    { dateStyle: 'medium', timeStyle: 'short' }
  );

  return (
    <div
      className="tawrida-print-shell fixed inset-0 z-50 bg-slate-900/65 flex items-center justify-center p-2 sm:p-4 overflow-y-auto print:static print:bg-white print:p-0 print:block print:overflow-visible"
      onClick={onClose}
      data-testid="invoice-modal"
    >
      <div
        className="tawrida-print-shell bg-slate-100 rounded-2xl w-full max-w-3xl max-h-[95vh] flex flex-col overflow-hidden shadow-2xl border border-slate-300 print:max-w-none print:max-h-none print:overflow-visible print:bg-white print:border-0 print:shadow-none print:rounded-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Toolbar (Non-Printable) */}
        <div className="px-4 py-3 bg-[#0F2942] text-white flex flex-wrap items-center justify-between gap-2 no-print shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaperFormat('a4')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                paperFormat === 'a4'
                  ? 'bg-[#059669] text-white'
                  : 'bg-white/10 text-white/80 hover:bg-white/20'
              }`}
              data-testid="invoice-format-a4"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>A4</span>
            </button>
            <button
              type="button"
              onClick={() => setPaperFormat('80mm')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                paperFormat === '80mm'
                  ? 'bg-[#059669] text-white'
                  : 'bg-white/10 text-white/80 hover:bg-white/20'
              }`}
              data-testid="invoice-format-80mm"
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'حراري 80mm' : '80mm Thermal'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={whatsAppInvoiceHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold"
              data-testid="invoice-whatsapp-btn"
            >
              <MessageCircle className="w-4 h-4" />
              <span>{lang === 'ar' ? 'إرسال واتساب' : 'Send WhatsApp'}</span>
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
              data-testid="invoice-print-btn"
            >
              <Printer className="w-4 h-4" />
              <span>{lang === 'ar' ? 'طباعة الفاتورة' : 'Print Invoice'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Document Area — Pure Black Monochrome Brand Lockup */}
        <div className="overflow-y-auto p-4 sm:p-6 flex justify-center">
          <div
            className={`tawrida-printable bg-white text-black border border-slate-300 ${
              paperFormat === '80mm'
                ? 'tawrida-printable-80mm w-[310px] p-4 text-[11px] leading-snug'
                : 'w-full max-w-[740px] p-6 sm:p-8 text-xs sm:text-sm'
            }`}
            dir="rtl"
          >
            {/* Header with Pure Black Monochrome Tawrida Logo */}
            <div
              className={`border-b-2 border-black pb-4 mb-4 ${
                paperFormat === '80mm'
                  ? 'text-center space-y-2'
                  : 'flex items-start justify-between gap-4'
              }`}
            >
              <div className={paperFormat === '80mm' ? 'flex flex-col items-center gap-1' : 'space-y-1'}>
                <TawridaLogo variant="monochrome" size={paperFormat === '80mm' ? 'sm' : 'md'} />
                <p className="font-bold text-black mt-1">{config.storeNameAr}</p>
                <p className="text-[11px] text-black/80">{config.cityAr} · {config.supportPhone}</p>
                {config.commercialRegister && (
                  <p className="text-[11px] tabular-nums">السجل التجاري: {config.commercialRegister}</p>
                )}
                {isVatPhase1 && (
                  <p className="text-[11px] font-bold tabular-nums">
                    الرقم الضريبي: {config.vatNumber}
                  </p>
                )}
              </div>

              <div className={paperFormat === '80mm' ? 'pt-1 border-t border-dashed border-black/40' : 'text-left'}>
                <h1 className="font-extrabold text-base sm:text-lg text-black">
                  {isVatPhase1 ? 'فاتورة ضريبية مبسطة' : 'فاتورة توريد تجارية'}
                </h1>
                <p className="font-latin text-[11px] font-bold uppercase tracking-wide text-black/75">
                  {isVatPhase1 ? 'SIMPLIFIED TAX INVOICE' : 'WHOLESALE SALES RECEIPT'}
                </p>
                <p className="mt-1 font-bold tabular-nums">
                  رقم: <bdi dir="ltr" className="font-latin">#{order.orderNumber}</bdi>
                </p>
                <p className="text-[11px] tabular-nums">{formattedDate}</p>
              </div>
            </div>

            {/* Customer / Restaurant Details */}
            <div className="mb-4 pb-3 border-b border-black/30 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              <p>
                <span className="font-bold">المطعم / العميل:</span> {order.restaurantName}
              </p>
              <p className="tabular-nums">
                <span className="font-bold">الجوال:</span> {order.contactPhone}
              </p>
              <p>
                <span className="font-bold">العنوان:</span> {order.deliveryAddress}
              </p>
              <p>
                <span className="font-bold">الدفع:</span> {paymentLabels[order.paymentMethod].ar}
              </p>
            </div>

            {order.adjustedAt && (
              <div
                className="mb-3 px-2.5 py-1.5 border border-black text-[11px] font-bold"
                data-testid="invoice-adjusted-banner"
              >
                فاتورة معدّلة قبل التسليم الصباحي
                {order.adjustmentNote ? ` — ${order.adjustmentNote}` : ''}
              </div>
            )}

            {/* Line Items Table */}
            <table className="w-full border-collapse mb-4">
              <thead>
                <tr className="border-y border-black text-right font-bold">
                  <th className="py-1.5 px-1">الصنف</th>
                  <th className="py-1.5 px-1 text-center">الكمية</th>
                  <th className="py-1.5 px-1 text-center">السعر</th>
                  <th className="py-1.5 px-1 text-left">الإجمالي</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((item, idx) => (
                  <tr key={`${item.productId}-${idx}`} className="border-b border-black/15">
                    <td className="py-1.5 px-1">
                      <span className="font-bold block">{item.nameAr}</span>
                      <span className="text-[10px] text-black/70">
                        {item.sku} · {item.unitLabelAr}
                      </span>
                    </td>
                    <td className="py-1.5 px-1 text-center font-bold tabular-nums">
                      {item.quantity} {item.unitLabelAr}
                    </td>
                    <td className="py-1.5 px-1 text-center tabular-nums">
                      {item.unitPrice.toFixed(2)}
                    </td>
                    <td className="py-1.5 px-1 text-left font-bold tabular-nums">
                      {item.lineTotal.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Totals + ZATCA Phase 1 QR */}
            <div
              className={`pt-3 border-t-2 border-black ${
                paperFormat === '80mm'
                  ? 'space-y-3 text-center'
                  : 'flex items-center justify-between gap-6'
              }`}
            >
              <div className="flex-1 space-y-1 text-right">
                <div className="flex justify-between">
                  <span>{lang === 'ar' ? 'مجموع الأصناف (Subtotal):' : 'Items Subtotal:'}</span>
                  <span className="font-bold tabular-nums">{savedSubtotal.toFixed(2)} ر.س</span>
                </div>
                {savedDiscountAmount > 0 && (
                  <div className="flex justify-between font-bold" data-testid="invoice-discount-row">
                    <span>
                      {lang === 'ar'
                        ? `خصم عميل VIP (${order.discountPercent || 0}%):`
                        : `VIP Discount (${order.discountPercent || 0}%):`}
                    </span>
                    <span className="tabular-nums">-{savedDiscountAmount.toFixed(2)} ر.س</span>
                  </div>
                )}
                {savedDeliveryFee > 0 && (
                  <div className="flex justify-between">
                    <span>{lang === 'ar' ? 'رسوم التوصيل الصباحي:' : 'Morning Delivery Fee:'}</span>
                    <span className="tabular-nums">{savedDeliveryFee.toFixed(2)} ر.س</span>
                  </div>
                )}
                {savedVatAmount > 0 && (
                  <>
                    <div className="flex justify-between text-black/80">
                      <span>{lang === 'ar' ? 'الصافي قبل الضريبة (Net):' : 'Net (excl. VAT):'}</span>
                      <span className="tabular-nums">{netBeforeVat.toFixed(2)} ر.س</span>
                    </div>
                    <div className="flex justify-between">
                      <span>
                        {lang === 'ar'
                          ? `ضريبة القيمة المضافة (${vatPct}% VAT):`
                          : `VAT (${vatPct}%):`}
                      </span>
                      <span className="font-bold tabular-nums">{savedVatAmount.toFixed(2)} ر.س</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between text-base font-extrabold pt-1.5 border-t border-black">
                  <span>{lang === 'ar' ? 'الإجمالي المستحق (Total):' : 'Grand Total:'}</span>
                  <span className="tabular-nums">{savedGrandTotal.toFixed(2)} ر.س</span>
                </div>
              </div>

              {qrDataUrl && (
                <div className="flex flex-col items-center shrink-0">
                  <img
                    src={qrDataUrl}
                    alt="ZATCA Phase 1 QR Code"
                    className={paperFormat === '80mm' ? 'w-32 h-32 mx-auto' : 'w-28 h-28'}
                    data-testid="zatca-qr-img"
                  />
                  <span className="text-[10px] font-bold mt-1">
                    {isVatPhase1 ? 'ZATCA Phase 1 QR' : 'Order Verification QR'}
                  </span>
                </div>
              )}
            </div>

            <p className="mt-4 pt-2 border-t border-dashed border-black/30 text-center text-[10px] text-black/75">
              شكراً لتعاملكم مع {config.storeNameAr} — دفعة التوصيل الصباحي {order.cutoffBatchDate}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
