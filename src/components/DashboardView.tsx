import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Calculator,
  Camera,
  CheckCircle2,
  ChevronRight,
  Droplets,
  Fuel,
  Loader2,
  Lock,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { DB } from '../types/fuel';
import {
  computeSmartInsights,
  detectFuelAlerts,
  ensureDbTanks,
  formatDisplayDate,
  formatSixDigitMeter,
  getTankDaySummary,
  getTankStatus,
  normalizeTankId,
  round2,
  unitAbbr,
} from '../utils/fuelLogic';
import { AlertsStrip } from './AlertsStrip';

interface DashboardViewProps {
  db: DB;
  today: string;
  aiConnected: boolean;
  lang?: 'en' | 'bn';
  onOpenCalculator: () => void;
  onOpenScanner: () => void;
  onOpenTank: () => void;
  onOpenReports: () => void;
  onOpenProfile: () => void;
  onOpenSettings: () => void;
  onOpenAi: () => void;
  onSelectTank?: (tankId: string) => void;
  onManageTanks?: () => void;
}

export function DashboardView({
  db,
  today,
  aiConnected,
  lang = 'en',
  onOpenCalculator,
  onOpenScanner,
  onOpenTank,
  onOpenReports,
  onOpenProfile,
  onOpenSettings,
  onOpenAi,
  onSelectTank,
  onManageTanks,
}: DashboardViewProps) {
  const [brief, setBrief] = useState('');
  const [briefErr, setBriefErr] = useState('');
  const [briefLoading, setBriefLoading] = useState(false);

  const abbr = unitAbbr(db.unit);
  const tanks = useMemo(() => ensureDbTanks(db), [db]);
  const tankNameById = useMemo(
    () => new Map(tanks.map((t) => [t.id, t.name])),
    [tanks]
  );

  const todayDispensed = useMemo(
    () =>
      round2(
        db.records
          .filter((r) => r.date === today)
          .reduce((sum, r) => sum + (Number(r.dispensed) || 0), 0)
      ),
    [db.records, today]
  );

  const totalBalance = useMemo(
    () => round2(tanks.reduce((sum, t) => sum + (Number(t.tankBalance) || 0), 0)),
    [tanks]
  );
  const capacity = useMemo(
    () => round2(tanks.reduce((sum, t) => sum + (t.capacity > 0 ? t.capacity : 0), 0)),
    [tanks]
  );
  const status = useMemo(
    () => getTankStatus(totalBalance, capacity),
    [totalBalance, capacity]
  );

  const todayAlerts = useMemo(() => detectFuelAlerts(db, today), [db, today]);
  const insights = useMemo(() => computeSmartInsights(db, today), [db, today]);

  const handleAnalyze = async () => {
    setBriefErr('');
    setBriefLoading(true);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 28000);
    const tankBreakdown = tanks
      .map((t) => {
        const s = getTankDaySummary(db, today, t.id);
        return `${t.name}: balance ${s.closingBalance}/${t.capacity} ${abbr}, meter ${formatSixDigitMeter(t.meterTotal)}, used today ${s.dispensedToday} ${abbr}, verified refill ${s.newRefill} ${abbr}, pending ${s.pendingRefill ?? 0} ${abbr}`;
      })
      .join(' | ');
    const alertSummary =
      todayAlerts.length > 0
        ? todayAlerts.map((a) => `${a.code}: ${a.titleEn}`).join('; ')
        : 'None';

    try {
      const response = await fetch('/api/fuel-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'auto',
          question: `Give a clear, friendly 2-3 sentence daily check of our fuel tanks. Tank breakdown: ${tankBreakdown}. Detected alerts: ${alertSummary}. Tell us clearly if there is any shortage, over-entry, pending refill verification, or low stock. Only use numbers from the data.`,
          snapshot: {
            company: db.company,
            unit: db.unit,
            tankBalance: totalBalance,
            meterTotal: db.meterTotal,
            fleetCount: db.fleet.length,
            records: db.records.slice(0, 12),
            refills: db.refills.slice(0, 12),
          },
        }),
        signal: controller.signal,
      });
      const data = (await response.json()) as { answer?: string; error?: string };
      if (!response.ok || !data.answer) {
        setBriefErr(data.error || 'Could not load AI summary right now.');
      } else {
        setBrief(data.answer);
      }
    } catch (err: unknown) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      setBriefErr(
        isTimeout
          ? 'AI took too long to reply. Please try again.'
          : 'Could not reach the AI server.'
      );
    } finally {
      window.clearTimeout(timer);
      setBriefLoading(false);
    }
  };

  const statusTone =
    status.level === 'normal'
      ? {
          card: 'border-emerald-400/70 bg-gradient-to-br from-[#0A5A20] via-[#0B7A18] to-[#063E16] shadow-[0_8px_24px_rgba(16,185,129,0.28)]',
          badge: 'bg-gradient-to-b from-[#33FF57] to-[#09C234] text-white',
          text: 'text-[#8CFF47]',
          sub: capacity > 0 ? 'All Good' : status.subtitle,
          Icon: CheckCircle2,
        }
      : status.level === 'low'
      ? {
          card: 'border-amber-400/75 bg-gradient-to-br from-[#6D4205] via-[#8F5A08] to-[#462903] shadow-[0_8px_24px_rgba(245,158,11,0.28)]',
          badge: 'bg-gradient-to-b from-amber-300 to-amber-500 text-slate-950',
          text: 'text-amber-300',
          sub: status.subtitle,
          Icon: AlertTriangle,
        }
      : {
          card: 'border-rose-400/75 bg-gradient-to-br from-[#6B0F1A] via-[#8E1625] to-[#450A12] shadow-[0_8px_24px_rgba(244,63,94,0.28)]',
          badge: 'bg-gradient-to-b from-rose-300 to-rose-600 text-white',
          text: 'text-rose-200',
          sub: status.subtitle,
          Icon: AlertTriangle,
        };

  const StatusIcon = statusTone.Icon;

  const actionTiles = [
    {
      id: 'calc',
      title: 'Calculator',
      subtitle: 'Enter Vehicle Fuel (Excel Style)',
      Icon: Calculator,
      iconWrap: 'bg-white/15 ring-1 ring-white/30 text-white',
      bg: 'border-blue-300/60 bg-gradient-to-br from-[#1C98FF] via-[#0B5EE6] to-[#082E8E] shadow-[0_10px_28px_rgba(11,94,230,0.34)]',
      onClick: onOpenCalculator,
    },
    {
      id: 'scan',
      title: 'Scan Notebook',
      subtitle: 'Upload Handwritten Fuel Record',
      Icon: Camera,
      iconWrap: 'bg-white/15 ring-1 ring-white/30 text-white',
      bg: 'border-emerald-300/65 bg-gradient-to-br from-[#2EE66B] via-[#0EA82B] to-[#065E18] shadow-[0_10px_28px_rgba(14,168,43,0.34)]',
      onClick: onOpenScanner,
    },
    {
      id: 'reports',
      title: 'Reports',
      subtitle: 'View Past Records & Office Report',
      Icon: BarChart3,
      iconWrap: 'bg-white/15 ring-1 ring-white/30 text-amber-200',
      bg: 'border-purple-300/60 bg-gradient-to-br from-[#9E38FF] via-[#6624DF] to-[#2F1088] shadow-[0_10px_28px_rgba(102,36,223,0.34)]',
      onClick: onOpenReports,
    },
    {
      id: 'tank',
      title: 'Tank Management',
      subtitle: 'Refill, Verify & Balance',
      Icon: Fuel,
      iconWrap: 'bg-white/15 ring-1 ring-white/30 text-white',
      bg: 'border-amber-300/65 bg-gradient-to-br from-[#FFBE1A] via-[#EB6A05] to-[#963600] shadow-[0_10px_28px_rgba(235,106,5,0.34)]',
      onClick: onOpenTank,
    },
    {
      id: 'settings',
      title: 'Settings',
      subtitle: 'Add Tanks & Preferences',
      Icon: Settings,
      iconWrap: 'bg-white/15 ring-1 ring-white/30 text-white',
      bg: 'border-cyan-300/60 bg-gradient-to-br from-[#17D2EE] via-[#0689B8] to-[#044769] shadow-[0_10px_28px_rgba(6,137,184,0.34)]',
      onClick: onOpenSettings,
    },
    {
      id: 'profile',
      title: 'Profile',
      subtitle: 'Your Account Information',
      Icon: UserIcon,
      iconWrap: 'bg-white/15 ring-1 ring-white/30 text-white',
      bg: 'border-indigo-300/60 bg-gradient-to-br from-[#4E7DFF] via-[#2B43E2] to-[#1D157F] shadow-[0_10px_28px_rgba(43,67,226,0.34)]',
      onClick: onOpenProfile,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Compact Brand Header Subtitle */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div>
          <h1 className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-xl">
            Nahid <span className="text-lime-500 dark:text-[#98FF3B]">AI</span> Fuel Manager
          </h1>
          <p className="text-xs text-slate-500 dark:text-blue-200/80">
            {tanks.length > 1 ? `${tanks.length} Active Tanks` : tanks[0].name} · {formatDisplayDate(today)}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenScanner}
          className="hidden min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-emerald-400/50 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-200 sm:inline-flex"
        >
          <Camera className="h-3.5 w-3.5" aria-hidden="true" />
          Quick Scan
        </button>
      </div>

      {/* 1. 3 Glossy KPI Status Cards */}
      <section
        className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3"
        data-testid="dashboard-metrics"
      >
        {/* Total Tank Balance */}
        <button
          type="button"
          onClick={onOpenTank}
          className="group relative flex items-center gap-2.5 overflow-hidden rounded-2xl border border-sky-400/65 bg-gradient-to-br from-[#0A53C2] via-[#0B3B8C] to-[#062259] px-3 py-3 text-left text-white shadow-[0_8px_24px_rgba(11,94,230,0.28)] transition-transform hover:-translate-y-0.5 sm:gap-3 sm:px-4 sm:py-3.5"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/12 ring-1 ring-white/25 sm:h-12 sm:w-12">
            <Fuel className="h-5 w-5 text-white sm:h-7 sm:w-7" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="text-[10px] font-semibold text-sky-100 sm:text-xs">
              {tanks.length > 1 ? `Total Stock (${tanks.length} Tanks)` : 'Current Tank Balance'}
            </div>
            <div className="mt-0.5 font-display text-lg font-extrabold leading-tight tabular-nums text-[#FFE53B] sm:text-2xl">
              {totalBalance.toLocaleString()}{' '}
              <span className="text-sm font-bold sm:text-lg">{abbr}</span>
            </div>
          </div>
        </button>

        {/* Today's Dispensed */}
        <button
          type="button"
          onClick={onOpenCalculator}
          className="group relative flex items-center gap-2.5 overflow-hidden rounded-2xl border border-cyan-400/60 bg-gradient-to-br from-[#0F69D6] via-[#0C44A1] to-[#062662] px-3 py-3 text-left text-white shadow-[0_8px_24px_rgba(15,105,214,0.26)] transition-transform hover:-translate-y-0.5 sm:gap-3 sm:px-4 sm:py-3.5"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-300/20 ring-1 ring-white/25 sm:h-12 sm:w-12">
            <Droplets className="h-5 w-5 text-sky-100 sm:h-7 sm:w-7" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="text-[10px] font-semibold text-sky-100 sm:text-xs">
              Today&apos;s Dispensed
            </div>
            <div className="mt-0.5 font-display text-lg font-extrabold leading-tight tabular-nums text-white sm:text-2xl">
              {todayDispensed.toLocaleString()}{' '}
              <span className="text-sm font-bold sm:text-lg">{abbr}</span>
            </div>
          </div>
        </button>

        {/* Tank Status */}
        <button
          type="button"
          onClick={onOpenTank}
          className={`col-span-2 flex items-center gap-3 overflow-hidden rounded-2xl border px-3.5 py-3 text-left text-white transition-transform hover:-translate-y-0.5 sm:col-span-1 sm:px-4 sm:py-3.5 ${statusTone.card}`}
        >
          <span
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-md sm:h-12 sm:w-12 ${statusTone.badge}`}
          >
            <StatusIcon className="h-5 w-5 sm:h-7 sm:w-7" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="text-[10px] font-semibold text-white/90 sm:text-xs">
              Tank Status
            </div>
            <div className={`font-display text-lg font-extrabold leading-tight sm:text-2xl ${statusTone.text}`}>
              {status.label}
            </div>
            <div className="text-[11px] font-medium text-white/85">
              {capacity > 0 ? `${statusTone.sub} · ${status.percent}%` : statusTone.sub}
            </div>
          </div>
        </button>
      </section>

      {/* Smart Fuel Insights Bar */}
      {(insights.daysLeft !== null || insights.avgDailyUsage > 0 || insights.topVehicle) && (
        <section
          aria-label="Smart fuel insights"
          className="grid grid-cols-3 gap-2.5 sm:gap-3"
        >
          <div className="panel-soft px-3.5 py-2.5">
            <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              Est. Days Left
            </div>
            <div className="mt-0.5 font-mono text-sm font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400 sm:text-base">
              {insights.daysLeft !== null ? `~${insights.daysLeft}d` : '—'}
            </div>
          </div>
          <div className="panel-soft px-3.5 py-2.5">
            <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              Avg / Day
            </div>
            <div className="mt-0.5 font-mono text-sm font-extrabold tabular-nums text-sky-600 dark:text-sky-400 sm:text-base">
              {insights.avgDailyUsage > 0 ? `${Math.round(insights.avgDailyUsage).toLocaleString()} ${abbr}` : '—'}
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenAi}
            className="panel-soft px-3.5 py-2.5 text-left transition-colors hover:border-sky-400/60"
          >
            <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              Top Vehicle
            </div>
            <div className="mt-0.5 truncate font-mono text-sm font-extrabold tabular-nums text-slate-900 dark:text-white sm:text-base">
              {insights.topVehicle ? insights.topVehicle.vehicle : 'Ask AI'}
            </div>
          </button>
        </section>
      )}

      {/* Instant Shortage / Over / Pending Refill / Low Stock Alerts */}
      {todayAlerts.length > 0 && (
        <AlertsStrip
          alerts={todayAlerts}
          lang={lang}
          onAskAi={() => void handleAnalyze()}
          aiLoading={briefLoading}
          onSelectTank={
            onSelectTank
              ? (tankId) => {
                  onSelectTank(tankId);
                  onOpenTank();
                }
              : undefined
          }
        />
      )}

      {/* Compact My Tanks Quick Switch Row when multiple tanks exist */}
      {tanks.length > 1 && (
        <section className="panel space-y-2.5 p-4" aria-label="My diesel tanks">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              My Tanks ({tanks.length})
            </h2>
            {onManageTanks && (
              <button
                type="button"
                onClick={onManageTanks}
                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:text-sky-500 dark:text-sky-400"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add / Manage
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {tanks.map((tank) => {
              const st = getTankStatus(tank.tankBalance, tank.capacity);
              const barColor =
                st.level === 'critical'
                  ? 'bg-rose-500'
                  : st.level === 'low'
                  ? 'bg-amber-500'
                  : 'bg-emerald-500';
              return (
                <button
                  key={tank.id}
                  type="button"
                  onClick={() => {
                    onSelectTank?.(tank.id);
                    onOpenTank();
                  }}
                  className="panel-soft p-3 text-left transition-colors hover:border-sky-400/60"
                >
                  <div className="truncate text-xs font-bold text-slate-900 dark:text-white">
                    {tank.name}
                  </div>
                  <div className="mt-1 font-mono text-sm font-extrabold tabular-nums text-slate-900 dark:text-white">
                    {Math.round(tank.tankBalance).toLocaleString()} {abbr}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                    Meter {formatSixDigitMeter(tank.meterTotal)} · {tank.capacity > 0 ? `${st.percent}%` : 'Set cap'}
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.1]">
                    <div
                      className={`h-full rounded-full ${barColor}`}
                      style={{ width: `${Math.min(100, Math.max(0, st.percent))}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 2. 6 Colorful Feature Action Tiles */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-3.5">
        {actionTiles.map(({ id, title, subtitle, Icon, iconWrap, bg, onClick }) => (
          <button
            key={id}
            type="button"
            onClick={onClick}
            className={`group relative flex min-h-[142px] flex-col items-center justify-between overflow-hidden rounded-2xl border px-3 py-4 text-center text-white transition-all hover:-translate-y-0.5 hover:brightness-105 active:scale-[0.98] sm:min-h-[168px] sm:px-4 sm:py-5 ${bg}`}
          >
            <div
              className={`flex h-12 w-12 items-center justify-center rounded-2xl shadow-inner sm:h-14 sm:w-14 ${iconWrap}`}
            >
              <Icon className="h-6 w-6 sm:h-8 sm:w-8" aria-hidden="true" />
            </div>

            <div className="mt-2.5 w-full space-y-0.5 pb-4 sm:pb-0">
              <h2 className="font-display text-base font-extrabold leading-tight tracking-tight text-white sm:text-xl">
                {title}
              </h2>
              <p className="text-[11px] font-medium leading-snug text-white/90 sm:text-xs">
                {subtitle}
              </p>
            </div>

            <span
              className="absolute bottom-2.5 right-2.5 flex h-6 w-6 items-center justify-center rounded-full border border-white/60 bg-black/25 text-white transition-transform group-hover:translate-x-0.5 sm:bottom-3 sm:right-3 sm:h-7 sm:w-7"
              aria-hidden="true"
            >
              <ChevronRight className="h-4 w-4 stroke-[2.5]" />
            </span>
          </button>
        ))}
      </section>

      {/* 3. Bottom Shield Banner */}
      <div className="flex items-center justify-between gap-3 overflow-hidden rounded-2xl border border-blue-400/45 bg-gradient-to-r from-[#071D46] via-[#0B2D6E] to-[#081938] px-4 py-3 text-white shadow-[0_8px_24px_rgba(0,0,0,0.3)]">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-b from-[#33FF57] to-[#0AA32B] text-white shadow-md">
            <ShieldCheck className="h-6 w-6" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="font-display text-sm font-extrabold leading-tight text-white sm:text-base">
              Work Smart, Manage Fuel Better
            </div>
            <div className="text-[11px] font-medium text-blue-100/85">
              Reliable • Accurate • Multi-Tank Ready
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenAi}
          className="hidden shrink-0 items-center gap-1.5 rounded-xl border border-sky-300/40 bg-sky-500/20 px-3.5 py-2 text-xs font-bold text-sky-100 hover:bg-sky-500/30 sm:inline-flex"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          Ask Nahid AI
        </button>
      </div>

      {/* 4. Inline Nahid AI Summary Helper */}
      <section className="panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-500 dark:text-sky-300">
              <Sparkles className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Nahid AI Summary
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {aiConnected
                  ? 'Nahid AI is ready to check shortages, over-entries, and tank balances.'
                  : 'Nahid AI is temporarily unavailable.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={briefLoading}
              onClick={() => void handleAnalyze()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-sky-500/12 px-3.5 py-1.5 text-xs font-semibold text-sky-600 transition-colors hover:bg-sky-500/20 disabled:opacity-60 dark:text-sky-300"
            >
              {briefLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {brief ? 'Refresh' : 'Check Now'}
            </button>
            <button
              type="button"
              onClick={onOpenAi}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/[0.1] dark:text-slate-200 dark:hover:bg-white/[0.06]"
            >
              Ask AI
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {(brief || briefErr) && (
          <div
            role={briefErr ? 'alert' : 'status'}
            className={`mt-3 flex items-start justify-between gap-3 rounded-xl px-4 py-3 text-sm leading-relaxed ${
              briefErr
                ? 'bg-rose-500/10 text-rose-700 dark:text-rose-200'
                : 'panel-soft text-slate-700 dark:text-slate-200'
            }`}
          >
            <p className="whitespace-pre-wrap">{briefErr || brief}</p>
            <button
              type="button"
              aria-label="Close AI summary"
              onClick={() => {
                setBrief('');
                setBriefErr('');
              }}
              className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </section>

      {/* 5. Recent Days Activity List */}
      {db.records.length > 0 && (
        <section className="panel overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-3.5 dark:border-white/[0.07]">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Recent Days
            </h2>
            <button
              type="button"
              onClick={onOpenReports}
              className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:text-sky-500 dark:text-sky-400"
            >
              View all
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">
            {db.records.slice(0, 6).map((rec) => {
              const tid = normalizeTankId(rec.tankId);
              const tName = tankNameById.get(tid) ?? tid;
              const diffLabel =
                Math.abs(rec.diff) < 0.01
                  ? 'Matched'
                  : rec.diff > 0
                  ? `Short ${rec.diff} ${abbr}`
                  : `Over ${Math.abs(rec.diff)} ${abbr}`;
              return (
                <li
                  key={`${tid}-${rec.date}`}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-slate-50/70 dark:hover:bg-white/[0.02]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                      <span>{formatDisplayDate(rec.date)}</span>
                      {tanks.length > 1 && (
                        <span className="text-xs font-medium text-sky-600 dark:text-sky-400">
                          · {tName}
                        </span>
                      )}
                      {rec.locked && (
                        <Lock className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                      )}
                    </div>
                    <div className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      {rec.fueledCount} vehicles · Meter {formatSixDigitMeter(rec.prevMeter)} → {formatSixDigitMeter(rec.todayMeter)} · Close {rec.closeTank.toLocaleString()} {abbr}
                    </div>
                  </div>

                  <div className="text-right tabular-nums">
                    <div className="font-mono font-bold text-slate-900 dark:text-white">
                      {rec.dispensed.toLocaleString()} {abbr}
                    </div>
                    <div
                      className={`text-xs font-medium ${
                        Math.abs(rec.diff) < 0.01
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : rec.diff > 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {diffLabel}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
