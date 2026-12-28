import React, { useEffect, useState } from 'react';
import { Clock, Truck, AlertCircle } from 'lucide-react';
import type { Lang, StoreConfig } from '../../types/tawrida';
import { evaluateCutoffStatus } from '../../utils/tawridaLogic';

interface CutoffBannerProps {
  config: StoreConfig;
  lang: Lang;
}

export const CutoffBanner: React.FC<CutoffBannerProps> = ({ config, lang }) => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const status = evaluateCutoffStatus(config, now);

  if (!config.isAcceptingOrders) {
    return (
      <div className="bg-amber-500 text-[#0F2942] px-4 py-2 text-xs sm:text-sm font-bold no-print">
        <div className="max-w-7xl mx-auto flex items-center justify-center gap-2 text-center">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>
            {lang === 'ar'
              ? config.closedMessageAr || 'المتجر مغلق مؤقتاً لاستقبال الطلبات'
              : config.closedMessageEn || 'Store is temporarily paused for new orders'}
          </span>
        </div>
      </div>
    );
  }

  const noticeText = lang === 'ar' ? config.bannerNoticeAr : config.bannerNoticeEn;
  const hrs = Math.floor(status.minutesUntilCutoff / 60);
  const mins = status.minutesUntilCutoff % 60;

  const remainingLabel = status.isBeforeCutoff
    ? lang === 'ar'
      ? `متبقي ${hrs} س ${mins} د — توصيل غداً ${status.deliveryTimeFormattedAr}`
      : `${hrs}h ${mins}m left — Tomorrow ${status.deliveryTimeFormattedEn}`
    : lang === 'ar'
      ? `انتهى موعد اليوم — التوصيل ${status.targetDeliveryDate} الساعة ${status.deliveryTimeFormattedAr}`
      : `Cutoff passed — Next run ${status.targetDeliveryDate} at ${status.deliveryTimeFormattedEn}`;

  return (
    <div
      className={`${
        status.isBeforeCutoff
          ? 'bg-[#FEF3C7] text-[#0F2942] border-b border-[#F59E0B]/40'
          : 'bg-[#FFFBEB] text-[#92400E] border-b border-[#F59E0B]/40'
      } px-3 sm:px-4 py-2 no-print`}
      data-testid="cutoff-banner"
    >
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs sm:text-[13px]">
        <div className="flex items-center gap-2 font-bold">
          <Truck className="w-4 h-4 text-[#D97706] shrink-0" />
          <span>{noticeText}</span>
        </div>
        <div className="flex items-center gap-1.5 font-semibold tabular-nums text-[#0F2942]/80">
          <Clock className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
          <span>{remainingLabel}</span>
        </div>
      </div>
    </div>
  );
};
