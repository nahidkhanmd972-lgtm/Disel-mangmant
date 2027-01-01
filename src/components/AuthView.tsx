import { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ArrowLeft, Cloud, Fuel, Loader2, ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';

interface AuthViewProps {
  onContinueOffline: () => void;
  onGoogleSuccess?: () => void;
}

export function AuthView({ onContinueOffline, onGoogleSuccess }: AuthViewProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleGoogleSignIn = async () => {
    setError('');
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      onGoogleSuccess?.();
    } catch (err: unknown) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('Sign-in was cancelled. Tap the button again to continue.');
      } else if (code === 'auth/popup-blocked') {
        setError('Pop-up was blocked by the browser. Allow pop-ups and try again.');
      } else if (code === 'auth/unauthorized-domain') {
        setError('This domain is not authorized yet in Firebase Console Authentication settings.');
      } else if (code === 'auth/network-request-failed') {
        setError('No internet connection. You can continue offline on this device.');
      } else {
        setError('Could not sign in with Google right now. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-[#040B1B] via-[#071530] to-[#040A16] p-4 text-slate-100">
      <div className="w-full max-w-md space-y-6 rounded-3xl border border-blue-400/35 bg-[#081938]/95 p-7 shadow-2xl">
        <div className="space-y-2 text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-lg">
            <Fuel className="h-8 w-8" aria-hidden="true" />
          </span>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-white">
            Nahid <span className="text-[#98FF3B]">AI</span> Fuel Manager
          </h1>
          <p className="text-xs leading-relaxed text-blue-100/80">
            Sign in or register with your Google account to keep your own private fuel records backed up securely in the cloud.
          </p>
        </div>

        <div className="space-y-3">
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGoogleSignIn()}
            className="flex min-h-[50px] w-full items-center justify-center gap-3 rounded-2xl bg-white px-5 py-3 text-sm font-extrabold text-slate-900 shadow-lg transition-colors hover:bg-blue-50 disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="h-5 w-5 animate-spin text-blue-600" aria-hidden="true" />
            ) : (
              <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
            )}
            <span>{loading ? 'Connecting to Google…' : 'Continue with Google'}</span>
          </button>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-400/45 bg-rose-500/15 px-3.5 py-2.5 text-xs font-medium text-rose-100"
            >
              {error}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 rounded-2xl border border-blue-400/20 bg-[#051228]/80 p-3.5 text-[11px] text-blue-100/85">
          <div className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            <span>Separate private data for every Google user</span>
          </div>
          <div className="flex items-start gap-2">
            <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
            <span>Safe cloud backup across phones</span>
          </div>
        </div>

        <div className="border-t border-blue-400/20 pt-4 text-center">
          <button
            type="button"
            onClick={onContinueOffline}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-200/80 transition-colors hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Continue offline on this device
          </button>
        </div>
      </div>
    </div>
  );
}
