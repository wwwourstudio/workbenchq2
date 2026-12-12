import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Lock, Mail, User as UserIcon, X } from 'lucide-react';
import { WorkBenchWordmark } from './WorkBenchLogo';

interface AuthModalProps {
  open: boolean;
  mode: 'signin' | 'signup';
  onClose: () => void;
  onGoogleAuth: () => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailSignUp: (name: string, email: string, password: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  reasonText?: string | null;
}

function formatAuthError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password')) {
    return 'Incorrect email or password. Please verify your credentials or reset your password.';
  }
  if (raw.includes('auth/user-not-found')) {
    return 'No account found with this email address. Switch to Sign up to create one.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'An account already exists with this email. Sign in or reset your password.';
  }
  if (raw.includes('auth/weak-password')) {
    return 'Password must be at least 6 characters long.';
  }
  if (raw.includes('auth/invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (raw.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is not yet enabled on the Firebase project. Use Continue with Google below or enable Email/Password under Firebase Console > Authentication > Sign-in method.';
  }
  if (raw.includes('auth/unauthorized-domain')) {
    return `This app origin (${window.location.hostname}) is not yet in Firebase Auth's Authorized Domains list. Provision Firebase for this app or add the domain under Firebase Console > Authentication > Settings > Authorized domains.`;
  }
  if (raw.includes('auth/popup-blocked')) {
    return 'Your browser blocked the Google sign-in popup. Allow popups for this site and try again.';
  }
  if (raw.includes('auth/cancelled-popup-request')) {
    return 'A previous sign-in window is already open. Close it and try again.';
  }
  if (raw.includes('auth/account-exists-with-different-credential')) {
    return 'An account already exists with this email using a different sign-in method. Sign in with your email and password instead.';
  }
  if (raw.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in popup was closed before finishing.';
  }
  if (raw.includes('auth/too-many-requests')) {
    return 'Too many attempts. Wait a moment before trying again.';
  }
  return error instanceof Error ? error.message : 'Unable to complete authentication.';
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  mode,
  onClose,
  onGoogleAuth,
  onEmailSignIn,
  onEmailSignUp,
  onResetPassword,
  reasonText,
}) => {
  const [activeTab, setActiveTab] = useState<'signin' | 'signup'>(mode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [resetSent, setResetSent] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    setActiveTab(mode);
    setErr(null);
    setResetSent(null);
  }, [open, mode]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  const busy = loading || googleLoading;

  const handleGoogle = async () => {
    setGoogleLoading(true);
    setErr(null);
    setResetSent(null);
    try {
      await onGoogleAuth();
      onClose();
    } catch (error) {
      setErr(formatAuthError(error));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setResetSent(null);

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErr('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setErr('Password must be at least 6 characters.');
      return;
    }

    if (activeTab === 'signup') {
      if (!name.trim()) {
        setErr('Please enter your name.');
        return;
      }
      if (password !== confirmPassword) {
        setErr('Passwords do not match.');
        return;
      }
    }

    setLoading(true);
    try {
      if (activeTab === 'signup') {
        await onEmailSignUp(name.trim(), cleanEmail, password);
      } else {
        await onEmailSignIn(cleanEmail, password);
      }
      onClose();
    } catch (error) {
      setErr(formatAuthError(error));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setErr(null);
    setResetSent(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErr('Enter your email address above first to receive a password reset link.');
      return;
    }
    setLoading(true);
    try {
      await onResetPassword(cleanEmail);
      setResetSent(`Password reset link sent to ${cleanEmail}. Check your inbox.`);
    } catch (error) {
      setErr(formatAuthError(error));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-white/[0.12] bg-[#09090C] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={activeTab === 'signup' ? 'Create your WorkBenchQ account' : 'Sign in to WorkBenchQ'}
      >
        <div className="flex items-center justify-between">
          <WorkBenchWordmark size={24} textSizeClass="text-[17px]" />
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 sm:h-8 sm:w-8 items-center justify-center rounded-lg text-[#8E8E98] hover:bg-white/[0.06] hover:text-white"
            aria-label="Close authentication modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sign In / Sign Up Switcher */}
        <div className="mt-4 sm:mt-5 grid grid-cols-2 rounded-lg border border-white/[0.08] bg-[#050507] p-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setActiveTab('signin');
              setErr(null);
              setResetSent(null);
            }}
            className={`min-h-[40px] sm:min-h-0 rounded-md py-1.5 text-xs font-medium transition-colors ${
              activeTab === 'signin'
                ? 'bg-[#17171D] text-white shadow-sm'
                : 'text-[#8E8E98] hover:text-white'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setActiveTab('signup');
              setErr(null);
              setResetSent(null);
            }}
            className={`min-h-[40px] sm:min-h-0 rounded-md py-1.5 text-xs font-medium transition-colors ${
              activeTab === 'signup'
                ? 'bg-[#17171D] text-white shadow-sm'
                : 'text-[#8E8E98] hover:text-white'
            }`}
          >
            Create account
          </button>
        </div>

        <h2 className="mt-5 font-display text-xl font-semibold text-white">
          {activeTab === 'signup' ? 'Create account' : 'Sign in'}
        </h2>
        {reasonText && (
          <p className="mt-1 text-xs leading-relaxed text-[#8E8E98]">{reasonText}</p>
        )}

        {err && (
          <div className="mt-4 rounded-lg border border-rose-500/40 bg-[#180B0E] px-3.5 py-2.5 text-xs leading-relaxed text-rose-200">
            {err}
          </div>
        )}

        {resetSent && (
          <div className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-3.5 py-2.5 text-xs leading-relaxed text-emerald-200">
            {resetSent}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmitForm(e)} className="mt-4 space-y-3.5">
          {activeTab === 'signup' && (
            <div>
              <label
                htmlFor="wb-auth-name"
                className="block text-[11.5px] font-medium text-[#A1A1AA]"
              >
                Full name
              </label>
              <div className="relative mt-1.5">
                <UserIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6B76]" />
                <input
                  id="wb-auth-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ada Lovelace"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#050507] py-2 pl-9 pr-3 text-sm text-white placeholder-[#52525B] focus:border-[#FF5516] focus:outline-none"
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="wb-auth-email"
              className="block text-[11.5px] font-medium text-[#A1A1AA]"
            >
              Email address
            </label>
            <div className="relative mt-1.5">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6B76]" />
              <input
                id="wb-auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="w-full rounded-lg border border-white/[0.1] bg-[#050507] py-2 pl-9 pr-3 text-sm text-white placeholder-[#52525B] focus:border-[#FF5516] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label
                htmlFor="wb-auth-password"
                className="block text-[11.5px] font-medium text-[#A1A1AA]"
              >
                Password
              </label>
              {activeTab === 'signin' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleForgotPassword()}
                  className="text-[11px] font-medium text-[#FF8C5A] hover:text-white disabled:opacity-50"
                >
                  Forgot password?
                </button>
              )}
            </div>
            <div className="relative mt-1.5">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6B76]" />
              <input
                id="wb-auth-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={activeTab === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={activeTab === 'signup' ? 'At least 6 characters' : 'Enter password'}
                className="w-full rounded-lg border border-white/[0.1] bg-[#050507] py-2 pl-9 pr-10 text-sm text-white placeholder-[#52525B] focus:border-[#FF5516] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#6B6B76] hover:text-white"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {activeTab === 'signup' && (
            <div>
              <label
                htmlFor="wb-auth-confirm"
                className="block text-[11.5px] font-medium text-[#A1A1AA]"
              >
                Confirm password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6B76]" />
                <input
                  id="wb-auth-confirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#050507] py-2 pl-9 pr-3 text-sm text-white placeholder-[#52525B] focus:border-[#FF5516] focus:outline-none"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-[#FF5516] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#FF6A33] disabled:opacity-50"
          >
            {loading
              ? activeTab === 'signup'
                ? 'Creating account...'
                : 'Signing in...'
              : activeTab === 'signup'
              ? 'Create Account'
              : 'Sign In'}
          </button>
        </form>

        <div className="my-4 flex items-center gap-3">
          <div className="h-px flex-1 bg-white/[0.08]" />
          <span className="text-[11px] text-[#6B6B76]">or</span>
          <div className="h-px flex-1 bg-white/[0.08]" />
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => void handleGoogle()}
          className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-white/[0.14] bg-white px-4 py-2.5 text-sm font-semibold text-[#050505] transition-colors hover:bg-[#E4E4EA] disabled:opacity-50"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
          <span>{googleLoading ? 'Connecting...' : 'Continue with Google'}</span>
        </button>
      </div>
    </div>
  );
};
