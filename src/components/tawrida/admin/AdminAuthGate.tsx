import React, { useState } from 'react';
import {
  ShieldCheck,
  ArrowRight,
  ArrowLeft,
  Loader2,
  AlertCircle,
  CloudCheck,
} from 'lucide-react';
import type { Lang } from '../../../types/tawrida';
import {
  loginAdminWithFirebaseToken,
  setAdminSessionToken,
} from '../../../services/tawridaApi';
import { signInAdminWithGoogle } from '../../../services/tawridaFirebase';
import { TawridaLogo } from '../TawridaLogo';

interface AdminAuthGateProps {
  lang: Lang;
  onAuthenticated: () => void;
  onBackToStore: () => void;
}

export const AdminAuthGate: React.FC<AdminAuthGateProps> = ({
  lang,
  onAuthenticated,
  onBackToStore,
}) => {
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setSubmitting(true);
    try {
      const { idToken } = await signInAdminWithGoogle();
      // Best-effort exchange for optional local helper endpoints; never blocks Firestore cloud auth
      loginAdminWithFirebaseToken(idToken)
        .then((res) => {
          if (res?.token) setAdminSessionToken(res.token);
        })
        .catch(() => {});
      onAuthenticated();
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      if (/popup-closed-by-user|cancelled-popup-request/i.test(raw)) {
        setErrorMsg(
          lang === 'ar'
            ? 'تم إغلاق نافذة تسجيل الدخول قبل إكمال المصادقة. حاول مرة أخرى.'
            : 'Sign-in window was closed before completing authentication. Please try again.'
        );
      } else {
        setErrorMsg(
          raw ||
            (lang === 'ar'
              ? 'تعذر تسجيل الدخول بحساب Google المعتمد للمالك.'
              : 'Google owner sign-in failed.')
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="bg-[#0F2942] px-6 py-5 text-white flex items-center justify-between">
          <TawridaLogo variant="horizontal" theme="dark" size="sm" />
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#F59E0B]">
            <ShieldCheck className="w-4 h-4" />
            <span>{lang === 'ar' ? 'لوحة المالك' : 'Owner Admin'}</span>
          </span>
        </div>

        <div className="p-6 space-y-5">
          <div className="space-y-1.5">
            <h1 className="text-lg font-extrabold text-[#0F2942]">
              {lang === 'ar' ? 'تسجيل دخول مالك توريدة' : 'Tawrida Owner Sign-In'}
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              {lang === 'ar'
                ? 'سجّل الدخول بحساب Google المعتمد للمالك لإدارة إعدادات المتجر، الكتالوج، الطلبات، ودفتر الآجل مع حفظ سحابي دائم ومباشر.'
                : 'Sign in with the authorized owner Google account to manage store settings, catalog, orders, and credit accounts with permanent cloud persistence.'}
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-xs text-emerald-950">
            <CloudCheck className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
            <p className="leading-relaxed font-semibold">
              {lang === 'ar'
                ? 'تُحفظ جميع تعديلاتك مباشرة في قاعدة بيانات Cloud Firestore وتبقى ثابتة عند تحديث المتصفح أو فتح المتجر من أي جهاز.'
                : 'All changes save directly to Cloud Firestore and stay intact across browser refreshes and devices.'}
            </p>
          </div>

          {errorMsg && (
            <div
              className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-start gap-2"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={submitting}
            className="w-full py-3.5 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer min-h-[48px] transition-colors"
            data-testid="admin-google-signin-btn"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{lang === 'ar' ? 'جاري تسجيل الدخول...' : 'Signing in...'}</span>
              </>
            ) : (
              <span>
                {lang === 'ar'
                  ? 'الدخول بحساب Google المعتمد للمالك'
                  : 'Sign In with Authorized Owner Google Account'}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onBackToStore}
            className="w-full py-2 text-xs font-bold text-slate-500 hover:text-[#0F2942] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <BackIcon className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'العودة لمتجر المطاعم' : 'Back to Restaurant Storefront'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
