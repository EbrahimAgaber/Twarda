import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import type { Lang } from '../../types/tawrida';

interface PWAInstallButtonProps {
  lang: Lang;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ lang }) => {
  const { canInstall, promptInstall } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (!canInstall) return null;

  const handleClick = async () => {
    const result = await promptInstall();
    if (result === 'ios') {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-2 rounded-lg border border-white/20 text-white/95 hover:bg-white/10 text-xs font-semibold transition-colors cursor-pointer min-h-[38px] shrink-0"
        aria-label={lang === 'ar' ? 'تثبيت تطبيق توريدة' : 'Install Tawrida App'}
      >
        <Download className="w-3.5 h-3.5 text-[#34D399]" />
        <span className="hidden sm:inline">{lang === 'ar' ? 'تثبيت' : 'Install'}</span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-xl border border-slate-200 text-[#0F172A] space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-[#0F2942]">
                {lang === 'ar' ? 'تثبيت توريدة على الشاشة الرئيسية' : 'Install Tawrida on Home Screen'}
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              {lang === 'ar'
                ? 'اضغط على أيقونة المشاركة في أسفل المتصفح ثم اختر "إضافة إلى الشاشة الرئيسية" للطلب اليومي السريع.'
                : 'Tap the Share icon in your browser toolbar, then select "Add to Home Screen" for instant daily ordering.'}
            </p>
            <div className="flex items-center gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-[#0F2942]">
              <Share className="w-4 h-4 text-[#059669] shrink-0" />
              <span>
                {lang === 'ar' ? 'مشاركة ← إضافة إلى الشاشة الرئيسية' : 'Share → Add to Home Screen'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2.5 rounded-xl bg-[#0F2942] text-white text-sm font-bold cursor-pointer"
            >
              {lang === 'ar' ? 'حسناً' : 'Got it'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
