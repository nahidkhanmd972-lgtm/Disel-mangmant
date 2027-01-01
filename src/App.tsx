/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Calculator,
  Droplets,
  Fuel,
  Home,
  Sparkles,
  User as UserIcon,
} from 'lucide-react';
import { AuthView } from './components/AuthView';
import { CalculatorView } from './components/CalculatorView';
import { DashboardView } from './components/DashboardView';
import { FuelAiView } from './components/FuelAiView';
import { NotebookScannerModal } from './components/NotebookScannerModal';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { TankReceiptView, type RefillInput } from './components/TankReceiptView';
import type {
  AiStatus,
  DB,
  DayRec,
  Lang,
  PendingScanDraft,
  Tab,
  User,
} from './types/fuel';
import {
  DB_STORAGE_KEY,
  SESSION_STORAGE_KEY,
  loadStoredDB,
  recalculateTankState,
} from './utils/fuelLogic';
import { TRANSLATIONS } from './utils/i18n';

const THEME_KEY = 'nahid_fuel_theme_v1';

export default function App() {
  const [db, setDb] = useState<DB>(loadStoredDB);
  const [uid, setUid] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(SESSION_STORAGE_KEY) || '1';
    } catch {
      return '1';
    }
  });
  const [showAuth, setShowAuth] = useState(false);
  const [tab, setTab] = useState<Tab>('dash');
  const [lang, setLang] = useState<Lang>('en');
  const [dark, setDark] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved === 'light') return false;
    } catch {
      // Ignore storage access errors
    }
    return true;
  });
  const [aiStatus, setAiStatus] = useState<AiStatus>({
    checked: false,
    connected: false,
    model: 'nahid-ai',
    providers: {
      gemini: { connected: false, model: '' },
      groq: { connected: false, model: '' },
    },
    vision: {
      gemini: false,
      groq: false,
      groqModel: null,
    },
  });
  const [scannerOpen, setScannerOpen] = useState(false);
  const [pendingScanDraft, setPendingScanDraft] = useState<PendingScanDraft | null>(null);

  const today = new Date().toISOString().slice(0, 10);
  const user = useMemo(
    () => db.users.find((u) => u.id === uid) ?? db.users[0],
    [db.users, uid]
  );
  const t = TRANSLATIONS[lang];

  useEffect(() => {
    try {
      window.localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db));
    } catch {
      // Ignore storage errors
    }
  }, [db]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      window.localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [dark]);

  useEffect(() => {
    let active = true;
    let retryTimer: number | undefined;

    const checkAiStatus = (attempt = 0) => {
      fetch('/api/fuel-ai/status', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              connected?: boolean;
              providers?: {
                gemini?: { connected?: boolean };
                groq?: { connected?: boolean };
              };
              vision?: {
                gemini?: boolean;
                groq?: boolean;
              };
            } | null
          ) => {
            if (!active) return;
            if (!data) {
              if (attempt < 2) {
                retryTimer = window.setTimeout(() => checkAiStatus(attempt + 1), 8000);
              }
              setAiStatus((prev) => ({ ...prev, checked: true, connected: false }));
              return;
            }
            setAiStatus({
              checked: true,
              connected: Boolean(data.connected),
              model: 'nahid-ai',
              providers: {
                gemini: {
                  connected: Boolean(data.providers?.gemini?.connected),
                  model: '',
                },
                groq: {
                  connected: Boolean(data.providers?.groq?.connected),
                  model: '',
                },
              },
              vision: {
                gemini: Boolean(data.vision?.gemini ?? data.providers?.gemini?.connected),
                groq: Boolean(data.vision?.groq),
                groqModel: null,
              },
            });
          }
        )
        .catch(() => {
          if (!active) return;
          if (attempt < 2) {
            retryTimer = window.setTimeout(() => checkAiStatus(attempt + 1), 8000);
          }
          setAiStatus((prev) => ({ ...prev, checked: true, connected: false }));
        });
    };

    // Quietly wake server on boot while the cached app UI is already ready to use.
    fetch('/api/ping', { cache: 'no-store' }).catch(() => {});
    checkAiStatus(0);

    return () => {
      active = false;
      if (retryTimer) window.clearTimeout(retryTimer);
    };
  }, []);

  const handleSignIn = (found: User) => {
    try {
      window.localStorage.setItem(SESSION_STORAGE_KEY, found.id);
    } catch {
      // Ignore
    }
    setUid(found.id);
    setShowAuth(false);
    setTab('dash');
  };

  const handleRegister = (nextUser: User) => {
    setDb((prev) => ({ ...prev, users: [...prev.users, nextUser] }));
    handleSignIn(nextUser);
  };

  const handleSwitchAccount = () => {
    setShowAuth(true);
  };

  const handleAddFleet = (no: string, type: string) => {
    setDb((prev) => ({
      ...prev,
      fleet: [...prev.fleet.filter((x) => x.no !== no), { no, type }],
    }));
  };

  const handleSaveDayRecord = (rec: DayRec, isLatestDate: boolean) => {
    setDb((prev) => {
      const nextRecords = [
        rec,
        ...prev.records.filter((x) => x.date !== rec.date),
      ].sort((a, b) => b.date.localeCompare(a.date));
      return recalculateTankState({
        ...prev,
        records: nextRecords,
        meterTotal: isLatestDate ? rec.todayMeter : prev.meterTotal,
      });
    });
  };

  const handleAddRefill = (entry: RefillInput) => {
    setDb((prev) =>
      recalculateTankState({
        ...prev,
        refills: [
          {
            id: `rf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            date: entry.date,
            time: entry.time,
            qty: entry.qty,
            supplier: entry.supplier,
            remarks: entry.remarks,
          },
          ...prev.refills,
        ],
      })
    );
  };

  const handleUpdateRefill = (id: string, entry: RefillInput) => {
    setDb((prev) =>
      recalculateTankState({
        ...prev,
        refills: prev.refills.map((rf) =>
          rf.id === id
            ? {
                ...rf,
                date: entry.date,
                time: entry.time,
                qty: entry.qty,
                supplier: entry.supplier,
                remarks: entry.remarks,
              }
            : rf
        ),
      })
    );
  };

  const handleDeleteRefill = (id: string) => {
    setDb((prev) =>
      recalculateTankState({
        ...prev,
        refills: prev.refills.filter((rf) => rf.id !== id),
      })
    );
  };

  const handleUpdateTankCapacity = (capacity: number) => {
    setDb((prev) => ({
      ...prev,
      tankCapacity: capacity,
    }));
  };

  const handleToggleLock = (date: string) => {
    setDb((prev) => ({
      ...prev,
      records: prev.records.map((x) =>
        x.date === date ? { ...x, locked: !x.locked } : x
      ),
    }));
  };

  const handleDeleteRecord = (date: string) => {
    setDb((prev) =>
      recalculateTankState({
        ...prev,
        records: prev.records.filter((x) => x.date !== date),
      })
    );
  };

  if (showAuth) {
    return (
      <AuthView
        users={db.users}
        onSignIn={handleSignIn}
        onRegister={handleRegister}
        onBackToStore={() => setShowAuth(false)}
      />
    );
  }

  const navItems: { id: Tab; label: string; Icon: typeof Home }[] = [
    { id: 'dash', label: 'Home', Icon: Home },
    { id: 'calc', label: 'Calculator', Icon: Calculator },
    { id: 'tank', label: 'Tank', Icon: Fuel },
    { id: 'rep', label: 'Reports', Icon: BarChart3 },
    { id: 'set', label: 'Profile', Icon: UserIcon },
  ];

  return (
    <div className="app-surface min-h-screen text-slate-900 dark:text-slate-100">
      {/* Minimal Single-Row Header */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl dark:border-white/[0.07] dark:bg-[#070D19]/90">
        <div className="mx-auto flex h-15 max-w-6xl items-center justify-between gap-4 px-4">
          <button
            type="button"
            onClick={() => setTab('dash')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left"
          >
            <span className="flex h-8.5 w-8.5 items-center justify-center rounded-xl bg-sky-500 text-white shadow-sm">
              <Droplets className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <span className="font-display text-[15px] font-bold tracking-tight text-slate-900 dark:text-white">
              Nahid AI
            </span>
          </button>

          {/* Clean 5-Item Centered Nav */}
          <nav
            aria-label="Workspace"
            className="hidden items-center gap-1 md:flex"
          >
            {navItems.map(({ id, label, Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setTab(id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-sky-500/12 text-sky-600 dark:bg-sky-400/15 dark:text-sky-300'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.05] dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          {/* Top Right Nahid AI Quick Access */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTab('ai')}
              aria-current={tab === 'ai' ? 'page' : undefined}
              title={
                aiStatus.connected
                  ? 'Nahid AI is ready'
                  : 'Nahid AI is temporarily offline'
              }
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors whitespace-nowrap ${
                tab === 'ai'
                  ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                  : 'border-blue-400/30 bg-[#0B1E3E] text-white hover:border-sky-400/60 hover:bg-[#112A56]'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  aiStatus.connected ? 'bg-emerald-400 shadow-[0_0_6px_#34D399]' : 'bg-amber-400'
                }`}
                aria-hidden="true"
              />
              <Sparkles className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
              <span>Nahid AI</span>
            </button>
          </div>
        </div>
      </header>

      {/* Spacious Centered Workspace */}
      <main className="mx-auto max-w-6xl px-4 py-6 pb-24 md:py-8 md:pb-10">
        {tab === 'dash' && (
          <DashboardView
            db={db}
            today={today}
            aiConnected={aiStatus.connected}
            onOpenCalculator={() => setTab('calc')}
            onOpenScanner={() => setScannerOpen(true)}
            onOpenTank={() => setTab('tank')}
            onOpenReports={() => setTab('rep')}
            onOpenProfile={() => setTab('set')}
            onOpenSettings={() => setTab('set')}
            onOpenAi={() => setTab('ai')}
          />
        )}

        {tab === 'calc' && (
          <CalculatorView
            db={db}
            user={user}
            today={today}
            saveLabel={t.save}
            onAddFleet={handleAddFleet}
            onSaveDayRecord={handleSaveDayRecord}
            onOpenTank={() => setTab('tank')}
            onOpenScanner={() => setScannerOpen(true)}
            pendingScanDraft={pendingScanDraft}
            onClearScanDraft={() => setPendingScanDraft(null)}
          />
        )}

        {tab === 'tank' && (
          <TankReceiptView
            db={db}
            today={today}
            aiConnected={aiStatus.connected}
            onAddRefill={handleAddRefill}
            onUpdateRefill={handleUpdateRefill}
            onDeleteRefill={handleDeleteRefill}
            onUpdateTankCapacity={handleUpdateTankCapacity}
            onOpenAi={() => setTab('ai')}
            dailyReceiptTitle={t.dailyReceipt}
            printLabel={t.printPdf}
            csvLabel={t.exportCsv}
            shareLabel={t.share}
            copiedLabel={t.copied}
          />
        )}

        {tab === 'rep' && (
          <ReportsView
            db={db}
            user={user}
            onToggleLock={handleToggleLock}
            onDeleteRecord={handleDeleteRecord}
          />
        )}

        {tab === 'ai' && (
          <FuelAiView
            db={db}
            aiStatus={aiStatus}
            askLabel={t.ask}
          />
        )}

        {tab === 'set' && (
          <SettingsView
            db={db}
            user={user}
            lang={lang}
            dark={dark}
            today={today}
            aiStatus={aiStatus}
            onChangeLang={setLang}
            onToggleDark={() => setDark((prev) => !prev)}
            onUpdateCompany={(company) => setDb((prev) => ({ ...prev, company }))}
            onUpdateUnit={(unit) => setDb((prev) => ({ ...prev, unit }))}
            onImportDB={(nextDb) => setDb(recalculateTankState(nextDb))}
            onLogout={handleSwitchAccount}
            logoutLabel="Switch Account"
            downloadBackupLabel={t.downloadBackup}
            importBackupLabel={t.importBackup}
          />
        )}
      </main>

      {/* Clean Mobile Bottom Bar */}
      <nav
        aria-label="Mobile navigation"
        className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/90 bg-white/95 px-2 py-1.5 backdrop-blur-xl dark:border-white/[0.08] dark:bg-[#070D19]/95 md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-5 gap-1">
          {navItems.map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setTab(id)}
                className={`flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-semibold transition-colors ${
                  active
                    ? 'bg-sky-500/12 text-sky-600 dark:bg-sky-400/15 dark:text-sky-300'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* AI Smart Notebook Scanner Modal */}
      <NotebookScannerModal
        open={scannerOpen}
        db={db}
        today={today}
        aiStatus={aiStatus}
        onClose={() => setScannerOpen(false)}
        onLoadIntoCalculator={(draft) => {
          setPendingScanDraft(draft);
          setTab('calc');
        }}
      />
    </div>
  );
}
