import test from 'node:test';
import assert from 'node:assert/strict';
import type { DayRec, FuelRow } from '../types/fuel';
import {
  buildDaySummary,
  buildReceiptCsv,
  buildSheetCsv,
  buildTankTimeline,
  computeClosingTank,
  computeDispensed,
  computeMonthlyTotal,
  computePercentOfCapacity,
  computeSmartInsights,
  computeVehicleSum,
  detectDuplicateVehicles,
  detectFuelAlerts,
  ensureDbTanks,
  findMissingVehicles,
  formatCsvCell,
  formatDisplayDate,
  formatDisplayTime,
  formatOfficeReportText,
  formatSixDigitMeter,
  getEffectiveTankCapacity,
  getRecordDocId,
  getTankDaySummary,
  getTankStatus,
  INITIAL_DB,
  makeTankSlug,
  normalizeImportedDB,
  parseSpreadsheetPaste,
  recalculateTankState,
  resolveOpeningTankSeed,
  round2,
  sanitizeExternalUrl,
  validateDaySubmission,
} from './fuelLogic';

const ROWS: FuelRow[] = [
  { id: '1', serial: 1, vehicle: 'EX 301', type: 'Excavator', liters: 180.5, time: '08:00' },
  { id: '2', serial: 2, vehicle: 'DT 104', type: 'Dump Truck', liters: 95.25, time: '09:15' },
];

test('round2 and meter/tank arithmetic avoid float drift', () => {
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.equal(computeDispensed(17487.6, 16367.6), 1120);
  assert.equal(computeClosingTank(20000, 5000, 1120), 23880);
  assert.equal(computeVehicleSum(ROWS), 275.75);
});

test('detectDuplicateVehicles and findMissingVehicles are case-insensitive', () => {
  const dupRows: FuelRow[] = [
    ...ROWS,
    { id: '3', serial: 3, vehicle: 'ex 301', type: 'Excavator', liters: 20, time: '14:00' },
  ];
  assert.deepEqual(detectDuplicateVehicles(dupRows), ['EX 301']);
  assert.deepEqual(
    findMissingVehicles(
      [
        { no: 'EX 301', type: 'Excavator' },
        { no: 'WL 208', type: 'Wheel Loader' },
        { no: 'DT 104', type: 'Dump Truck' },
      ],
      ROWS
    ),
    ['WL 208']
  );
});

test('buildDaySummary reports exact match and variance clearly', () => {
  assert.equal(
    buildDaySummary(1120, 1120, 0, 'Liters', []),
    'Exact match (1120 L).'
  );
  assert.match(
    buildDaySummary(1120, 1100, 20, 'Liters', ['EX 301']),
    /20 L difference.*Unaccounted meter surplus.*Duplicates: EX 301/
  );
});

test('validateDaySubmission enforces boss lock, negative meters, and empty vehicles', () => {
  assert.equal(
    validateDaySubmission({
      todayMeterRaw: '17000',
      autoPrev: 16367.6,
      resetNew: null,
      rows: ROWS,
      isLocked: true,
      isBoss: false,
    }).ok,
    false
  );

  assert.equal(
    validateDaySubmission({
      todayMeterRaw: '16000',
      autoPrev: 16367.6,
      resetNew: null,
      rows: ROWS,
      isLocked: false,
      isBoss: true,
    }).ok,
    false
  );

  // Allowed when controlled resetNew is set
  assert.deepEqual(
    validateDaySubmission({
      todayMeterRaw: '120',
      autoPrev: 16367.6,
      resetNew: 0,
      rows: ROWS,
      isLocked: false,
      isBoss: true,
    }),
    { ok: true, todayMeter: 120, startMeter: 0 }
  );

  assert.equal(
    validateDaySubmission({
      todayMeterRaw: '17000',
      autoPrev: 16367.6,
      resetNew: null,
      rows: [{ id: '1', serial: 1, vehicle: '  ', type: 'Excavator', liters: 10, time: '08:00' }],
      isLocked: false,
      isBoss: true,
    }).ok,
    false
  );
});

test('formatCsvCell neutralizes formula prefixes and quotes commas', () => {
  assert.equal(formatCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(formatCsvCell('note, with comma'), '"note, with comma"');
});

test('buildReceiptCsv produces valid CSV lines including summary', () => {
  const rec: DayRec = {
    date: '2026-12-31',
    receiptId: 'NFM-20261231-1234',
    prevMeter: 16367.6,
    todayMeter: 16643.35,
    dispensed: 275.75,
    entries: ROWS,
    vehSum: 275.75,
    fueledCount: 2,
    missing: [],
    dups: [],
    openTank: 20000,
    refill: 0,
    closeTank: 19724.25,
    diff: 0,
    summary: 'Exact match (275.75 L).',
  };
  const csv = buildReceiptCsv(rec, 'Liters');
  assert.match(csv, /#,Vehicle,Type,Liters,Time,Note/);
  assert.match(csv, /1,EX 301,Excavator,180.5,08:00,/);
  assert.match(csv, /Receipt ID,NFM-20261231-1234/);
});

test('sanitizeExternalUrl blocks unsafe schemes and allows http/https', () => {
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(
    sanitizeExternalUrl('https://example.com/nahid-fuel.apk'),
    'https://example.com/nahid-fuel.apk'
  );
});

test('computeMonthlyTotal sums only matching year-month records', () => {
  const base: Omit<DayRec, 'date' | 'dispensed'> = {
    receiptId: 'NFM-1',
    prevMeter: 0,
    todayMeter: 0,
    entries: [],
    vehSum: 0,
    fueledCount: 0,
    missing: [],
    dups: [],
    openTank: 0,
    refill: 0,
    closeTank: 0,
    diff: 0,
    summary: '',
  };
  const records: DayRec[] = [
    { ...base, date: '2026-12-01', dispensed: 100.5 },
    { ...base, date: '2026-12-15', dispensed: 250.25 },
    { ...base, date: '2026-11-30', dispensed: 900 },
  ];
  assert.equal(computeMonthlyTotal(records, '2026-12'), 350.75);
});

test('normalizeImportedDB strips unsafe APK URLs and preserves tank settings', () => {
  assert.equal(normalizeImportedDB('bad-json'), null);
  const imported = normalizeImportedDB({
    company: 'Alpha Fleet',
    unit: 'Gallons',
    meterTotal: 500,
    tankBalance: 1200,
    tankCapacity: 50000,
    openingTankSeed: 1000,
    apkUrl: 'javascript:alert(1)',
    fleet: [],
    records: [],
    refills: [],
  });
  assert.ok(imported);
  assert.equal(imported.company, 'Alpha Fleet');
  assert.equal(imported.unit, 'Gallons');
  assert.equal(imported.tankCapacity, 50000);
  assert.equal(imported.openingTankSeed, 1000);
  assert.equal(imported.apkUrl, '');
});

test('buildTankTimeline and recalculateTankState carry balances forward across days', () => {
  const baseRec: Omit<DayRec, 'date' | 'dispensed' | 'openTank' | 'refill' | 'closeTank'> = {
    receiptId: 'NFM-TEST',
    prevMeter: 1000,
    todayMeter: 2000,
    entries: [],
    vehSum: 0,
    fueledCount: 0,
    missing: [],
    dups: [],
    diff: 0,
    summary: '',
  };
  const db = {
    ...INITIAL_DB,
    openingTankSeed: 20000,
    tankBalance: 20000,
    tankCapacity: 40000,
    refills: [
      { id: 'r1', date: '2026-12-25', time: '09:15', qty: 15000, supplier: 'Shell' },
      { id: 'r2', date: '2026-12-31', time: '16:30', qty: 20000, supplier: 'Petronas' },
    ],
    records: [
      { ...baseRec, date: '2026-12-31', dispensed: 1120, openTank: 0, refill: 0, closeTank: 0 },
      { ...baseRec, date: '2026-12-28', dispensed: 5000, openTank: 0, refill: 0, closeTank: 0 },
    ],
  };

  const timeline = buildTankTimeline(db, ['2027-01-01']);
  assert.deepEqual(timeline.get('2026-12-25'), {
    date: '2026-12-25',
    openingBalance: 20000,
    newRefill: 15000,
    totalAvailable: 35000,
    dispensedToday: 0,
    closingBalance: 35000,
  });
  assert.deepEqual(timeline.get('2026-12-28'), {
    date: '2026-12-28',
    openingBalance: 35000,
    newRefill: 0,
    totalAvailable: 35000,
    dispensedToday: 5000,
    closingBalance: 30000,
  });
  assert.deepEqual(timeline.get('2026-12-31'), {
    date: '2026-12-31',
    openingBalance: 30000,
    newRefill: 20000,
    totalAvailable: 50000,
    dispensedToday: 1120,
    closingBalance: 48880,
  });
  assert.deepEqual(timeline.get('2027-01-01'), {
    date: '2027-01-01',
    openingBalance: 48880,
    newRefill: 0,
    totalAvailable: 48880,
    dispensedToday: 0,
    closingBalance: 48880,
  });

  // Recalculate updates records and latest tankBalance
  const synced = recalculateTankState(db);
  assert.equal(synced.tankBalance, 48880);
  const dec31 = synced.records.find((r) => r.date === '2026-12-31');
  assert.equal(dec31?.openTank, 30000);
  assert.equal(dec31?.refill, 20000);
  assert.equal(dec31?.closeTank, 48880);

  // Editing an earlier refill propagates downstream immediately
  const edited = recalculateTankState({
    ...synced,
    refills: synced.refills.map((r) => (r.id === 'r1' ? { ...r, qty: 10000 } : r)),
  });
  assert.equal(edited.tankBalance, 43880);
  assert.equal(getTankDaySummary(edited, '2026-12-28').openingBalance, 30000);

  // Deleting a refill removes its volume from downstream days
  const deleted = recalculateTankState({
    ...edited,
    refills: edited.refills.filter((r) => r.id !== 'r2'),
  });
  assert.equal(deleted.tankBalance, 23880);
});

test('resolveOpeningTankSeed preserves legacy DB tankBalance without seed', () => {
  const legacySeed = resolveOpeningTankSeed({
    openingTankSeed: undefined,
    tankBalance: 18880,
    refills: [{ id: 'r1', date: '2026-12-20', qty: 5000, supplier: 'Petronas' }],
    records: [
      {
        date: '2026-12-21',
        receiptId: 'NFM-1',
        prevMeter: 0,
        todayMeter: 1120,
        dispensed: 1120,
        entries: [],
        vehSum: 1120,
        fueledCount: 0,
        missing: [],
        dups: [],
        openTank: 20000,
        refill: 0,
        closeTank: 18880,
        diff: 0,
        summary: '',
      },
    ],
  });
  assert.equal(legacySeed, 15000);
});

test('getTankStatus, getEffectiveTankCapacity, and display formatters', () => {
  assert.equal(getTankStatus(38880, 40000).level, 'normal');
  assert.equal(getTankStatus(38880, 40000).percent, 97);
  assert.equal(getTankStatus(12000, 40000).level, 'low');
  assert.equal(getTankStatus(12000, 40000).percent, 30);
  assert.equal(getTankStatus(4000, 40000).level, 'critical');
  assert.equal(getTankStatus(0, 40000).level, 'critical');
  assert.equal(getTankStatus(-50, 40000).percent, 0);

  assert.equal(getEffectiveTankCapacity({ tankCapacity: 50000, tankBalance: 10000 }), 50000);
  assert.equal(getEffectiveTankCapacity({ tankCapacity: undefined, tankBalance: 22000 }), 25000);

  assert.equal(formatDisplayDate('2026-12-31'), '31 Dec 2026');
  assert.equal(formatDisplayTime('16:30'), '04:30 PM');
  assert.equal(formatDisplayTime('09:15'), '09:15 AM');
  assert.equal(formatDisplayTime('00:05'), '12:05 AM');
  assert.equal(formatDisplayTime('12:00'), '12:00 PM');
  assert.equal(formatDisplayTime(undefined), '—');
});

test('parseSpreadsheetPaste handles TSV, CSV with headers, and quick shorthand lines', () => {
  const fleet = [
    { no: 'EX 301', type: 'Excavator' },
    { no: 'DT 104', type: 'Dump Truck' },
  ];
  const raw = [
    '#,Vehicle,Type,Liters,Time,Note',
    '1\tEX 301\tExcavator\t180.5\t08:30\tSite A',
    '2,"DT 104","Dump Truck",95,09:15,"Morning"',
    'WL 208 = 120',
    'EX 302 65.25',
    'Total,,,460.75',
    'Date,2026-12-31',
  ].join('\n');

  const rows = parseSpreadsheetPaste(raw, fleet);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[0], {
    vehicle: 'EX 301',
    type: 'Excavator',
    liters: 180.5,
    time: '08:30',
    note: 'Site A',
  });
  assert.deepEqual(rows[1], {
    vehicle: 'DT 104',
    type: 'Dump Truck',
    liters: 95,
    time: '09:15',
    note: 'Morning',
  });
  assert.deepEqual(rows[2], {
    vehicle: 'WL 208',
    type: 'Machine',
    liters: 120,
    time: '08:00',
    note: '',
  });
  assert.deepEqual(rows[3], {
    vehicle: 'EX 302',
    type: 'Machine',
    liters: 65.25,
    time: '08:00',
    note: '',
  });
});

test('buildSheetCsv outputs spreadsheet header, rows, and formula-safe summary', () => {
  const csv = buildSheetCsv({
    date: '2026-12-31',
    unit: 'Liters',
    prevMeter: 1000,
    todayMeter: 1250,
    dispensed: 250,
    openTank: 5000,
    refill: 0,
    closeTank: 4750,
    rows: [
      { id: '1', serial: 1, vehicle: 'EX 301', type: 'Excavator', liters: 150, time: '08:00', note: '=1+1' },
      { id: '2', serial: 2, vehicle: 'DT 104', type: 'Dump Truck', liters: 100, time: '09:00' },
    ],
  });
  assert.match(csv, /#,Vehicle \/ Machine,Type,Liters,Time,Note/);
  assert.match(csv, /1,EX 301,Excavator,150,08:00,'=1\+1/);
  assert.match(csv, /Sheet Total,250/);
  assert.match(csv, /Difference,0/);
});

test('6-digit meter formatting, rollover calculation, and validation', () => {
  assert.equal(formatSixDigitMeter(4500), '004500');
  assert.equal(formatSixDigitMeter(153720), '153720');
  assert.equal(formatSixDigitMeter(16367.6), '016367.6');

  // 999850 -> 000120 rollover = 270 L
  assert.equal(computeDispensed(120, 999850, true), 270);
  assert.equal(
    validateDaySubmission({
      todayMeterRaw: '120',
      autoPrev: 999850,
      resetNew: null,
      rollover: true,
      rows: ROWS,
      isLocked: false,
      isBoss: true,
    }).ok,
    true
  );
  assert.equal(
    validateDaySubmission({
      todayMeterRaw: '120',
      autoPrev: 999850,
      resetNew: null,
      rollover: false,
      rows: ROWS,
      isLocked: false,
      isBoss: true,
    }).ok,
    false
  );
});

test('multi-tank recalculation separates balances and holds pending refills until verified', () => {
  assert.equal(getRecordDocId('tank-1', '2026-12-31'), '2026-12-31');
  assert.equal(getRecordDocId(undefined, '2026-12-31'), '2026-12-31');
  assert.equal(getRecordDocId('tank-2', '2026-12-31'), 'tank-2_2026-12-31');
  assert.match(makeTankSlug('Site B', ['tank-1']), /^tank-2-site-b$/);

  const multiDb = recalculateTankState({
    ...INITIAL_DB,
    tanks: [
      { id: 'tank-1', name: 'Tank 1', capacity: 20000, openingTankSeed: 5000, meterTotal: 153720, tankBalance: 5000 },
      { id: 'tank-2', name: 'Tank 2', capacity: 15000, openingTankSeed: 2000, meterTotal: 10000, tankBalance: 2000 },
    ],
    refills: [
      { id: 'rf-1', tankId: 'tank-1', date: '2026-12-30', qty: 12000, supplier: 'Petronas', verified: true },
      { id: 'rf-2', tankId: 'tank-2', date: '2026-12-30', qty: 8000, supplier: 'Shell', verified: false },
    ],
    records: [
      {
        date: '2026-12-30',
        tankId: 'tank-1',
        receiptId: 'NFM-1',
        prevMeter: 153720,
        todayMeter: 154640,
        dispensed: 920,
        entries: [{ id: 'a', serial: 1, vehicle: 'EX 219', type: 'Excavator', liters: 900, time: '08:00' }],
        vehSum: 900,
        fueledCount: 1,
        missing: [],
        dups: [],
        openTank: 0,
        refill: 0,
        closeTank: 0,
        diff: 20,
        summary: '',
      },
      {
        date: '2026-12-30',
        tankId: 'tank-2',
        receiptId: 'NFM-2',
        prevMeter: 10000,
        todayMeter: 10400,
        dispensed: 400,
        entries: [{ id: 'b', serial: 1, vehicle: 'DT 104', type: 'Dump Truck', liters: 450, time: '09:00' }],
        vehSum: 450,
        fueledCount: 1,
        missing: [],
        dups: [],
        openTank: 0,
        refill: 0,
        closeTank: 0,
        diff: -50,
        summary: '',
      },
    ],
  });

  const tanks = ensureDbTanks(multiDb);
  // Tank 1: 5000 + 12000 (verified) - 920 = 16080
  assert.equal(tanks[0].tankBalance, 16080);
  assert.equal(tanks[0].meterTotal, 154640);
  // Tank 2: 2000 + 0 (pending excluded!) - 400 = 1600
  assert.equal(tanks[1].tankBalance, 1600);
  assert.equal(tanks[1].meterTotal, 10400);
  // Aggregate balance mirrored cleanly
  assert.equal(multiDb.tankBalance, 17680);

  const tank2Day = getTankDaySummary(multiDb, '2026-12-30', 'tank-2');
  assert.equal(tank2Day.newRefill, 0);
  assert.equal(tank2Day.pendingRefill, 8000);
  assert.equal(tank2Day.closingBalance, 1600);

  // Verify refill -> balance jumps immediately by 8000
  const afterVerify = recalculateTankState({
    ...multiDb,
    refills: multiDb.refills.map((r) => (r.id === 'rf-2' ? { ...r, verified: true } : r)),
  });
  assert.equal(ensureDbTanks(afterVerify)[1].tankBalance, 9600);

  // Alerts detect shortage (Tank 1), over (Tank 2), pending refill (Tank 2), and low stock (Tank 2)
  const alerts = detectFuelAlerts(multiDb, '2026-12-30');
  assert.ok(alerts.some((a) => a.code === 'shortage' && a.tankId === 'tank-1'));
  assert.ok(alerts.some((a) => a.code === 'over' && a.tankId === 'tank-2'));
  assert.ok(alerts.some((a) => a.code === 'pending_refill' && a.tankId === 'tank-2'));
  assert.ok(alerts.some((a) => a.code === 'low_stock' && a.tankId === 'tank-2'));

  // Bilingual EN / BN Office Reports
  const enReport = formatOfficeReportText({
    company: 'Nahid Site',
    date: '2026-12-30',
    lang: 'en',
    db: multiDb,
    tankId: 'all',
  });
  assert.match(enReport, /Previous Meter: 153720/);
  assert.match(enReport, /Today's Meter: 154640/);
  assert.match(enReport, /Short 20 L/);
  assert.match(enReport, /Pending Refill \(Unverified\): 8,000 L/);
  assert.match(enReport, /Combined Total \(2 Tanks\)/);

  const bnReport = formatOfficeReportText({
    company: 'Nahid Site',
    date: '2026-12-30',
    lang: 'bn',
    db: multiDb,
    tankId: 'tank-1',
  });
  assert.match(bnReport, /গতকালের মিটার: 153720/);
  assert.match(bnReport, /আজকের মিটার: 154640/);
  assert.match(bnReport, /শর্ট 20 L/);
  assert.match(bnReport, /নতুন তেল জমা \(Verified\): \+12,000 L/);
});

test('unset capacity stays 0, suppresses false alerts, and computes exact % progression', () => {
  assert.equal(INITIAL_DB.tankCapacity, 0);
  assert.equal(INITIAL_DB.tankBalance, 0);
  assert.equal(computePercentOfCapacity(1200, 12000), 10);
  assert.equal(computePercentOfCapacity(3000, 12000), 25);
  assert.equal(computePercentOfCapacity(10800, 12000), 90);
  assert.equal(computePercentOfCapacity(500, 0), 0);
  // Always cap at 100% max — never 200% or 300%
  assert.equal(computePercentOfCapacity(20000, 10000), 100);
  assert.equal(computePercentOfCapacity(30000, 10000), 100);

  const unsetStatus = getTankStatus(0, 0);
  assert.equal(unsetStatus.label, 'Set Capacity');
  assert.equal(unsetStatus.percent, 0);

  const dbUnset = {
    ...INITIAL_DB,
    tanks: [{ id: 'tank-1', name: 'Tank 1', capacity: 0, openingTankSeed: 5000, meterTotal: 0, tankBalance: 5000 }],
    tankBalance: 5000,
    openingTankSeed: 5000,
  };
  const alerts = detectFuelAlerts(dbUnset, '2026-12-30');
  assert.equal(alerts.some((a) => a.code === 'over_capacity'), false);
  assert.equal(alerts.some((a) => a.code === 'low_stock'), false);

  const insightDb = {
    ...INITIAL_DB,
    tanks: [{ id: 'tank-1', name: 'Tank 1', capacity: 10000, openingTankSeed: 20000, meterTotal: 1000, tankBalance: 20000 }],
    tankBalance: 20000,
    openingTankSeed: 20000,
    records: [
      {
        date: '2026-12-29',
        tankId: 'tank-1',
        receiptId: 'R1',
        prevMeter: 0,
        todayMeter: 1000,
        dispensed: 1000,
        entries: [{ id: 'e1', serial: 1, vehicle: 'EX 301', type: 'Excavator', liters: 1000, time: '08:00' }],
        vehSum: 1000,
        fueledCount: 1,
        missing: [],
        dups: [],
        openTank: 20000,
        refill: 0,
        closeTank: 19000,
        diff: 0,
        summary: '',
      },
      {
        date: '2026-12-30',
        tankId: 'tank-1',
        receiptId: 'R2',
        prevMeter: 1000,
        todayMeter: 2000,
        dispensed: 1000,
        entries: [
          { id: 'e2', serial: 1, vehicle: 'EX 301', type: 'Excavator', liters: 700, time: '08:00' },
          { id: 'e3', serial: 2, vehicle: 'DT 104', type: 'Dumper', liters: 300, time: '09:00' },
        ],
        vehSum: 1000,
        fueledCount: 2,
        missing: [],
        dups: [],
        openTank: 19000,
        refill: 0,
        closeTank: 18000,
        diff: 0,
        summary: '',
      },
    ],
  };
  const insights = computeSmartInsights(insightDb, '2026-12-30');
  assert.equal(insights.overallPercent, 100);
  assert.equal(insights.avgDailyUsage, 1000);
  assert.equal(insights.daysLeft, 18);
  assert.deepEqual(insights.topVehicle, { vehicle: 'EX 301', total: 1700 });
});

