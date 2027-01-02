import { AlertCircle, AlertTriangle, Info, Loader2, Sparkles } from 'lucide-react';
import type { FuelAlert } from '../types/fuel';

interface AlertsStripProps {
  alerts: readonly FuelAlert[];
  lang?: 'en' | 'bn';
  onAskAi?: () => void;
  aiLoading?: boolean;
  onSelectTank?: (tankId: string) => void;
}

export function AlertsStrip({
  alerts,
  lang = 'en',
  onAskAi,
  aiLoading = false,
  onSelectTank,
}: AlertsStripProps) {
  if (alerts.length === 0) return null;
  const isBn = lang === 'bn';

  const visible = alerts.slice(0, 4);
  const criticalCount = alerts.filter((a) => a.severity === 'critical').length;

  return (
    <section
      aria-label={isBn ? 'তেল শর্ট ও ওভার অ্যালার্ট' : 'Fuel shortage and over alerts'}
      className={`panel no-print space-y-3 p-4 ${
        criticalCount > 0
          ? 'border-rose-500/40 bg-rose-500/[0.06] dark:bg-rose-950/25'
          : 'border-amber-500/40 bg-amber-500/[0.06] dark:bg-amber-950/20'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {criticalCount > 0 ? (
            <AlertCircle className="h-4.5 w-4.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
          ) : (
            <AlertTriangle className="h-4.5 w-4.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          )}
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            {isBn
              ? `আজকের সতর্কতা (${alerts.length}টি)`
              : `Daily Check Alerts (${alerts.length})`}
          </h2>
        </div>

        {onAskAi && (
          <button
            type="button"
            disabled={aiLoading}
            onClick={onAskAi}
            className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-700 transition-colors hover:bg-sky-500/25 disabled:opacity-60 dark:text-sky-300"
          >
            {aiLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {isBn ? 'Nahid AI চেক' : 'Ask Nahid AI'}
          </button>
        )}
      </div>

      <ul className="divide-y divide-slate-200/70 dark:divide-white/[0.07]">
        {visible.map((alert) => {
          const Icon =
            alert.severity === 'critical'
              ? AlertCircle
              : alert.severity === 'warning'
              ? AlertTriangle
              : Info;
          const color =
            alert.severity === 'critical'
              ? 'text-rose-600 dark:text-rose-400'
              : alert.severity === 'warning'
              ? 'text-amber-600 dark:text-amber-400'
              : 'text-sky-600 dark:text-sky-400';

          return (
            <li key={alert.id} className="flex items-start justify-between gap-3 py-2.5 first:pt-1 last:pb-0">
              <div className="flex min-w-0 items-start gap-2.5">
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${color}`} aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    {isBn ? alert.titleBn : alert.titleEn}
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {isBn ? alert.detailBn : alert.detailEn}
                  </p>
                </div>
              </div>
              {onSelectTank && (
                <button
                  type="button"
                  onClick={() => onSelectTank(alert.tankId)}
                  className="shrink-0 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-sky-400 hover:text-sky-600 dark:border-white/[0.12] dark:bg-[#0B172A] dark:text-slate-200"
                >
                  {isBn ? 'দেখুন' : 'Open'}
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {alerts.length > visible.length && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {isBn
            ? `আরও ${alerts.length - visible.length}টি সতর্কতা আছে।`
            : `+${alerts.length - visible.length} more alert${alerts.length - visible.length > 1 ? 's' : ''}.`}
        </p>
      )}
    </section>
  );
}
