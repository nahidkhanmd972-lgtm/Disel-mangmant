import { useMemo, useState } from 'react';
import { Check, Copy, FileText, MessageCircle } from 'lucide-react';
import type { DB } from '../types/fuel';
import { ensureDbTanks, formatOfficeReportText } from '../utils/fuelLogic';

interface OfficeReportCardProps {
  db: DB;
  date: string;
  defaultTankId?: string | 'all';
  defaultLang?: 'en' | 'bn';
  defaultIncludeVehicles?: boolean;
  title?: string;
}

export function OfficeReportCard({
  db,
  date,
  defaultTankId = 'all',
  defaultLang = 'bn',
  defaultIncludeVehicles = true,
  title,
}: OfficeReportCardProps) {
  const [reportLang, setReportLang] = useState<'en' | 'bn'>(defaultLang);
  const [scope, setScope] = useState<string | 'all'>(defaultTankId);
  const [includeVehicles, setIncludeVehicles] = useState<boolean>(defaultIncludeVehicles);
  const [copied, setCopied] = useState(false);

  const tanks = useMemo(() => ensureDbTanks(db), [db]);
  const effectiveScope =
    scope === 'all' || tanks.some((t) => t.id === scope) ? scope : 'all';

  const reportText = useMemo(
    () =>
      formatOfficeReportText({
        company: db.company,
        date,
        lang: reportLang,
        db,
        tankId: effectiveScope,
        includeVehicles,
      }),
    [db, date, reportLang, effectiveScope, includeVehicles]
  );

  const handleCopy = () => {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(reportText).catch(() => {});
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(reportText)}`;

  return (
    <section className="panel space-y-3.5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FileText className="h-4.5 w-4.5 text-sky-500" aria-hidden="true" />
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            {title ?? (reportLang === 'bn' ? 'অফিস ইভিনিং রিপোর্ট' : 'Daily Office Report')}
          </h2>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          {tanks.length > 1 && (
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-[#091326]">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  effectiveScope === 'all'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-sky-500 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {reportLang === 'bn' ? 'সব ট্যাংকি' : 'All Tanks'}
              </button>
              <button
                type="button"
                onClick={() => setScope(defaultTankId !== 'all' ? defaultTankId : tanks[0].id)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  effectiveScope !== 'all'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-sky-500 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {reportLang === 'bn' ? 'এই ট্যাংকি' : 'This Tank'}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setIncludeVehicles((v) => !v)}
            className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
              includeVehicles
                ? 'border-sky-500/40 bg-sky-500/12 text-sky-700 dark:text-sky-300'
                : 'border-slate-200 bg-white text-slate-600 dark:border-white/[0.1] dark:bg-[#091326] dark:text-slate-400'
            }`}
          >
            {reportLang === 'bn'
              ? includeVehicles
                ? 'গাড়ির তালিকা ✓'
                : 'গাড়ির তালিকা'
              : includeVehicles
              ? 'Vehicles ✓'
              : 'Vehicles'}
          </button>

          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-[#091326]">
            <button
              type="button"
              onClick={() => setReportLang('en')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                reportLang === 'en'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-emerald-500 dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setReportLang('bn')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                reportLang === 'bn'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-emerald-500 dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              বাংলা
            </button>
          </div>
        </div>
      </div>

      <pre className="panel-soft overflow-x-auto whitespace-pre-wrap p-4 font-mono text-xs leading-relaxed tabular-nums text-slate-800 dark:text-slate-100">
        {reportText}
      </pre>

      <div className="no-print flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-sky-400"
        >
          {copied ? (
            <Check className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Copy className="h-4 w-4" aria-hidden="true" />
          )}
          {copied
            ? reportLang === 'bn'
              ? 'কপি হয়েছে'
              : 'Copied'
            : reportLang === 'bn'
            ? 'রিপোর্ট কপি করুন'
            : 'Copy Report'}
        </button>

        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/12 px-4 py-2 text-xs font-bold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:text-emerald-300"
        >
          <MessageCircle className="h-4 w-4" aria-hidden="true" />
          {reportLang === 'bn' ? 'WhatsApp-এ পাঠান' : 'Share on WhatsApp'}
        </a>
      </div>
    </section>
  );
}
