import { useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  FileDown,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Save,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { DB, Refill } from '../types/fuel';
import {
  buildReceiptCsv,
  formatDisplayDate,
  formatDisplayTime,
  formatReceiptShareText,
  getEffectiveTankCapacity,
  getTankDaySummary,
  getTankStatus,
  round2,
  unitAbbr,
} from '../utils/fuelLogic';
import { TankVisualCard } from './TankVisualCard';

export interface RefillInput {
  date: string;
  time: string;
  qty: number;
  supplier: string;
  remarks: string;
}

interface TankReceiptViewProps {
  db: DB;
  today: string;
  aiConnected: boolean;
  onAddRefill: (entry: RefillInput) => void;
  onUpdateRefill: (id: string, entry: RefillInput) => void;
  onDeleteRefill: (id: string) => void;
  onUpdateTankCapacity: (capacity: number) => void;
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
  onUpdateTankCapacity,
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
  const daySummary = useMemo(() => getTankDaySummary(db, viewDate), [db, viewDate]);
  const tankCapacity = useMemo(() => getEffectiveTankCapacity(db), [db]);
  const tankStatus = useMemo(
    () => getTankStatus(daySummary.closingBalance, tankCapacity),
    [daySummary.closingBalance, tankCapacity]
  );

  const sortedRefills = useMemo(() => {
    return [...db.refills].sort((a, b) => {
      const dateCmp = b.date.localeCompare(a.date);
      if (dateCmp !== 0) return dateCmp;
      return (b.time ?? '').localeCompare(a.time ?? '');
    });
  }, [db.refills]);

  const visibleRefills = showAllHistory ? sortedRefills : sortedRefills.slice(0, 5);
  const activeReceipt =
    db.records.find((r) => r.date === selectedReceiptDate) ??
    db.records.find((r) => r.date === viewDate) ??
    db.records[0];

  const handleViewDateChange = (nextDate: string) => {
    if (!nextDate) return;
    setViewDate(nextDate);
    if (!editingId) setRfDate(nextDate);
  };

  const resetForm = (targetDate = viewDate) => {
    setEditingId(null);
    setRfQty('');
    setRfDate(targetDate);
    setRfTime(getNowTimeHHMM());
    setRfSupplier('');
    setRfRemarks('');
    setRfErr('');
  };

  const handleSubmitRefill = () => {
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
      date: rfDate,
      time: rfTime || getNowTimeHHMM(),
      qty: round2(qty),
      supplier: rfSupplier.trim(),
      remarks: rfRemarks.trim(),
    };

    if (editingId) {
      onUpdateRefill(editingId, payload);
      setViewDate(payload.date);
      setRfSuccess(
        `Updated refill (${payload.qty.toLocaleString()} ${abbr}).`
      );
      resetForm(payload.date);
    } else {
      onAddRefill(payload);
      setViewDate(payload.date);
      setRfSuccess(
        `Saved ${payload.qty.toLocaleString()} ${abbr} refill for ${formatDisplayDate(payload.date)}.`
      );
      resetForm(payload.date);
    }
  };

  const handleStartEdit = (refill: Refill) => {
    setRfErr('');
    setRfSuccess('');
    setConfirmDeleteId(null);
    setEditingId(refill.id);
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
    setRfSuccess(`Deleted ${refill.qty.toLocaleString()} ${abbr} refill.`);
  };

  const handleAiCheck = async () => {
    setAiError('');
    setAiLoading(true);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 28000);
    try {
      const response = await fetch('/api/fuel-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'auto',
          question: `Check tank status for ${viewDate}: opening ${daySummary.openingBalance} ${abbr}, refill ${daySummary.newRefill} ${abbr}, used ${daySummary.dispensedToday} ${abbr}, closing ${daySummary.closingBalance} ${abbr} of ${tankCapacity} ${abbr} (${tankStatus.percent}%). Reply in 2 short sentences.`,
          snapshot: {
            company: db.company,
            unit: db.unit,
            tankBalance: daySummary.closingBalance,
            meterTotal: db.meterTotal,
            fleetCount: db.fleet.length,
            records: db.records.slice(0, 10),
            refills: db.refills.slice(0, 10),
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
    link.download = `Fuel-${activeReceipt.date}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleShare = () => {
    if (!activeReceipt) return;
    const text = formatReceiptShareText(db.company, activeReceipt, db.unit);
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      {/* Simple Page Header */}
      <div className="no-print flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
            Tank
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Next day&apos;s opening balance updates automatically.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={aiLoading}
            onClick={() => void handleAiCheck()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-sky-500/12 px-3.5 py-2 text-xs font-semibold text-sky-600 transition-colors hover:bg-sky-500/20 disabled:opacity-60 dark:text-sky-300"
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

      {/* Inline AI Advice (only when tapped) */}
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
          <div className="flex items-center gap-1 shrink-0">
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

      {/* Calm Single Hero Tank Gauge Card */}
      <div className="no-print">
        <TankVisualCard
          balance={daySummary.closingBalance}
          capacity={tankCapacity}
          dispensedToday={daySummary.dispensedToday}
          percent={tankStatus.percent}
          level={tankStatus.level}
          unitAbbrLabel={abbr}
          statusLabel={tankStatus.label}
          statusSubtitle={tankStatus.subtitle}
          onUpdateCapacity={onUpdateTankCapacity}
        />
      </div>

      {/* Main 2-Column Clean Workspace */}
      <div className="no-print grid gap-6 lg:grid-cols-12">
        {/* Left: Simple Add / Edit Refill Form */}
        <section
          ref={formRef}
          aria-labelledby="refill-form-title"
          className="panel flex min-w-0 flex-col justify-between p-5 sm:p-6 lg:col-span-5"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 id="refill-form-title" className="font-display text-base font-bold text-slate-900 dark:text-white">
                {editingId ? 'Edit Refill' : 'Add Fuel Refill'}
              </h2>
              {editingId && (
                <button
                  type="button"
                  onClick={() => resetForm(viewDate)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                >
                  Cancel
                </button>
              )}
            </div>

            <div className="space-y-3.5">
              <div>
                <label htmlFor="refill-qty" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Quantity ({db.unit}) *
                </label>
                <div className="flex overflow-hidden rounded-xl border border-slate-300/90 bg-white focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-500/20 dark:border-white/[0.12] dark:bg-[#09101F]">
                  <input
                    id="refill-qty"
                    type="number"
                    min={0}
                    step="0.01"
                    inputMode="decimal"
                    placeholder="20000"
                    value={rfQty}
                    onChange={(e) => setRfQty(e.target.value)}
                    className="min-h-[46px] w-full bg-transparent px-3.5 py-2 font-mono text-base font-bold tabular-nums text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:outline-none dark:text-white"
                  />
                  <span className="flex items-center pr-3.5 font-mono text-xs font-semibold text-slate-400">
                    {abbr}
                  </span>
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
                  Supplier (optional)
                </label>
                <input
                  id="refill-supplier"
                  type="text"
                  placeholder="e.g. Petronas"
                  value={rfSupplier}
                  onChange={(e) => setRfSupplier(e.target.value)}
                  className="field"
                />
              </div>

              <div>
                <label htmlFor="refill-remarks" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Note (optional)
                </label>
                <input
                  id="refill-remarks"
                  type="text"
                  placeholder="Tanker delivery note"
                  value={rfRemarks}
                  onChange={(e) => setRfRemarks(e.target.value)}
                  className="field"
                />
              </div>
            </div>
          </div>

          <div className="mt-5 space-y-3">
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
              onClick={handleSubmitRefill}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-emerald-400"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {editingId ? 'Update Refill' : 'Save Refill'}
            </button>
          </div>
        </section>

        {/* Right: Clean Balance Breakdown + Refill History */}
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-7">
          <section aria-labelledby="tank-summary-title" className="panel p-5 sm:p-6">
            <h2 id="tank-summary-title" className="mb-4 font-display text-base font-bold text-slate-900 dark:text-white">
              Balance Summary · {formatDisplayDate(viewDate)}
            </h2>

            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div className="panel-soft p-3.5">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Opening</dt>
                <dd data-testid="summary-opening" className="mt-1 font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {daySummary.openingBalance.toLocaleString()} {abbr}
                </dd>
              </div>
              <div className="panel-soft p-3.5">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">+ Refill</dt>
                <dd data-testid="summary-refill" className="mt-1 font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {daySummary.newRefill.toLocaleString()} {abbr}
                </dd>
              </div>
              <div className="panel-soft p-3.5">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">- Used</dt>
                <dd data-testid="summary-dispensed" className="mt-1 font-mono font-bold tabular-nums text-sky-600 dark:text-sky-400">
                  {daySummary.dispensedToday.toLocaleString()} {abbr}
                </dd>
              </div>
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
                <dt className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">= Closing</dt>
                <dd data-testid="summary-closing" className="mt-1 font-mono font-extrabold tabular-nums text-slate-900 dark:text-white">
                  {daySummary.closingBalance.toLocaleString()} {abbr}
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Total available: <strong data-testid="summary-available" className="text-slate-800 dark:text-slate-200">{daySummary.totalAvailable.toLocaleString()} {abbr}</strong>
            </p>
          </section>

          <section aria-labelledby="refill-history-title" className="panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-4 dark:border-white/[0.07]">
              <h2 id="refill-history-title" className="font-display text-base font-bold text-slate-900 dark:text-white">
                Refill History
              </h2>
              {sortedRefills.length > 5 && (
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
                No refills saved yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                {visibleRefills.map((refill) => {
                  const isConfirming = confirmDeleteId === refill.id;
                  return (
                    <li
                      key={refill.id}
                      className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 ${
                        editingId === refill.id ? 'bg-sky-500/8' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                            +{refill.qty.toLocaleString()} {abbr}
                          </span>
                          <span className="text-sm font-semibold text-slate-900 dark:text-white">
                            {refill.supplier || 'Refill'}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatDisplayDate(refill.date)} · {formatDisplayTime(refill.time)}
                          {refill.remarks ? ` · ${refill.remarks}` : ''}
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

      {/* Simple Daily Receipt Card */}
      <section className="panel space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            {dailyReceiptTitle}
          </h2>
          {db.records.length > 0 && (
            <select
              aria-label="Select receipt date"
              value={activeReceipt?.date ?? ''}
              onChange={(e) => setSelectedReceiptDate(e.target.value)}
              className="no-print rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 dark:border-white/[0.1] dark:bg-[#09101F] dark:text-white"
            >
              {db.records.map((rec) => (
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
                <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                  {activeReceipt.prevMeter}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Today Meter</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-sky-600 dark:text-sky-400 tabular-nums">
                  {activeReceipt.todayMeter}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Dispensed</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {activeReceipt.dispensed.toLocaleString()} {abbr}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Closing Tank</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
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
            Save a daily entry to generate your receipt.
          </p>
        )}
      </section>
    </div>
  );
}
