import type {
  DB,
  DayRec,
  FleetVehicle,
  FuelAlert,
  FuelRow,
  FuelTank,
  FuelUnit,
  Refill,
  TankDaySummary,
} from '../types/fuel';

export const DEFAULT_TANK_ID = 'tank-1';
export const METER_ROLLOVER_MODULO = 1000000;

export const DB_STORAGE_KEY = 'nahid_fuel_single_v3';
export const SESSION_STORAGE_KEY = 'nahid_fuel_sess_v3';

export const INITIAL_DB: DB = {
  users: [
    {
      id: '1',
      name: 'Company Boss',
      email: 'boss@company.com',
      pass: '123456',
      role: 'boss',
    },
    {
      id: '2',
      name: 'Pump Operator',
      email: 'staff@company.com',
      pass: '123456',
      role: 'staff',
    },
  ],
  company: 'Nahid Fleet Operations',
  unit: 'Liters',
  meterTotal: 0,
  tankBalance: 0,
  tankCapacity: 0,
  openingTankSeed: 0,
  aiPrimary: 'auto',
  apkUrl: '',
  fleet: [
    { no: 'EX 301', type: 'Excavator' },
    { no: 'EX 302', type: 'Excavator' },
    { no: 'DT 104', type: 'Dump Truck' },
    { no: 'WL 208', type: 'Wheel Loader' },
    { no: 'GR 112', type: 'Grader' },
  ],
  records: [],
  refills: [],
};

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function unitAbbr(unit: FuelUnit): string {
  return unit === 'Gallons' ? 'gal' : 'L';
}

export function computeDispensed(
  todayMeter: number,
  startMeter: number,
  rollover = false
): number {
  if (rollover && todayMeter < startMeter && startMeter < METER_ROLLOVER_MODULO && todayMeter >= 0) {
    return round2(METER_ROLLOVER_MODULO - startMeter + todayMeter);
  }
  return round2(todayMeter - startMeter);
}

export function formatSixDigitMeter(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '000000';
  const rounded = round2(value);
  const intPart = Math.floor(rounded);
  const fracPart = rounded - intPart;
  const paddedInt = String(intPart).padStart(6, '0');
  if (fracPart > 0.0001) {
    const dec = rounded.toFixed(2).split('.')[1].replace(/0+$/, '');
    return `${paddedInt}.${dec}`;
  }
  return paddedInt;
}

export function normalizeTankId(tankId?: string): string {
  const cleaned = (tankId ?? '').trim();
  return cleaned || DEFAULT_TANK_ID;
}

export function getRecordDocId(tankId: string | undefined, date: string): string {
  const norm = normalizeTankId(tankId);
  return norm === DEFAULT_TANK_ID ? date : `${norm}_${date}`;
}

export function makeTankSlug(name: string, existingIds: readonly string[]): string {
  const existing = new Set(existingIds);
  let num = existing.size + 1;
  let candidate = `tank-${num}`;
  while (existing.has(candidate)) {
    num += 1;
    candidate = `tank-${num}`;
  }
  const baseSlug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 18);
  if (!baseSlug) return candidate;
  const named = `tank-${num}-${baseSlug}`;
  return named.length <= 28 && !existing.has(named) ? named : candidate;
}

export function computeClosingTank(
  openingTank: number,
  refillQty: number,
  dispensed: number
): number {
  return round2(openingTank + refillQty - dispensed);
}

export function computeVehicleSum(entries: readonly FuelRow[]): number {
  return round2(
    entries.reduce((sum, entry) => sum + (Number(entry.liters) || 0), 0)
  );
}

export function detectDuplicateVehicles(entries: readonly FuelRow[]): string[] {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const normalized = entry.vehicle.trim().toUpperCase();
    if (!normalized) continue;
    counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
  }
  const dups: string[] = [];
  for (const [vehicle, count] of counts.entries()) {
    if (count > 1) dups.push(vehicle);
  }
  return dups.sort((a, b) => a.localeCompare(b));
}

export function findMissingVehicles(
  fleet: readonly FleetVehicle[],
  entries: readonly FuelRow[]
): string[] {
  const fueledSet = new Set(
    entries
      .map((entry) => entry.vehicle.trim().toUpperCase())
      .filter(Boolean)
  );
  return fleet
    .map((f) => f.no.trim().toUpperCase())
    .filter((no) => no && !fueledSet.has(no));
}

export function buildDaySummary(
  dispensed: number,
  vehSum: number,
  diff: number,
  unit: FuelUnit,
  dups: readonly string[]
): string {
  const abbr = unitAbbr(unit);
  const dupNote =
    dups.length > 0 ? ` Duplicates: ${dups.join(', ')}.` : '';
  if (Math.abs(diff) < 0.01) {
    return `Exact match (${dispensed} ${abbr}).${dupNote}`;
  }
  const direction = diff > 0 ? 'Unaccounted meter surplus' : 'Vehicle total exceeds meter';
  return `${Math.abs(diff)} ${abbr} difference — ${direction} (Meter ${dispensed} ${abbr} vs Vehicles ${vehSum} ${abbr}).${dupNote}`;
}

export function getDayRefillTotal(
  refills: readonly Refill[],
  date: string,
  includePending = false
): number {
  return round2(
    refills
      .filter((r) => r.date === date && (includePending || r.verified !== false))
      .reduce((sum, r) => sum + (Number(r.qty) || 0), 0)
  );
}

export function getDayPendingRefillTotal(
  refills: readonly Refill[],
  date: string
): number {
  return round2(
    refills
      .filter((r) => r.date === date && r.verified === false)
      .reduce((sum, r) => sum + (Number(r.qty) || 0), 0)
  );
}

export function computeMonthlyTotal(
  records: readonly DayRec[],
  yearMonth: string
): number {
  return round2(
    records
      .filter((r) => r.date.startsWith(yearMonth))
      .reduce((sum, r) => sum + (Number(r.dispensed) || 0), 0)
  );
}

export function validateDaySubmission(params: {
  todayMeterRaw: string;
  autoPrev: number;
  resetNew: number | null;
  rollover?: boolean;
  rows: readonly FuelRow[];
  isLocked: boolean;
  isBoss: boolean;
}): { ok: true; todayMeter: number; startMeter: number } | { ok: false; error: string } {
  if (params.isLocked && !params.isBoss) {
    return { ok: false, error: 'This date is locked by the Company Boss.' };
  }
  if (params.todayMeterRaw.trim() === '') {
    return { ok: false, error: 'Enter today’s 6-digit pump meter reading.' };
  }
  const tm = Number(params.todayMeterRaw);
  if (!Number.isFinite(tm) || tm < 0) {
    return { ok: false, error: 'Enter a valid non-negative meter reading.' };
  }
  const startMeter = params.resetNew ?? params.autoPrev;
  if (params.rollover && params.resetNew === null && tm < startMeter) {
    if (startMeter >= METER_ROLLOVER_MODULO || tm >= METER_ROLLOVER_MODULO) {
      return {
        ok: false,
        error: '6-digit rollover requires both previous and today readings below 1,000,000.',
      };
    }
  } else if (params.resetNew === null && tm < params.autoPrev) {
    return {
      ok: false,
      error: `Today's reading (${tm}) cannot be lower than previous TOTAL (${params.autoPrev}). Turn on Rollover if the 6-digit meter passed 999999, or use Meter Reset.`,
    };
  }
  if (params.resetNew !== null && tm < params.resetNew) {
    return {
      ok: false,
      error: `Today's reading (${tm}) cannot be lower than reset start value (${params.resetNew}).`,
    };
  }
  if (params.rows.length === 0) {
    return { ok: false, error: 'Add at least one vehicle row before saving.' };
  }
  for (const row of params.rows) {
    if (!row.vehicle.trim()) {
      return { ok: false, error: `Row #${row.serial}: enter a vehicle number.` };
    }
    if (!Number.isFinite(Number(row.liters)) || Number(row.liters) < 0) {
      return { ok: false, error: `Row #${row.serial}: fuel quantity cannot be negative.` };
    }
  }
  return { ok: true, todayMeter: tm, startMeter };
}

export function formatCsvCell(value: string | number): string {
  const str = String(value);
  // Mitigate spreadsheet formula injection when exported to Excel/CSV
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  const escaped = neutralized.replace(/"/g, '""');
  return /[",\n\r]/.test(escaped) ? `"${escaped}"` : escaped;
}

export function buildReceiptCsv(record: DayRec, unit: FuelUnit): string {
  const header = ['#', 'Vehicle', 'Type', unit, 'Time', 'Note']
    .map(formatCsvCell)
    .join(',');
  const lines = record.entries.map((entry) =>
    [
      entry.serial,
      entry.vehicle,
      entry.type,
      entry.liters,
      entry.time,
      entry.note ?? '',
    ]
      .map(formatCsvCell)
      .join(',')
  );
  const summary = [
    '',
    ['Receipt ID', record.receiptId],
    ['Date', record.date],
    ['Prev Meter', record.prevMeter],
    ['Today Meter', record.todayMeter],
    ['Dispensed', record.dispensed],
    ['Vehicle Sum', record.vehSum],
    ['Difference', record.diff],
    ['Opening Tank', record.openTank],
    ['Refill', record.refill],
    ['Closing Tank', record.closeTank],
  ].map((row) => (Array.isArray(row) ? row.map(formatCsvCell).join(',') : row));
  return [header, ...lines, ...summary].join('\n');
}

export function sanitizeExternalUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function formatReceiptShareText(
  company: string,
  record: DayRec,
  unit: FuelUnit
): string {
  const abbr = unitAbbr(unit);
  return [
    `${company} — Daily Fuel Receipt`,
    `Receipt: ${record.receiptId}`,
    `Date: ${record.date}`,
    `Meter: ${record.prevMeter} -> ${record.todayMeter} (${record.dispensed} ${abbr})`,
    `Vehicles Total: ${record.vehSum} ${abbr} (${record.fueledCount} fueled)`,
    `Tank Closing: ${record.closeTank} ${abbr}`,
    `Status: ${record.summary}`,
  ].join('\n');
}

export function normalizeImportedDB(raw: unknown): DB | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<DB>;
  if (!Array.isArray(candidate.records) || !Array.isArray(candidate.fleet)) {
    return null;
  }
  return {
    users:
      Array.isArray(candidate.users) && candidate.users.length > 0
        ? candidate.users
        : INITIAL_DB.users,
    company:
      typeof candidate.company === 'string' && candidate.company.trim()
        ? candidate.company.trim()
        : INITIAL_DB.company,
    unit: candidate.unit === 'Gallons' ? 'Gallons' : 'Liters',
    meterTotal:
      typeof candidate.meterTotal === 'number' && Number.isFinite(candidate.meterTotal)
        ? candidate.meterTotal
        : 0,
    tankBalance:
      typeof candidate.tankBalance === 'number' && Number.isFinite(candidate.tankBalance)
        ? candidate.tankBalance
        : 0,
    tankCapacity:
      typeof candidate.tankCapacity === 'number' &&
      Number.isFinite(candidate.tankCapacity) &&
      candidate.tankCapacity > 0
        ? candidate.tankCapacity
        : undefined,
    openingTankSeed:
      typeof candidate.openingTankSeed === 'number' &&
      Number.isFinite(candidate.openingTankSeed)
        ? candidate.openingTankSeed
        : undefined,
    tanks: Array.isArray(candidate.tanks)
      ? candidate.tanks
          .filter((t): t is FuelTank => Boolean(t && typeof t === 'object' && typeof t.id === 'string' && typeof t.name === 'string'))
          .slice(0, 20)
          .map((t) => ({
            id: normalizeTankId(t.id),
            name: t.name.trim().slice(0, 60) || 'Tank',
            capacity:
              typeof t.capacity === 'number' && Number.isFinite(t.capacity) && t.capacity >= 0
                ? t.capacity
                : 0,
            openingTankSeed:
              typeof t.openingTankSeed === 'number' && Number.isFinite(t.openingTankSeed)
                ? round2(t.openingTankSeed)
                : 0,
            meterTotal:
              typeof t.meterTotal === 'number' && Number.isFinite(t.meterTotal) && t.meterTotal >= 0
                ? round2(t.meterTotal)
                : 0,
            tankBalance:
              typeof t.tankBalance === 'number' && Number.isFinite(t.tankBalance)
                ? round2(t.tankBalance)
                : 0,
            note: typeof t.note === 'string' ? t.note.trim().slice(0, 140) : undefined,
            active: t.active !== false,
          }))
      : undefined,
    activeTankId:
      typeof candidate.activeTankId === 'string' && candidate.activeTankId.trim()
        ? candidate.activeTankId.trim()
        : DEFAULT_TANK_ID,
    aiPrimary:
      candidate.aiPrimary === 'gemini' ||
      candidate.aiPrimary === 'groq' ||
      candidate.aiPrimary === 'auto'
        ? candidate.aiPrimary
        : 'auto',
    apkUrl:
      typeof candidate.apkUrl === 'string'
        ? sanitizeExternalUrl(candidate.apkUrl)
        : '',
    fleet: candidate.fleet,
    records: candidate.records,
    refills: Array.isArray(candidate.refills) ? candidate.refills : [],
  };
}

export function getEffectiveTankCapacity(db: Pick<DB, 'tankCapacity' | 'tankBalance'>): number {
  if (typeof db.tankCapacity === 'number' && Number.isFinite(db.tankCapacity) && db.tankCapacity > 0) {
    return db.tankCapacity;
  }
  return Math.max(20000, Math.ceil(Math.max(0, db.tankBalance) / 5000) * 5000);
}

export function computePercentOfCapacity(amount: number, capacity: number): number {
  if (!Number.isFinite(amount) || !Number.isFinite(capacity) || capacity <= 0) return 0;
  const raw = Math.round(((amount / capacity) * 100 + Number.EPSILON) * 10) / 10;
  return Math.max(0, Math.min(100, raw));
}

export function ensureDbTanks(
  db: Pick<DB, 'tanks' | 'tankCapacity' | 'tankBalance' | 'openingTankSeed' | 'meterTotal' | 'records' | 'refills'>
): FuelTank[] {
  if (Array.isArray(db.tanks) && db.tanks.length > 0) {
    return db.tanks;
  }
  const seed = resolveOpeningTankSeed(db);
  const cap =
    typeof db.tankCapacity === 'number' && Number.isFinite(db.tankCapacity) && db.tankCapacity >= 0
      ? db.tankCapacity
      : 0;
  return [
    {
      id: DEFAULT_TANK_ID,
      name: 'Tank 1 (Main)',
      capacity: cap,
      openingTankSeed: seed,
      meterTotal: round2(Number(db.meterTotal) || 0),
      tankBalance: round2(Number(db.tankBalance) || seed),
      active: true,
    },
  ];
}

export function getTankRecords(records: readonly DayRec[], tankId: string): DayRec[] {
  const norm = normalizeTankId(tankId);
  return records.filter((r) => normalizeTankId(r.tankId) === norm);
}

export function getTankRefills(refills: readonly Refill[], tankId: string): Refill[] {
  const norm = normalizeTankId(tankId);
  return refills.filter((r) => normalizeTankId(r.tankId) === norm);
}

export function getActiveTank(
  db: Pick<DB, 'tanks' | 'activeTankId' | 'tankCapacity' | 'tankBalance' | 'openingTankSeed' | 'meterTotal' | 'records' | 'refills'>,
  overrideTankId?: string
): FuelTank {
  const tanks = ensureDbTanks(db);
  const targetId = overrideTankId || db.activeTankId || DEFAULT_TANK_ID;
  return tanks.find((t) => t.id === targetId) ?? tanks[0];
}

/**
 * Derive the initial opening seed balance for databases saved before
 * `openingTankSeed` was tracked, preserving existing stored balances.
 */
export function resolveOpeningTankSeed(db: Pick<DB, 'openingTankSeed' | 'tankBalance' | 'records' | 'refills'>): number {
  if (typeof db.openingTankSeed === 'number' && Number.isFinite(db.openingTankSeed)) {
    return round2(db.openingTankSeed);
  }
  const totalRefills = db.refills
    .filter((r) => r.verified !== false)
    .reduce((sum, r) => sum + (Number(r.qty) || 0), 0);
  const totalDispensed = db.records.reduce((sum, r) => sum + (Number(r.dispensed) || 0), 0);
  return round2(db.tankBalance - totalRefills + totalDispensed);
}

function buildTimelineCore(
  seed: number,
  records: readonly DayRec[],
  refills: readonly Refill[],
  extraDates: readonly string[] = []
): Map<string, TankDaySummary> {
  const dateSet = new Set<string>();
  for (const rec of records) if (rec.date) dateSet.add(rec.date);
  for (const rf of refills) if (rf.date) dateSet.add(rf.date);
  for (const d of extraDates) if (d) dateSet.add(d);

  const sortedDates = Array.from(dateSet).sort((a, b) => a.localeCompare(b));
  const refillByDate = new Map<string, number>();
  const pendingByDate = new Map<string, number>();
  for (const rf of refills) {
    if (rf.verified === false) {
      pendingByDate.set(rf.date, round2((pendingByDate.get(rf.date) ?? 0) + (Number(rf.qty) || 0)));
    } else {
      refillByDate.set(rf.date, round2((refillByDate.get(rf.date) ?? 0) + (Number(rf.qty) || 0)));
    }
  }

  const dispensedByDate = new Map<string, number>();
  for (const rec of records) {
    dispensedByDate.set(rec.date, round2(Number(rec.dispensed) || 0));
  }

  let running = round2(seed);
  const timeline = new Map<string, TankDaySummary>();

  for (const date of sortedDates) {
    const openingBalance = round2(running);
    const newRefill = round2(refillByDate.get(date) ?? 0);
    const pendingRefill = round2(pendingByDate.get(date) ?? 0);
    const totalAvailable = round2(openingBalance + newRefill);
    const dispensedToday = round2(dispensedByDate.get(date) ?? 0);
    const closingBalance = round2(totalAvailable - dispensedToday);

    const entry: TankDaySummary = {
      date,
      openingBalance,
      newRefill,
      totalAvailable,
      dispensedToday,
      closingBalance,
    };
    if (pendingRefill > 0) {
      entry.pendingRefill = pendingRefill;
    }
    timeline.set(date, entry);

    running = closingBalance;
  }

  return timeline;
}

/**
 * Build chronological daily opening/refill/available/dispensed/closing balances.
 * Each day's opening balance automatically carries forward from the previous
 * day's closing balance. Only verified refills count toward live balances.
 */
export function buildTankTimeline(
  db: Pick<DB, 'openingTankSeed' | 'tankBalance' | 'records' | 'refills' | 'tanks' | 'tankCapacity' | 'meterTotal'>,
  extraDates: readonly string[] = [],
  tankId?: string
): Map<string, TankDaySummary> {
  if (tankId) {
    const tanks = ensureDbTanks(db);
    const tank = tanks.find((t) => t.id === tankId);
    const seed = tank ? tank.openingTankSeed : 0;
    return buildTimelineCore(
      seed,
      getTankRecords(db.records, tankId),
      getTankRefills(db.refills, tankId),
      extraDates
    );
  }
  return buildTimelineCore(resolveOpeningTankSeed(db), db.records, db.refills, extraDates);
}

export function getTankDaySummary(
  db: Pick<DB, 'openingTankSeed' | 'tankBalance' | 'records' | 'refills' | 'tanks' | 'tankCapacity' | 'meterTotal'>,
  targetDate: string,
  tankId?: string
): TankDaySummary {
  const timeline = buildTankTimeline(db, [targetDate], tankId);
  const hit = timeline.get(targetDate);
  if (hit) return hit;
  const seed = tankId
    ? (ensureDbTanks(db).find((t) => t.id === tankId)?.openingTankSeed ?? 0)
    : resolveOpeningTankSeed(db);
  return {
    date: targetDate,
    openingBalance: seed,
    newRefill: 0,
    totalAvailable: seed,
    dispensedToday: 0,
    closingBalance: seed,
  };
}

/**
 * Recompute all per-tank daily record tank fields, tank balances, and combined
 * workspace totals from each tank's chronological verified refill + dispensed timeline.
 */
export function recalculateTankState(db: DB): DB {
  const baseTanks = ensureDbTanks(db);
  const timelinesByTank = new Map<string, Map<string, TankDaySummary>>();

  const updatedTanks: FuelTank[] = baseTanks.map((tank) => {
    const tRecords = getTankRecords(db.records, tank.id);
    const tRefills = getTankRefills(db.refills, tank.id);
    const seed = round2(Number(tank.openingTankSeed) || 0);
    const timeline = buildTimelineCore(seed, tRecords, tRefills);
    timelinesByTank.set(tank.id, timeline);

    const sortedDates = Array.from(timeline.keys()).sort((a, b) => a.localeCompare(b));
    const latestDate = sortedDates[sortedDates.length - 1];
    const latestBalance = latestDate
      ? (timeline.get(latestDate)?.closingBalance ?? seed)
      : seed;

    const latestRec = [...tRecords].sort((a, b) => b.date.localeCompare(a.date))[0];
    const nextMeter = latestRec
      ? round2(Number(latestRec.todayMeter) || 0)
      : round2(Number(tank.meterTotal) || 0);

    return {
      ...tank,
      openingTankSeed: seed,
      tankBalance: round2(latestBalance),
      meterTotal: nextMeter,
    };
  });

  const primaryTank = updatedTanks[0];
  const validTankIds = new Set(updatedTanks.map((t) => t.id));

  const updatedRecords = db.records
    .map((rec) => {
      const tid = normalizeTankId(rec.tankId);
      const effectiveTid = validTankIds.has(tid) ? tid : primaryTank.id;
      const day = timelinesByTank.get(effectiveTid)?.get(rec.date);
      if (!day) return { ...rec, tankId: effectiveTid };
      return {
        ...rec,
        tankId: effectiveTid,
        openTank: day.openingBalance,
        refill: day.newRefill,
        closeTank: day.closingBalance,
      };
    })
    .sort((a, b) => {
      const cmp = b.date.localeCompare(a.date);
      if (cmp !== 0) return cmp;
      return normalizeTankId(a.tankId).localeCompare(normalizeTankId(b.tankId));
    });

  const totalBalance = round2(
    updatedTanks.reduce((sum, t) => sum + (Number(t.tankBalance) || 0), 0)
  );
  const totalCapacity = round2(
    updatedTanks.reduce((sum, t) => sum + (Number(t.capacity) || 0), 0)
  );

  const activeTankId =
    db.activeTankId && validTankIds.has(db.activeTankId)
      ? db.activeTankId
      : primaryTank.id;

  return {
    ...db,
    tanks: updatedTanks,
    activeTankId,
    openingTankSeed: primaryTank.openingTankSeed,
    tankBalance: totalBalance,
    tankCapacity: totalCapacity,
    meterTotal: primaryTank.meterTotal,
    records: updatedRecords,
  };
}

/**
 * Deterministic instant alert engine for shortages, over-dispensing, low stock,
 * tank capacity overflows, pending unverified refills, meter rollovers, and
 * unusual vehicle usage spikes.
 */
export function detectFuelAlerts(
  db: DB,
  targetDate: string,
  filterTankId?: string
): FuelAlert[] {
  const tanks = ensureDbTanks(db);
  const scope = filterTankId
    ? tanks.filter((t) => t.id === filterTankId)
    : tanks;
  const abbr = unitAbbr(db.unit);
  const alerts: FuelAlert[] = [];

  for (const tank of scope) {
    const tRecords = getTankRecords(db.records, tank.id).sort((a, b) =>
      b.date.localeCompare(a.date)
    );
    const tRefills = getTankRefills(db.refills, tank.id);
    const summary = getTankDaySummary(db, targetDate, tank.id);
    const dayRec = tRecords.find((r) => r.date === targetDate);
    const status = getTankStatus(summary.closingBalance, tank.capacity);

    // 1. Meter vs Vehicle discrepancy (shortage or over)
    if (dayRec) {
      if (dayRec.diff > 0.01) {
        alerts.push({
          id: `${tank.id}-${targetDate}-short`,
          tankId: tank.id,
          tankName: tank.name,
          severity: 'critical',
          code: 'shortage',
          delta: dayRec.diff,
          titleEn: `Short by ${dayRec.diff} ${abbr} (${tank.name})`,
          titleBn: `${tank.name}: ${dayRec.diff} ${abbr} শর্ট আছে`,
          detailEn: `Pump meter dispensed ${dayRec.dispensed} ${abbr}, but vehicle entries total ${dayRec.vehSum} ${abbr}. Check for a missing machine entry.`,
          detailBn: `মিটারে বের হয়েছে ${dayRec.dispensed} ${abbr}, কিন্তু গাড়ির হিসাবে ${dayRec.vehSum} ${abbr}। কোনো গাড়ির এন্ট্রি বাদ পড়েছে কিনা দেখুন।`,
        });
      } else if (dayRec.diff < -0.01) {
        const absDiff = round2(Math.abs(dayRec.diff));
        alerts.push({
          id: `${tank.id}-${targetDate}-over`,
          tankId: tank.id,
          tankName: tank.name,
          severity: 'warning',
          code: 'over',
          delta: dayRec.diff,
          titleEn: `Over by ${absDiff} ${abbr} (${tank.name})`,
          titleBn: `${tank.name}: ${absDiff} ${abbr} বেশি (ওভার) লেখা হয়েছে`,
          detailEn: `Vehicle entries total ${dayRec.vehSum} ${abbr}, exceeding meter dispensed ${dayRec.dispensed} ${abbr}. Check for duplicate entries or meter typo.`,
          detailBn: `গাড়ির মোট হিসাব ${dayRec.vehSum} ${abbr}, যা মিটারের ${dayRec.dispensed} ${abbr}-এর চেয়ে বেশি। ডাবল এন্ট্রি বা লেখার ভুল চেক করুন।`,
        });
      }

      if (dayRec.meterRollover) {
        alerts.push({
          id: `${tank.id}-${targetDate}-rollover`,
          tankId: tank.id,
          tankName: tank.name,
          severity: 'info',
          code: 'meter_rollover',
          titleEn: `6-Digit Meter Rollover (${tank.name})`,
          titleBn: `${tank.name}: ৬-ডিজিট মিটার রোলওভার হয়েছে`,
          detailEn: `Reading passed 999999 from ${formatSixDigitMeter(dayRec.prevMeter)} to ${formatSixDigitMeter(dayRec.todayMeter)} (${dayRec.dispensed} ${abbr}).`,
          detailBn: `মিটার ৯৯৯৯৯৯ পার করে ${formatSixDigitMeter(dayRec.prevMeter)} থেকে ${formatSixDigitMeter(dayRec.todayMeter)} হয়েছে (${dayRec.dispensed} ${abbr})।`,
        });
      }

      // 2. Unusual vehicle usage spike vs previous days
      const pastRecords = tRecords.filter((r) => r.date < targetDate).slice(0, 7);
      if (pastRecords.length >= 2) {
        for (const entry of dayRec.entries) {
          const qty = Number(entry.liters) || 0;
          if (qty < 60) continue;
          const key = entry.vehicle.trim().toUpperCase();
          if (!key) continue;
          const samples: number[] = [];
          for (const pr of pastRecords) {
            const hit = pr.entries.find((e) => e.vehicle.trim().toUpperCase() === key);
            if (hit && hit.liters > 0) samples.push(hit.liters);
          }
          if (samples.length >= 2) {
            const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
            if (avg > 0 && qty >= avg * 1.6) {
              const roundedAvg = round2(avg);
              alerts.push({
                id: `${tank.id}-${targetDate}-spike-${key}`,
                tankId: tank.id,
                tankName: tank.name,
                severity: 'warning',
                code: 'usage_spike',
                delta: round2(qty - roundedAvg),
                titleEn: `High usage: ${key} (${qty} ${abbr})`,
                titleBn: `অস্বাভাবিক খরচ: ${key} (${qty} ${abbr})`,
                detailEn: `${key} used ${qty} ${abbr} today vs usual average ${roundedAvg} ${abbr} in ${tank.name}.`,
                detailBn: `${tank.name}-এ ${key} আজ ${qty} ${abbr} নিয়েছে (গড়ে সাধারণত ${roundedAvg} ${abbr})।`,
              });
            }
          }
        }
      }
    }

    // 3. Pending unverified refills
    const pendingCount = tRefills.filter((r) => r.verified === false).length;
    if (pendingCount > 0) {
      const pendingQty = round2(
        tRefills
          .filter((r) => r.verified === false)
          .reduce((sum, r) => sum + (Number(r.qty) || 0), 0)
      );
      alerts.push({
        id: `${tank.id}-pending-refills`,
        tankId: tank.id,
        tankName: tank.name,
        severity: 'warning',
        code: 'pending_refill',
        delta: pendingQty,
        titleEn: `${pendingCount} pending refill${pendingCount > 1 ? 's' : ''} (${pendingQty.toLocaleString()} ${abbr})`,
        titleBn: `${tank.name}: ${pendingCount}টি রিফিল ভেরিফাই বাকি (${pendingQty.toLocaleString()} ${abbr})`,
        detailEn: `Verify delivery slips in ${tank.name} so these liters add into the live closing balance.`,
        detailBn: `${tank.name}-এর স্লিপ মিলিয়ে Verify চাপলে এই তেল মোট ব্যালেন্সে যোগ হবে।`,
      });
    }

    // 4. Over-capacity check (only when user has configured tank capacity)
    if (tank.capacity > 0 && summary.closingBalance > tank.capacity) {
      const overBy = round2(summary.closingBalance - tank.capacity);
      alerts.push({
        id: `${tank.id}-${targetDate}-overcap`,
        tankId: tank.id,
        tankName: tank.name,
        severity: 'critical',
        code: 'over_capacity',
        delta: overBy,
        titleEn: `Over capacity by ${overBy.toLocaleString()} ${abbr} (${tank.name})`,
        titleBn: `${tank.name}: ক্যাপাসিটির চেয়ে ${overBy.toLocaleString()} ${abbr} বেশি`,
        detailEn: `Balance ${summary.closingBalance.toLocaleString()} ${abbr} exceeds ${tank.name} capacity of ${tank.capacity.toLocaleString()} ${abbr}.`,
        detailBn: `ব্যালেন্স ${summary.closingBalance.toLocaleString()} ${abbr}, যা ক্যাপাসিটি ${tank.capacity.toLocaleString()} ${abbr}-এর বেশি।`,
      });
    }

    // 5. Low or critical tank stock (only when user has configured tank capacity)
    if (tank.capacity > 0 && status.level === 'critical') {
      alerts.push({
        id: `${tank.id}-${targetDate}-critical-stock`,
        tankId: tank.id,
        tankName: tank.name,
        severity: 'critical',
        code: 'low_stock',
        titleEn: `Critical stock in ${tank.name} (${status.percent}%)`,
        titleBn: `${tank.name}-এ তেল প্রায় শেষ (${status.percent}%)`,
        detailEn: `Only ${summary.closingBalance.toLocaleString()} ${abbr} remaining of ${tank.capacity.toLocaleString()} ${abbr}. Schedule refill immediately.`,
        detailBn: `মাত্র ${summary.closingBalance.toLocaleString()} ${abbr} বাকি আছে (মোট ক্যাপাসিটি ${tank.capacity.toLocaleString()} ${abbr})। দ্রুত রিফিল করুন।`,
      });
    } else if (tank.capacity > 0 && status.level === 'low') {
      alerts.push({
        id: `${tank.id}-${targetDate}-low-stock`,
        tankId: tank.id,
        tankName: tank.name,
        severity: 'warning',
        code: 'low_stock',
        titleEn: `Low stock in ${tank.name} (${status.percent}%)`,
        titleBn: `${tank.name}-এ তেল কম আছে (${status.percent}%)`,
        detailEn: `${summary.closingBalance.toLocaleString()} ${abbr} remaining of ${tank.capacity.toLocaleString()} ${abbr}. Plan refill soon.`,
        detailBn: `${summary.closingBalance.toLocaleString()} ${abbr} বাকি আছে (ক্যাপাসিটি ${tank.capacity.toLocaleString()} ${abbr})। রিফিলের পরিকল্পনা করুন।`,
      });
    }
  }

  const rank = { critical: 0, warning: 1, info: 2 };
  return alerts.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

/**
 * Format WhatsApp/office-ready daily evening diesel report in English or Bangla.
 * Supports single-tank or all-tanks combined summary matching the operator's
 * required office format (Previous Meter, Today's Meter, Dispensed, Closing Balance).
 */
export function formatOfficeReportText(params: {
  company: string;
  date: string;
  lang: 'en' | 'bn';
  db: DB;
  tankId?: string | 'all';
  includeVehicles?: boolean;
}): string {
  const { company, date, lang, db, includeVehicles = false } = params;
  const abbr = unitAbbr(db.unit);
  const tanks = ensureDbTanks(db);
  const targetTanks =
    !params.tankId || params.tankId === 'all'
      ? tanks
      : tanks.filter((t) => t.id === params.tankId);
  const displayDate = formatDisplayDate(date);
  const isBn = lang === 'bn';

  const lines: string[] = [];
  if (isBn) {
    lines.push(`*${company} — দৈনিক ডিজেল রিপোর্ট*`);
    lines.push(`তারিখ: ${displayDate}`);
  } else {
    lines.push(`*${company} — Daily Diesel Office Report*`);
    lines.push(`Date: ${displayDate}`);
  }
  lines.push('━━━━━━━━━━━━━━━━');

  let sumRefill = 0;
  let sumPending = 0;
  let sumDispensed = 0;
  let sumClosing = 0;

  for (const tank of targetTanks) {
    const tRecords = getTankRecords(db.records, tank.id);
    const rec = tRecords.find((r) => r.date === date);
    const summary = getTankDaySummary(db, date, tank.id);
    const prevMeter = rec
      ? rec.prevMeter
      : [...tRecords].sort((a, b) => b.date.localeCompare(a.date)).find((r) => r.date < date)?.todayMeter ??
        tank.meterTotal;
    const todayMeter = rec ? rec.todayMeter : prevMeter;
    const pendingQty = summary.pendingRefill ?? 0;
    const pct =
      tank.capacity > 0
        ? Math.max(0, Math.min(100, Math.round((Math.max(0, summary.closingBalance) / tank.capacity) * 100)))
        : 0;

    sumRefill = round2(sumRefill + summary.newRefill);
    sumPending = round2(sumPending + pendingQty);
    sumDispensed = round2(sumDispensed + summary.dispensedToday);
    sumClosing = round2(sumClosing + summary.closingBalance);

    if (isBn) {
      lines.push(`*[${tank.name}]*`);
      lines.push(`গতকালের মিটার: ${formatSixDigitMeter(prevMeter)}`);
      lines.push(`আজকের মিটার: ${formatSixDigitMeter(todayMeter)}`);
      lines.push(`আজকের বের হওয়া তেল: *${summary.dispensedToday.toLocaleString()} ${abbr}*`);
      if (summary.newRefill > 0) {
        lines.push(`নতুন তেল জমা (Verified): +${summary.newRefill.toLocaleString()} ${abbr}`);
      }
      if (pendingQty > 0) {
        lines.push(`পেন্ডিং রিফিল (Verify বাকি): ${pendingQty.toLocaleString()} ${abbr}`);
      }
      lines.push(`ট্যাংকি ব্যালেন্স: *${summary.closingBalance.toLocaleString()} ${abbr}* / ${tank.capacity.toLocaleString()} ${abbr} (${pct}%)`);
      if (rec) {
        const statusText =
          Math.abs(rec.diff) < 0.01
            ? 'সঠিক (Matched)'
            : rec.diff > 0
            ? `শর্ট ${rec.diff} ${abbr}`
            : `ওভার ${Math.abs(rec.diff)} ${abbr}`;
        lines.push(`হিসাবের অবস্থা: ${statusText} (${rec.fueledCount}টি গাড়ি)`);
        if (includeVehicles && rec.entries.length > 0) {
          lines.push('গাড়ির তালিকা:');
          for (const e of rec.entries) {
            if (!e.vehicle.trim() && !e.liters) continue;
            lines.push(`• ${e.vehicle || '—'} — ${Number(e.liters).toLocaleString()} ${abbr}`);
          }
          lines.push(`গাড়ির মোট: ${rec.vehSum.toLocaleString()} ${abbr}`);
        }
      } else {
        lines.push('হিসাবের অবস্থা: আজকের এন্ট্রি এখনো সেভ হয়নি');
      }
    } else {
      lines.push(`*[${tank.name}]*`);
      lines.push(`Previous Meter: ${formatSixDigitMeter(prevMeter)}`);
      lines.push(`Today's Meter: ${formatSixDigitMeter(todayMeter)}`);
      lines.push(`Total Dispensed: *${summary.dispensedToday.toLocaleString()} ${abbr}*`);
      if (summary.newRefill > 0) {
        lines.push(`Refill Added (Verified): +${summary.newRefill.toLocaleString()} ${abbr}`);
      }
      if (pendingQty > 0) {
        lines.push(`Pending Refill (Unverified): ${pendingQty.toLocaleString()} ${abbr}`);
      }
      lines.push(`Closing Tank Balance: *${summary.closingBalance.toLocaleString()} ${abbr}* / ${tank.capacity.toLocaleString()} ${abbr} (${pct}%)`);
      if (rec) {
        const statusText =
          Math.abs(rec.diff) < 0.01
            ? 'Matched'
            : rec.diff > 0
            ? `Short ${rec.diff} ${abbr}`
            : `Over ${Math.abs(rec.diff)} ${abbr}`;
        lines.push(`Status: ${statusText} (${rec.fueledCount} vehicles)`);
        if (includeVehicles && rec.entries.length > 0) {
          lines.push('Vehicles:');
          for (const e of rec.entries) {
            if (!e.vehicle.trim() && !e.liters) continue;
            lines.push(`• ${e.vehicle || '—'} — ${Number(e.liters).toLocaleString()} ${abbr}`);
          }
          lines.push(`Vehicle Total: ${rec.vehSum.toLocaleString()} ${abbr}`);
        }
      } else {
        lines.push('Status: No entry saved yet for this date');
      }
    }
    lines.push('');
  }

  if (targetTanks.length > 1) {
    lines.push('━━━━━━━━━━━━━━━━');
    if (isBn) {
      lines.push(`*মোট (${targetTanks.length}টি ট্যাংকি একসাথে)*`);
      lines.push(`মোট বের হওয়া তেল: *${sumDispensed.toLocaleString()} ${abbr}*`);
      if (sumRefill > 0) lines.push(`মোট নতুন তেল জমা: +${sumRefill.toLocaleString()} ${abbr}`);
      if (sumPending > 0) lines.push(`মোট পেন্ডিং রিফিল: ${sumPending.toLocaleString()} ${abbr}`);
      lines.push(`মোট ট্যাংকি ব্যালেন্স: *${sumClosing.toLocaleString()} ${abbr}*`);
    } else {
      lines.push(`*Combined Total (${targetTanks.length} Tanks)*`);
      lines.push(`Total Dispensed: *${sumDispensed.toLocaleString()} ${abbr}*`);
      if (sumRefill > 0) lines.push(`Total Verified Refill: +${sumRefill.toLocaleString()} ${abbr}`);
      if (sumPending > 0) lines.push(`Total Pending Refill: ${sumPending.toLocaleString()} ${abbr}`);
      lines.push(`Total Closing Balance: *${sumClosing.toLocaleString()} ${abbr}*`);
    }
  }

  return lines.join('\n').trim();
}

export type TankStatusLevel = 'normal' | 'low' | 'critical';

export function getTankStatus(
  balance: number,
  capacity: number
): {
  level: TankStatusLevel;
  label: string;
  subtitle: string;
  percent: number;
} {
  if (!Number.isFinite(capacity) || capacity <= 0) {
    return {
      level: 'normal',
      label: 'Set Capacity',
      subtitle: 'Enter your tank size to track %',
      percent: 0,
    };
  }
  const rawPct = Math.round((Math.max(0, balance) / capacity) * 100);
  const percent = Math.max(0, Math.min(100, rawPct));

  if (balance <= 0 || percent < 15) {
    return {
      level: 'critical',
      label: 'Critical',
      subtitle: balance <= 0 ? 'Tank Empty / Deficit' : 'Refill Immediately',
      percent,
    };
  }
  if (percent < 35) {
    return {
      level: 'low',
      label: 'Low',
      subtitle: 'Plan Refill Soon',
      percent,
    };
  }
  return {
    level: 'normal',
    label: 'Normal',
    subtitle: 'Tank Balance OK',
    percent,
  };
}

export interface TankRunwayInsight {
  tankId: string;
  tankName: string;
  balance: number;
  capacity: number;
  percent: number;
  avgDailyUsage: number;
  daysLeft: number | null;
}

export interface SmartFuelInsights {
  avgDailyUsage: number;
  totalBalance: number;
  totalCapacity: number;
  overallPercent: number;
  daysLeft: number | null;
  topVehicle: { vehicle: string; total: number } | null;
  totalDispensed7d: number;
  activeDaysCount: number;
  pendingRefillsCount: number;
  alertCount: number;
  tankRunways: TankRunwayInsight[];
}

export function computeSmartInsights(db: DB, targetDate: string): SmartFuelInsights {
  const tanks = ensureDbTanks(db);
  const tankRunways: TankRunwayInsight[] = [];
  let totalBalance = 0;
  let totalCapacity = 0;
  let totalAvgDaily = 0;

  for (const tank of tanks) {
    const tRecords = getTankRecords(db.records, tank.id)
      .filter((r) => r.date <= targetDate && Number(r.dispensed) > 0)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 7);
    const sum = getTankDaySummary(db, targetDate, tank.id);
    const balance = Math.max(0, round2(sum.closingBalance));
    const cap = tank.capacity > 0 ? tank.capacity : 0;
    const avgDailyUsage =
      tRecords.length > 0
        ? round2(tRecords.reduce((acc, r) => acc + (Number(r.dispensed) || 0), 0) / tRecords.length)
        : 0;
    const daysLeft = avgDailyUsage > 0 ? Math.floor(balance / avgDailyUsage) : null;

    totalBalance = round2(totalBalance + balance);
    totalCapacity = round2(totalCapacity + cap);
    totalAvgDaily = round2(totalAvgDaily + avgDailyUsage);

    tankRunways.push({
      tankId: tank.id,
      tankName: tank.name,
      balance,
      capacity: cap,
      percent: cap > 0 ? computePercentOfCapacity(balance, cap) : 0,
      avgDailyUsage,
      daysLeft,
    });
  }

  const recentDates = Array.from(
    new Set(
      db.records
        .filter((r) => r.date <= targetDate && Number(r.dispensed) > 0)
        .map((r) => r.date)
    )
  )
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 7);

  const recentDateSet = new Set(recentDates);
  const vehicleTotals = new Map<string, number>();
  let totalDispensed7d = 0;

  for (const rec of db.records) {
    if (!recentDateSet.has(rec.date)) continue;
    totalDispensed7d = round2(totalDispensed7d + (Number(rec.dispensed) || 0));
    for (const entry of rec.entries) {
      const code = entry.vehicle.trim().toUpperCase();
      const qty = Number(entry.liters) || 0;
      if (!code || qty <= 0) continue;
      vehicleTotals.set(code, round2((vehicleTotals.get(code) ?? 0) + qty));
    }
  }

  let topVehicle: { vehicle: string; total: number } | null = null;
  for (const [vehicle, total] of vehicleTotals.entries()) {
    if (!topVehicle || total > topVehicle.total) {
      topVehicle = { vehicle, total };
    }
  }

  const overallPercent =
    totalCapacity > 0 ? computePercentOfCapacity(totalBalance, totalCapacity) : 0;
  const daysLeft = totalAvgDaily > 0 ? Math.floor(totalBalance / totalAvgDaily) : null;
  const pendingRefillsCount = db.refills.filter((r) => r.verified === false).length;
  const alertCount = detectFuelAlerts(db, targetDate).length;

  return {
    avgDailyUsage: totalAvgDaily,
    totalBalance,
    totalCapacity,
    overallPercent,
    daysLeft,
    topVehicle,
    totalDispensed7d,
    activeDaysCount: recentDates.length,
    pendingRefillsCount,
    alertCount,
    tankRunways,
  };
}

export function formatDisplayDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const [, y, m, d] = match;
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  const monthLabel = months[Number(m) - 1] ?? m;
  return `${Number(d)} ${monthLabel} ${y}`;
}

export function formatDisplayTime(hhmm?: string): string {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return '—';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${mStr} ${period}`;
}

export function loadStoredDB(): DB {
  try {
    const raw = window.localStorage.getItem(DB_STORAGE_KEY);
    if (!raw) return INITIAL_DB;
    const parsed = JSON.parse(raw);
    return normalizeImportedDB(parsed) ?? INITIAL_DB;
  } catch {
    return INITIAL_DB;
  }
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

const SKIP_PREFIX_RE =
  /^(#|sl\b|serial\b|no\.?$|vehicle\b|machine\b|total\b|sum\b|receipt id\b|date\b|prev meter\b|today meter\b|dispensed\b|vehicle sum\b|difference\b|opening tank\b|refill\b|closing tank\b)/i;

/**
 * Parse pasted Excel (TSV), CSV, or quick operator lines ("EX-301 120") into
 * clean FuelRow drafts. Auto-matches vehicle type from saved fleet when missing.
 */
export function parseSpreadsheetPaste(
  rawText: string,
  fleet: readonly FleetVehicle[]
): Array<Pick<FuelRow, 'vehicle' | 'type' | 'liters' | 'time' | 'note'>> {
  const fleetMap = new Map<string, string>();
  for (const f of fleet) {
    fleetMap.set(f.no.trim().toUpperCase(), f.type);
  }

  const lines = rawText
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed: Array<Pick<FuelRow, 'vehicle' | 'type' | 'liters' | 'time' | 'note'>> = [];

  for (const line of lines) {
    let cols: string[];
    if (line.includes('\t')) {
      cols = line.split('\t').map((c) => c.trim());
    } else if (line.includes(',')) {
      cols = splitCsvLine(line);
    } else {
      // Shorthand like "WL 208 = 120", "DT-104: 95.5", or "EX 302 65.25"
      const sepMatch = /^(.+?)\s*[:=]\s*(\d+(?:\.\d+)?)(?:\s*(?:l|liters?|gal|gallons?))?(?:\s+(.+))?$/i.exec(
        line
      );
      const trailMatch = !sepMatch
        ? /^(.+?)\s+(\d+(?:\.\d+)?)(?:\s*(?:l|liters?|gal|gallons?))?$/i.exec(line)
        : null;
      const m = sepMatch ?? trailMatch;
      if (!m) continue;
      cols = [m[1].trim(), m[2].trim(), m[3]?.trim() ?? ''];
    }

    if (cols.length < 2) continue;

    // Strip leading serial column if col 0 is purely digits and col 1 is a vehicle label
    if (/^\d+$/.test(cols[0]) && cols.length >= 3 && /[a-z]/i.test(cols[1])) {
      cols = cols.slice(1);
    }

    const rawVehicle = cols[0].replace(/^'+/, '').trim();
    if (!rawVehicle || SKIP_PREFIX_RE.test(rawVehicle)) continue;

    const vehicle = rawVehicle.toUpperCase();
    let type = fleetMap.get(vehicle) ?? '';
    let liters = 0;
    let time = '08:00';
    let note = '';

    // Check if col 1 is a number (format: Vehicle | Liters | [Time/Note])
    const col1Num = Number(cols[1].replace(/,/g, ''));
    if (cols[1] !== '' && Number.isFinite(col1Num) && col1Num >= 0) {
      liters = round2(col1Num);
      if (cols[2]) {
        if (/^\d{1,2}:\d{2}$/.test(cols[2])) {
          time = cols[2].padStart(5, '0');
          note = cols[3] ?? '';
        } else {
          note = cols.slice(2).join(' ').trim();
        }
      }
    } else {
      // Format: Vehicle | Type | Liters | [Time] | [Note]
      type = cols[1].replace(/^'+/, '').trim() || type;
      const col2Num = cols[2] !== undefined ? Number(cols[2].replace(/,/g, '')) : 0;
      liters = Number.isFinite(col2Num) && col2Num >= 0 ? round2(col2Num) : 0;
      if (cols[3] && /^\d{1,2}:\d{2}$/.test(cols[3])) {
        time = cols[3].padStart(5, '0');
        note = cols.slice(4).join(' ').trim();
      } else if (cols[3]) {
        note = cols.slice(3).join(' ').trim();
      }
    }

    parsed.push({
      vehicle,
      type: type || 'Machine',
      liters,
      time,
      note,
    });
  }

  return parsed;
}

export function buildSheetCsv(params: {
  date: string;
  unit: FuelUnit;
  prevMeter: number;
  todayMeter: number;
  dispensed: number;
  openTank: number;
  refill: number;
  closeTank: number;
  rows: readonly FuelRow[];
}): string {
  const vehSum = computeVehicleSum(params.rows);
  const diff = round2(params.dispensed - vehSum);
  const header = ['#', 'Vehicle / Machine', 'Type', params.unit, 'Time', 'Note']
    .map(formatCsvCell)
    .join(',');
  const body = params.rows.map((r, idx) =>
    [idx + 1, r.vehicle, r.type, Number(r.liters) || 0, r.time, r.note ?? '']
      .map(formatCsvCell)
      .join(',')
  );
  const summary = [
    '',
    ['Date', params.date],
    ['Previous Meter', params.prevMeter],
    ['Today Meter', params.todayMeter],
    ['Meter Dispensed', params.dispensed],
    ['Total Vehicles Fueled', params.rows.filter((r) => Number(r.liters) > 0).length],
    ['Sheet Total', vehSum],
    ['Difference', diff],
    ['Opening Tank', params.openTank],
    ['Refill', params.refill],
    ['Closing Tank', params.closeTank],
  ].map((row) => (Array.isArray(row) ? row.map(formatCsvCell).join(',') : row));
  return [header, ...body, ...summary].join('\n');
}
