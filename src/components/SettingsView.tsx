import { useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  Globe,
  Loader2,
  LogOut,
  Mail,
  MessageCircle,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  Upload,
} from 'lucide-react';
import type { AiStatus, DB, FuelUnit, Lang, User } from '../types/fuel';
import { normalizeImportedDB } from '../utils/fuelLogic';

interface SettingsViewProps {
  db: DB;
  user: User;
  lang: Lang;
  dark: boolean;
  today: string;
  aiStatus: AiStatus;
  onChangeLang: (lang: Lang) => void;
  onToggleDark: () => void;
  onUpdateCompany: (company: string) => void;
  onUpdateUnit: (unit: FuelUnit) => void;
  onImportDB: (nextDb: DB) => void;
  onLogout: () => void;
  logoutLabel: string;
  downloadBackupLabel: string;
  importBackupLabel: string;
  isGoogleSignedIn?: boolean;
  cloudStatus?: 'idle' | 'syncing' | 'synced' | 'error';
  cloudError?: string;
  onSyncNow?: () => void;
  onUploadLocalToCloud?: () => void;
  onSignInGoogle?: () => void;
}

export function SettingsView({
  db,
  user,
  lang,
  dark,
  today,
  aiStatus,
  onChangeLang,
  onToggleDark,
  onUpdateCompany,
  onUpdateUnit,
  onImportDB,
  onLogout,
  logoutLabel,
  isGoogleSignedIn = false,
  cloudStatus = 'idle',
  cloudError = '',
  onSyncNow,
  onUploadLocalToCloud,
  onSignInGoogle,
}: SettingsViewProps) {
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const initials = (user.name || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const handleDownloadBackup = () => {
    setError('');
    const blob = new Blob([JSON.stringify(db, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `nahid-fuel-backup-${today}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus('Backup saved to your device.');
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setStatus('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const normalized = normalizeImportedDB(parsed);
      if (!normalized) {
        setError('This backup file is not valid.');
        return;
      }
      onImportDB(normalized);
      setStatus('Your records have been restored.');
    } catch {
      setError('Could not read the selected backup file.');
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div>
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
          Profile &amp; Settings
        </h1>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Simple preferences, account details, backup, and support.
        </p>
      </div>

      {/* 1. Account Card */}
      <section className="panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.name}
                referrerPolicy="no-referrer"
                className="h-12 w-12 shrink-0 rounded-2xl border border-sky-400/40 object-cover shadow-sm"
              />
            ) : (
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 font-display text-base font-extrabold text-white shadow-sm">
                {initials || 'U'}
              </span>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {user.name}
                </h2>
                <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/12 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sky-600 dark:text-sky-300">
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  {isGoogleSignedIn ? 'Google Account' : 'Local Mode'}
                </span>
              </div>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {user.email}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-bold text-rose-600 transition-colors hover:bg-rose-500/20 dark:text-rose-300"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            {isGoogleSignedIn ? 'Sign Out' : logoutLabel}
          </button>
        </div>
      </section>

      {/* 1B. Private Google Cloud Sync Card */}
      <section className="panel space-y-3 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-sm ${
                isGoogleSignedIn
                  ? 'bg-gradient-to-br from-sky-500 to-blue-600'
                  : 'bg-slate-600'
              }`}
            >
              {isGoogleSignedIn ? (
                <Cloud className="h-5 w-5" aria-hidden="true" />
              ) : (
                <CloudOff className="h-5 w-5" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                {isGoogleSignedIn ? 'Private Cloud Backup' : 'Cloud Backup Off'}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isGoogleSignedIn
                  ? 'Your fuel records are private to your Google account.'
                  : 'Sign in with Google to save your data securely online.'}
              </p>
            </div>
          </div>

          {isGoogleSignedIn ? (
            <span
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold ${
                cloudStatus === 'error'
                  ? 'bg-rose-500/12 text-rose-600 dark:text-rose-300'
                  : cloudStatus === 'syncing'
                  ? 'bg-sky-500/12 text-sky-600 dark:text-sky-300'
                  : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {cloudStatus === 'syncing' && (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              )}
              {cloudStatus === 'syncing'
                ? 'Syncing…'
                : cloudStatus === 'error'
                ? 'Sync Error'
                : 'Synced'}
            </span>
          ) : (
            onSignInGoogle && (
              <button
                type="button"
                onClick={onSignInGoogle}
                className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-white px-3.5 py-2 text-xs font-extrabold text-slate-900 shadow-sm ring-1 ring-slate-200 hover:bg-blue-50"
              >
                Sign in with Google
              </button>
            )
          )}
        </div>

        {isGoogleSignedIn && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {onSyncNow && (
              <button
                type="button"
                disabled={cloudStatus === 'syncing'}
                onClick={onSyncNow}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-600 hover:bg-sky-500/20 disabled:opacity-50 dark:text-sky-300"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Refresh from Cloud
              </button>
            )}
            {onUploadLocalToCloud && (
              <button
                type="button"
                disabled={cloudStatus === 'syncing'}
                onClick={onUploadLocalToCloud}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-300"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Upload Device Records
              </button>
            )}
          </div>
        )}

        {cloudError && (
          <p role="alert" className="text-xs font-medium text-rose-500 dark:text-rose-300">
            {cloudError}
          </p>
        )}
      </section>

      {/* 2. Clean Nahid AI Status Card (Zero Technical Clutter) */}
      <section className="panel flex items-center justify-between gap-3 px-5 py-4">
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              Nahid AI
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Smart assistant &amp; notebook scanner
            </p>
          </div>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold ${
            aiStatus.connected
              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
              : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              aiStatus.connected
                ? 'bg-emerald-500 shadow-[0_0_8px_#34D399]'
                : 'bg-amber-400'
            }`}
            aria-hidden="true"
          />
          {aiStatus.connected ? 'Active' : 'Offline'}
        </span>
      </section>

      {/* 3. General Preferences Card */}
      <section className="panel space-y-4 p-5">
        <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
          Preferences
        </h2>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="settings-lang"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              <Globe className="h-3.5 w-3.5 text-sky-500" aria-hidden="true" />
              Language
            </label>
            <select
              id="settings-lang"
              value={lang}
              onChange={(e) => onChangeLang(e.target.value as Lang)}
              className="field mt-1.5 text-sm"
            >
              <option value="en">English</option>
              <option value="bn">বাংলা</option>
              <option value="ms">Melayu</option>
            </select>
          </div>

          <div>
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
              {dark ? (
                <Moon className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              ) : (
                <Sun className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
              )}
              Theme
            </span>
            <button
              type="button"
              onClick={onToggleDark}
              className="field mt-1.5 flex items-center justify-center gap-2 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-white/[0.04]"
            >
              {dark ? (
                <>
                  <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
                  Light Mode
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4 text-slate-600" aria-hidden="true" />
                  Dark Mode
                </>
              )}
            </button>
          </div>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label
              htmlFor="settings-company"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              <Building2 className="h-3.5 w-3.5 text-sky-500" aria-hidden="true" />
              Company / Site Name
            </label>
            <input
              id="settings-company"
              value={db.company}
              onChange={(e) => onUpdateCompany(e.target.value)}
              placeholder="Enter company name"
              className="field mt-1.5 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="settings-unit"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Fuel Unit
            </label>
            <select
              id="settings-unit"
              value={db.unit}
              onChange={(e) => onUpdateUnit(e.target.value as FuelUnit)}
              className="field mt-1.5 text-sm"
            >
              <option value="Liters">Liters</option>
              <option value="Gallons">Gallons</option>
            </select>
          </div>
        </div>
      </section>

      {/* 4. Simple Data Backup Card */}
      <section className="panel space-y-3 p-5">
        <div>
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            Backup &amp; Restore
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Save a copy of your fuel records or restore them anytime.
          </p>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-emerald-500"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Save Backup
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 transition-colors hover:bg-slate-50 dark:border-white/[0.12] dark:bg-[#09101F] dark:text-white dark:hover:bg-white/[0.06]"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Restore Backup
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => {
              void handleImportFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300"
          >
            {error}
          </div>
        )}
        {status && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {status}
          </div>
        )}
      </section>

      {/* 5. Admin Support Contact Card */}
      <section className="panel space-y-3 p-5">
        <div>
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            Admin Support
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Need help with fuel accounting or fleet records? Contact us directly.
          </p>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <a
            href="mailto:nahidkhanmd972@gmail.com"
            className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:border-sky-400 hover:text-sky-600 dark:border-white/[0.1] dark:bg-[#09101F] dark:text-slate-100 dark:hover:border-sky-400 dark:hover:text-sky-300"
          >
            <Mail className="h-4 w-4 shrink-0 text-sky-500" aria-hidden="true" />
            <span className="truncate">nahidkhanmd972@gmail.com</span>
          </a>

          <a
            href="https://wa.me/60149627791"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:text-emerald-300"
          >
            <MessageCircle className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
            <span>WhatsApp +60149627791</span>
          </a>
        </div>
      </section>
    </div>
  );
}
