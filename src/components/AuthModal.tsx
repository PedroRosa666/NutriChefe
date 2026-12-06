import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Leaf, Eye, EyeOff } from 'lucide-react';
import { isEmailNotConfirmedError, useAuthStore } from '../store/auth';
import { ResendConfirmation } from './auth/ResendConfirmation';
import { cn } from '../lib/utils';
import { MIN_PASSWORD_LENGTH } from '../lib/password';
import type { UserType } from '../types/user';
import { useTranslation } from '../hooks/useTranslation';
import { useDialog } from '../hooks/useDialog';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: 'signin' | 'signup';
}

const AUTH_MODE_KEY = 'authMode@NutriChefe';

export function AuthModal({ isOpen, onClose, initialMode = 'signin' }: AuthModalProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [userType, setUserType] = useState<UserType>('Client');
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const t = useTranslation();
  const navigate = useNavigate();

  const { signIn, signUp } = useAuthStore();

  useEffect(() => {
    if (!isOpen) return;

    let nextMode: 'signin' | 'signup' = initialMode;

    try {
      const persisted = localStorage.getItem(AUTH_MODE_KEY) as 'signin' | 'signup' | null;
      if (!initialMode && persisted) nextMode = persisted;
    } catch {
      /* ignore */
    }

    setMode(nextMode);
  }, [isOpen, initialMode]);

  useEffect(() => {
    try {
      localStorage.setItem(AUTH_MODE_KEY, mode);
    } catch {
      /* ignore */
    }
  }, [mode]);

  const isSignup = mode === 'signup';
  const dialogRef = useRef<HTMLDivElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  useDialog(dialogRef, { onClose, active: isOpen, initialFocus: emailRef });

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      // Fecha só quando deu certo; em caso de erro o usuário corrige e tenta de novo.
      if (mode === 'signin') {
        if (await signIn(email, password)) onClose();
        else if (isEmailNotConfirmedError(useAuthStore.getState().error)) setNeedsConfirmation(true);
      } else {
        if (!acceptedPrivacy) return;
        const result = await signUp(email, password, name, userType);
        if (result === 'signed_in') onClose();
        else if (result === 'confirm_email') {
          setMode('signin');
          setNeedsConfirmation(true);
        }
      }
    } catch (error) {
      console.error('Auth error:', error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-dialog-title"
          className="dialog-in relative w-full max-w-md rounded-2xl bg-white/95 shadow-2xl dark:bg-slate-900/95 border border-slate-100/70 dark:border-slate-800">
          {/* Botão fechar */}
          <button
            type="button"
            onClick={onClose}
            className="absolute right-3 top-3 inline-flex h-10 w-10 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
            <span className="sr-only">{t.common.close}</span>
          </button>

          {/* Header um pouco mais compacto */}
          <div className="flex items-center gap-3 px-6 pt-6 pb-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300">
              <Leaf className="h-5 w-5" />
            </div>

            <div className="flex flex-col">
              <span className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-600 dark:text-emerald-300">
                NutriChef
              </span>
              <h2 id="auth-dialog-title" className="text-lg font-semibold text-slate-900 dark:text-slate-50">
                {isSignup ? t.common.createaccount : t.common.signIn}
              </h2>
            </div>
          </div>

          {/* Abas levemente maiores (fonte maior) */}
          <div className="px-6 pb-3">
            <div className="flex rounded-full bg-slate-100 p-1.5 text-sm dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setMode('signin')}
                aria-pressed={mode === 'signin'}
                className={cn(
                  'flex-1 rounded-full px-3 py-1.5 font-medium transition',
                  mode === 'signin'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-50'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
                )}
              >
                {t.common.signIn}
              </button>
              <button
                type="button"
                onClick={() => setMode('signup')}
                aria-pressed={mode === 'signup'}
                className={cn(
                  'flex-1 rounded-full px-3 py-1.5 font-medium transition',
                  mode === 'signup'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-50'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
                )}
              >
                {t.common.signUp}
              </button>
            </div>
          </div>

          {/* Formulário */}
          <form
            onSubmit={handleSubmit}
            className="space-y-3 border-t border-slate-100 px-6 pb-5 pt-4 dark:border-slate-800 text-sm"
          >
            {isSignup && (
              <>
                {/* Nome */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="name"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-100"
                  >
                    {t.profile.name}
                  </label>
                  <input
                    type="text"
                    id="name"
                    name="name"
                    value={name}
                    autoComplete="name"
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-base text-slate-900 shadow-sm outline-none ring-0 transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50 dark:focus:border-emerald-500 dark:focus:ring-emerald-900/40"
                    required
                  />
                </div>

                {/* Tipo de usuário - layout igual Entrar/Cadastrar */}
                <div className="space-y-1.5">
                  <p id="auth-account-type" className="block text-sm font-medium text-slate-700 dark:text-slate-100">
                    {t.profile.accountType}
                  </p>

                  <div role="radiogroup" aria-labelledby="auth-account-type" className="flex rounded-full bg-slate-100 p-1.5 text-sm dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setUserType('Client')}
                      role="radio"
                      aria-checked={userType === 'Client'}
                      className={cn(
                        'flex-1 rounded-full px-3 py-1.5 font-medium transition',
                        userType === 'Client'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-50'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
                      )}
                    >
                      {t.profile.client}
                    </button>

                    <button
                      type="button"
                      onClick={() => setUserType('Nutritionist')}
                      role="radio"
                      aria-checked={userType === 'Nutritionist'}
                      className={cn(
                        'flex-1 rounded-full px-3 py-1.5 font-medium transition',
                        userType === 'Nutritionist'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-50'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
                      )}
                    >
                      {t.profile.nutricionist}
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* Email */}
            <div className="space-y-1.5">
              <label
                htmlFor="email"
                className="block text-sm font-medium text-slate-700 dark:text-slate-100"
              >
                {t.profile.email}
              </label>
              <input
                ref={emailRef}
                type="email"
                id="email"
                name="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-base text-slate-900 shadow-sm outline-none ring-0 transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50 dark:focus:border-emerald-500 dark:focus:ring-emerald-900/40"
                required
              />
            </div>

            {/* Senha */}
            <div className="space-y-1.5">
              <label
                htmlFor="password"
                className="block text-sm font-medium text-slate-700 dark:text-slate-100"
              >
                {t.profile.password}
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  id="password"
                  name="password"
                  autoComplete={isSignup ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={isSignup ? MIN_PASSWORD_LENGTH : undefined}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 pr-10 text-base text-slate-900 shadow-sm outline-none ring-0 transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50 dark:focus:border-emerald-500 dark:focus:ring-emerald-900/40"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? t.common.hidePassword : t.common.showPassword}
                  aria-pressed={showPassword}
                  className="absolute right-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition-colors hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {mode === 'signin' && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate('/forgot-password', { state: { email: email.trim() } });
                  }}
                  className="text-sm font-medium text-emerald-600 hover:text-emerald-700 dark:text-emerald-400 dark:hover:text-emerald-300"
                >
                  {t.common.forgotPassword}
                </button>
              </div>
            )}

            {mode === 'signin' && needsConfirmation && <ResendConfirmation initialEmail={email} />}

            {mode === 'signup' && (
              <label className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={acceptedPrivacy}
                  onChange={(e) => setAcceptedPrivacy(e.target.checked)}
                  required
                  className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>
                  {t.privacy.signupConsent}{' '}
                  <a href="/privacidade" target="_blank" rel="noopener noreferrer" className="font-semibold text-emerald-700 underline dark:text-emerald-400">
                    {t.privacy.policyLink}
                  </a>
                </span>
              </label>
            )}

            {/* Botão de ação */}
            <button
              type="submit"
              disabled={loading || (mode === 'signup' && !acceptedPrivacy)}
              className={cn(
                'mt-2 inline-flex w-full items-center justify-center rounded-xl bg-emerald-600 px-4 py-2.5 text-base font-semibold text-white shadow-sm hover:bg-emerald-700 transition disabled:cursor-not-allowed disabled:bg-emerald-400',
                loading && 'opacity-80'
              )}
            >
              {loading
                ? t.common.loading
                : mode === 'signin'
                ? t.common.signIn
                : t.common.signUp}
            </button>

            {/* Footer de alternância */}
            <p className="mt-3 text-center text-sm text-slate-500 dark:text-slate-400">
              {mode === 'signin'
                ? t.common.dontHaveAccount
                : t.common.alreadyHaveAccount}
              <button
                type="button"
                onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}
                className="ml-1 font-semibold text-emerald-600 hover:text-emerald-700 dark:text-emerald-400 dark:hover:text-emerald-300"
              >
                {mode === 'signin' ? t.common.signUp : t.common.signIn}
              </button>
            </p>

            <a
              href="/demo"
              onClick={(e) => {
                e.preventDefault();
                onClose();
                navigate('/demo');
              }}
              className="mt-2 block text-center text-sm font-medium text-violet-600 hover:text-violet-700 dark:text-violet-400 dark:hover:text-violet-300"
            >
              {t.demo.authLink}
            </a>
          </form>
        </div>
      </div>

    </>
  );
}
