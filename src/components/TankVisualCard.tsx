import { useState } from 'react';
import { Check, Pencil, X } from 'lucide-react';
import type { TankStatusLevel } from '../utils/fuelLogic';

interface TankVisualCardProps {
  balance: number;
  capacity: number;
  dispensedToday: number;
  percent: number;
  level: TankStatusLevel;
  unitAbbrLabel: string;
  statusLabel: string;
  statusSubtitle: string;
  onUpdateCapacity: (nextCapacity: number) => void;
}

const RING_TONE: Record<TankStatusLevel, { stroke: string; badge: string }> = {
  normal: { stroke: '#10B981', badge: 'text-emerald-600 dark:text-emerald-400' },
  low: { stroke: '#F59E0B', badge: 'text-amber-600 dark:text-amber-400' },
  critical: { stroke: '#EF4444', badge: 'text-rose-600 dark:text-rose-400' },
};

export function TankVisualCard({
  balance,
  capacity,
  dispensedToday,
  percent,
  level,
  unitAbbrLabel,
  statusLabel,
  statusSubtitle,
  onUpdateCapacity,
}: TankVisualCardProps) {
  const [editingCap, setEditingCap] = useState(false);
  const [capInput, setCapInput] = useState(String(capacity));
  const [capError, setCapError] = useState('');

  const tone = RING_TONE[level];
  const clampedPct = Math.max(0, Math.min(100, percent));
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clampedPct / 100) * circumference;

  const handleSaveCapacity = () => {
    setCapError('');
    const parsed = Number(capInput);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setCapError('Enter a positive capacity.');
      return;
    }
    onUpdateCapacity(Math.round(parsed * 100) / 100);
    setEditingCap(false);
  };

  return (
    <div className="panel flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      {/* Left: Crisp Radial Gauge */}
      <div className="flex items-center gap-5">
        <div className="relative flex h-[126px] w-[126px] shrink-0 items-center justify-center">
          <svg
            viewBox="0 0 128 128"
            className="h-full w-full -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx="64"
              cy="64"
              r={radius}
              fill="none"
              stroke="currentColor"
              className="text-slate-200 dark:text-white/[0.08]"
              strokeWidth="10"
            />
            <circle
              cx="64"
              cy="64"
              r={radius}
              fill="none"
              stroke={tone.stroke}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="transition-[stroke-dashoffset,stroke] duration-500 ease-out"
            />
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="font-display text-2xl font-extrabold leading-none tabular-nums text-slate-900 dark:text-white">
              {clampedPct}%
            </span>
            <span className="mt-1 text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Full
            </span>
          </div>
        </div>

        <div className="min-w-0 space-y-1">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Current Tank Balance
          </div>
          <div
            data-testid="tank-current-balance"
            className="font-display text-3xl font-extrabold leading-tight tracking-tight tabular-nums text-slate-900 dark:text-white sm:text-4xl"
          >
            {balance.toLocaleString()}{' '}
            <span className="text-lg font-semibold text-slate-400">{unitAbbrLabel}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span data-testid="tank-status-label" className={`font-bold ${tone.badge}`}>
              {statusLabel}
            </span>
            <span className="text-slate-400" aria-hidden="true">·</span>
            <span className="text-slate-500 dark:text-slate-400">{statusSubtitle}</span>
          </div>
        </div>
      </div>

      {/* Right: Clean Key Facts + Inline Capacity Editor */}
      <div className="flex flex-col gap-3 border-t border-slate-200/80 pt-4 sm:min-w-[210px] sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0 dark:border-white/[0.08]">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400">Dispensed today</span>
          <strong
            data-testid="tank-dispensed-today"
            className="font-mono font-bold tabular-nums text-sky-600 dark:text-sky-400"
          >
            {dispensedToday.toLocaleString()} {unitAbbrLabel}
          </strong>
        </div>

        {editingCap ? (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <input
                id="tank-capacity-input"
                type="number"
                min={1}
                step="100"
                aria-label="Tank capacity"
                value={capInput}
                onChange={(e) => setCapInput(e.target.value)}
                className="field min-h-[36px] py-1 font-mono text-xs font-bold tabular-nums"
              />
              <button
                type="button"
                onClick={handleSaveCapacity}
                aria-label="Save capacity"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 hover:bg-emerald-400"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
              </button>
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
            </div>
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
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold text-sky-600 hover:bg-sky-500/10 dark:text-sky-400"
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
