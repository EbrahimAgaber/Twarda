import React from 'react';
import { CheckCircle2, FileText, MessageCircle, X, Truck } from 'lucide-react';
import type { B2BOrder, Lang, StoreConfig } from '../../types/tawrida';
import {
  buildTawridaWhatsAppMessage,
  createWhatsAppConfirmUrl,
  formatSAR,
  formatTime12h,
} from '../../utils/tawridaLogic';

interface OrderConfirmationModalProps {
  order: B2BOrder | null;
  config: StoreConfig;
  lang: Lang;
  onClose: () => void;
  onOpenInvoice: (order: B2BOrder) => void;
}

export const OrderConfirmationModal: React.FC<OrderConfirmationModalProps> = ({
  order,
  config,
  lang,
  onClose,
  onOpenInvoice,
}) => {
  if (!order) return null;

  const invoiceUrl = `${window.location.origin}/?invoice=${encodeURIComponent(order.orderNumber)}`;
  const waMessage = buildTawridaWhatsAppMessage(order, config, invoiceUrl, lang);
  const waUrl = createWhatsAppConfirmUrl(config.whatsappNumber, waMessage);
  const deliveryTime = formatTime12h(config.deliveryTime);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 no-print"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        data-testid="order-confirmation-modal"
      >
        <div className="p-5 bg-[#0F2942] text-white flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#059669] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6 text-white" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold">
                {lang === 'ar' ? 'تم استلام طلب التوريد بنجاح' : 'Wholesale Order Confirmed'}
              </h2>
              <p className="text-xs text-white/80 font-latin tabular-nums">
                #{order.orderNumber}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/75 hover:text-white hover:bg-white/10 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">{lang === 'ar' ? 'المطعم' : 'Restaurant'}</span>
              <span className="font-bold text-[#0F172A]">{order.restaurantName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">{lang === 'ar' ? 'الإجمالي' : 'Grand Total'}</span>
              <span className="font-extrabold text-[#0F2942] tabular-nums">
                {formatSAR(order.grandTotal, lang)}
              </span>
            </div>
            <div className="flex items-center justify-between pt-1.5 border-t border-slate-200 text-xs">
              <span className="inline-flex items-center gap-1 text-slate-600 font-semibold">
                <Truck className="w-3.5 h-3.5 text-[#059669]" />
                {lang === 'ar' ? 'دفعة التوصيل الصباحي' : 'Morning Delivery Run'}
              </span>
              <span className="font-bold text-[#0F2942] tabular-nums">
                {order.cutoffBatchDate} · {lang === 'ar' ? deliveryTime.ar : deliveryTime.en}
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            {/* One-Tap WhatsApp Confirmation */}
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-3.5 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors min-h-[48px]"
              data-testid="whatsapp-confirm-link"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>
                {lang === 'ar'
                  ? 'إرسال تأكيد الطلب عبر واتساب بضغطة واحدة'
                  : '1-Tap Confirm on WhatsApp'}
              </span>
            </a>

            {/* View & Print ZATCA Invoice */}
            <button
              type="button"
              onClick={() => onOpenInvoice(order)}
              className="w-full py-3 px-4 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer min-h-[46px]"
              data-testid="open-invoice-btn"
            >
              <FileText className="w-4 h-4 shrink-0" />
              <span>
                {lang === 'ar'
                  ? 'عرض وطباعة فاتورة زاتكا (A4 / 80mm)'
                  : 'View & Print ZATCA Invoice (A4 / 80mm)'}
              </span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F172A] text-xs sm:text-sm font-bold cursor-pointer"
            >
              {lang === 'ar' ? 'العودة للكتالوج' : 'Back to Catalog'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
