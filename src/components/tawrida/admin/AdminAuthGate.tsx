import React, { useEffect, useState } from 'react';
import { ShieldCheck, KeyRound, ArrowRight, ArrowLeft, Loader2, AlertCircle } from 'lucide-react';
import type { Lang } from '../../../types/tawrida';
import {
  claimOwnerPasscode,
  fetchAdminAuthStatus,
  loginAdminWithFirebaseToken,
  loginAdminWithPasscode,
  setAdminSessionToken,
  type AdminAuthStatus,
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
  const [status, setStatus] = useState<AdminAuthStatus | null>(null);
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let active = true;
    fetchAdminAuthStatus()
      .then((res) => {
        if (active) setStatus(res);
      })
      .catch(() => {
        if (active) setErrorMsg(lang === 'ar' ? 'تعذر الاتصال بالخادم.' : 'Server unavailable.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [lang]);

  const needsInitialClaim = Boolean(status && !status.hasEnvPasscode && !status.hasClaimedPasscode);

  const handlePasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (passcode.trim().length < 6) {
      setErrorMsg(
        lang === 'ar'
          ? 'يجب أن يتكون رمز المالك من 6 أحرف أو أرقام على الأقل.'
          : 'Owner passcode must be at least 6 characters.'
      );
      return;
    }

    if (needsInitialClaim && passcode !== confirmPasscode) {
      setErrorMsg(lang === 'ar' ? 'كلمتا المرور غير متطابقتين.' : 'Passcodes do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = needsInitialClaim
        ? await claimOwnerPasscode(passcode.trim())
        : await loginAdminWithPasscode(passcode.trim());
      setAdminSessionToken(res.token);
      onAuthenticated();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'رمز الدخول غير صحيح.'
            : 'Invalid owner passcode.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setSubmitting(true);
    try {
      const { idToken } = await signInAdminWithGoogle();
      const res = await loginAdminWithFirebaseToken(idToken);
      setAdminSessionToken(res.token);
      onAuthenticated();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر تسجيل الدخول بحساب Google المعتمد للمالك.'
            : 'Google owner sign-in failed.'
      );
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
          {loading ? (
            <div className="py-10 flex items-center justify-center text-slate-500 gap-2 text-sm">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{lang === 'ar' ? 'جاري التحقق...' : 'Checking access...'}</span>
            </div>
          ) : (
            <>
              <div className="space-y-1">
                <h1 className="text-lg font-extrabold text-[#0F2942]">
                  {needsInitialClaim
                    ? lang === 'ar'
                      ? 'تعيين رمز دخول المالك لأول مرة'
                      : 'Set Initial Owner Passcode'
                    : lang === 'ar'
                      ? 'تسجيل دخول مدير توريدة'
                      : 'Tawrida Owner Sign-In'}
                </h1>
                <p className="text-xs text-slate-500 leading-relaxed">
                  {needsInitialClaim
                    ? lang === 'ar'
                      ? 'هذه الصفحة محمية لإدارة الطلبات، كشف التجهيز الصباحي، الأسعار، ودفتر الآجل. اختر رمز دخول خاص بك.'
                      : 'Protected area for orders, morning batch sheets, wholesale pricing, and credit ledger. Create your owner passcode.'
                    : lang === 'ar'
                      ? 'سجّل الدخول برمز المالك أو بحساب Google المعتمد للمالك.'
                      : 'Sign in using your owner passcode or the authorized owner Google account.'}
                </p>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <form onSubmit={handlePasscodeSubmit} className="space-y-3.5">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-slate-700">
                    {needsInitialClaim
                      ? lang === 'ar'
                        ? 'رمز المالك الجديد (6 أحرف فأكثر)'
                        : 'New Owner Passcode (6+ chars)'
                      : lang === 'ar'
                        ? 'رمز دخول المالك'
                        : 'Owner Passcode'}
                  </span>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      placeholder="••••••"
                      className="w-full ps-9 pe-3 py-2.5 rounded-xl border border-slate-300 text-sm text-[#0F172A] min-h-[44px]"
                      data-testid="admin-passcode-input"
                    />
                  </div>
                </label>

                {needsInitialClaim && (
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-slate-700">
                      {lang === 'ar' ? 'تأكيد رمز المالك' : 'Confirm Owner Passcode'}
                    </span>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={confirmPasscode}
                      onChange={(e) => setConfirmPasscode(e.target.value)}
                      placeholder="••••••"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-[#0F172A] min-h-[44px]"
                      data-testid="admin-passcode-confirm"
                    />
                  </label>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white font-bold text-sm cursor-pointer min-h-[46px]"
                  data-testid="admin-passcode-submit"
                >
                  {submitting
                    ? lang === 'ar'
                      ? 'جاري التحقق...'
                      : 'Verifying...'
                    : needsInitialClaim
                      ? lang === 'ar'
                        ? 'حفظ رمز المالك والدخول'
                        : 'Save Passcode & Enter'
                      : lang === 'ar'
                        ? 'دخول لوحة الإدارة'
                        : 'Sign In to Admin'}
                </button>
              </form>

              <div className="relative py-1">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white px-2.5 text-slate-400 font-semibold">
                    {lang === 'ar' ? 'أو' : 'OR'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-[#0F2942] font-bold text-sm cursor-pointer min-h-[44px]"
              >
                {lang === 'ar'
                  ? 'الدخول بحساب Google المعتمد للمالك'
                  : 'Sign In with Authorized Owner Google Account'}
              </button>

              <button
                type="button"
                onClick={onBackToStore}
                className="w-full py-2 text-xs font-bold text-slate-500 hover:text-[#0F2942] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <BackIcon className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'العودة لمتجر المطاعم' : 'Back to Restaurant Storefront'}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
