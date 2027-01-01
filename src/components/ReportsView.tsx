import { useState } from 'react';
import { Lock, Search, Trash2, Unlock } from 'lucide-react';
import type { DB, User } from '../types/fuel';
import { formatDisplayDate, unitAbbr } from '../utils/fuelLogic';

interface ReportsViewProps {
  db: DB;
  user: User;
  onToggleLock: (date: string) => void;
  onDeleteRecord: (date: string) => void;
}

export function ReportsView({
  db,
  user,
  onToggleLock,
  onDeleteRecord,
}: ReportsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingDeleteDate, setPendingDeleteDate] = useState<string | null>(null);

  const abbr = unitAbbr(db.unit);
  const q = searchQuery.trim().toLowerCase();
  const filtered = db.records.filter((rec) => {
    if (!q) return true;
    return (
      rec.date.includes(q) ||
      rec.receiptId.toLowerCase().includes(q) ||
      rec.entries.some((e) => e.vehicle.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
            History
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {filtered.length} saved {filtered.length === 1 ? 'day' : 'days'}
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
            placeholder="Search date or vehicle..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="field pl-10"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="panel p-12 text-center text-sm text-slate-500 dark:text-slate-400">
          {db.records.length === 0
            ? 'No fuel records saved yet.'
            : 'No records match your search.'}
        </div>
      ) : (
        <div className="panel divide-y divide-slate-100 overflow-hidden dark:divide-white/[0.06]">
          {filtered.map((rec) => {
            const isConfirming = pendingDeleteDate === rec.date;
            return (
              <article
                key={rec.date}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                      {formatDisplayDate(rec.date)}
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
                  <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Dispensed <strong className="text-slate-900 dark:text-white">{rec.dispensed} {abbr}</strong>
                    {' · '}
                    {rec.fueledCount} vehicles
                    {' · '}
                    <span
                      className={
                        Math.abs(rec.diff) < 0.01
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }
                    >
                      Diff {rec.diff} {abbr}
                    </span>
                    {' · '}
                    Close Tank {rec.closeTank.toLocaleString()} {abbr}
                  </div>
                </div>

                {user.role === 'boss' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleLock(rec.date)}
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
                            onDeleteRecord(rec.date);
                            setPendingDeleteDate(null);
                          }}
                          className="min-h-[36px] rounded-xl bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-500"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteDate(null)}
                          className="min-h-[36px] rounded-xl border border-slate-200 px-3 text-xs text-slate-600 dark:border-white/[0.1] dark:text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Delete record for ${rec.date}`}
                        onClick={() => setPendingDeleteDate(rec.date)}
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
