/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User as FirebaseUser } from 'firebase/auth';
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
import {
  deleteCloudRecord,
  deleteCloudRefill,
  loadUserCloudState,
  saveCloudWorkspaceSettings,
  toggleCloudRecordLock,
  uploadFullDbToCloud,
  upsertCloudRecord,
  upsertCloudRefill,
} from './lib/cloudSync';
import { auth, testConnection } from './lib/firebase';
import type {
  AiStatus,
  DB,
  DayRec,
  FuelTank,
  Lang,
  PendingScanDraft,
  Refill,
  Tab,
  User,
} from './types/fuel';
import {
  DB_STORAGE_KEY,
  ensureDbTanks,
  getActiveTank,
  getTankRecords,
  getTankRefills,
  loadStoredDB,
  makeTankSlug,
  normalizeTankId,
  recalculateTankState,
  round2,
} from './utils/fuelLogic';
import { TRANSLATIONS } from './utils/i18n';

const THEME_KEY = 'nahid_fuel_theme_v1';

export default function App() {
  const [db, setDb] = useState<DB>(loadStoredDB);
  const dbRef = useRef<DB>(db);
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const [cloudStatus, setCloudStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [cloudError, setCloudError] = useState('');
  const settingsSyncTimerRef = useRef<number | undefined>(undefined);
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
  const user: User = useMemo(() => {
    if (fbUser) {
      return {
        id: fbUser.uid,
        name: fbUser.displayName || fbUser.email?.split('@')[0] || 'User',
        email: fbUser.email || '',
        pass: '',
        role: 'boss',
        photoURL: fbUser.photoURL || undefined,
        isGoogle: true,
      };
    }
    return db.users[0];
  }, [db.users, fbUser]);
  const t = TRANSLATIONS[lang];

  useEffect(() => {
    dbRef.current = db;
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

  const friendlyCloudError = useCallback((err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err);
    if (raw.includes('offline') || raw.includes('network')) {
      return 'Offline right now. Changes stay saved on this device.';
    }
    if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
      return 'Cloud permission denied. Please sign in again with Google.';
    }
    return 'Cloud sync could not finish. Local data is still safe on this device.';
  }, []);

  const syncFromCloud = useCallback(
    async (targetUser: FirebaseUser) => {
      if (!targetUser.emailVerified) return;
      setCloudStatus('syncing');
      setCloudError('');
      try {
        const result = await loadUserCloudState(targetUser, dbRef.current);
        setDb(result.db);
        setCloudStatus('synced');
      } catch (err) {
        setCloudStatus('error');
        setCloudError(friendlyCloudError(err));
      }
    },
    [friendlyCloudError]
  );

  const scheduleSettingsSync = useCallback(
    (targetUser: FirebaseUser | null, nextDb: DB) => {
      if (!targetUser || !targetUser.emailVerified) return;
      if (settingsSyncTimerRef.current) {
        window.clearTimeout(settingsSyncTimerRef.current);
      }
      setCloudStatus('syncing');
      settingsSyncTimerRef.current = window.setTimeout(() => {
        saveCloudWorkspaceSettings(targetUser, nextDb)
          .then(() => {
            setCloudStatus('synced');
            setCloudError('');
          })
          .catch((err) => {
            setCloudStatus('error');
            setCloudError(friendlyCloudError(err));
          });
      }, 1200);
    },
    [friendlyCloudError]
  );

  useEffect(() => {
    void testConnection();
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      if (nextUser && nextUser.emailVerified) {
        setFbUser(nextUser);
        setShowAuth(false);
        void syncFromCloud(nextUser);
      } else {
        setFbUser(null);
        setCloudStatus('idle');
        setCloudError('');
      }
    });
    return () => {
      unsubscribe();
      if (settingsSyncTimerRef.current) {
        window.clearTimeout(settingsSyncTimerRef.current);
      }
    };
  }, [syncFromCloud]);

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

  const runCloudTask = useCallback(
    async (task: () => Promise<unknown>) => {
      if (!fbUser || !fbUser.emailVerified) return;
      setCloudStatus('syncing');
      try {
        await task();
        setCloudStatus('synced');
        setCloudError('');
      } catch (err) {
        setCloudStatus('error');
        setCloudError(friendlyCloudError(err));
      }
    },
    [fbUser, friendlyCloudError]
  );

  const handleLogoutOrSwitch = async () => {
    if (fbUser) {
      if (settingsSyncTimerRef.current) {
        window.clearTimeout(settingsSyncTimerRef.current);
      }
      try {
        await signOut(auth);
      } catch {
        // Ignore sign-out failure
      }
      setFbUser(null);
      setCloudStatus('idle');
      setCloudError('');
      setTab('dash');
      return;
    }
    setShowAuth(true);
  };

  const commitDb = useCallback((nextDb: DB) => {
    dbRef.current = nextDb;
    setDb(nextDb);
  }, []);

  const handleAddFleet = (no: string, type: string) => {
    const nextDb: DB = {
      ...dbRef.current,
      fleet: [...dbRef.current.fleet.filter((x) => x.no !== no), { no, type }],
    };
    commitDb(nextDb);
    scheduleSettingsSync(fbUser, nextDb);
  };

  const handleSelectTank = (tankId: string) => {
    const tanks = ensureDbTanks(dbRef.current);
    if (!tanks.some((t) => t.id === tankId)) return;
    if (dbRef.current.activeTankId === tankId) return;
    const nextDb: DB = {
      ...dbRef.current,
      activeTankId: tankId,
    };
    commitDb(nextDb);
    scheduleSettingsSync(fbUser, nextDb);
  };

  const handleAddTank = (input: {
    name: string;
    capacity: number;
    openingBalance: number;
    meterTotal: number;
    note: string;
  }) => {
    const currentTanks = ensureDbTanks(dbRef.current);
    const id = makeTankSlug(
      input.name,
      currentTanks.map((t) => t.id)
    );
    const newTank: FuelTank = {
      id,
      name: input.name.trim() || `Tank ${currentTanks.length + 1}`,
      capacity: Math.max(100, input.capacity),
      openingTankSeed: Math.max(0, input.openingBalance),
      meterTotal: Math.max(0, input.meterTotal),
      tankBalance: Math.max(0, input.openingBalance),
      active: true,
      ...(input.note.trim() ? { note: input.note.trim() } : {}),
    };
    const nextDb = recalculateTankState({
      ...dbRef.current,
      tanks: [...currentTanks, newTank],
      activeTankId: id,
    });
    commitDb(nextDb);
    scheduleSettingsSync(fbUser, nextDb);
  };

  const handleUpdateTank = (
    tankId: string,
    patch: Partial<Pick<FuelTank, 'name' | 'capacity' | 'note' | 'meterTotal' | 'openingTankSeed'>>
  ) => {
    const currentTanks = ensureDbTanks(dbRef.current);
    const nextTanks = currentTanks.map((tank) => {
      if (tank.id !== tankId) return tank;
      return {
        ...tank,
        ...(patch.name !== undefined ? { name: patch.name.trim() || tank.name } : {}),
        ...(patch.capacity !== undefined ? { capacity: Math.max(100, patch.capacity) } : {}),
        ...(patch.openingTankSeed !== undefined
          ? { openingTankSeed: Math.max(0, patch.openingTankSeed) }
          : {}),
        ...(patch.meterTotal !== undefined ? { meterTotal: Math.max(0, patch.meterTotal) } : {}),
        ...(patch.note !== undefined ? { note: patch.note.trim() || undefined } : {}),
      };
    });
    const nextDb = recalculateTankState({
      ...dbRef.current,
      tanks: nextTanks,
    });
    commitDb(nextDb);
    scheduleSettingsSync(fbUser, nextDb);
  };

  const handleDeleteTank = (tankId: string) => {
    const currentTanks = ensureDbTanks(dbRef.current);
    if (currentTanks.length <= 1) return;
    const tRecords = getTankRecords(dbRef.current.records, tankId);
    if (tRecords.some((r) => r.locked)) return;

    const removedRefills = dbRef.current.refills.filter(
      (rf) => normalizeTankId(rf.tankId) === tankId
    );
    const nextTanks = currentTanks.filter((t) => t.id !== tankId);
    const nextRecords = dbRef.current.records.filter(
      (r) => normalizeTankId(r.tankId) !== tankId
    );
    const nextRefills = dbRef.current.refills.filter(
      (rf) => normalizeTankId(rf.tankId) !== tankId
    );
    const nextActiveId =
      dbRef.current.activeTankId === tankId ? nextTanks[0].id : dbRef.current.activeTankId;

    const nextDb = recalculateTankState({
      ...dbRef.current,
      tanks: nextTanks,
      activeTankId: nextActiveId,
      records: nextRecords,
      refills: nextRefills,
    });
    commitDb(nextDb);
    void runCloudTask(async () => {
      if (!fbUser) return;
      for (const rec of tRecords) {
        await deleteCloudRecord(fbUser.uid, rec.date, tankId);
      }
      for (const rf of removedRefills) {
        await deleteCloudRefill(fbUser.uid, rf.id);
      }
      await saveCloudWorkspaceSettings(fbUser, nextDb);
    });
  };

  const handleSaveDayRecord = (rec: DayRec, isLatestDate: boolean) => {
    const targetTankId = normalizeTankId(rec.tankId ?? dbRef.current.activeTankId);
    const normalizedRec: DayRec = {
      ...rec,
      tankId: targetTankId,
    };
    const nextRecords = [
      normalizedRec,
      ...dbRef.current.records.filter(
        (x) => !(x.date === normalizedRec.date && normalizeTankId(x.tankId) === targetTankId)
      ),
    ];
    const currentTanks = ensureDbTanks(dbRef.current).map((t) =>
      t.id === targetTankId && isLatestDate
        ? { ...t, meterTotal: normalizedRec.todayMeter }
        : t
    );
    const nextDb = recalculateTankState({
      ...dbRef.current,
      tanks: currentTanks,
      records: nextRecords,
    });
    const syncedRec =
      nextDb.records.find(
        (x) => x.date === normalizedRec.date && normalizeTankId(x.tankId) === targetTankId
      ) ?? normalizedRec;
    commitDb(nextDb);
    void runCloudTask(async () => {
      if (!fbUser) return;
      await upsertCloudRecord(fbUser.uid, syncedRec);
      await saveCloudWorkspaceSettings(fbUser, nextDb);
    });
  };

  const handleAddRefill = (entry: RefillInput) => {
    const activeTank = getActiveTank(dbRef.current);
    const targetTankId = normalizeTankId(entry.tankId || activeTank.id);
    const isVerified = entry.verified !== false;
    const newRefill: Refill = {
      id: `rf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tankId: targetTankId,
      date: entry.date,
      time: entry.time,
      qty: entry.qty,
      supplier: entry.supplier,
      remarks: entry.remarks,
      verified: isVerified,
      ...(isVerified ? { verifiedAt: new Date().toISOString() } : {}),
    };
    const nextDb = recalculateTankState({
      ...dbRef.current,
      refills: [newRefill, ...dbRef.current.refills],
    });
    commitDb(nextDb);
    void runCloudTask(async () => {
      if (!fbUser) return;
      await upsertCloudRefill(fbUser.uid, newRefill);
      await saveCloudWorkspaceSettings(fbUser, nextDb);
    });
  };

  const handleUpdateRefill = (id: string, entry: RefillInput) => {
    const existing = dbRef.current.refills.find((rf) => rf.id === id);
    const targetTankId = normalizeTankId(
      entry.tankId || existing?.tankId || getActiveTank(dbRef.current).id
    );
    const isVerified = entry.verified !== false;
    const updatedRefill: Refill = {
      id,
      tankId: targetTankId,
      date: entry.date,
      time: entry.time,
      qty: entry.qty,
      supplier: entry.supplier,
      remarks: entry.remarks,
      verified: isVerified,
      ...(isVerified
        ? { verifiedAt: existing?.verifiedAt || new Date().toISOString() }
        : {}),
    };
    const nextDb = recalculateTankState({
      ...dbRef.current,
      refills: dbRef.current.refills.map((rf) => (rf.id === id ? updatedRefill : rf)),
    });
    commitDb(nextDb);
    void runCloudTask(async () => {
      if (!fbUser) return;
      await upsertCloudRefill(fbUser.uid, updatedRefill);
      await saveCloudWorkspaceSettings(fbUser, nextDb);
    });
  };

  const handleVerifyRefill = (id: string) => {
    const existing = dbRef.current.refills.find((rf) => rf.id === id);
    if (!existing || existing.verified !== false) return;
    const verifiedRefill: Refill = {
      ...existing,
      tankId: normalizeTankId(existing.tankId),
      verified: true,
      verifiedAt: new Date().toISOString(),
    };
    const nextDb = recalculateTankState({
      ...dbRef.current,
      refills: dbRef.current.refills.map((rf) => (rf.id === id ? verifiedRefill : rf)),
    });
    commitDb(nextDb);
    void runCloudTask(async () => {
      if (!fbUser) return;
      await upsertCloudRefill(fbUser.uid, verifiedRefill);
      await saveCloudWorkspaceSettings(fbUser, nextDb);
    });
  };

  const handleDeleteRefill = (id: string) => {
    const nextDb = recalculateTankState({
      ...dbRef.current,
      refills: dbRef.current.refills.filter((rf) => rf.id !== id),
    });
    commitDb(nextDb);
    void runCloudTask(async () => {
      if (!fbUser) return;
      await deleteCloudRefill(fbUser.uid, id);
      await saveCloudWorkspaceSettings(fbUser, nextDb);
    });
  };

  const handleUpdateTankCapacity = (capacity: number, tankId?: string) => {
    const targetId = normalizeTankId(tankId || getActiveTank(dbRef.current).id);
    const nextTanks = ensureDbTanks(dbRef.current).map((t) =>
      t.id === targetId ? { ...t, capacity: Math.max(100, capacity) } : t
    );
    const nextDb = recalculateTankState({
      ...dbRef.current,
      tanks: nextTanks,
    });
    commitDb(nextDb);
    scheduleSettingsSync(fbUser, nextDb);
  };

  const handleUpdateTankMeter = (meterTotal: number, tankId?: string) => {
    const targetId = normalizeTankId(tankId || getActiveTank(dbRef.current).id);
    const nextTanks = ensureDbTanks(dbRef.current).map((t) =>
      t.id === targetId ? { ...t, meterTotal: Math.max(0, round2(meterTotal)) } : t
    );
    const nextDb = recalculateTankState({
      ...dbRef.current,
      tanks: nextTanks,
    });
    commitDb(nextDb);
    scheduleSettingsSync(fbUser, nextDb);
  };

  const handleUpdateTankBalance = (
    targetBalance: number,
    tankId?: string
  ): { appliedBalance: number; clamped: boolean } => {
    const targetId = normalizeTankId(tankId || getActiveTank(dbRef.current).id);
    const tRecords = getTankRecords(dbRef.current.records, targetId);
    const tRefills = getTankRefills(dbRef.current.refills, targetId).filter(
      (r) => r.verified !== false
    );
    const totalVerifiedRefills = round2(
      tRefills.reduce((sum, r) => sum + (Number(r.qty) || 0), 0)
    );
    const totalDispensed = round2(
      tRecords.reduce((sum, r) => sum + (Number(r.dispensed) || 0), 0)
    );
    const rawSeed = round2(targetBalance - totalVerifiedRefills + totalDispensed);
    const clamped = rawSeed < 0;
    const nextSeed = clamped ? 0 : rawSeed;
    const appliedBalance = round2(nextSeed + totalVerifiedRefills - totalDispensed);

    const nextTanks = ensureDbTanks(dbRef.current).map((t) =>
      t.id === targetId ? { ...t, openingTankSeed: nextSeed } : t
    );
    const nextDb = recalculateTankState({
      ...dbRef.current,
      tanks: nextTanks,
    });
    commitDb(nextDb);
    scheduleSettingsSync(fbUser, nextDb);
    return { appliedBalance, clamped };
  };

  const handleToggleLock = (date: string, tankId?: string) => {
    const targetTankId = tankId ? normalizeTankId(tankId) : undefined;
    const existing = dbRef.current.records.find(
      (x) =>
        x.date === date &&
        (targetTankId ? normalizeTankId(x.tankId) === targetTankId : true)
    );
    if (!existing) return;
    const resolvedTankId = normalizeTankId(existing.tankId);
    const nextLocked = !existing.locked;
    const nextDb: DB = {
      ...dbRef.current,
      records: dbRef.current.records.map((x) =>
        x.date === date && normalizeTankId(x.tankId) === resolvedTankId
          ? { ...x, locked: nextLocked }
          : x
      ),
    };
    commitDb(nextDb);
    void runCloudTask(async () => {
      if (!fbUser) return;
      await toggleCloudRecordLock(fbUser.uid, date, nextLocked, resolvedTankId);
    });
  };

  const handleDeleteRecord = (date: string, tankId?: string) => {
    const targetTankId = tankId ? normalizeTankId(tankId) : undefined;
    const existing = dbRef.current.records.find(
      (x) =>
        x.date === date &&
        (targetTankId ? normalizeTankId(x.tankId) === targetTankId : true)
    );
    const resolvedTankId = normalizeTankId(existing?.tankId ?? targetTankId);
    const nextDb = recalculateTankState({
      ...dbRef.current,
      records: dbRef.current.records.filter(
        (x) => !(x.date === date && normalizeTankId(x.tankId) === resolvedTankId)
      ),
    });
    commitDb(nextDb);
    void runCloudTask(async () => {
      if (!fbUser) return;
      await deleteCloudRecord(fbUser.uid, date, resolvedTankId);
      await saveCloudWorkspaceSettings(fbUser, nextDb);
    });
  };

  const handleUpdateCompany = (company: string) => {
    const nextDb: DB = { ...dbRef.current, company };
    commitDb(nextDb);
    scheduleSettingsSync(fbUser, nextDb);
  };

  const handleUpdateUnit = (unit: DB['unit']) => {
    const nextDb: DB = { ...dbRef.current, unit };
    commitDb(nextDb);
    scheduleSettingsSync(fbUser, nextDb);
  };

  const handleImportDB = (nextDb: DB) => {
    const normalized = recalculateTankState(nextDb);
    commitDb(normalized);
    if (fbUser && fbUser.emailVerified) {
      void runCloudTask(() => uploadFullDbToCloud(fbUser, normalized));
    }
  };

  const handleUploadLocalToCloud = () => {
    if (!fbUser || !fbUser.emailVerified) return;
    void runCloudTask(() => uploadFullDbToCloud(fbUser, dbRef.current));
  };

  if (showAuth) {
    return (
      <AuthView
        onContinueOffline={() => setShowAuth(false)}
        onGoogleSuccess={() => {
          setShowAuth(false);
          setTab('dash');
        }}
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
            lang={lang === 'bn' ? 'bn' : 'en'}
            aiConnected={aiStatus.connected}
            onOpenCalculator={() => setTab('calc')}
            onOpenScanner={() => setScannerOpen(true)}
            onOpenTank={() => setTab('tank')}
            onOpenReports={() => setTab('rep')}
            onOpenProfile={() => setTab('set')}
            onOpenSettings={() => setTab('set')}
            onOpenAi={() => setTab('ai')}
            onSelectTank={handleSelectTank}
            onManageTanks={() => setTab('set')}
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
            onUpdateTankMeter={handleUpdateTankMeter}
            onSelectTank={handleSelectTank}
            onManageTanks={() => setTab('set')}
            onOpenTank={() => setTab('tank')}
            onOpenScanner={() => setScannerOpen(true)}
            onOpenAi={() => setTab('ai')}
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
            onVerifyRefill={handleVerifyRefill}
            onUpdateTankCapacity={handleUpdateTankCapacity}
            onUpdateTankBalance={handleUpdateTankBalance}
            onSelectTank={handleSelectTank}
            onManageTanks={() => setTab('set')}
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
            onSelectTank={handleSelectTank}
            onManageTanks={() => setTab('set')}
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
            onUpdateCompany={handleUpdateCompany}
            onUpdateUnit={handleUpdateUnit}
            onImportDB={handleImportDB}
            onLogout={() => void handleLogoutOrSwitch()}
            logoutLabel="Google Sign In"
            downloadBackupLabel={t.downloadBackup}
            importBackupLabel={t.importBackup}
            isGoogleSignedIn={Boolean(fbUser)}
            cloudStatus={cloudStatus}
            cloudError={cloudError}
            onSyncNow={() => {
              if (fbUser) void syncFromCloud(fbUser);
            }}
            onUploadLocalToCloud={handleUploadLocalToCloud}
            onSignInGoogle={() => setShowAuth(true)}
            onAddTank={handleAddTank}
            onUpdateTank={handleUpdateTank}
            onDeleteTank={handleDeleteTank}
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
