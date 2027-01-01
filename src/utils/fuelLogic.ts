import type {
  DB,
  DayRec,
  FleetVehicle,
  FuelRow,
  FuelUnit,
  Refill,
  TankDaySummary,
} from '../types/fuel';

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
  meterTotal: 16367.6,
  tankBalance: 20000,
  tankCapacity: 40000,
  openingTankSeed: 20000,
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

export function computeDispensed(todayMeter: number, startMeter: number): number {
  return round2(todayMeter - startMeter);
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

export function getDayRefillTotal(refills: readonly Refill[], date: string): number {
  return round2(
    refills
      .filter((r) => r.date === date)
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
  rows: readonly FuelRow[];
  isLocked: boolean;
  isBoss: boolean;
}): { ok: true; todayMeter: number; startMeter: number } | { ok: false; error: string } {
  if (params.isLocked && !params.isBoss) {
    return { ok: false, error: 'This date is locked by the Company Boss.' };
  }
  if (params.todayMeterRaw.trim() === '') {
    return { ok: false, error: 'Enter today’s cumulative PIUSI meter reading.' };
  }
  const tm = Number(params.todayMeterRaw);
  if (!Number.isFinite(tm) || tm < 0) {
    return { ok: false, error: 'Enter a valid non-negative meter reading.' };
  }
  const startMeter = params.resetNew ?? params.autoPrev;
  if (params.resetNew === null && tm < params.autoPrev) {
    return {
      ok: false,
      error: `Today's reading (${tm}) cannot be lower than previous TOTAL (${params.autoPrev}). Use Meter Reset if the meter was zeroed.`,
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

/**
 * Derive the initial opening seed balance for databases saved before
 * `openingTankSeed` was tracked, preserving existing stored balances.
 */
export function resolveOpeningTankSeed(db: Pick<DB, 'openingTankSeed' | 'tankBalance' | 'records' | 'refills'>): number {
  if (typeof db.openingTankSeed === 'number' && Number.isFinite(db.openingTankSeed)) {
    return round2(db.openingTankSeed);
  }
  const totalRefills = db.refills.reduce((sum, r) => sum + (Number(r.qty) || 0), 0);
  const totalDispensed = db.records.reduce((sum, r) => sum + (Number(r.dispensed) || 0), 0);
  return round2(db.tankBalance - totalRefills + totalDispensed);
}

/**
 * Build chronological daily opening/refill/available/dispensed/closing balances.
 * Each day's opening balance automatically carries forward from the previous
 * day's closing balance.
 */
export function buildTankTimeline(
  db: Pick<DB, 'openingTankSeed' | 'tankBalance' | 'records' | 'refills'>,
  extraDates: readonly string[] = []
): Map<string, TankDaySummary> {
  const dateSet = new Set<string>();
  for (const rec of db.records) if (rec.date) dateSet.add(rec.date);
  for (const rf of db.refills) if (rf.date) dateSet.add(rf.date);
  for (const d of extraDates) if (d) dateSet.add(d);

  const sortedDates = Array.from(dateSet).sort((a, b) => a.localeCompare(b));
  const refillByDate = new Map<string, number>();
  for (const rf of db.refills) {
    refillByDate.set(rf.date, round2((refillByDate.get(rf.date) ?? 0) + (Number(rf.qty) || 0)));
  }

  const dispensedByDate = new Map<string, number>();
  for (const rec of db.records) {
    dispensedByDate.set(rec.date, round2(Number(rec.dispensed) || 0));
  }

  let running = resolveOpeningTankSeed(db);
  const timeline = new Map<string, TankDaySummary>();

  for (const date of sortedDates) {
    const openingBalance = round2(running);
    const newRefill = round2(refillByDate.get(date) ?? 0);
    const totalAvailable = round2(openingBalance + newRefill);
    const dispensedToday = round2(dispensedByDate.get(date) ?? 0);
    const closingBalance = round2(totalAvailable - dispensedToday);

    timeline.set(date, {
      date,
      openingBalance,
      newRefill,
      totalAvailable,
      dispensedToday,
      closingBalance,
    });

    running = closingBalance;
  }

  return timeline;
}

export function getTankDaySummary(
  db: Pick<DB, 'openingTankSeed' | 'tankBalance' | 'records' | 'refills'>,
  targetDate: string
): TankDaySummary {
  const timeline = buildTankTimeline(db, [targetDate]);
  const hit = timeline.get(targetDate);
  if (hit) return hit;
  const seed = resolveOpeningTankSeed(db);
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
 * Recompute all daily record tank fields and latest tankBalance from the
 * chronological refill + dispensed timeline.
 */
export function recalculateTankState(db: DB): DB {
  const seed = resolveOpeningTankSeed(db);
  const timeline = buildTankTimeline({ ...db, openingTankSeed: seed });

  const updatedRecords = db.records
    .map((rec) => {
      const day = timeline.get(rec.date);
      if (!day) return rec;
      return {
        ...rec,
        openTank: day.openingBalance,
        refill: day.newRefill,
        closeTank: day.closingBalance,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const sortedDates = Array.from(timeline.keys()).sort((a, b) => a.localeCompare(b));
  const latestDate = sortedDates[sortedDates.length - 1];
  const latestBalance = latestDate
    ? (timeline.get(latestDate)?.closingBalance ?? seed)
    : seed;

  return {
    ...db,
    openingTankSeed: seed,
    records: updatedRecords,
    tankBalance: round2(latestBalance),
  };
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
  const safeCap = capacity > 0 ? capacity : 20000;
  const rawPct = Math.round((Math.max(0, balance) / safeCap) * 100);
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
