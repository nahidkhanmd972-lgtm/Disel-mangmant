import { useMemo, useState } from 'react';
import { Calendar, Lock, Search, Trash2, Unlock } from 'lucide-react';
import type { DB, User } from '../types/fuel';
import {
  ensureDbTanks,
  formatDisplayDate,
  formatSixDigitMeter,
  normalizeTankId,
  unitAbbr,
} from '../utils/fuelLogic';
import { OfficeReportCard } from './OfficeReportCard';
import { TankSwitcherBar } from './TankSwitcherBar';

interface ReportsViewProps {
  db: DB;
  user: User;
  onToggleLock: (date: string, tankId?: string) => void;
  onDeleteRecord: (date: string, tankId?: string) => void;
  onSelectTank?: (tankId: string) => void;
  onManageTanks?: () => void;
}

export function ReportsView({
  db,
  user,
  onToggleLock,
  onDeleteRecord,
  onSelectTank,
  onManageTanks,
}: ReportsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTankId, setFilterTankId] = useState<string>('all');
  const [pendingDeleteKey, setPendingDeleteKey] = useState<string | null>(null);
  const [reportDate, setReportDate] = useState<string>(
    () => db.records[0]?.date ?? new Date().toISOString().slice(0, 10)
  );

  const abbr = unitAbbr(db.unit);
  const tanks = useMemo(() => ensureDbTanks(db), [db]);
  const tankNameById = useMemo(
    () => new Map(tanks.map((t) => [t.id, t.name])),
    [tanks]
  );

  const effectiveFilter =
    filterTankId === 'all' || tanks.some((t) => t.id === filterTankId)
      ? filterTankId
      : 'all';

  const q = searchQuery.trim().toLowerCase();
  const filtered = useMemo(() => {
    return db.records.filter((rec) => {
      const tid = normalizeTankId(rec.tankId);
      if (effectiveFilter !== 'all' && tid !== effectiveFilter) return false;
      if (!q) return true;
      const tName = (tankNameById.get(tid) ?? '').toLowerCase();
      return (
        rec.date.includes(q) ||
        rec.receiptId.toLowerCase().includes(q) ||
        tName.includes(q) ||
        rec.entries.some((e) => e.vehicle.toLowerCase().includes(q))
      );
    });
  }, [db.records, effectiveFilter, q, tankNameById]);

  const handleFilterSelect = (nextId: string) => {
    setFilterTankId(nextId);
    if (nextId !== 'all' && onSelectTank) {
      onSelectTank(nextId);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
            Reports &amp; History
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {filtered.length} saved {filtered.length === 1 ? 'entry' : 'entries'}
            {effectiveFilter !== 'all' ? ` in ${tankNameById.get(effectiveFilter) ?? effectiveFilter}` : ` across ${tanks.length} ${tanks.length === 1 ? 'tank' : 'tanks'}`}
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <label htmlFor="report-search" className="sr-only">
            Search records
          </label>
          <input
            id="report-search"
            type="search"
            placeholder="Search date, tank, or vehicle..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="field pl-10"
          />
        </div>
      </div>

      {/* Multi-Tank Filter Bar */}
      <TankSwitcherBar
        tanks={tanks}
        selectedTankId={effectiveFilter}
        onSelectTank={handleFilterSelect}
        unit={db.unit}
        showAllOption
        onManageTanks={onManageTanks}
      />

      {/* Bilingual Evening Office Report Builder */}
      <div className="space-y-2.5">
        <div className="no-print flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
            Select date for office WhatsApp report
          </span>
          <label className="relative inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 dark:border-white/[0.1] dark:bg-[#0E1729] dark:text-white">
            <Calendar className="h-4 w-4 text-sky-500" aria-hidden="true" />
            <span className="tabular-nums">{formatDisplayDate(reportDate)}</span>
            <input
              type="date"
              aria-label="Office report date"
              value={reportDate}
              onChange={(e) => {
                if (e.target.value) setReportDate(e.target.value);
              }}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </label>
        </div>
        <OfficeReportCard
          db={db}
          date={reportDate}
          defaultTankId={effectiveFilter}
          defaultLang="bn"
        />
      </div>

      {/* History List */}
      {filtered.length === 0 ? (
        <div className="panel p-12 text-center text-sm text-slate-500 dark:text-slate-400">
          {db.records.length === 0
            ? 'No fuel records saved yet.'
            : 'No records match your filter.'}
        </div>
      ) : (
        <div className="panel divide-y divide-slate-100 overflow-hidden dark:divide-white/[0.06]">
          {filtered.map((rec) => {
            const tid = normalizeTankId(rec.tankId);
            const tName = tankNameById.get(tid) ?? tid;
            const recKey = `${tid}-${rec.date}`;
            const isConfirming = pendingDeleteKey === recKey;
            const diffText =
              Math.abs(rec.diff) < 0.01
                ? 'Matched'
                : rec.diff > 0
                ? `Short ${rec.diff} ${abbr}`
                : `Over ${Math.abs(rec.diff)} ${abbr}`;
            return (
              <article
                key={recKey}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                      {formatDisplayDate(rec.date)}
                    </span>
                    <span className="text-xs font-semibold text-sky-600 dark:text-sky-400">
                      · {tName}
                    </span>
                    <span className="font-mono text-xs text-slate-400">
                      {rec.receiptId}
                    </span>
                    {rec.locked && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-500">
                        <Lock className="h-3 w-3" aria-hidden="true" />
                        Locked
                      </span>
                    )}
                  </div>
                  <div className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    Meter{' '}
                    <span className="font-mono text-slate-800 dark:text-slate-200">
                      {formatSixDigitMeter(rec.prevMeter)} → {formatSixDigitMeter(rec.todayMeter)}
                    </span>
                    {' · '}
                    Dispensed{' '}
                    <strong className="text-slate-900 dark:text-white">
                      {rec.dispensed} {abbr}
                    </strong>
                    {' · '}
                    {rec.fueledCount} vehicles
                    {' · '}
                    <span
                      className={
                        Math.abs(rec.diff) < 0.01
                          ? 'font-medium text-emerald-600 dark:text-emerald-400'
                          : rec.diff > 0
                          ? 'font-medium text-rose-600 dark:text-rose-400'
                          : 'font-medium text-amber-600 dark:text-amber-400'
                      }
                    >
                      {diffText}
                    </span>
                    {' · '}
                    Close Tank {rec.closeTank.toLocaleString()} {abbr}
                  </div>
                </div>

                {user.role === 'boss' && (
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleLock(rec.date, tid)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-white/[0.1] dark:text-slate-300 dark:hover:bg-white/[0.06]"
                    >
                      {rec.locked ? (
                        <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {rec.locked ? 'Unlock' : 'Lock'}
                    </button>

                    {isConfirming ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteRecord(rec.date, tid);
                            setPendingDeleteKey(null);
                          }}
                          className="min-h-[36px] rounded-xl bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-500"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteKey(null)}
                          className="min-h-[36px] rounded-xl border border-slate-200 px-3 text-xs text-slate-600 dark:border-white/[0.1] dark:text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Delete ${tName} record for ${rec.date}`}
                        onClick={() => setPendingDeleteKey(recKey)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
