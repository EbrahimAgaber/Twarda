import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import type { Lang } from '../../types/tawrida';

export const OfflineIndicator: React.FC<{ lang: Lang }> = ({ lang }) => {
  const [offline, setOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="status"
      className="bg-amber-50 border-b border-amber-200 text-amber-950 px-4 py-2 text-xs font-semibold flex items-center justify-center gap-2 no-print"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
      <span>
        {lang === 'ar'
          ? 'لا يوجد اتصال بالإنترنت — يمكنك تصفح الكتالوج وتجهيز سلتك حتى عودة الاتصال.'
          : 'You are offline — browse products and build your cart until connection returns.'}
      </span>
    </div>
  );
};
