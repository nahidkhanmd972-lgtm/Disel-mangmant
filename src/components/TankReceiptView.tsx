import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  FileDown,
  FileSpreadsheet,
  Fuel,
  Loader2,
  Pencil,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { DB, Refill } from '../types/fuel';
import {
  buildReceiptCsv,
  computePercentOfCapacity,
  computeSmartInsights,
  detectFuelAlerts,
  ensureDbTanks,
  formatDisplayDate,
  formatDisplayTime,
  formatReceiptShareText,
  formatSixDigitMeter,
  getActiveTank,
  getTankDaySummary,
  getTankRecords,
  getTankRefills,
  getTankStatus,
  round2,
  unitAbbr,
} from '../utils/fuelLogic';
import { AlertsStrip } from './AlertsStrip';
import { OfficeReportCard } from './OfficeReportCard';
import { TankSwitcherBar } from './TankSwitcherBar';
import { TankVisualCard } from './TankVisualCard';

export interface RefillInput {
  tankId: string;
  date: string;
  time: string;
  qty: number;
  supplier: string;
  remarks: string;
  verified: boolean;
}

interface TankReceiptViewProps {
  db: DB;
  today: string;
  aiConnected: boolean;
  onAddRefill: (entry: RefillInput) => void;
  onUpdateRefill: (id: string, entry: RefillInput) => void;
  onDeleteRefill: (id: string) => void;
  onVerifyRefill?: (id: string) => void;
  onUpdateTankCapacity: (capacity: number, tankId?: string) => void;
  onUpdateTankBalance?: (balance: number, tankId?: string) => { appliedBalance: number; clamped: boolean } | void;
  onSelectTank?: (tankId: string) => void;
  onManageTanks?: () => void;
  onOpenAi: () => void;
  dailyReceiptTitle: string;
  printLabel: string;
  csvLabel: string;
  shareLabel: string;
  copiedLabel: string;
}

function getNowTimeHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function TankReceiptView({
  db,
  today,
  aiConnected,
  onAddRefill,
  onUpdateRefill,
  onDeleteRefill,
  onVerifyRefill,
  onUpdateTankCapacity,
  onUpdateTankBalance,
  onSelectTank,
  onManageTanks,
  onOpenAi,
  dailyReceiptTitle,
  printLabel,
  csvLabel,
  shareLabel,
  copiedLabel,
}: TankReceiptViewProps) {
  const [viewDate, setViewDate] = useState(today);
  const [rfDate, setRfDate] = useState(today);
  const [rfTime, setRfTime] = useState(getNowTimeHHMM);
  const [rfQty, setRfQty] = useState('');
  const [rfSupplier, setRfSupplier] = useState('');
  const [rfRemarks, setRfRemarks] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingVerified, setEditingVerified] = useState<boolean>(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [rfErr, setRfErr] = useState('');
  const [rfSuccess, setRfSuccess] = useState('');
  const [selectedReceiptDate, setSelectedReceiptDate] = useState('');
  const [copied, setCopied] = useState(false);
  const [aiAdvice, setAiAdvice] = useState('');
  const [aiError, setAiError] = useState('');
  const [aiLoading, setAiLoading] = useState(false);

  const formRef = useRef<HTMLDivElement | null>(null);

  const abbr = unitAbbr(db.unit);
  const tanks = useMemo(() => ensureDbTanks(db), [db]);
  const activeTank = useMemo(() => getActiveTank(db), [db]);
  const tankRecords = useMemo(
    () =>
      getTankRecords(db.records, activeTank.id).sort((a, b) =>
        b.date.localeCompare(a.date)
      ),
    [db.records, activeTank.id]
  );
  const tankRefills = useMemo(
    () => getTankRefills(db.refills, activeTank.id),
    [db.refills, activeTank.id]
  );
  const daySummary = useMemo(
    () => getTankDaySummary(db, viewDate, activeTank.id),
    [db, viewDate, activeTank.id]
  );
  const tankCapacity = activeTank.capacity > 0 ? activeTank.capacity : 0;
  const capacitySet = tankCapacity > 0;
  const tankStatus = useMemo(
    () => getTankStatus(daySummary.closingBalance, tankCapacity),
    [daySummary.closingBalance, tankCapacity]
  );
  const insights = useMemo(() => computeSmartInsights(db, viewDate), [db, viewDate]);
  const activeRunway = insights.tankRunways.find((t) => t.tankId === activeTank.id);

  const openPct = capacitySet
    ? computePercentOfCapacity(Math.max(0, daySummary.openingBalance), tankCapacity)
    : 0;
  const refillPct = capacitySet
    ? computePercentOfCapacity(daySummary.newRefill, tankCapacity)
    : 0;
  const usedPct = capacitySet
    ? computePercentOfCapacity(daySummary.dispensedToday, tankCapacity)
    : 0;
  const closePct = capacitySet
    ? computePercentOfCapacity(Math.max(0, daySummary.closingBalance), tankCapacity)
    : 0;

  const allAlerts = useMemo(() => detectFuelAlerts(db, viewDate), [db, viewDate]);
  const tankAlerts = useMemo(
    () => allAlerts.filter((a) => a.tankId === activeTank.id),
    [allAlerts, activeTank.id]
  );
  const alertCountsByTank = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of allAlerts) {
      map.set(a.tankId, (map.get(a.tankId) ?? 0) + 1);
    }
    return map;
  }, [allAlerts]);

  const sortedRefills = useMemo(() => {
    return [...tankRefills].sort((a, b) => {
      const dateCmp = b.date.localeCompare(a.date);
      if (dateCmp !== 0) return dateCmp;
      return (b.time ?? '').localeCompare(a.time ?? '');
    });
  }, [tankRefills]);

  const visibleRefills = showAllHistory ? sortedRefills : sortedRefills.slice(0, 6);
  const pendingRefillsCount = useMemo(
    () => sortedRefills.filter((r) => r.verified === false).length,
    [sortedRefills]
  );
  const pendingForDay = daySummary.pendingRefill ?? 0;

  const activeReceipt =
    tankRecords.find((r) => r.date === selectedReceiptDate) ??
    tankRecords.find((r) => r.date === viewDate) ??
    tankRecords[0];

  // Live preview calculation for the refill quantity currently typed
  const previewQty = Number(rfQty);
  const hasValidPreviewQty = Number.isFinite(previewQty) && previewQty > 0;
  const previewSummary = useMemo(
    () => getTankDaySummary(db, rfDate || viewDate, activeTank.id),
    [db, rfDate, viewDate, activeTank.id]
  );
  const previewBaseBalance = useMemo(() => {
    if (!editingId) return previewSummary.closingBalance;
    const oldRefill = tankRefills.find((r) => r.id === editingId);
    if (oldRefill && oldRefill.date === rfDate && oldRefill.verified !== false) {
      return round2(previewSummary.closingBalance - oldRefill.qty);
    }
    return previewSummary.closingBalance;
  }, [editingId, previewSummary.closingBalance, rfDate, tankRefills]);
  const previewNewTotal = hasValidPreviewQty
    ? round2(previewBaseBalance + round2(previewQty))
    : previewBaseBalance;
  const previewBasePct = capacitySet
    ? computePercentOfCapacity(Math.max(0, previewBaseBalance), tankCapacity)
    : 0;
  const previewAddPct =
    capacitySet && hasValidPreviewQty
      ? computePercentOfCapacity(round2(previewQty), tankCapacity)
      : 0;
  const previewPct = capacitySet
    ? computePercentOfCapacity(Math.max(0, previewNewTotal), tankCapacity)
    : 0;
  const previewOverCapacity =
    capacitySet && hasValidPreviewQty && previewNewTotal > tankCapacity;

  const handleViewDateChange = (nextDate: string) => {
    if (!nextDate) return;
    setViewDate(nextDate);
    if (!editingId) setRfDate(nextDate);
  };

  const resetForm = (targetDate = viewDate) => {
    setEditingId(null);
    setEditingVerified(true);
    setRfQty('');
    setRfDate(targetDate);
    setRfTime(getNowTimeHHMM());
    setRfSupplier('');
    setRfRemarks('');
    setRfErr('');
  };

  const handleSubmitRefill = (verified: boolean) => {
    setRfErr('');
    setRfSuccess('');
    const qty = Number(rfQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setRfErr('Enter a positive refill quantity.');
      return;
    }
    if (!rfDate) {
      setRfErr('Select a refill date.');
      return;
    }
    const payload: RefillInput = {
      tankId: activeTank.id,
      date: rfDate,
      time: rfTime || getNowTimeHHMM(),
      qty: round2(qty),
      supplier: rfSupplier.trim(),
      remarks: rfRemarks.trim(),
      verified,
    };

    if (editingId) {
      onUpdateRefill(editingId, payload);
      setViewDate(payload.date);
      setRfSuccess(
        verified
          ? `Updated & verified ${payload.qty.toLocaleString()} ${abbr} in ${activeTank.name}.`
          : `Updated ${payload.qty.toLocaleString()} ${abbr} as pending verification in ${activeTank.name}.`
      );
      resetForm(payload.date);
    } else {
      onAddRefill(payload);
      setViewDate(payload.date);
      setRfSuccess(
        verified
          ? `Verified & added ${payload.qty.toLocaleString()} ${abbr} to ${activeTank.name} balance.`
          : `Saved ${payload.qty.toLocaleString()} ${abbr} as pending. Tap Verify in History after checking slip.`
      );
      resetForm(payload.date);
    }
  };

  const handleStartEdit = (refill: Refill) => {
    setRfErr('');
    setRfSuccess('');
    setConfirmDeleteId(null);
    setEditingId(refill.id);
    setEditingVerified(refill.verified !== false);
    setRfQty(String(refill.qty));
    setRfDate(refill.date);
    setRfTime(refill.time || '09:00');
    setRfSupplier(refill.supplier);
    setRfRemarks(refill.remarks ?? '');
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleConfirmDelete = (refill: Refill) => {
    onDeleteRefill(refill.id);
    if (editingId === refill.id) resetForm(viewDate);
    setConfirmDeleteId(null);
    setRfSuccess(`Deleted ${refill.qty.toLocaleString()} ${abbr} refill from ${activeTank.name}.`);
  };

  const handleQuickVerify = (refill: Refill) => {
    if (!onVerifyRefill) return;
    onVerifyRefill(refill.id);
    setRfSuccess(
      `Verified +${refill.qty.toLocaleString()} ${abbr} — added to ${activeTank.name} live balance.`
    );
  };

  const handleAiCheck = async () => {
    setAiError('');
    setAiLoading(true);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 28000);
    const alertSummary =
      tankAlerts.length > 0
        ? tankAlerts.map((a) => `${a.code}: ${a.titleEn}`).join('; ')
        : 'No alerts detected.';
    try {
      const response = await fetch('/api/fuel-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'auto',
          question: `Check tank "${activeTank.name}" for ${viewDate}: opening ${daySummary.openingBalance} ${abbr}, verified refill ${daySummary.newRefill} ${abbr}, pending unverified refill ${pendingForDay} ${abbr}, used ${daySummary.dispensedToday} ${abbr}, closing ${daySummary.closingBalance} ${abbr} of ${tankCapacity} ${abbr} (${tankStatus.percent}%). Detected alerts: ${alertSummary}. Give a clear, helpful 2-3 sentence check mentioning any shortage, over-entry, or pending refill.`,
          snapshot: {
            company: db.company,
            unit: db.unit,
            tankBalance: daySummary.closingBalance,
            meterTotal: activeTank.meterTotal,
            fleetCount: db.fleet.length,
            records: tankRecords.slice(0, 10),
            refills: tankRefills.slice(0, 10),
          },
        }),
        signal: controller.signal,
      });
      const data = (await response.json()) as { answer?: string; error?: string };
      if (!response.ok || !data.answer) {
        setAiError(data.error || 'AI check unavailable right now.');
      } else {
        setAiAdvice(data.answer);
      }
    } catch (err: unknown) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      setAiError(
        isTimeout
          ? 'AI took too long to reply. Please try again.'
          : 'Could not connect to AI server.'
      );
    } finally {
      window.clearTimeout(timer);
      setAiLoading(false);
    }
  };

  const handleExportCsv = () => {
    if (!activeReceipt) return;
    const csv = buildReceiptCsv(activeReceipt, db.unit);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Fuel-${activeTank.id}-${activeReceipt.date}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleShare = () => {
    if (!activeReceipt) return;
    const text = `${activeTank.name}\n${formatReceiptShareText(db.company, activeReceipt, db.unit)}`;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="no-print flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
            {activeTank.name}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Capacity {tankCapacity.toLocaleString()} {abbr} · Meter {formatSixDigitMeter(activeTank.meterTotal)}
            {pendingRefillsCount > 0 ? ` · ${pendingRefillsCount} pending verify` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={aiLoading}
            onClick={() => void handleAiCheck()}
            className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-sky-500/12 px-3.5 py-2 text-xs font-semibold text-sky-600 transition-colors hover:bg-sky-500/20 disabled:opacity-60 dark:text-sky-300"
          >
            {aiLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            AI Check
          </button>

          <label className="relative inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 dark:border-white/[0.1] dark:bg-[#0E1729] dark:text-white">
            <Calendar className="h-4 w-4 text-sky-500 dark:text-sky-400" aria-hidden="true" />
            <span className="tabular-nums">{formatDisplayDate(viewDate)}</span>
            <input
              id="tank-view-date"
              type="date"
              aria-label="Tank date"
              value={viewDate}
              onChange={(e) => handleViewDateChange(e.target.value)}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </label>
        </div>
      </div>

      {/* Multi-Tank Switcher Tabs */}
      {onSelectTank && (
        <TankSwitcherBar
          tanks={tanks}
          selectedTankId={activeTank.id}
          onSelectTank={(id) => {
            resetForm(viewDate);
            setSelectedReceiptDate('');
            onSelectTank(id);
          }}
          unit={db.unit}
          onManageTanks={onManageTanks}
          alertCountsByTank={alertCountsByTank}
        />
      )}

      {/* Compact All-Tanks Overview Strip when 2+ tanks exist */}
      {tanks.length > 1 && onSelectTank && (
        <section
          aria-label="All diesel tanks overview"
          className="no-print grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5"
        >
          {tanks.map((tank) => {
            const sum = getTankDaySummary(db, viewDate, tank.id);
            const st = getTankStatus(sum.closingBalance, tank.capacity);
            const isSelected = tank.id === activeTank.id;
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
                  resetForm(viewDate);
                  setSelectedReceiptDate('');
                  onSelectTank(tank.id);
                }}
                className={`rounded-2xl border p-3 text-left transition-colors ${
                  isSelected
                    ? 'border-sky-500 bg-sky-500/10 dark:bg-sky-500/15'
                    : 'border-slate-200 bg-white hover:border-sky-400/60 dark:border-white/[0.08] dark:bg-[#0D1A30]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                    {tank.name}
                  </span>
                  <Fuel className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                </div>
                <div className="mt-1 font-mono text-sm font-extrabold tabular-nums text-slate-900 dark:text-white">
                  {Math.round(sum.closingBalance).toLocaleString()} {abbr}
                </div>
                <div className="mt-0.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  of {tank.capacity.toLocaleString()} {abbr} · {st.percent}%
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.1]">
                  <div
                    className={`h-full rounded-full transition-all ${barColor}`}
                    style={{ width: `${Math.min(100, Math.max(0, st.percent))}%` }}
                  />
                </div>
              </button>
            );
          })}
        </section>
      )}

      {/* Deterministic Tank Alerts */}
      {tankAlerts.length > 0 && (
        <AlertsStrip
          alerts={tankAlerts}
          onAskAi={() => void handleAiCheck()}
          aiLoading={aiLoading}
        />
      )}

      {/* Inline AI Advice */}
      {(aiAdvice || aiError) && (
        <div
          role={aiError ? 'alert' : 'status'}
          className={`no-print panel flex items-start justify-between gap-3 p-4 text-sm ${
            aiError
              ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-200'
              : 'border-sky-400/25 bg-sky-500/5 text-slate-800 dark:text-slate-100'
          }`}
        >
          <div className="space-y-1">
            <div className="text-xs font-semibold text-sky-600 dark:text-sky-400">
              {aiError ? 'Nahid AI Error' : `Nahid AI${aiConnected ? ' · Live' : ''}`}
            </div>
            <p className="leading-relaxed">{aiError || aiAdvice}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {!aiError && (
              <button
                type="button"
                onClick={onOpenAi}
                className="rounded-lg px-2 py-1 text-xs font-semibold text-sky-600 hover:bg-sky-500/10 dark:text-sky-400"
              >
                Chat
              </button>
            )}
            <button
              type="button"
              aria-label="Dismiss AI check"
              onClick={() => {
                setAiAdvice('');
                setAiError('');
              }}
              className="rounded-lg p-1 text-slate-400 hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Hero Tank Gauge Card for Active Tank */}
      <div className="no-print">
        <TankVisualCard
          key={activeTank.id}
          balance={daySummary.closingBalance}
          capacity={tankCapacity}
          openingBalance={daySummary.openingBalance}
          refillToday={daySummary.newRefill}
          dispensedToday={daySummary.dispensedToday}
          percent={tankStatus.percent}
          level={tankStatus.level}
          unitAbbrLabel={abbr}
          statusLabel={tankStatus.label}
          statusSubtitle={`${activeTank.name} · ${tankStatus.subtitle}`}
          daysLeft={activeRunway?.daysLeft ?? null}
          avgDailyUsage={activeRunway?.avgDailyUsage ?? 0}
          onUpdateCapacity={(nextCap) => onUpdateTankCapacity(nextCap, activeTank.id)}
          onUpdateBalance={
            onUpdateTankBalance
              ? (nextBal) => onUpdateTankBalance(nextBal, activeTank.id)
              : undefined
          }
        />
      </div>

      {/* Main 2-Column Clean Workspace */}
      <div className="no-print grid gap-6 lg:grid-cols-12">
        {/* Left: Add / Edit Refill Form with Live Math Preview & 2-Button Verify Flow */}
        <section
          ref={formRef}
          aria-labelledby="refill-form-title"
          className="panel flex min-w-0 flex-col justify-between p-5 sm:p-6 lg:col-span-5"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 id="refill-form-title" className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {editingId ? `Edit Refill · ${activeTank.name}` : `Add Fuel Refill · ${activeTank.name}`}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Check the math below, then verify to add live or save as pending.
                </p>
              </div>
              {editingId && (
                <button
                  type="button"
                  onClick={() => resetForm(viewDate)}
                  className="shrink-0 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                >
                  Cancel
                </button>
              )}
            </div>

            <div className="space-y-3.5">
              <div>
                <label htmlFor="refill-qty" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Refill Quantity ({db.unit}) *
                </label>
                <div className="flex overflow-hidden rounded-xl border border-slate-300/90 bg-white focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-500/20 dark:border-white/[0.12] dark:bg-[#09101F]">
                  <input
                    id="refill-qty"
                    type="number"
                    min={0}
                    step="0.01"
                    inputMode="decimal"
                    placeholder="12000"
                    value={rfQty}
                    onChange={(e) => setRfQty(e.target.value)}
                    className="min-h-[46px] w-full bg-transparent px-3.5 py-2 font-mono text-base font-bold tabular-nums text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:outline-none dark:text-white"
                  />
                  <span className="flex items-center pr-3.5 font-mono text-xs font-semibold text-slate-400">
                    {abbr}
                  </span>
                </div>

                {/* Live Automatic Addition Preview Strip */}
                <div
                  data-testid="refill-live-preview"
                  className={`mt-2 rounded-xl border px-3 py-2.5 text-xs tabular-nums ${
                    previewOverCapacity
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-200'
                      : hasValidPreviewQty
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                      : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-white/[0.08] dark:bg-[#091326] dark:text-slate-300'
                  }`}
                >
                  {hasValidPreviewQty ? (
                    <div className="space-y-1">
                      <div className="font-mono font-bold">
                        {previewBaseBalance.toLocaleString()} {abbr}
                        {capacitySet ? ` (${previewBasePct}%)` : ''} +{' '}
                        {round2(previewQty).toLocaleString()} {abbr}
                        {capacitySet ? ` (+${previewAddPct}%)` : ''} ={' '}
                        {previewNewTotal.toLocaleString()} {abbr}
                        {capacitySet ? ` (${previewPct}%)` : ''}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px]">
                        {!capacitySet ? (
                          <span>
                            Set your tank capacity above to see exact % full.
                          </span>
                        ) : previewOverCapacity ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              Tank will be 100% full ({round2(previewNewTotal - tankCapacity).toLocaleString()} {abbr} above saved capacity {tankCapacity.toLocaleString()} {abbr}).
                            </span>
                            <button
                              type="button"
                              onClick={() => onUpdateTankCapacity(Math.round(previewNewTotal * 100) / 100, activeTank.id)}
                              className="rounded-md bg-sky-500 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-sky-400"
                            >
                              Set Capacity to {Math.round(previewNewTotal).toLocaleString()}
                            </button>
                          </div>
                        ) : (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              Capacity: {tankCapacity.toLocaleString()} {abbr} — Tank will be {previewPct}% full
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  ) : (
                    <span>
                      Current balance on {formatDisplayDate(rfDate || viewDate)}:{' '}
                      <strong className="font-mono text-slate-900 dark:text-white">
                        {previewBaseBalance.toLocaleString()} {abbr}
                        {capacitySet ? ` (${previewBasePct}%)` : ''}
                      </strong>
                      {capacitySet
                        ? ` of ${tankCapacity.toLocaleString()} ${abbr}. Enter liters added to see the new % full.`
                        : '. Set your tank capacity above first, then enter refill liters.'}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="refill-date" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Date
                  </label>
                  <input
                    id="refill-date"
                    type="date"
                    value={rfDate}
                    onChange={(e) => setRfDate(e.target.value)}
                    className="field font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="refill-time" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Time
                  </label>
                  <input
                    id="refill-time"
                    type="time"
                    value={rfTime}
                    onChange={(e) => setRfTime(e.target.value)}
                    className="field font-mono text-xs"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="refill-supplier" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Supplier / Tanker (optional)
                </label>
                <input
                  id="refill-supplier"
                  type="text"
                  placeholder="e.g. Padma Oil / Tanker 04"
                  value={rfSupplier}
                  onChange={(e) => setRfSupplier(e.target.value)}
                  className="field"
                />
              </div>

              <div>
                <label htmlFor="refill-remarks" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Challan / Note (optional)
                </label>
                <input
                  id="refill-remarks"
                  type="text"
                  placeholder="Delivery slip number or note"
                  value={rfRemarks}
                  onChange={(e) => setRfRemarks(e.target.value)}
                  className="field"
                />
              </div>
            </div>
          </div>

          <div className="mt-5 space-y-2.5">
            {rfErr && (
              <p role="alert" className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-300">
                {rfErr}
              </p>
            )}
            {rfSuccess && (
              <p role="status" className="rounded-xl bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                {rfSuccess}
              </p>
            )}

            <button
              type="button"
              onClick={() => handleSubmitRefill(true)}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-emerald-400"
            >
              <ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />
              {editingId ? 'Update & Verify Now' : 'Verify & Add Now'}
            </button>

            <button
              type="button"
              onClick={() => handleSubmitRefill(false)}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-bold text-amber-800 transition-colors hover:bg-amber-500/20 dark:text-amber-300"
            >
              <Clock className="h-4 w-4" aria-hidden="true" />
              {editingId
                ? editingVerified
                  ? 'Save as Pending (Unverify)'
                  : 'Update as Pending'
                : 'Save as Pending (Verify Later)'}
            </button>
          </div>
        </section>

        {/* Right: Balance Breakdown + Refill History */}
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-7">
          <section aria-labelledby="tank-summary-title" className="panel p-5 sm:p-6">
            <h2 id="tank-summary-title" className="mb-4 font-display text-base font-bold text-slate-900 dark:text-white">
              Balance Summary · {activeTank.name} · {formatDisplayDate(viewDate)}
            </h2>

            <dl className={`grid grid-cols-2 gap-3 text-sm ${pendingForDay > 0 ? 'sm:grid-cols-5' : 'sm:grid-cols-4'}`}>
              <div className="panel-soft p-3.5">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Before Today</dt>
                <dd data-testid="summary-opening" className="mt-1 font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {daySummary.openingBalance.toLocaleString()} {abbr}
                </dd>
                {capacitySet && (
                  <div className="mt-0.5 font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {openPct}% full
                  </div>
                )}
              </div>
              <div className="panel-soft p-3.5">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">+ Refill</dt>
                <dd data-testid="summary-refill" className="mt-1 font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {daySummary.newRefill.toLocaleString()} {abbr}
                </dd>
                {capacitySet && (
                  <div className="mt-0.5 font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    {daySummary.newRefill > 0 ? `+${refillPct}%` : '0%'}
                  </div>
                )}
              </div>
              {pendingForDay > 0 && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5">
                  <dt className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">Pending</dt>
                  <dd data-testid="summary-pending" className="mt-1 font-mono font-bold tabular-nums text-amber-800 dark:text-amber-200">
                    {pendingForDay.toLocaleString()} {abbr}
                  </dd>
                  <div className="mt-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                    Verify pending
                  </div>
                </div>
              )}
              <div className="panel-soft p-3.5">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">- Used Today</dt>
                <dd data-testid="summary-dispensed" className="mt-1 font-mono font-bold tabular-nums text-sky-600 dark:text-sky-400">
                  {daySummary.dispensedToday.toLocaleString()} {abbr}
                </dd>
                {capacitySet && (
                  <div className="mt-0.5 font-mono text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                    {daySummary.dispensedToday > 0 ? `-${usedPct}%` : '0%'}
                  </div>
                )}
              </div>
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
                <dt className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">= Left Now</dt>
                <dd data-testid="summary-closing" className="mt-1 font-mono font-extrabold tabular-nums text-slate-900 dark:text-white">
                  {daySummary.closingBalance.toLocaleString()} {abbr}
                </dd>
                {capacitySet && (
                  <div className="mt-0.5 font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                    {closePct}% full
                  </div>
                )}
              </div>
            </dl>
            <p className="mt-3 text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {capacitySet ? (
                <>
                  Today: <strong className="font-mono text-slate-800 dark:text-slate-100">{openPct}%</strong>
                  {daySummary.newRefill > 0 && (
                    <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                      {' '}+ {refillPct}%
                    </span>
                  )}
                  {daySummary.dispensedToday > 0 && (
                    <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                      {' '}- {usedPct}%
                    </span>
                  )}
                  {' '}= <strong className="font-mono text-emerald-700 dark:text-emerald-300">{closePct}% full</strong>
                  {' · '}
                </>
              ) : null}
              Available:{' '}
              <strong data-testid="summary-available" className="text-slate-800 dark:text-slate-200">
                {daySummary.totalAvailable.toLocaleString()} {abbr}
              </strong>
              {pendingForDay > 0 && (
                <span>
                  {' · '}
                  <span className="font-semibold text-amber-600 dark:text-amber-300">
                    {pendingForDay.toLocaleString()} {abbr} waiting for slip verification
                  </span>
                </span>
              )}
            </p>
          </section>

          <section aria-labelledby="refill-history-title" className="panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-4 dark:border-white/[0.07]">
              <h2 id="refill-history-title" className="font-display text-base font-bold text-slate-900 dark:text-white">
                Refill History · {activeTank.name}
              </h2>
              {sortedRefills.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllHistory((prev) => !prev)}
                  className="text-xs font-semibold text-sky-600 hover:text-sky-500 dark:text-sky-400"
                >
                  {showAllHistory ? 'Show less' : `View all (${sortedRefills.length})`}
                </button>
              )}
            </div>

            {sortedRefills.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No refills saved for {activeTank.name} yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                {visibleRefills.map((refill) => {
                  const isConfirming = confirmDeleteId === refill.id;
                  const isVerified = refill.verified !== false;
                  return (
                    <li
                      key={refill.id}
                      className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 ${
                        editingId === refill.id ? 'bg-sky-500/8' : ''
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`font-mono text-sm font-bold tabular-nums ${
                              isVerified
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            +{refill.qty.toLocaleString()} {abbr}
                          </span>
                          <span className="text-sm font-semibold text-slate-900 dark:text-white">
                            {refill.supplier || 'Diesel Refill'}
                          </span>
                        </div>

                        {/* Clear plain-text documentation line required for future audit */}
                        <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                          {isVerified ? (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              {refill.qty.toLocaleString()} {abbr} added · Verified
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-300">
                              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                              {refill.qty.toLocaleString()} {abbr} · Pending verification
                            </span>
                          )}
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {formatDisplayDate(refill.date)} · {formatDisplayTime(refill.time)}
                            {refill.remarks ? ` · ${refill.remarks}` : ''}
                          </span>
                        </div>
                      </div>

                      {isConfirming ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleConfirmDelete(refill)}
                            className="min-h-[34px] rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-500"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[34px] rounded-lg border border-slate-200 px-3 text-xs text-slate-600 dark:border-white/[0.1] dark:text-slate-300"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1">
                          {!isVerified && onVerifyRefill && (
                            <button
                              type="button"
                              onClick={() => handleQuickVerify(refill)}
                              className="mr-1 inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-emerald-500 px-3 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              Verify
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Edit refill from ${formatDisplayDate(refill.date)}`}
                            title="Edit refill"
                            onClick={() => handleStartEdit(refill)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-sky-500/10 hover:text-sky-600 dark:text-slate-400 dark:hover:text-sky-300"
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete refill from ${formatDisplayDate(refill.date)}`}
                            title="Delete refill"
                            onClick={() => setConfirmDeleteId(refill.id)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-rose-500/10 hover:text-rose-500 dark:text-slate-400"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      {/* Bilingual Office Evening Report */}
      <OfficeReportCard
        db={db}
        date={viewDate}
        defaultTankId={activeTank.id}
        defaultLang="bn"
      />

      {/* Daily Receipt Card (Active Tank) */}
      <section className="panel space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            {dailyReceiptTitle} · {activeTank.name}
          </h2>
          {tankRecords.length > 0 && (
            <select
              aria-label="Select receipt date"
              value={activeReceipt?.date ?? ''}
              onChange={(e) => setSelectedReceiptDate(e.target.value)}
              className="no-print rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 dark:border-white/[0.1] dark:bg-[#09101F] dark:text-white"
            >
              {tankRecords.map((rec) => (
                <option key={rec.date} value={rec.date}>
                  {formatDisplayDate(rec.date)}
                </option>
              ))}
            </select>
          )}
        </div>

        {activeReceipt ? (
          <>
            <div className="panel-soft grid grid-cols-2 gap-4 p-4 text-xs sm:grid-cols-4">
              <div>
                <div className="text-slate-500 dark:text-slate-400">Prev Meter</div>
                <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                  {formatSixDigitMeter(activeReceipt.prevMeter)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Today Meter</div>
                <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-sky-600 dark:text-sky-400">
                  {formatSixDigitMeter(activeReceipt.todayMeter)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Dispensed</div>
                <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {activeReceipt.dispensed.toLocaleString()} {abbr}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Closing Tank</div>
                <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                  {activeReceipt.closeTank.toLocaleString()} {abbr}
                </div>
              </div>
            </div>

            <div className="no-print flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-400"
              >
                <FileDown className="h-4 w-4" aria-hidden="true" />
                {printLabel}
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/[0.1] dark:text-slate-200 dark:hover:bg-white/[0.06]"
              >
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                {csvLabel}
              </button>
              <button
                type="button"
                onClick={handleShare}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/[0.1] dark:text-slate-200 dark:hover:bg-white/[0.06]"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-500" aria-hidden="true" /> : <Share2 className="h-4 w-4" aria-hidden="true" />}
                {copied ? copiedLabel : shareLabel}
              </button>
            </div>
          </>
        ) : (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Save a daily entry for {activeTank.name} to generate its receipt.
          </p>
        )}
      </section>
    </div>
  );
}
