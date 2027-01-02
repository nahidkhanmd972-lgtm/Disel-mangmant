import { useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  Fuel,
  Globe,
  Loader2,
  LogOut,
  Mail,
  MessageCircle,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AiStatus, DB, FuelTank, FuelUnit, Lang, User } from '../types/fuel';
import {
  ensureDbTanks,
  formatSixDigitMeter,
  getTankRecords,
  normalizeImportedDB,
  unitAbbr,
} from '../utils/fuelLogic';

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
  onAddTank?: (input: {
    name: string;
    capacity: number;
    openingBalance: number;
    meterTotal: number;
    note: string;
  }) => void;
  onUpdateTank?: (tankId: string, patch: Partial<Pick<FuelTank, 'name' | 'capacity' | 'note' | 'meterTotal' | 'openingTankSeed'>>) => void;
  onDeleteTank?: (tankId: string) => void;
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
  onAddTank,
  onUpdateTank,
  onDeleteTank,
}: SettingsViewProps) {
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const tanks = ensureDbTanks(db);
  const abbr = unitAbbr(db.unit);
  const [tankFormOpen, setTankFormOpen] = useState(false);
  const [editingTankId, setEditingTankId] = useState<string | null>(null);
  const [tankName, setTankName] = useState('');
  const [tankCap, setTankCap] = useState('');
  const [tankStartBal, setTankStartBal] = useState('0');
  const [tankStartMeter, setTankStartMeter] = useState('0');
  const [tankNote, setTankNote] = useState('');
  const [tankErr, setTankErr] = useState('');
  const [tankMsg, setTankMsg] = useState('');
  const [verifyDraft, setVerifyDraft] = useState<{
    name: string;
    capacity: number;
    openingBalance: number;
    meterTotal: number;
    note: string;
  } | null>(null);
  const [confirmDeleteTankId, setConfirmDeleteTankId] = useState<string | null>(null);

  const openNewTankForm = () => {
    setEditingTankId(null);
    setTankName(`Tank ${tanks.length + 1}`);
    setTankCap('');
    setTankStartBal('0');
    setTankStartMeter('0');
    setTankNote('');
    setTankErr('');
    setTankMsg('');
    setVerifyDraft(null);
    setTankFormOpen(true);
  };

  const openEditTankForm = (tank: FuelTank) => {
    setEditingTankId(tank.id);
    setTankName(tank.name);
    setTankCap(String(tank.capacity));
    setTankStartBal(String(tank.openingTankSeed));
    setTankStartMeter(String(tank.meterTotal));
    setTankNote(tank.note ?? '');
    setTankErr('');
    setTankMsg('');
    setVerifyDraft(null);
    setTankFormOpen(true);
  };

  const handlePrepareVerifyTank = () => {
    setTankErr('');
    setTankMsg('');
    const name = tankName.trim();
    const capacity = Number(tankCap);
    const openingBalance = Number(tankStartBal);
    const meterTotal = Number(tankStartMeter);
    if (!name) {
      setTankErr('Enter a tank name (e.g. Tank 2).');
      return;
    }
    if (!Number.isFinite(capacity) || capacity < 100) {
      setTankErr('Enter your tank capacity (e.g. 12000, 50000, or 100000).');
      return;
    }
    if (!Number.isFinite(openingBalance) || openingBalance < 0) {
      setTankErr('Starting balance cannot be negative.');
      return;
    }
    if (!Number.isFinite(meterTotal) || meterTotal < 0 || meterTotal >= 1000000) {
      setTankErr('6-digit meter reading must be between 0 and 999999.');
      return;
    }
    setVerifyDraft({
      name: name.slice(0, 60),
      capacity,
      openingBalance,
      meterTotal,
      note: tankNote.trim().slice(0, 140),
    });
  };

  const handleConfirmTank = () => {
    if (!verifyDraft) return;
    if (editingTankId) {
      onUpdateTank?.(editingTankId, {
        name: verifyDraft.name,
        capacity: verifyDraft.capacity,
        openingTankSeed: verifyDraft.openingBalance,
        meterTotal: verifyDraft.meterTotal,
        note: verifyDraft.note,
      });
      setTankMsg(`Updated ${verifyDraft.name}.`);
    } else {
      onAddTank?.(verifyDraft);
      setTankMsg(`Added & verified ${verifyDraft.name}.`);
    }
    setVerifyDraft(null);
    setEditingTankId(null);
    setTankFormOpen(false);
  };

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

      {/* 2B. Diesel Tanks Management (Add, Verify, Edit) */}
      {(onAddTank || onUpdateTank) && (
        <section className="panel space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
                <Fuel className="h-4 w-4 text-sky-500" aria-hidden="true" />
                Diesel Tanks ({tanks.length})
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Add separate tanks (e.g. Tank 1 to Tank 5) with their own capacity and 6-digit meter.
              </p>
            </div>
            {onAddTank && tanks.length < 20 && (
              <button
                type="button"
                onClick={openNewTankForm}
                className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-sky-400"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Tank
              </button>
            )}
          </div>

          <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">
            {tanks.map((tank) => {
              const hasLocked = getTankRecords(db.records, tank.id).some((r) => r.locked);
              const canDelete = tanks.length > 1 && !hasLocked && Boolean(onDeleteTank);
              const isConfirming = confirmDeleteTankId === tank.id;
              return (
                <li
                  key={tank.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 dark:text-white">
                      {tank.name}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      Cap {tank.capacity.toLocaleString()} {abbr} · Balance{' '}
                      {tank.tankBalance.toLocaleString()} {abbr} · Meter{' '}
                      {formatSixDigitMeter(tank.meterTotal)}
                      {tank.note ? ` · ${tank.note}` : ''}
                    </div>
                  </div>

                  {isConfirming ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteTank?.(tank.id);
                          setConfirmDeleteTankId(null);
                          setTankMsg(`Removed ${tank.name}.`);
                        }}
                        className="min-h-[34px] rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-500"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteTankId(null)}
                        className="min-h-[34px] rounded-lg border border-slate-200 px-3 text-xs text-slate-600 dark:border-white/[0.1] dark:text-slate-300"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1">
                      {onUpdateTank && (
                        <button
                          type="button"
                          aria-label={`Edit ${tank.name}`}
                          onClick={() => openEditTankForm(tank)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-sky-500/10 hover:text-sky-600 dark:text-slate-400"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          aria-label={`Delete ${tank.name}`}
                          onClick={() => setConfirmDeleteTankId(tank.id)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-500/10 hover:text-rose-500 dark:text-slate-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {tankFormOpen && (
            <div className="panel-soft space-y-3 p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                  {editingTankId ? 'Edit Tank' : 'New Diesel Tank'}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setTankFormOpen(false);
                    setVerifyDraft(null);
                  }}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400"
                >
                  Cancel
                </button>
              </div>

              {verifyDraft ? (
                <div className="space-y-3">
                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs leading-relaxed text-emerald-800 dark:text-emerald-200">
                    <div className="font-bold">Verify Tank Details</div>
                    <p className="mt-1 font-mono tabular-nums">
                      {verifyDraft.name} · Capacity {verifyDraft.capacity.toLocaleString()} {abbr} ·
                      Start Balance {verifyDraft.openingBalance.toLocaleString()} {abbr} ·
                      6-Digit Meter {formatSixDigitMeter(verifyDraft.meterTotal)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleConfirmTank}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      {editingTankId ? 'Confirm & Update' : 'Confirm & Add Tank'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setVerifyDraft(null)}
                      className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 dark:border-white/[0.12] dark:text-slate-200"
                    >
                      Edit Details
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="new-tank-name" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Tank Name *
                      </label>
                      <input
                        id="new-tank-name"
                        value={tankName}
                        onChange={(e) => setTankName(e.target.value)}
                        placeholder="e.g. Tank 2 – Site B"
                        className="field mt-1 text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="new-tank-cap" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Diesel Capacity ({abbr}) *
                      </label>
                      <input
                        id="new-tank-cap"
                        type="number"
                        min={100}
                        inputMode="decimal"
                        placeholder="e.g. 12000, 50000, 100000"
                        value={tankCap}
                        onChange={(e) => setTankCap(e.target.value)}
                        className="field mt-1 font-mono text-xs tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="new-tank-bal" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Opening Balance ({abbr})
                      </label>
                      <input
                        id="new-tank-bal"
                        type="number"
                        min={0}
                        inputMode="decimal"
                        value={tankStartBal}
                        onChange={(e) => setTankStartBal(e.target.value)}
                        className="field mt-1 font-mono text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label htmlFor="new-tank-meter" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Starting 6-Digit Meter
                      </label>
                      <input
                        id="new-tank-meter"
                        type="number"
                        min={0}
                        max={999999}
                        step="0.1"
                        inputMode="decimal"
                        value={tankStartMeter}
                        onChange={(e) => setTankStartMeter(e.target.value)}
                        className="field mt-1 font-mono text-xs tabular-nums"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="new-tank-note" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Location / Note (optional)
                    </label>
                    <input
                      id="new-tank-note"
                      value={tankNote}
                      onChange={(e) => setTankNote(e.target.value)}
                      placeholder="e.g. Main Yard Pump"
                      className="field mt-1 text-xs"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handlePrepareVerifyTank}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-white hover:bg-sky-400"
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    Verify &amp; Save Tank
                  </button>
                </div>
              )}
            </div>
          )}

          {tankErr && (
            <p role="alert" className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300">
              {tankErr}
            </p>
          )}
          {tankMsg && (
            <p role="status" className="flex items-center gap-2 rounded-xl bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              {tankMsg}
            </p>
          )}
        </section>
      )}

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
