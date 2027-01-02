import { useId, useState } from 'react';
import { AlertTriangle, Check, Pencil, TrendingDown, TrendingUp, X } from 'lucide-react';
import { computePercentOfCapacity, type TankStatusLevel } from '../utils/fuelLogic';

interface TankVisualCardProps {
  balance: number;
  capacity: number;
  openingBalance?: number;
  refillToday?: number;
  dispensedToday: number;
  percent: number;
  level: TankStatusLevel;
  unitAbbrLabel: string;
  statusLabel: string;
  statusSubtitle: string;
  onUpdateCapacity: (nextCapacity: number) => void;
  onUpdateBalance?: (nextBalance: number) => { appliedBalance: number; clamped: boolean } | void;
  daysLeft?: number | null;
  avgDailyUsage?: number;
}

const LIQUID_TONE: Record<
  TankStatusLevel,
  { top: string; bottom: string; wave: string; badge: string; text: string }
> = {
  normal: {
    top: '#34D399',
    bottom: '#059669',
    wave: '#6EE7B7',
    badge: 'text-emerald-600 dark:text-emerald-400',
    text: 'text-emerald-700 dark:text-emerald-300',
  },
  low: {
    top: '#FBBF24',
    bottom: '#D97706',
    wave: '#FDE68A',
    badge: 'text-amber-600 dark:text-amber-400',
    text: 'text-amber-700 dark:text-amber-300',
  },
  critical: {
    top: '#FB7185',
    bottom: '#E11D48',
    wave: '#FDA4AF',
    badge: 'text-rose-600 dark:text-rose-400',
    text: 'text-rose-700 dark:text-rose-300',
  },
};

export function TankVisualCard({
  balance,
  capacity,
  openingBalance,
  refillToday = 0,
  dispensedToday,
  percent,
  level,
  unitAbbrLabel,
  statusLabel,
  statusSubtitle,
  onUpdateCapacity,
  onUpdateBalance,
  daysLeft = null,
  avgDailyUsage = 0,
}: TankVisualCardProps) {
  const uid = useId().replace(/:/g, '');
  const clipId = `diesel-tank-clip-${uid}`;
  const liquidGradId = `diesel-liquid-grad-${uid}`;
  const metalGradId = `diesel-metal-grad-${uid}`;
  const glassShineId = `diesel-glass-shine-${uid}`;

  const capacitySet = capacity > 0;
  const [editingCap, setEditingCap] = useState(!capacitySet);
  const [capInput, setCapInput] = useState(capacitySet ? String(capacity) : '');
  const [capError, setCapError] = useState('');

  const [editingBal, setEditingBal] = useState(false);
  const [balInput, setBalInput] = useState(String(balance));
  const [balError, setBalError] = useState('');
  const [balNotice, setBalNotice] = useState('');

  const overCapacity = capacitySet && balance > capacity;
  const tone = !capacitySet
    ? {
        top: '#64748B',
        bottom: '#475569',
        wave: '#94A3B8',
        badge: 'text-sky-600 dark:text-sky-400',
        text: 'text-slate-700 dark:text-slate-300',
      }
    : overCapacity
    ? LIQUID_TONE.normal
    : LIQUID_TONE[level];

  // Always cap displayed tank percentage cleanly at 0%–100% (never 200% or 300%).
  const displayPct = capacitySet ? computePercentOfCapacity(Math.max(0, balance), capacity) : 0;
  const clampedPct = Math.max(0, Math.min(100, displayPct));
  const openPct =
    capacitySet && openingBalance !== undefined
      ? computePercentOfCapacity(Math.max(0, openingBalance), capacity)
      : null;
  const refillPct = capacitySet ? computePercentOfCapacity(refillToday, capacity) : 0;
  const usedPct = capacitySet ? computePercentOfCapacity(dispensedToday, capacity) : 0;

  // Interior liquid window geometry inside viewBox="0 0 132 152"
  const windowTop = 28;
  const windowHeight = 96;
  const windowBottom = windowTop + windowHeight;
  const fillHeight = (clampedPct / 100) * windowHeight;
  const liquidY = windowBottom - fillHeight;
  const remainingCap = capacitySet ? Math.max(0, Math.round((capacity - balance) * 100) / 100) : 0;

  const parsedCapPreview = Number(capInput);
  const hasValidCapPreview = capInput.trim() !== '' && Number.isFinite(parsedCapPreview) && parsedCapPreview >= 100;
  const capPreviewPct = hasValidCapPreview
    ? computePercentOfCapacity(Math.max(0, balance), parsedCapPreview)
    : 0;

  const parsedBalPreview = Number(balInput);
  const hasValidBalPreview = balInput.trim() !== '' && Number.isFinite(parsedBalPreview) && parsedBalPreview >= 0;
  const balPreviewPct = hasValidBalPreview && capacitySet
    ? computePercentOfCapacity(Math.max(0, parsedBalPreview), capacity)
    : 0;

  const handleSaveCapacity = () => {
    setCapError('');
    const parsed = Number(capInput);
    if (!Number.isFinite(parsed) || parsed < 100) {
      setCapError('Enter your tank capacity (min 100 — e.g. 12000, 50000, 100000).');
      return;
    }
    onUpdateCapacity(Math.round(parsed * 100) / 100);
    setEditingCap(false);
  };

  const handleSaveBalance = () => {
    if (!onUpdateBalance) return;
    setBalError('');
    setBalNotice('');
    const parsed = Number(balInput);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setBalError('Enter a valid non-negative balance.');
      return;
    }
    const result = onUpdateBalance(Math.round(parsed * 100) / 100);
    if (result && result.clamped) {
      setBalNotice(
        `Set opening seed to 0. Live balance is ${result.appliedBalance.toLocaleString()} ${unitAbbrLabel} because verified refills already exceed your entry.`
      );
    }
    setEditingBal(false);
  };

  return (
    <div className="panel flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      {/* Left: Realistic Visual Diesel Tank + Live Balance & Direct Edit */}
      <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-5">
        <div
          className="relative flex h-[156px] w-[136px] shrink-0 items-center justify-center self-center sm:self-auto"
          data-testid="visual-diesel-tank"
          aria-label={capacitySet ? `Diesel tank level ${clampedPct} percent` : 'Set tank capacity'}
        >
          <svg
            viewBox="0 0 132 152"
            className="h-full w-full drop-shadow-[0_8px_18px_rgba(15,23,42,0.28)]"
            role="img"
            aria-label={capacitySet ? `Fuel level ${clampedPct}%` : 'Tank capacity not set'}
          >
            <defs>
              <linearGradient id={metalGradId} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#334155" />
                <stop offset="22%" stopColor="#64748B" />
                <stop offset="50%" stopColor="#475569" />
                <stop offset="85%" stopColor="#1E293B" />
                <stop offset="100%" stopColor="#0F172A" />
              </linearGradient>

              <linearGradient id={liquidGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={tone.top} stopOpacity="0.96" />
                <stop offset="100%" stopColor={tone.bottom} stopOpacity="1" />
              </linearGradient>

              <linearGradient id={glassShineId} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.24" />
                <stop offset="18%" stopColor="#FFFFFF" stopOpacity="0.06" />
                <stop offset="65%" stopColor="#000000" stopOpacity="0" />
                <stop offset="100%" stopColor="#000000" stopOpacity="0.18" />
              </linearGradient>

              <clipPath id={clipId}>
                <rect x="20" y={windowTop} width="76" height={windowHeight} rx="10" />
              </clipPath>
            </defs>

            <ellipse cx="58" cy="144" rx="44" ry="5" fill="#0F172A" fillOpacity="0.28" />
            <rect x="28" y="130" width="9" height="14" rx="2" fill="#334155" />
            <rect x="79" y="130" width="9" height="14" rx="2" fill="#334155" />
            <rect x="24" y="140" width="17" height="4" rx="1.5" fill="#1E293B" />
            <rect x="75" y="140" width="17" height="4" rx="1.5" fill="#1E293B" />
            <rect x="48" y="8" width="20" height="9" rx="2" fill="#475569" />
            <rect x="45" y="5" width="26" height="5" rx="2" fill="#64748B" />
            <rect x="82" y="10" width="5" height="10" rx="1.5" fill="#475569" />

            <rect
              x="12"
              y="16"
              width="92"
              height="118"
              rx="20"
              fill={`url(#${metalGradId})`}
              stroke="#94A3B8"
              strokeOpacity="0.35"
              strokeWidth="1.5"
            />

            <rect
              x="20"
              y={windowTop}
              width="76"
              height={windowHeight}
              rx="10"
              fill="#0B1220"
              stroke="#CBD5E1"
              strokeOpacity="0.22"
              strokeWidth="1.2"
            />

            <g clipPath={`url(#${clipId})`}>
              {capacitySet && clampedPct > 0 && (
                <>
                  <rect
                    x="18"
                    y={liquidY}
                    width="80"
                    height={fillHeight + 12}
                    fill={`url(#${liquidGradId})`}
                    className="transition-[y,height] duration-500 ease-out"
                  />
                  <path
                    d={`M 18 ${liquidY} Q 37 ${liquidY - 4} 58 ${liquidY} T 98 ${liquidY} L 98 ${liquidY + 8} L 18 ${liquidY + 8} Z`}
                    fill={tone.wave}
                    fillOpacity="0.55"
                    className="transition-all duration-500 ease-out"
                  />
                  {clampedPct >= 20 && (
                    <>
                      <circle cx="34" cy={Math.min(windowBottom - 8, liquidY + 14)} r="2.2" fill="#FFFFFF" fillOpacity="0.28" />
                      <circle cx="72" cy={Math.min(windowBottom - 14, liquidY + 24)} r="1.8" fill="#FFFFFF" fillOpacity="0.22" />
                    </>
                  )}
                </>
              )}
              <line x1="20" y1={windowTop + 24} x2="96" y2={windowTop + 24} stroke="#FFFFFF" strokeOpacity="0.12" strokeDasharray="3 3" />
              <line x1="20" y1={windowTop + 48} x2="96" y2={windowTop + 48} stroke="#FFFFFF" strokeOpacity="0.16" strokeDasharray="3 3" />
              <line x1="20" y1={windowTop + 72} x2="96" y2={windowTop + 72} stroke="#FFFFFF" strokeOpacity="0.12" strokeDasharray="3 3" />
              <rect x="20" y={windowTop} width="76" height={windowHeight} fill={`url(#${glassShineId})`} />
            </g>

            <rect
              x="29"
              y="60"
              width="58"
              height="32"
              rx="8"
              fill="#07101F"
              fillOpacity="0.78"
              stroke="#FFFFFF"
              strokeOpacity="0.22"
              strokeWidth="1"
            />
            <text
              x="58"
              y="77"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize={capacitySet ? '15' : '11'}
              fontWeight="800"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            >
              {capacitySet ? `${clampedPct}%` : 'SETUP'}
            </text>
            <text
              x="58"
              y="88"
              textAnchor="middle"
              fill="#CBD5E1"
              fontSize="7"
              fontWeight="700"
              letterSpacing="0.8"
            >
              {!capacitySet ? 'CAP' : 'FULL'}
            </text>

            <g fill="#94A3B8" fontSize="8" fontWeight="700" fontFamily="ui-monospace, monospace">
              <line x1="106" y1={windowTop + 2} x2="112" y2={windowTop + 2} stroke="#94A3B8" strokeWidth="1.2" />
              <text x="114" y={windowTop + 5}>100</text>
              <line x1="106" y1={windowTop + 24} x2="110" y2={windowTop + 24} stroke="#94A3B8" strokeWidth="1" />
              <text x="114" y={windowTop + 27}>75</text>
              <line x1="106" y1={windowTop + 48} x2="112" y2={windowTop + 48} stroke="#94A3B8" strokeWidth="1.2" />
              <text x="114" y={windowTop + 51}>50</text>
              <line x1="106" y1={windowTop + 72} x2="110" y2={windowTop + 72} stroke="#94A3B8" strokeWidth="1" />
              <text x="114" y={windowTop + 75}>25</text>
              <line x1="106" y1={windowBottom - 2} x2="112" y2={windowBottom - 2} stroke="#94A3B8" strokeWidth="1.2" />
              <text x="114" y={windowBottom + 1}>0%</text>
            </g>
          </svg>
        </div>

        {/* Live Balance Readout + Direct Edit + Today's % Change */}
        <div className="min-w-0 space-y-1.5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Current Tank Fuel
          </div>

          {editingBal ? (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <input
                  id="tank-balance-input"
                  type="number"
                  min={0}
                  step="1"
                  aria-label="Current tank fuel balance"
                  value={balInput}
                  onChange={(e) => setBalInput(e.target.value)}
                  className="field min-h-[38px] max-w-[150px] py-1 font-mono text-sm font-bold tabular-nums"
                />
                <button
                  type="button"
                  onClick={handleSaveBalance}
                  aria-label="Save current tank balance"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingBal(false);
                    setBalError('');
                    setBalInput(String(balance));
                  }}
                  aria-label="Cancel balance edit"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              {hasValidBalPreview && (
                <p className="font-mono text-[11px] font-semibold tabular-nums text-sky-600 dark:text-sky-300">
                  = {parsedBalPreview.toLocaleString('en-US')} {unitAbbrLabel}
                  {capacitySet ? ` · ${balPreviewPct}% of ${capacity.toLocaleString('en-US')} ${unitAbbrLabel}` : ''}
                </p>
              )}
              {balError && <p className="text-[11px] text-rose-500">{balError}</p>}
            </div>
          ) : (
            <div className="flex flex-wrap items-baseline gap-2.5">
              <div
                data-testid="tank-current-balance"
                className="font-display text-3xl font-extrabold leading-tight tracking-tight tabular-nums text-slate-900 dark:text-white sm:text-4xl"
              >
                {balance.toLocaleString()}{' '}
                <span className="text-lg font-semibold text-slate-400">{unitAbbrLabel}</span>
              </div>
              {onUpdateBalance && (
                <button
                  type="button"
                  onClick={() => {
                    setBalInput(String(Math.max(0, balance)));
                    setBalError('');
                    setBalNotice('');
                    setEditingBal(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-sky-500/12 px-2.5 py-1 text-xs font-semibold text-sky-600 hover:bg-sky-500/20 dark:text-sky-300"
                >
                  <Pencil className="h-3 w-3" aria-hidden="true" />
                  Edit Balance
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span data-testid="tank-status-label" className={`font-bold ${tone.badge}`}>
              {!capacitySet ? 'Set Capacity' : overCapacity ? 'Full (100%)' : statusLabel}
            </span>
            <span className="text-slate-400" aria-hidden="true">·</span>
            <span className="text-slate-500 dark:text-slate-400">
              {capacitySet
                ? overCapacity
                  ? `100% Full · Saved capacity: ${capacity.toLocaleString()} ${unitAbbrLabel}`
                  : `${clampedPct}% of ${capacity.toLocaleString()} ${unitAbbrLabel}`
                : statusSubtitle}
            </span>
          </div>

          {/* Instant Daily % Movement Readout */}
          {capacitySet && (dispensedToday > 0 || refillToday > 0) && (
            <div className="flex flex-wrap items-center gap-3 pt-0.5 font-mono text-xs tabular-nums">
              {openPct !== null && (
                <span className="text-slate-500 dark:text-slate-400">
                  {openPct}% → <strong className="text-slate-900 dark:text-white">{clampedPct}%</strong>
                </span>
              )}
              {refillToday > 0 && (
                <span className="inline-flex items-center gap-1 font-bold text-emerald-600 dark:text-emerald-400">
                  <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                  +{refillPct}% refill
                </span>
              )}
              {dispensedToday > 0 && (
                <span className="inline-flex items-center gap-1 font-bold text-amber-600 dark:text-amber-400">
                  <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                  -{usedPct}% used today
                </span>
              )}
            </div>
          )}

          {overCapacity && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-sky-500/30 bg-sky-500/8 px-3 py-2 text-xs text-slate-700 dark:text-sky-100">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-sky-500" aria-hidden="true" />
              <span>
                You have {balance.toLocaleString()} {unitAbbrLabel}, above saved capacity ({capacity.toLocaleString()} {unitAbbrLabel}).
              </span>
              <button
                type="button"
                onClick={() => {
                  const target = Math.max(100, Math.round(balance * 100) / 100);
                  onUpdateCapacity(target);
                  setCapInput(String(target));
                  setEditingCap(false);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-sky-500 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-sky-400"
              >
                Set Capacity to {Math.round(balance).toLocaleString()} {unitAbbrLabel}
              </button>
            </div>
          )}
          {balNotice && (
            <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
              {balNotice}
            </p>
          )}
        </div>
      </div>

      {/* Right: Key Facts + User-Defined Capacity Editor */}
      <div className="flex flex-col gap-3 border-t border-slate-200/80 pt-4 sm:min-w-[250px] sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0 dark:border-white/[0.08]">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400">Used today</span>
          <strong
            data-testid="tank-dispensed-today"
            className="font-mono font-bold tabular-nums text-sky-600 dark:text-sky-400"
          >
            {dispensedToday.toLocaleString()} {unitAbbrLabel}
            {capacitySet && dispensedToday > 0 ? ` (-${usedPct}%)` : ''}
          </strong>
        </div>

        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400">Empty space</span>
          <strong className="font-mono font-bold tabular-nums text-slate-800 dark:text-slate-200">
            {capacitySet ? `${remainingCap.toLocaleString()} ${unitAbbrLabel}` : '—'}
          </strong>
        </div>

        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400">Est. days left</span>
          <strong className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {daysLeft !== null
              ? `~${daysLeft} day${daysLeft === 1 ? '' : 's'}${avgDailyUsage > 0 ? ` (${Math.round(avgDailyUsage)}/d)` : ''}`
              : '—'}
          </strong>
        </div>

        {editingCap || !capacitySet ? (
          <div className="space-y-1.5 rounded-xl border border-sky-500/35 bg-sky-500/[0.06] p-3">
            <label htmlFor="tank-capacity-input" className="block text-[11px] font-bold text-slate-700 dark:text-sky-200">
              {capacitySet
                ? `Edit Tank Capacity (${unitAbbrLabel})`
                : `Enter Your Tank Capacity (${unitAbbrLabel}) *`}
            </label>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Set your exact tank size (e.g. 12000, 50000, or 100000).
            </p>
            <div className="flex items-center gap-1.5">
              <input
                id="tank-capacity-input"
                type="number"
                min={100}
                step="100"
                placeholder="e.g. 12000"
                aria-label="Tank capacity"
                value={capInput}
                onChange={(e) => setCapInput(e.target.value)}
                className="field min-h-[38px] bg-white py-1 font-mono text-xs font-bold tabular-nums dark:bg-[#091326]"
              />
              <button
                type="button"
                onClick={handleSaveCapacity}
                aria-label="Save capacity"
                className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Save
              </button>
              {capacitySet && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCap(false);
                    setCapError('');
                    setCapInput(String(capacity));
                  }}
                  aria-label="Cancel capacity edit"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
            {hasValidCapPreview && (
              <p className="font-mono text-[11px] font-semibold tabular-nums text-sky-700 dark:text-sky-300">
                = {parsedCapPreview.toLocaleString('en-US')} {unitAbbrLabel}
                {balance > 0 ? ` · ${balance.toLocaleString('en-US')} ${unitAbbrLabel} = ${capPreviewPct}% full` : ''}
              </p>
            )}
            {capError && <p className="text-[11px] text-rose-500">{capError}</p>}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="text-slate-500 dark:text-slate-400">
              Capacity:{' '}
              <strong className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                {capacity.toLocaleString()} {unitAbbrLabel}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => {
                setCapInput(String(capacity));
                setCapError('');
                setEditingCap(true);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-500/12 px-2 py-1 font-semibold text-sky-600 hover:bg-sky-500/20 dark:text-sky-300"
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
              Edit
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
