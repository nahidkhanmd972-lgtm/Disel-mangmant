import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  Copy,
  FileText,
  Fuel,
  Loader2,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { AiStatus, ChatMessage, DB } from '../types/fuel';
import {
  computeSmartInsights,
  detectFuelAlerts,
  ensureDbTanks,
  formatSixDigitMeter,
  getTankDaySummary,
  unitAbbr,
} from '../utils/fuelLogic';

interface FuelAiViewProps {
  db: DB;
  aiStatus: AiStatus;
  askLabel: string;
}

type ReplyLang = 'bn' | 'en' | 'auto';

export function FuelAiView({ db, aiStatus, askLabel }: FuelAiViewProps) {
  const today = new Date().toISOString().slice(0, 10);
  const abbr = unitAbbr(db.unit);
  const tanks = useMemo(() => ensureDbTanks(db), [db]);
  const insights = useMemo(() => computeSmartInsights(db, today), [db, today]);
  const todayAlerts = useMemo(() => detectFuelAlerts(db, today), [db, today]);

  const [replyLang, setReplyLang] = useState<ReplyLang>('bn');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'আসসালামু আলাইকুম! আমি Nahid AI। নিচের যেকোনো ১-ট্যাপ বাটনে চাপ দিন অথবা বাংলা, English বা Melayu তে যেকোনো প্রশ্ন করুন।',
    },
  ]);
  const [question, setQuestion] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const quickActions = useMemo(
    () => [
      {
        id: 'report',
        label: 'WhatsApp Report',
        sub: 'আজকের পূর্ণ রিপোর্ট লিখুন',
        Icon: FileText,
        prompt:
          'Write a clean, ready-to-share WhatsApp daily fuel summary covering every tank (opening, refill, dispensed, closing balance, percentage capped at 100%, and any shortages or pending refills).',
      },
      {
        id: 'forecast',
        label: 'Refill Forecast',
        sub: 'কবে নতুন তেল লাগবে?',
        Icon: Fuel,
        prompt:
          'Based on our average daily fuel usage and current tank balances, tell us clearly how many days of fuel remain in each tank and which tank needs refill first.',
      },
      {
        id: 'audit',
        label: 'Audit & Errors',
        sub: 'শর্ট, ওভার বা ভুল চেক',
        Icon: ShieldCheck,
        prompt:
          'Audit our fuel data carefully. Check for meter vs vehicle shortages, over-entries, unusual vehicle consumption spikes, or unverified pending refills, and suggest what to verify first.',
      },
      {
        id: 'top',
        label: 'Top Vehicles',
        sub: 'কোন গাড়ি বেশি তেল খাচ্ছে?',
        Icon: TrendingUp,
        prompt:
          'List which vehicles/machines consumed the most fuel recently based on the records, and highlight any unusually high single-day entries.',
      },
      {
        id: 'boss',
        label: 'Boss 2-Line Brief',
        sub: 'বসের জন্য সংক্ষিপ্ত মেসেজ',
        Icon: Sparkles,
        prompt:
          'Give a sharp 2-3 sentence executive summary for the company boss covering total stock, today’s dispensed fuel, estimated days left, and any urgent action needed.',
      },
      {
        id: 'tanks',
        label: 'All Tanks Health',
        sub: 'সব ট্যাংকের অবস্থা তুলনা',
        Icon: BarChart3,
        prompt:
          'Compare all tanks side by side showing current balance, capacity (max 100%), meter reading, and stock health status. Point out if any tank balance exceeds saved capacity.',
      },
    ],
    []
  );

  const sendQuestion = async (rawQuestion: string, displayLabel?: string) => {
    const q = rawQuestion.trim();
    if (!q || isLoading) return;

    const langDirective =
      replyLang === 'bn'
        ? '\nReply in natural, simple Bengali (বাংলা).'
        : replyLang === 'en'
        ? '\nReply in clear, concise English.'
        : '';

    const fullQuestion = `${q}${langDirective}`;

    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: displayLabel || q },
    ]);
    setQuestion('');
    setIsLoading(true);

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 30000);

    const tankSummaries = tanks.map((tank) => {
      const s = getTankDaySummary(db, today, tank.id);
      const runway = insights.tankRunways.find((r) => r.tankId === tank.id);
      return {
        id: tank.id,
        name: tank.name,
        balance: s.closingBalance,
        capacity: tank.capacity,
        percentFull: runway?.percent ?? 0,
        meter: formatSixDigitMeter(tank.meterTotal),
        usedToday: s.dispensedToday,
        verifiedRefillToday: s.newRefill,
        pendingRefillToday: s.pendingRefill ?? 0,
        avgDailyUsage: runway?.avgDailyUsage ?? 0,
        estDaysLeft: runway?.daysLeft ?? null,
      };
    });

    try {
      const response = await fetch('/api/fuel-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: fullQuestion,
          provider: 'auto',
          snapshot: {
            company: db.company,
            unit: db.unit,
            tankBalance: insights.totalBalance,
            meterTotal: db.meterTotal,
            fleetCount: db.fleet.length,
            tanks: tankSummaries,
            insights: {
              avgDailyUsage: insights.avgDailyUsage,
              totalCapacity: insights.totalCapacity,
              overallPercent: insights.overallPercent,
              estDaysLeft: insights.daysLeft,
              topVehicle: insights.topVehicle,
              pendingRefillsCount: insights.pendingRefillsCount,
              alerts: todayAlerts.map((a) => `${a.code}: ${a.titleEn}`),
            },
            records: db.records.slice(0, 14),
            refills: db.refills.slice(0, 10),
          },
        }),
        signal: controller.signal,
      });
      const data = (await response.json()) as {
        answer?: string;
        error?: string;
      };
      if (!response.ok || !data.answer) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'error',
            text: data.error || 'Nahid AI could not answer right now. Please try again.',
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: data.answer!,
          },
        ]);
      }
    } catch (err: unknown) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'error',
          text: isTimeout
            ? 'Nahid AI took too long to reply. Please try again.'
            : 'Unable to reach Nahid AI right now.',
        },
      ]);
    } finally {
      window.clearTimeout(timer);
      setIsLoading(false);
    }
  };

  const handleCopy = (id: string, text: string) => {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1500);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendQuestion(question);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
            Nahid AI Command Center
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Smart insights, refill forecast, shortage audit & instant WhatsApp reports.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Reply language"
            className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-xs font-bold dark:border-white/[0.1] dark:bg-[#0E1729]"
          >
            {(
              [
                { id: 'bn', label: 'বাংলা' },
                { id: 'en', label: 'EN' },
                { id: 'auto', label: 'Auto' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setReplyLang(opt.id)}
                className={`rounded-lg px-2.5 py-1 transition-colors ${
                  replyLang === opt.id
                    ? 'bg-sky-500 text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold ${
              aiStatus.connected
                ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                : 'border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                aiStatus.connected ? 'bg-emerald-500 shadow-[0_0_6px_#34D399]' : 'bg-amber-400'
              }`}
              aria-hidden="true"
            />
            {aiStatus.connected ? 'Ready' : 'Offline'}
          </span>
        </div>
      </div>

      {/* Live Smart Insight Strip */}
      <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4" aria-label="Smart fuel insights">
        <div className="panel-soft p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Est. Days Left
          </div>
          <div className="mt-1 font-mono text-lg font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
            {insights.daysLeft !== null ? `~${insights.daysLeft}d` : '—'}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">
            {insights.overallPercent}% full ({tanks.length} tank{tanks.length > 1 ? 's' : ''})
          </div>
        </div>

        <div className="panel-soft p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Avg Daily Use
          </div>
          <div className="mt-1 font-mono text-lg font-extrabold tabular-nums text-sky-600 dark:text-sky-400">
            {insights.avgDailyUsage > 0 ? `${Math.round(insights.avgDailyUsage).toLocaleString()} ${abbr}` : '—'}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">
            Last {insights.activeDaysCount} active day{insights.activeDaysCount === 1 ? '' : 's'}
          </div>
        </div>

        <div className="panel-soft p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Top Consumer
          </div>
          <div className="mt-1 truncate font-mono text-lg font-extrabold tabular-nums text-slate-900 dark:text-white">
            {insights.topVehicle ? insights.topVehicle.vehicle : '—'}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">
            {insights.topVehicle ? `${insights.topVehicle.total.toLocaleString()} ${abbr}` : 'No entries yet'}
          </div>
        </div>

        <div className="panel-soft p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Active Alerts
          </div>
          <div
            className={`mt-1 flex items-center gap-1.5 font-mono text-lg font-extrabold tabular-nums ${
              insights.alertCount > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {insights.alertCount > 0 && <AlertTriangle className="h-4 w-4" aria-hidden="true" />}
            {insights.alertCount}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">
            {insights.pendingRefillsCount > 0
              ? `${insights.pendingRefillsCount} refill pending`
              : 'All slips checked'}
          </div>
        </div>
      </section>

      {/* 6 One-Tap Smart AI Tools */}
      <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3" aria-label="One-tap AI tools">
        {quickActions.map(({ id, label, sub, Icon, prompt }) => (
          <button
            key={id}
            type="button"
            disabled={isLoading}
            onClick={() => void sendQuestion(prompt, label)}
            className="panel group flex items-start gap-3 p-3.5 text-left transition-colors hover:border-sky-400/60 hover:bg-sky-500/[0.04] disabled:opacity-50"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-600 transition-colors group-hover:bg-sky-500 group-hover:text-white dark:text-sky-300">
              <Icon className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 dark:text-white">{label}</div>
              <div className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                {sub}
              </div>
            </div>
          </button>
        ))}
      </section>

      {/* Interactive Chat Panel */}
      <div className="panel flex h-[480px] flex-col overflow-hidden">
        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                msg.role === 'user'
                  ? 'ml-auto bg-sky-500 text-white'
                  : msg.role === 'error'
                  ? 'bg-rose-500/10 text-rose-700 dark:text-rose-200'
                  : 'panel-soft text-slate-800 dark:text-slate-100'
              }`}
            >
              {msg.text}
              {msg.role === 'assistant' && msg.id !== 'welcome' && (
                <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-sky-600 dark:text-sky-300">
                    Nahid AI
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(msg.id, msg.text)}
                    aria-label="Copy answer"
                    className="inline-flex items-center gap-1 font-medium hover:text-sky-500"
                  >
                    {copiedId === msg.id ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-500" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          ))}
          {isLoading && (
            <div className="panel-soft inline-flex items-center gap-2 px-4 py-2.5 text-xs text-slate-500 dark:text-slate-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-500" aria-hidden="true" />
              Nahid AI is analyzing your fuel data…
            </div>
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex gap-2 border-t border-slate-200/80 p-4 dark:border-white/[0.07]"
        >
          <label htmlFor="fuel-ai-input" className="sr-only">
            Ask Nahid AI
          </label>
          <input
            id="fuel-ai-input"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="প্রশ্ন লিখুন (e.g. EX 301 গত সপ্তাহে কত লিটার নিছে?)..."
            className="field flex-1"
          />
          <button
            type="submit"
            disabled={isLoading || !question.trim()}
            className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-sky-500 px-5 py-2 text-xs font-bold text-white transition-colors hover:bg-sky-400 disabled:opacity-50"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            {askLabel}
          </button>
        </form>
      </div>
    </div>
  );
}
