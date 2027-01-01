import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Chrome,
  Download,
  Fuel,
  Gauge,
  X,
} from 'lucide-react';
import type { DB, User } from '../types/fuel';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { sanitizeExternalUrl, unitAbbr } from '../utils/fuelLogic';

interface StorefrontViewProps {
  db: DB;
  user: User | null;
  aiConnected: boolean;
  onOpenDashboard: () => void;
  installLabel: string;
  openDashboardLabel: string;
  loginStartLabel: string;
}

export function StorefrontView({
  db,
  user,
  aiConnected,
  onOpenDashboard,
  installLabel,
  openDashboardLabel,
  loginStartLabel,
}: StorefrontViewProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [installModal, setInstallModal] = useState(false);

  const latest = db.records[0];
  const abbr = unitAbbr(db.unit);
  const safeApkUrl = sanitizeExternalUrl(db.apkUrl);

  const handleInstallClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setInstallModal(true);
  };

  return (
    <div className="app-surface min-h-screen text-slate-100">
      <header className="sticky top-0 z-30 h-16 border-b border-white/[0.08] bg-[#060C19]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5 font-display text-base font-bold text-white whitespace-nowrap shrink-0">
            <Fuel className="h-5 w-5 text-yellow-400" aria-hidden="true" />
            <span>Nahid AI Fuel Manager</span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {!isInstalled && (
              <button
                type="button"
                onClick={handleInstallClick}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/25 whitespace-nowrap"
              >
                <Chrome className="h-4 w-4" aria-hidden="true" />
                {installLabel}
              </button>
            )}
            <button
              type="button"
              onClick={onOpenDashboard}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
            >
              <span>{user ? openDashboardLabel : loginStartLabel}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:py-16">
        <section className="grid items-stretch gap-10 lg:grid-cols-12">
          <div className="flex flex-col justify-center space-y-6 lg:col-span-6">
            <p className="text-xs font-medium text-yellow-300">
              Enterprise Fleet Edition · Installable from Chrome
            </p>

            <h1 className="font-display text-3xl font-bold leading-tight text-white text-balance sm:text-5xl">
              Smart fuel accounting for{' '}
              <span className="text-blue-400">200+ vehicles</span>
            </h1>

            <p className="max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">
              PIUSI cumulative meter chaining, multi-vehicle spreadsheet calculator, tank refill inventory, printable PDF and Excel/CSV receipts, and grounded AI reconciliation.
            </p>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
              <span>Offline-ready local ledger</span>
              <span aria-hidden="true">·</span>
              <span>Boss day lock</span>
              <span aria-hidden="true">·</span>
              <span>English / বাংলা / Melayu</span>
            </div>

            <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:flex-wrap">
              <button
                type="button"
                onClick={onOpenDashboard}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
              >
                <span>{user ? openDashboardLabel : 'Open Live Fuel Manager'}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>

              {!isInstalled && (
                <button
                  type="button"
                  onClick={handleInstallClick}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400 whitespace-nowrap"
                >
                  <Chrome className="h-4 w-4" aria-hidden="true" />
                  <span>{installLabel}</span>
                </button>
              )}

              {safeApkUrl && (
                <a
                  href={safeApkUrl}
                  download="Nahid-AI-Fuel-Manager.apk"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-yellow-400 px-5 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-yellow-300 whitespace-nowrap"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Download Android APK</span>
                </a>
              )}
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-[#0B1221] p-6 lg:col-span-6">
            <div>
              <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                <div className="flex items-center gap-2 font-display text-sm font-semibold text-white">
                  <Gauge className="h-4 w-4 text-blue-400" aria-hidden="true" />
                  <span>PIUSI & Tank Ledger Snapshot</span>
                </div>
                <span className="text-xs font-medium text-emerald-400">
                  Auto-Chained
                </span>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#060B16] p-4">
                  <div className="text-xs text-slate-400">Prev TOTAL</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-white">
                    {latest ? latest.prevMeter.toLocaleString() : db.meterTotal.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl bg-[#060B16] p-4">
                  <div className="text-xs text-slate-400">Today TOTAL</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-blue-400">
                    {latest ? latest.todayMeter.toLocaleString() : '17,487.6'}
                  </div>
                </div>
                <div className="rounded-xl bg-[#060B16] p-4">
                  <div className="text-xs text-slate-400">Dispensed</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-400">
                    {latest ? `${latest.dispensed.toLocaleString()} ${abbr}` : `1,120.0 ${abbr}`}
                  </div>
                </div>
                <div className="rounded-xl bg-[#060B16] p-4">
                  <div className="text-xs text-slate-400">Closing Tank</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-yellow-400">
                    {db.tankBalance.toLocaleString()} {abbr}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-3 gap-3 border-t border-slate-800 pt-5 text-xs text-slate-300">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <span>200+ Vehicles</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-blue-400" aria-hidden="true" />
                <span>Boss Day Lock</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2
                  className={`h-4 w-4 shrink-0 ${aiConnected ? 'text-emerald-400' : 'text-yellow-400'}`}
                  aria-hidden="true"
                />
                <span>{aiConnected ? 'Nahid AI Live' : 'Nahid AI'}</span>
              </div>
            </div>
          </div>
        </section>

        <section className="mt-14 grid gap-6 border-t border-slate-800 pt-10 md:grid-cols-3">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              01. Chained meter entries
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              Previous cumulative totals carry forward automatically each day, with controlled meter-reset protection when pumps are serviced.
            </p>
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              02. Instant discrepancy checks
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              Bulk-add rows for large fleets, copy yesterday’s vehicle list in one click, and immediately catch variance, duplicates, or missing units.
            </p>
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              03. Print-ready receipts & backups
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              Print clean daily PDFs, export safe Excel/CSV reports, share summaries, and back up your entire ledger to JSON anytime.
            </p>
          </div>
        </section>
      </main>

      {installModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="install-modal-title"
            className="w-full max-w-md space-y-4 rounded-2xl border border-slate-700 bg-[#0B1221] p-6 text-sm"
          >
            <div className="flex items-center justify-between">
              <h2
                id="install-modal-title"
                className="font-display text-base font-bold text-white"
              >
                {isIOS ? 'Install on iPhone / iPad' : 'Chrome থেকে ইনস্টল করুন'}
              </h2>
              <button
                type="button"
                aria-label="Close install guide"
                onClick={() => setInstallModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {isIOS ? (
              <div className="space-y-2.5 text-xs leading-relaxed text-slate-300">
                <p>1. Open this app URL in <strong>Safari</strong> on your iPhone or iPad.</p>
                <p>2. Tap the <strong>Share</strong> icon in the toolbar.</p>
                <p>3. Scroll down and select <strong>Add to Home Screen</strong>.</p>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs leading-relaxed text-slate-300">
                <p>
                  ১. ডিপ্লয় করা লিংকটি আপনার ফোনের <strong>Google Chrome</strong> দিয়ে খুলুন।
                </p>
                <p>
                  ২. Chrome-এর ডান কোণায় <strong>⋮ (3 dots) → Add to Home screen / Install app</strong> চাপুন।
                </p>
                <p className="text-emerald-400">
                  ব্যস! আপনার ফোনে অ্যাপের আইকন তৈরি হয়ে সরাসরি ওপেন হবে।
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setInstallModal(false)}
              className="w-full rounded-xl bg-blue-600 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-500"
            >
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
