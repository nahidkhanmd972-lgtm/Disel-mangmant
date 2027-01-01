import { useState, type FormEvent } from 'react';
import { Check, Copy, Loader2, Send, Sparkles } from 'lucide-react';
import type { AiStatus, ChatMessage, DB } from '../types/fuel';

interface FuelAiViewProps {
  db: DB;
  aiStatus: AiStatus;
  askLabel: string;
}

const SUGGESTIONS = [
  'আমার ট্যাংকে এখন কত লিটার তেল আছে?',
  'Summarize today’s fuel usage and balance.',
  'When should we refill next?',
];

export function FuelAiView({ db, aiStatus, askLabel }: FuelAiViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Hi! I am Nahid AI. Ask me anything about your tank balance, refills, or daily fuel usage — in English, বাংলা, or Melayu.',
    },
  ]);
  const [question, setQuestion] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const sendQuestion = async (rawQuestion: string) => {
    const q = rawQuestion.trim();
    if (!q || isLoading) return;

    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: q },
    ]);
    setQuestion('');
    setIsLoading(true);

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 30000);

    try {
      const response = await fetch('/api/fuel-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          provider: 'auto',
          snapshot: {
            company: db.company,
            unit: db.unit,
            tankBalance: db.tankBalance,
            meterTotal: db.meterTotal,
            fleetCount: db.fleet.length,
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
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
            Nahid AI
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Smart assistant connected to your live fuel records.
          </p>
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

      <div className="panel flex h-[540px] flex-col overflow-hidden">
        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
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
              Nahid AI is thinking…
            </div>
          )}
        </div>

        <div className="space-y-3 border-t border-slate-200/80 p-4 dark:border-white/[0.07]">
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={isLoading}
                onClick={() => void sendQuestion(prompt)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-sky-400 hover:text-sky-600 disabled:opacity-50 dark:border-white/[0.08] dark:bg-[#09101F] dark:text-slate-300 dark:hover:text-sky-300"
              >
                <Sparkles className="h-3 w-3 text-sky-500" aria-hidden="true" />
                {prompt}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="flex gap-2">
            <label htmlFor="fuel-ai-input" className="sr-only">
              Ask Nahid AI
            </label>
            <input
              id="fuel-ai-input"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask Nahid AI anything..."
              className="field flex-1"
            />
            <button
              type="submit"
              disabled={isLoading || !question.trim()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-sky-500 px-5 py-2 text-xs font-bold text-white transition-colors hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              {askLabel}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
