import React from 'react';
import {
  CheckCircle2,
  Circle,
  PackagePlus,
  Upload,
  Settings,
  QrCode,
  Building2,
  Rocket,
} from 'lucide-react';
import type { Lang, StoreConfig, WholesaleProduct } from '../../../types/tawrida';

interface QuickStartOnboardingCardProps {
  config: StoreConfig;
  products: WholesaleProduct[];
  lang: Lang;
  onAddFirstProduct: () => void;
  onImportCsv: () => void;
  onOpenSettings: () => void;
  onOpenQrPoster: () => void;
}

export const QuickStartOnboardingCard: React.FC<QuickStartOnboardingCardProps> = ({
  config,
  products,
  lang,
  onAddFirstProduct,
  onImportCsv,
  onOpenSettings,
  onOpenQrPoster,
}) => {
  const storeDetailsDone =
    Boolean(config.whatsappNumber && config.whatsappNumber.replace(/\D/g, '') !== '966500000000') &&
    Boolean(config.storeNameAr?.trim());
  const catalogDone = products.length > 0;
  const billingDone = Boolean(
    config.bankIban?.trim() || config.vatNumber?.trim() || config.zatcaComplianceType === 'phase_1'
  );

  const steps = [
    {
      id: 'store',
      done: storeDetailsDone,
      titleAr: 'ضبط بيانات المتجر وموعد الإغلاق والواتساب',
      titleEn: 'Set store details, cutoff time & WhatsApp',
      descAr: 'حدّد رقم واتساب استقبال الطلبات ووقت التوصيل الصباحي للمطاعم.',
      descEn: 'Configure your order WhatsApp number and morning delivery schedule.',
      actionLabelAr: 'فتح الإعدادات',
      actionLabelEn: 'Open Settings',
      icon: <Settings className="w-4 h-4" />,
      onClick: onOpenSettings,
    },
    {
      id: 'catalog',
      done: catalogDone,
      titleAr: 'إضافة أول صنف جملة أو استيراد ملف CSV',
      titleEn: 'Add your first product or import CSV',
      descAr: 'ابدأ بإضافة الأصناف مع سعر البيع وسعر التكلفة لحساب هامش الربح تلقائياً.',
      descEn: 'Include selling price and wholesale cost so profit margins calculate live.',
      actionLabelAr: 'إضافة أول صنف',
      actionLabelEn: 'Add First Item',
      icon: <PackagePlus className="w-4 h-4" />,
      onClick: onAddFirstProduct,
      secondaryAction: {
        labelAr: 'استيراد CSV',
        labelEn: 'Import CSV',
        onClick: onImportCsv,
      },
    },
    {
      id: 'billing',
      done: billingDone,
      titleAr: 'إعداد التحويل البنكي وفوترة ZATCA (اختياري)',
      titleEn: 'Configure bank IBAN & ZATCA tax invoice',
      descAr: 'أضف الآيبان والرقم الضريبي لتظهر تلقائياً في الفواتير وصفحة الدفع.',
      descEn: 'Add IBAN and VAT number so they print automatically on customer invoices.',
      actionLabelAr: 'إعداد الفوترة',
      actionLabelEn: 'Billing Setup',
      icon: <Building2 className="w-4 h-4" />,
      onClick: onOpenSettings,
    },
    {
      id: 'qr',
      done: false,
      titleAr: 'مشاركة أو طباعة ملصق QR للمطاعم',
      titleEn: 'Share or print your store QR ordering poster',
      descAr: 'ضع باركود الطلب السريع في مطابخ العملاء ليطلبوا مباشرة كل ليلة.',
      descEn: 'Place your quick-order QR poster in client kitchens for nightly reorders.',
      actionLabelAr: 'عرض ملصق QR',
      actionLabelEn: 'Open QR Poster',
      icon: <QrCode className="w-4 h-4" />,
      onClick: onOpenQrPoster,
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const progressPct = Math.round((completedCount / steps.length) * 100);

  return (
    <div
      className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
      data-testid="admin-catalog-empty"
    >
      {/* Header Banner */}
      <div className="bg-[#0F2942] text-white p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#059669]/25 text-[#34D399] flex items-center justify-center shrink-0">
            <Rocket className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-extrabold">
              {lang === 'ar'
                ? 'دليل التجهيز السريع لمتجر توريدة'
                : 'Quick-Start Setup Guide for Tawrida'}
            </h3>
            <p className="text-xs sm:text-sm text-white/80 max-w-xl">
              {lang === 'ar'
                ? 'الكتالوج يبدأ فارغاً بالكامل (بدون منتجات وهمية). أكمل هذه الخطوات السريعة لتجهيز المتجر لاستقبال طلبات المطاعم.'
                : 'Your catalog starts completely empty (zero fake products). Complete these steps to get ready for restaurant orders.'}
            </p>
          </div>
        </div>
        <div className="text-end shrink-0">
          <span className="text-xs font-extrabold text-[#34D399] tabular-nums">
            {completedCount} / {steps.length} {lang === 'ar' ? 'مكتمل' : 'done'}
          </span>
          <div className="w-28 h-2 rounded-full bg-white/15 overflow-hidden mt-1.5">
            <div
              className="h-full bg-[#34D399] rounded-full transition-all"
              style={{ width: `${Math.max(8, progressPct)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Checklist Steps */}
      <div className="divide-y divide-slate-100">
        {steps.map((step) => (
          <div
            key={step.id}
            className={`p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 transition-colors ${
              step.done ? 'bg-emerald-50/30' : 'hover:bg-slate-50/60'
            }`}
          >
            <div className="flex items-start gap-3 min-w-0 flex-1">
              {step.done ? (
                <CheckCircle2 className="w-5 h-5 text-[#059669] shrink-0 mt-0.5" />
              ) : (
                <Circle className="w-5 h-5 text-slate-300 shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5 min-w-0">
                <p
                  className={`text-sm font-extrabold ${
                    step.done ? 'text-[#059669]' : 'text-[#0F2942]'
                  }`}
                >
                  {lang === 'ar' ? step.titleAr : step.titleEn}
                </p>
                <p className="text-xs text-slate-500">
                  {lang === 'ar' ? step.descAr : step.descEn}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {step.secondaryAction && (
                <button
                  type="button"
                  onClick={step.secondaryAction.onClick}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-[#0F2942] text-xs font-bold cursor-pointer min-h-[40px]"
                >
                  <Upload className="w-3.5 h-3.5 text-[#059669]" />
                  <span>{lang === 'ar' ? step.secondaryAction.labelAr : step.secondaryAction.labelEn}</span>
                </button>
              )}
              <button
                type="button"
                onClick={step.onClick}
                className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer min-h-[40px] transition-colors ${
                  step.id === 'catalog'
                    ? 'bg-[#059669] hover:bg-[#047857] text-white'
                    : 'bg-[#0F2942]/8 hover:bg-[#0F2942]/15 text-[#0F2942]'
                }`}
              >
                {step.icon}
                <span>{lang === 'ar' ? step.actionLabelAr : step.actionLabelEn}</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
