import React, { useState } from 'react';
import {
  Camera,
  CheckCircle2,
  FileText,
  Loader2,
  MessageCircle,
  Truck,
  Volume2,
  X,
} from 'lucide-react';
import type { B2BOrder, Lang, StoreConfig } from '../../types/tawrida';
import { uploadCustomerBankReceipt } from '../../services/tawridaApi';
import { compressImageToUploadDataUrl } from '../../utils/imageUploader';
import {
  buildTawridaWhatsAppMessage,
  createWhatsAppConfirmUrl,
  formatTime12h,
  resolvePublicBaseUrl,
} from '../../utils/tawridaLogic';
import {
  formatSpokenOrderSuccess,
  isSpeechSynthesisSupported,
  speakText,
} from '../../utils/voiceAssist';
import {
  formatShopperPrice,
  getShopperCopy,
  type ShopperLang,
} from '../../utils/shopperI18n';

interface OrderConfirmationModalProps {
  order: B2BOrder | null;
  config: StoreConfig;
  lang: Lang;
  shopperLang?: ShopperLang;
  onClose: () => void;
  onOpenInvoice: (order: B2BOrder) => void;
  onOrderUpdated?: (order: B2BOrder) => void;
}

export const OrderConfirmationModal: React.FC<OrderConfirmationModalProps> = ({
  order,
  config,
  lang,
  shopperLang,
  onClose,
  onOpenInvoice,
  onOrderUpdated,
}) => {
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [receiptError, setReceiptError] = useState('');
  const [previewReceiptUrl, setPreviewReceiptUrl] = useState<string | null>(null);

  const activeLang: ShopperLang = shopperLang || lang;
  const copy = getShopperCopy(activeLang);
  const usesArabicScript = activeLang === 'ar' || activeLang === 'ur';

  if (!order) return null;

  const handleReceiptSelected = async (file?: File | null) => {
    if (!file) return;
    setReceiptError('');
    setUploadingReceipt(true);
    try {
      const dataUrl = await compressImageToUploadDataUrl(file, {
        maxWidth: 960,
        maxHeight: 960,
        quality: 0.78,
      });
      const res = await uploadCustomerBankReceipt({
        orderNumber: order.orderNumber,
        contactPhone: order.contactPhone,
        imageDataUrl: dataUrl,
      });
      onOrderUpdated?.(res.order);
    } catch (err) {
      setReceiptError(
        err instanceof Error ? err.message : copy.receiptUploadFailed
      );
    } finally {
      setUploadingReceipt(false);
    }
  };

  const invoiceUrl = `${resolvePublicBaseUrl(config)}/?invoice=${encodeURIComponent(order.orderNumber)}`;
  const waMessage = buildTawridaWhatsAppMessage(order, config, invoiceUrl, lang);
  const waUrl = createWhatsAppConfirmUrl(config.whatsappNumber, waMessage);
  const deliveryTime = formatTime12h(config.deliveryTime);
  const canSpeak = isSpeechSynthesisSupported();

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
            <div className="w-13 h-13 rounded-2xl bg-[#059669] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-8 h-8 text-white" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold leading-tight">{copy.orderConfirmed}</h2>
              <p className="text-xs sm:text-sm text-[#34D399] font-extrabold font-latin tabular-nums mt-0.5">
                #{order.orderNumber}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {canSpeak && (
              <button
                type="button"
                onClick={() =>
                  speakText(
                    formatSpokenOrderSuccess(order.orderNumber, order.grandTotal, activeLang),
                    activeLang
                  )
                }
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                aria-label={copy.hearItem}
                data-testid="confirmation-speak-btn"
              >
                <Volume2 className="w-5 h-5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-white/75 hover:text-white hover:bg-white/10 cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-2.5 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600 font-semibold">{copy.restaurantLabel}</span>
              <span className="font-extrabold text-[#0F172A] truncate">{order.restaurantName}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600 font-semibold">{copy.totalLabel}</span>
              <span className="text-xl font-extrabold text-[#0F2942] tabular-nums">
                {formatShopperPrice(order.grandTotal, activeLang)}
              </span>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-emerald-200/80 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#0F2942] font-bold">
                <Truck className="w-4 h-4 text-[#059669]" />
                {copy.morningDelivery}
              </span>
              <span className="font-extrabold text-[#0F2942] tabular-nums">
                {order.cutoffBatchDate} · {usesArabicScript ? deliveryTime.ar : deliveryTime.en}
              </span>
            </div>
          </div>

          {order.paymentMethod === 'bank_transfer' && (
            <div
              className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 space-y-2.5"
              data-testid="confirmation-receipt-card"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-extrabold text-[#0F2942] flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-[#059669] shrink-0" />
                  <span>{copy.receiptOptionalTitle}</span>
                </p>
                {order.bankReceiptUrl && (
                  <span className="px-2 py-0.5 rounded bg-emerald-100 text-[#047857] text-[10px] font-extrabold">
                    {copy.uploadedBadge}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3">
                {order.bankReceiptUrl && (
                  <button
                    type="button"
                    onClick={() => setPreviewReceiptUrl(order.bankReceiptUrl || null)}
                    className="w-12 h-12 rounded-lg overflow-hidden border border-sky-300 shrink-0 cursor-pointer"
                  >
                    <img
                      src={order.bankReceiptUrl}
                      alt={copy.bankReceiptTitle}
                      className="w-full h-full object-cover"
                    />
                  </button>
                )}
                <label className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white hover:bg-sky-100 border border-sky-300 text-[#0F2942] text-xs font-extrabold cursor-pointer min-h-[42px]">
                  {uploadingReceipt ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#059669]" />
                  ) : (
                    <Camera className="w-4 h-4 text-[#059669]" />
                  )}
                  <span>
                    {order.bankReceiptUrl ? copy.replaceReceiptPhoto : copy.uploadReceiptPhoto}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    disabled={uploadingReceipt}
                    data-testid="confirmation-receipt-input"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      void handleReceiptSelected(file);
                    }}
                  />
                </label>
              </div>

              {receiptError && (
                <p className="text-[11px] font-bold text-rose-700">{receiptError}</p>
              )}
            </div>
          )}

          <div className="space-y-2.5">
            {/* One-Tap WhatsApp Confirmation */}
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-4 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-extrabold text-base flex items-center justify-center gap-2.5 transition-colors min-h-[56px]"
              data-testid="whatsapp-confirm-link"
            >
              <MessageCircle className="w-5 h-5 shrink-0" />
              <span>{copy.confirmWhatsapp}</span>
            </a>

            {/* View & Print ZATCA Invoice */}
            <button
              type="button"
              onClick={() => onOpenInvoice(order)}
              className="w-full py-3.5 px-4 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer min-h-[50px]"
              data-testid="open-invoice-btn"
            >
              <FileText className="w-5 h-5 shrink-0" />
              <span>{copy.viewInvoice}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-full py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F172A] text-sm font-bold cursor-pointer min-h-[46px]"
            >
              {copy.backCatalog}
            </button>
          </div>
        </div>
      </div>

      {previewReceiptUrl && (
        <div
          className="fixed inset-0 z-[60] bg-black/80 p-4 flex items-center justify-center"
          onClick={(e) => {
            e.stopPropagation();
            setPreviewReceiptUrl(null);
          }}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPreviewReceiptUrl(null);
            }}
            className="absolute top-4 end-4 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewReceiptUrl}
            alt={copy.bankReceiptTitle}
            className="max-w-full max-h-[85vh] rounded-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
