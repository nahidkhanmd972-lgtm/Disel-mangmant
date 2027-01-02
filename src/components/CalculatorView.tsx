import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Calculator,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  FileDown,
  FileSpreadsheet,
  FileUp,
  Fuel,
  Gauge,
  Grid,
  Hourglass,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { DB, DayRec, FuelRow, PendingScanDraft, User } from '../types/fuel';
import {
  buildDaySummary,
  buildReceiptCsv,
  buildSheetCsv,
  computeClosingTank,
  computeDispensed,
  computeVehicleSum,
  detectDuplicateVehicles,
  ensureDbTanks,
  findMissingVehicles,
  formatDisplayDate,
  formatReceiptShareText,
  formatSixDigitMeter,
  getActiveTank,
  getDayPendingRefillTotal,
  getDayRefillTotal,
  getTankDaySummary,
  getTankRecords,
  getTankRefills,
  parseSpreadsheetPaste,
  round2,
  unitAbbr,
  validateDaySubmission,
} from '../utils/fuelLogic';
import { OfficeReportCard } from './OfficeReportCard';
import { TankSwitcherBar } from './TankSwitcherBar';

interface CalculatorViewProps {
  db: DB;
  user: User;
  today: string;
  saveLabel: string;
  onAddFleet: (vehicleNo: string, type: string) => void;
  onSaveDayRecord: (record: DayRec, isLatestDate: boolean) => void;
  onUpdateTankMeter?: (meterTotal: number, tankId?: string) => void;
  onSelectTank?: (tankId: string) => void;
  onManageTanks?: () => void;
  onOpenTank?: () => void;
  onOpenScanner?: () => void;
  onOpenAi?: () => void;
  pendingScanDraft?: PendingScanDraft | null;
  onClearScanDraft?: () => void;
}

type SheetCol = 'vehicle' | 'type' | 'liters' | 'note';

const MACHINE_TYPES = [
  'Excavator',
  'Dumper',
  'Dozer',
  'Wheel Loader',
  'Grader',
  'Lorry',
  'Truck',
  'Roller',
  'Crane',
  'Generator',
  'Pickup',
];

function makeRow(
  serial: number,
  vehicle = '',
  type = '',
  liters = 0,
  time = '08:00',
  note = ''
): FuelRow {
  return {
    id: `${Date.now()}-${serial}-${Math.random().toString(36).slice(2, 6)}`,
    serial,
    vehicle,
    type,
    liters,
    time,
    note,
  };
}

function buildInitialRows(db: DB, targetDate: string, tankId: string): FuelRow[] {
  const existing = getTankRecords(db.records, tankId).find((r) => r.date === targetDate);
  if (existing && existing.entries.length > 0) {
    return existing.entries.map((entry, idx) => ({
      ...entry,
      serial: idx + 1,
      note: entry.note ?? '',
    }));
  }
  if (db.fleet.length > 0) {
    return db.fleet.map((f, idx) => makeRow(idx + 1, f.no, f.type, 0, '08:00', ''));
  }
  return Array.from({ length: 8 }, (_, idx) => makeRow(idx + 1, '', '', 0, '08:00', ''));
}

export function CalculatorView({
  db,
  user,
  today,
  saveLabel,
  onAddFleet,
  onSaveDayRecord,
  onUpdateTankMeter,
  onSelectTank,
  onManageTanks,
  onOpenTank,
  onOpenScanner,
  pendingScanDraft,
  onClearScanDraft,
}: CalculatorViewProps) {
  const tanks = useMemo(() => ensureDbTanks(db), [db]);
  const activeTank = useMemo(() => getActiveTank(db), [db]);
  const tankRecords = useMemo(
    () => getTankRecords(db.records, activeTank.id),
    [db.records, activeTank.id]
  );
  const tankRefills = useMemo(
    () => getTankRefills(db.refills, activeTank.id),
    [db.refills, activeTank.id]
  );

  const [date, setDate] = useState(today);
  const [todayMeterRaw, setTodayMeterRaw] = useState(() => {
    const existing = tankRecords.find((r) => r.date === today);
    return existing ? String(existing.todayMeter) : '';
  });
  const [rollover, setRollover] = useState(false);
  const [rows, setRows] = useState<FuelRow[]>(() =>
    buildInitialRows(db, today, activeTank.id)
  );
  const [filterText, setFilterText] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [showAddFleet, setShowAddFleet] = useState(false);
  const [newVeh, setNewVeh] = useState('');
  const [newVehType, setNewVehType] = useState('Excavator');
  const [resetNew, setResetNew] = useState<number | null>(null);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetInput, setResetInput] = useState('0');
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteMode, setPasteMode] = useState<'replace' | 'append'>('replace');
  const [aiEntryOpen, setAiEntryOpen] = useState(false);
  const [aiEntryText, setAiEntryText] = useState('');
  const [aiEntryLoading, setAiEntryLoading] = useState(false);
  const [aiEntryError, setAiEntryError] = useState('');
  const [savedReceipt, setSavedReceipt] = useState<DayRec | null>(null);
  const [copiedReceipt, setCopiedReceipt] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const tableRef = useRef<HTMLTableElement | null>(null);
  const prevTankIdRef = useRef(activeTank.id);

  const abbr = unitAbbr(db.unit);
  const sortedAsc = useMemo(
    () => [...tankRecords].sort((a, b) => a.date.localeCompare(b.date)),
    [tankRecords]
  );
  const prevRec = useMemo(
    () => [...sortedAsc].reverse().find((r) => r.date < date),
    [sortedAsc, date]
  );
  const existingRec = useMemo(
    () => tankRecords.find((r) => r.date === date),
    [tankRecords, date]
  );
  const fleetTypeMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of db.fleet) {
      map.set(f.no.trim().toUpperCase(), f.type);
    }
    return map;
  }, [db.fleet]);

  const autoPrev = existingRec
    ? existingRec.prevMeter
    : prevRec
    ? prevRec.todayMeter
    : activeTank.meterTotal;
  const autoOpen = getTankDaySummary(db, date, activeTank.id).openingBalance;
  const dayRefill = getDayRefillTotal(tankRefills, date, false);
  const dayPendingRefill = getDayPendingRefillTotal(tankRefills, date);

  const activeRows = useMemo(
    () => rows.filter((r) => r.vehicle.trim() !== '' || (Number(r.liters) || 0) > 0),
    [rows]
  );
  const vehSum = useMemo(() => computeVehicleSum(rows), [rows]);
  const fueledCount = useMemo(
    () => rows.filter((r) => (Number(r.liters) || 0) > 0).length,
    [rows]
  );
  const dups = useMemo(() => detectDuplicateVehicles(activeRows), [activeRows]);
  const missing = useMemo(
    () => findMissingVehicles(db.fleet, activeRows),
    [db.fleet, activeRows]
  );

  const startMeter = resetNew ?? autoPrev;
  const numericToday = Number(todayMeterRaw);
  const isLowerThanStart =
    todayMeterRaw.trim() !== '' &&
    Number.isFinite(numericToday) &&
    resetNew === null &&
    numericToday < startMeter;
  const liveDisp =
    todayMeterRaw.trim() !== '' && Number.isFinite(numericToday)
      ? computeDispensed(numericToday, startMeter, rollover)
      : 0;
  const liveDiff = round2(liveDisp - vehSum);
  const liveClose = computeClosingTank(autoOpen, dayRefill, liveDisp);

  useEffect(() => {
    if (prevTankIdRef.current === activeTank.id) return;
    prevTankIdRef.current = activeTank.id;
    const match = getTankRecords(db.records, activeTank.id).find((r) => r.date === date);
    setResetNew(null);
    setRollover(Boolean(match?.meterRollover));
    setErrorMsg('');
    setStatusMsg('');
    if (match) {
      setTodayMeterRaw(String(match.todayMeter));
      setRows(
        match.entries.length > 0
          ? match.entries.map((e, idx) => ({ ...e, serial: idx + 1, note: e.note ?? '' }))
          : buildInitialRows(db, date, activeTank.id)
      );
    } else {
      setTodayMeterRaw('');
      setRows(buildInitialRows(db, date, activeTank.id));
    }
  }, [activeTank.id, date, db]);

  const filteredRows = useMemo(() => {
    const q = filterText.trim().toUpperCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.vehicle.toUpperCase().includes(q) ||
        r.type.toUpperCase().includes(q) ||
        (r.note ?? '').toUpperCase().includes(q)
    );
  }, [rows, filterText]);

  const renumber = (list: FuelRow[]): FuelRow[] =>
    list.map((r, idx) => ({ ...r, serial: idx + 1 }));

  const focusCell = (rowIndex: number, col: SheetCol) => {
    window.requestAnimationFrame(() => {
      const target = tableRef.current?.querySelector<HTMLInputElement>(
        `input[data-row-idx="${rowIndex}"][data-col="${col}"]`
      );
      if (target) {
        target.focus();
        target.select();
      }
    });
  };

  const handleDateChange = (nextDate: string) => {
    if (!nextDate) return;
    setDate(nextDate);
    setErrorMsg('');
    setStatusMsg('');
    setResetNew(null);
    const match = tankRecords.find((r) => r.date === nextDate);
    setRollover(Boolean(match?.meterRollover));
    if (match) {
      setTodayMeterRaw(String(match.todayMeter));
      setRows(
        match.entries.length > 0
          ? renumber(match.entries.map((e) => ({ ...e, note: e.note ?? '' })))
          : buildInitialRows(db, nextDate, activeTank.id)
      );
    } else {
      setTodayMeterRaw('');
      setRows(buildInitialRows(db, nextDate, activeTank.id));
    }
  };

  const [scanReviewBanner, setScanReviewBanner] = useState<string>('');

  useEffect(() => {
    if (!pendingScanDraft) return;
    setErrorMsg('');
    if (pendingScanDraft.date) {
      setDate(pendingScanDraft.date);
    }
    if (pendingScanDraft.todayMeter !== null && Number.isFinite(pendingScanDraft.todayMeter)) {
      setTodayMeterRaw(String(pendingScanDraft.todayMeter));
    }
    setRows(renumber(pendingScanDraft.rows));
    const reviewCount = pendingScanDraft.rows.filter((r) => r.needsReview).length;
    setScanReviewBanner(
      reviewCount > 0
        ? `Loaded ${pendingScanDraft.rows.length} rows from AI Notebook Scan (${reviewCount} marked for review). Check highlighted rows, enter meter reading, then click Calculate & Save.`
        : `Loaded ${pendingScanDraft.rows.length} rows from AI Notebook Scan. Verify meter reading, then click Calculate & Save.`
    );
    setStatusMsg('');
    onClearScanDraft?.();
  }, [pendingScanDraft, onClearScanDraft]);

  const reviewRowCount = useMemo(
    () => rows.filter((r) => r.needsReview).length,
    [rows]
  );

  const updateRowField = (id: string, field: SheetCol, rawValue: string) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        if (field === 'liters') {
          const num = rawValue.trim() === '' ? 0 : Number(rawValue);
          return {
            ...row,
            liters: Number.isFinite(num) && num >= 0 ? num : row.liters,
            needsReview: rawValue.trim() !== '' && Number.isFinite(num) && num >= 0 ? false : row.needsReview,
          };
        }
        if (field === 'vehicle') {
          const matchedType = fleetTypeMap.get(rawValue.trim().toUpperCase());
          return {
            ...row,
            vehicle: rawValue,
            type: matchedType && !row.type.trim() ? matchedType : matchedType ?? row.type,
          };
        }
        return { ...row, [field]: rawValue };
      })
    );
  };

  const handleConfirmRowReview = (id: string) => {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, needsReview: false } : row))
    );
  };

  const handleAddRows = (count: number) => {
    setErrorMsg('');
    setRows((prev) => {
      const room = Math.max(0, 500 - prev.length);
      const addCount = Math.min(count, room);
      if (addCount === 0) return prev;
      const additions = Array.from({ length: addCount }, (_, i) =>
        makeRow(prev.length + i + 1)
      );
      return [...prev, ...additions];
    });
    if (count === 1) {
      const nextIdx = rows.length;
      window.setTimeout(() => focusCell(nextIdx, 'vehicle'), 30);
    } else {
      setStatusMsg(`Added ${count} rows (Total: ${rows.length + count} rows).`);
    }
  };

  const handleLoadAllFleet = () => {
    setErrorMsg('');
    if (db.fleet.length === 0) {
      setErrorMsg('No saved fleet vehicles yet. Tap "+ Fleet" to add your machines.');
      return;
    }
    const existingByNo = new Map<string, FuelRow>();
    for (const r of rows) {
      const key = r.vehicle.trim().toUpperCase();
      if (key) existingByNo.set(key, r);
    }
    const merged: FuelRow[] = db.fleet.map((f, idx) => {
      const hit = existingByNo.get(f.no.trim().toUpperCase());
      if (hit) {
        existingByNo.delete(f.no.trim().toUpperCase());
        return { ...hit, serial: idx + 1, type: hit.type || f.type };
      }
      return makeRow(idx + 1, f.no, f.type, 0, '08:00', '');
    });
    for (const leftover of existingByNo.values()) {
      merged.push(leftover);
    }
    setRows(renumber(merged));
    setStatusMsg(`Loaded ${db.fleet.length} fleet machines.`);
  };

  const handleCopyPrevDay = () => {
    if (!prevRec) {
      setErrorMsg('No previous day record found to copy.');
      return;
    }
    setErrorMsg('');
    setRows(
      renumber(
        prevRec.entries.map((entry, idx) => ({
          ...entry,
          id: `${Date.now()}-${idx}`,
          liters: 0,
          note: '',
        }))
      )
    );
    setStatusMsg(`Copied ${prevRec.entries.length} machines from ${formatDisplayDate(prevRec.date)}.`);
  };

  const handleQuickAddFleet = () => {
    const cleaned = newVeh.trim().toUpperCase();
    if (!cleaned) return;
    const typeLabel = newVehType.trim() || 'Excavator';
    onAddFleet(cleaned, typeLabel);
    setRows((prev) => {
      const emptyIdx = prev.findIndex((r) => !r.vehicle.trim() && r.liters === 0);
      if (emptyIdx !== -1) {
        return renumber(
          prev.map((r, i) =>
            i === emptyIdx ? { ...r, vehicle: cleaned, type: typeLabel } : r
          )
        );
      }
      return renumber([...prev, makeRow(prev.length + 1, cleaned, typeLabel)]);
    });
    setNewVeh('');
    setShowAddFleet(false);
    setStatusMsg(`Saved ${cleaned} (${typeLabel}) to fleet & added to sheet.`);
  };

  const handleRemoveRow = (id: string) => {
    setRows((prev) => {
      const next = prev.filter((row) => row.id !== id);
      return next.length > 0 ? renumber(next) : [makeRow(1)];
    });
  };

  const applyParsedRows = (
    parsed: Array<Pick<FuelRow, 'vehicle' | 'type' | 'liters' | 'time' | 'note'>>,
    mode: 'replace' | 'append'
  ) => {
    if (parsed.length === 0) {
      setErrorMsg('No valid rows found. Use format: Vehicle, Type, Liters (or Vehicle Liters).');
      return;
    }
    setErrorMsg('');
    const nextRows = parsed.map((p, idx) =>
      makeRow(idx + 1, p.vehicle, p.type, p.liters, p.time, p.note ?? '')
    );
    setRows((prev) =>
      mode === 'replace'
        ? renumber(nextRows)
        : renumber([
            ...prev.filter((r) => r.vehicle.trim() !== '' || r.liters > 0),
            ...nextRows,
          ])
    );
    setStatusMsg(`Loaded ${parsed.length} vehicle rows into the spreadsheet.`);
  };

  const handleAiQuickEntry = async () => {
    const raw = aiEntryText.trim();
    if (!raw || aiEntryLoading) return;
    setAiEntryError('');
    setAiEntryLoading(true);
    try {
      const response = await fetch('/api/fuel-ai/parse-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: raw,
          unit: db.unit,
          fleet: db.fleet.slice(0, 80),
        }),
      });
      const data = (await response.json()) as {
        todayMeter?: number | null;
        entries?: Array<{ vehicle: string; type: string; liters: number; note?: string }>;
        error?: string;
      };
      if (!response.ok || !Array.isArray(data.entries)) {
        setAiEntryError(data.error || 'Nahid AI could not read those entries.');
        return;
      }
      if (data.entries.length === 0 && data.todayMeter == null) {
        setAiEntryError('No vehicle liters or meter reading found. Try: EX 301 120, DT 104 85');
        return;
      }
      if (typeof data.todayMeter === 'number' && data.todayMeter >= 0) {
        setTodayMeterRaw(String(data.todayMeter));
      }
      if (data.entries.length > 0) {
        const mapped = data.entries.map((e) => ({
          vehicle: e.vehicle,
          type: fleetTypeMap.get(e.vehicle.trim().toUpperCase()) || e.type || 'Machine',
          liters: e.liters,
          time: '08:00',
          note: e.note ?? '',
        }));
        applyParsedRows(mapped, 'append');
      }
      setAiEntryText('');
      setAiEntryOpen(false);
    } catch {
      setAiEntryError('Could not reach Nahid AI right now.');
    } finally {
      setAiEntryLoading(false);
    }
  };

  const handleCellKeyDown = (
    e: KeyboardEvent<HTMLInputElement>,
    filteredIdx: number,
    col: SheetCol
  ) => {
    if (e.key === 'ArrowDown' || e.key === 'Enter') {
      e.preventDefault();
      if (filteredIdx + 1 < filteredRows.length) {
        focusCell(filteredIdx + 1, col);
      } else if (e.key === 'Enter' && !filterText.trim()) {
        const nextIdx = rows.length;
        handleAddRows(1);
        window.setTimeout(() => focusCell(nextIdx, col), 30);
      }
    } else if (e.key === 'ArrowUp' && filteredIdx > 0) {
      e.preventDefault();
      focusCell(filteredIdx - 1, col);
    }
  };

  const handleCellPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (!pasted.includes('\n') && !pasted.includes('\t')) return;
    const parsed = parseSpreadsheetPaste(pasted, db.fleet);
    if (parsed.length > 0) {
      e.preventDefault();
      applyParsedRows(parsed, 'append');
    }
  };

  const handlePasteSubmit = () => {
    const parsed = parseSpreadsheetPaste(pasteText, db.fleet);
    if (parsed.length === 0) {
      setErrorMsg('No vehicle rows recognized. Example: EX 301 [Tab] Excavator [Tab] 60');
      return;
    }
    applyParsedRows(parsed, pasteMode);
    setPasteText('');
    setPasteModalOpen(false);
  };

  const handleImportCsvFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseSpreadsheetPaste(text, db.fleet);
      applyParsedRows(parsed, 'replace');
    } catch {
      setErrorMsg('Could not read CSV file.');
    }
  };

  const handleExportCsv = (rec?: DayRec) => {
    const csv = rec
      ? buildReceiptCsv(rec, db.unit)
      : buildSheetCsv({
          date,
          unit: db.unit,
          prevMeter: startMeter,
          todayMeter: Number(todayMeterRaw) || startMeter,
          dispensed: liveDisp,
          openTank: autoOpen,
          refill: dayRefill,
          closeTank: liveClose,
          rows: activeRows.length > 0 ? activeRows : rows,
        });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Fuel-Sheet-${rec?.date ?? date}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatusMsg(`Exported Fuel-Sheet-${rec?.date ?? date}.csv`);
  };

  const handleShareReceipt = (rec: DayRec) => {
    const text = formatReceiptShareText(db.company, rec, db.unit);
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedReceipt(true);
    window.setTimeout(() => setCopiedReceipt(false), 1800);
  };

  const handleSave = () => {
    setErrorMsg('');
    setStatusMsg('');

    const rowsToSave = renumber(
      rows.filter((r) => r.vehicle.trim() !== '' || (Number(r.liters) || 0) > 0)
    );

    const validation = validateDaySubmission({
      todayMeterRaw,
      autoPrev,
      resetNew,
      rollover,
      rows: rowsToSave,
      isLocked: Boolean(existingRec?.locked),
      isBoss: user.role === 'boss',
    });

    if (!validation.ok) {
      setErrorMsg(validation.error);
      return;
    }

    const usedRollover =
      rollover && resetNew === null && validation.todayMeter < validation.startMeter;
    const disp = computeDispensed(validation.todayMeter, validation.startMeter, usedRollover);
    const sheetSum = computeVehicleSum(rowsToSave);
    const sheetDups = detectDuplicateVehicles(rowsToSave);
    const sheetMissing = findMissingVehicles(db.fleet, rowsToSave);
    const closeTank = computeClosingTank(autoOpen, dayRefill, disp);
    const diff = round2(disp - sheetSum);
    const receiptId =
      existingRec?.receiptId ||
      `NFM-${date.replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
    const summary = buildDaySummary(disp, sheetSum, diff, db.unit, sheetDups);

    const normalizedRows = rowsToSave.map((row, idx) => ({
      ...row,
      serial: idx + 1,
      vehicle: row.vehicle.trim().toUpperCase(),
      type:
        row.type.trim() ||
        fleetTypeMap.get(row.vehicle.trim().toUpperCase()) ||
        'Machine',
      liters: Number(row.liters) || 0,
      note: row.note?.trim() ?? '',
    }));

    const rec: DayRec = {
      date,
      tankId: activeTank.id,
      receiptId,
      prevMeter: validation.startMeter,
      todayMeter: validation.todayMeter,
      dispensed: disp,
      meterRollover: usedRollover,
      entries: normalizedRows,
      vehSum: sheetSum,
      fueledCount: normalizedRows.filter((x) => x.liters > 0).length,
      missing: sheetMissing,
      dups: sheetDups,
      openTank: autoOpen,
      refill: dayRefill,
      closeTank,
      diff,
      summary,
      locked: existingRec?.locked,
    };

    const newestExistingDate = [...tankRecords].sort((a, b) => b.date.localeCompare(a.date))[0]?.date ?? '';
    const isLatestDate = date >= newestExistingDate;
    onSaveDayRecord(rec, isLatestDate);
    setRows(normalizedRows);
    setResetNew(null);
    setSavedReceipt(rec);
    setStatusMsg(`Saved ${activeTank.name} · ${formatDisplayDate(date)} (${normalizedRows.length} vehicles).`);
  };

  return (
    <div className="space-y-3.5">
      {/* 1. Reference-Matched Royal-Blue Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-400/35 bg-gradient-to-r from-[#0A47A9] via-[#115BD2] to-[#083B91] px-4 py-3 text-white shadow-[0_8px_28px_rgba(17,91,210,0.32)]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
            <Calculator className="h-6 w-6 text-white" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-lg font-extrabold leading-tight tracking-tight text-white sm:text-xl">
              Fuel Calculator / Daily Entry
            </h1>
            <p className="text-xs text-blue-100/90">
              Enter vehicle fuel and check your calculation
            </p>
          </div>
        </div>

        <label className="relative inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-white/25 bg-[#061A3D]/80 px-3.5 py-2 text-xs font-bold text-white shadow-inner hover:bg-[#061A3D]">
          <Calendar className="h-4 w-4 text-sky-300" aria-hidden="true" />
          <span className="tabular-nums">{formatDisplayDate(date)}</span>
          <input
            id="calc-date"
            type="date"
            aria-label="Entry date"
            value={date}
            onChange={(e) => handleDateChange(e.target.value)}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </label>
      </div>

      {/* Per-Tank Switcher Buttons */}
      {onSelectTank && (
        <TankSwitcherBar
          tanks={tanks}
          selectedTankId={activeTank.id}
          onSelectTank={onSelectTank}
          unit={db.unit}
          onManageTanks={onManageTanks}
        />
      )}

      {/* 2. Three 6-Digit Meter Reading Cards */}
      <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
        {/* Previous TOTAL */}
        <div className="relative overflow-hidden rounded-2xl border border-blue-400/50 bg-gradient-to-b from-[#0C2756] to-[#071836] px-2.5 py-2.5 shadow-[0_6px_20px_rgba(0,0,0,0.28)] sm:px-3.5 sm:py-3">
          <button
            type="button"
            onClick={() => {
              setResetInput(String(startMeter));
              setResetModalOpen(true);
            }}
            aria-label="Edit previous meter"
            title="Edit previous / starting meter"
            className="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-0.5 text-[10px] font-bold text-amber-300 hover:bg-white/20"
          >
            <Pencil className="h-2.5 w-2.5" aria-hidden="true" />
            Edit
          </button>
          <div className="flex items-center gap-2 min-w-0 sm:gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 ring-1 ring-amber-400/30 sm:h-10 sm:w-10 sm:rounded-xl">
              <Gauge className="h-4 w-4 text-amber-400 sm:h-5 sm:w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <label
                htmlFor="calc-prev-meter"
                className="block pr-12 text-[10px] font-medium text-blue-100/80 whitespace-nowrap sm:text-[11px]"
              >
                {resetNew !== null ? 'Edited Start' : 'Previous 6-Digit Meter'}
              </label>
              <input
                id="calc-prev-meter"
                readOnly
                onClick={() => {
                  setResetInput(String(startMeter));
                  setResetModalOpen(true);
                }}
                value={formatSixDigitMeter(startMeter)}
                className="mt-0.5 w-full cursor-pointer bg-transparent font-mono text-[15px] font-extrabold tabular-nums text-white focus:outline-none sm:text-2xl"
              />
              <div className="mt-0.5 truncate text-[10px] font-medium text-sky-200/75">
                {resetNew !== null
                  ? 'Custom start (saved for today)'
                  : prevRec
                  ? `Auto from ${formatDisplayDate(prevRec.date)}`
                  : existingRec
                  ? 'Saved starting meter'
                  : 'Tap Edit to set yesterday’s meter'}
              </div>
            </div>
          </div>
        </div>

        {/* Today's TOTAL */}
        <div className="overflow-hidden rounded-2xl border border-cyan-400/60 bg-gradient-to-b from-[#0E3168] to-[#081D40] px-2.5 py-2.5 shadow-[0_6px_20px_rgba(6,182,212,0.16)] sm:px-3.5 sm:py-3">
          <div className="flex items-center gap-2 sm:gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cyan-500/15 ring-1 ring-cyan-400/35 sm:h-10 sm:w-10 sm:rounded-xl">
              <Gauge className="h-4 w-4 text-cyan-300 sm:h-5 sm:w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <label
                htmlFor="calc-today-meter"
                className="block text-[10px] font-semibold text-cyan-200 whitespace-nowrap sm:text-[11px]"
              >
                Today&apos;s 6-Digit Meter *
              </label>
              <input
                id="calc-today-meter"
                type="number"
                step="0.1"
                inputMode="decimal"
                placeholder="e.g. 154639"
                value={todayMeterRaw}
                onChange={(e) => setTodayMeterRaw(e.target.value)}
                className="mt-0.5 w-full bg-transparent font-mono text-[15px] font-extrabold tabular-nums text-white placeholder:text-xs placeholder:font-medium placeholder:text-cyan-200/45 focus:outline-none sm:text-2xl sm:placeholder:text-sm"
              />
            </div>
          </div>
        </div>

        {/* Total Dispensed */}
        <div className="col-span-2 overflow-hidden rounded-2xl border border-emerald-400/65 bg-gradient-to-b from-[#0B3B2B] to-[#06241B] px-3.5 py-3 shadow-[0_6px_22px_rgba(16,185,129,0.2)] sm:col-span-1">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-400/20 ring-1 ring-emerald-300/40">
              <Fuel className="h-5 w-5 text-emerald-300" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-emerald-100/90 whitespace-nowrap">
                Dispensed · {activeTank.name}
              </div>
              <div className="mt-0.5 font-mono text-xl font-extrabold tabular-nums text-[#84FF52] sm:text-2xl">
                {liveDisp.toLocaleString(undefined, {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 2,
                })}{' '}
                <span className="text-base font-bold">{abbr}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {(isLowerThanStart || rollover) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-amber-500/12 px-3.5 py-2 text-xs text-amber-100">
          <span>
            {rollover
              ? `6-digit rollover ON: meter wrapped past 999999 (${formatSixDigitMeter(startMeter)} → ${formatSixDigitMeter(Number(todayMeterRaw) || 0)} = ${liveDisp} ${abbr}).`
              : `Today's reading is lower than ${formatSixDigitMeter(startMeter)}. If the 6-digit meter passed 999999, enable Rollover.`}
          </span>
          <button
            type="button"
            onClick={() => setRollover((v) => !v)}
            className={`shrink-0 rounded-lg px-3 py-1 text-[11px] font-bold ${
              rollover
                ? 'bg-emerald-500 text-slate-950'
                : 'border border-amber-300/60 bg-amber-400/20 text-amber-100 hover:bg-amber-400/30'
            }`}
          >
            {rollover ? 'Rollover ON' : 'Enable Rollover'}
          </button>
        </div>
      )}

      {/* 3. Large Blue Excel-Style Multi-Vehicle Spreadsheet Table */}
      <section className="overflow-hidden rounded-2xl border border-blue-400/45 bg-[#06152F] shadow-[0_10px_32px_rgba(0,0,0,0.4)]">
        {/* Compact Search Bar (only shown when Search button toggled or text entered) */}
        {(showSearch || filterText) && (
          <div className="flex items-center gap-2 border-b border-blue-400/25 bg-[#09214A] px-3 py-2">
            <Search className="h-4 w-4 shrink-0 text-sky-300" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              aria-label="Search vehicle number or type"
              placeholder={`Search among ${rows.length} vehicles…`}
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              className="w-full bg-transparent text-xs font-medium text-white placeholder:text-blue-200/50 focus:outline-none"
            />
            {filterText && (
              <button
                type="button"
                onClick={() => setFilterText('')}
                className="text-xs font-semibold text-sky-300 hover:text-white"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              aria-label="Close search"
              onClick={() => {
                setFilterText('');
                setShowSearch(false);
              }}
              className="rounded p-0.5 text-blue-200/70 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="max-h-[430px] overflow-auto">
          <table
            ref={tableRef}
            className="w-full min-w-[630px] table-fixed border-collapse text-left text-xs text-white sm:min-w-[700px]"
          >
            <thead className="sticky top-0 z-20 bg-gradient-to-r from-[#0E3A85] via-[#134EB0] to-[#0E3A85] text-[11px] font-bold text-white shadow-sm">
              <tr>
                <th className="sticky left-0 z-30 w-8 border-b border-r border-blue-300/30 bg-[#0E3A85] px-1 py-2.5 text-center font-mono sm:w-10">
                  #
                </th>
                <th className="w-[106px] border-b border-r border-blue-300/30 px-2 py-2.5 whitespace-nowrap sm:w-[155px] sm:px-2.5">
                  <span className="sm:hidden">Vehicle No.</span>
                  <span className="hidden sm:inline">Vehicle / Machine No.</span>
                </th>
                <th className="w-[102px] border-b border-r border-blue-300/30 px-2 py-2.5 whitespace-nowrap sm:w-[120px] sm:px-2.5">
                  Type
                </th>
                <th className="w-[84px] border-b border-r border-blue-300/30 px-1.5 py-2.5 text-center whitespace-nowrap sm:w-[96px] sm:px-2.5">
                  Diesel ({abbr})
                </th>
                <th className="w-[116px] border-b border-r border-blue-300/30 px-2.5 py-2.5 whitespace-nowrap sm:w-auto">
                  Remarks
                </th>
                <th className="w-[112px] border-b border-r border-blue-300/30 px-2 py-2.5 text-center whitespace-nowrap">
                  Status
                </th>
                <th className="w-[82px] border-b border-blue-300/30 px-2 py-2.5 text-center whitespace-nowrap">
                  Action
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-blue-400/20">
              {filteredRows.map((row, fIdx) => {
                const qty = Number(row.liters) || 0;
                const isReceived = qty > 0;
                const isFlagged = Boolean(row.needsReview);
                const isDup =
                  Boolean(row.vehicle.trim()) &&
                  dups.includes(row.vehicle.trim().toUpperCase());
                const rowBg = isDup || isFlagged
                  ? 'bg-amber-900/35'
                  : fIdx % 2 === 0
                  ? 'bg-[#071936]'
                  : 'bg-[#0B2145]';

                return (
                  <tr key={row.id} className={`${rowBg} hover:bg-[#113163]`}>
                    {/* 1. Serial Number */}
                    <td
                      className={`sticky left-0 z-10 border-r border-blue-400/25 px-1 text-center font-mono text-xs font-bold text-blue-100/90 ${rowBg}`}
                    >
                      {row.serial}
                    </td>

                    {/* 2. Vehicle / Machine No. */}
                    <td className="border-r border-blue-400/25 p-0">
                      <input
                        data-row-idx={fIdx}
                        data-col="vehicle"
                        aria-label={`Row ${row.serial} vehicle number`}
                        list="fleet-vehicle-list"
                        value={row.vehicle}
                        onKeyDown={(e) => handleCellKeyDown(e, fIdx, 'vehicle')}
                        onPaste={handleCellPaste}
                        onChange={(e) => updateRowField(row.id, 'vehicle', e.target.value)}
                        placeholder="EX 301"
                        className={`h-9 w-full bg-transparent px-2.5 text-xs font-bold uppercase text-white placeholder:font-normal placeholder:text-blue-200/35 focus:bg-blue-500/20 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-sky-400 ${
                          isDup ? 'text-amber-300' : ''
                        }`}
                      />
                    </td>

                    {/* 3. Vehicle Type */}
                    <td className="border-r border-blue-400/25 p-0">
                      <input
                        data-row-idx={fIdx}
                        data-col="type"
                        aria-label={`Row ${row.serial} vehicle type`}
                        list="machine-type-list"
                        value={row.type}
                        onKeyDown={(e) => handleCellKeyDown(e, fIdx, 'type')}
                        onChange={(e) => updateRowField(row.id, 'type', e.target.value)}
                        placeholder="Excavator"
                        className="h-9 w-full bg-transparent px-2.5 text-xs text-blue-50 placeholder:text-blue-200/35 focus:bg-blue-500/20 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-sky-400"
                      />
                    </td>

                    {/* 4. Diesel Quantity */}
                    <td className="border-r border-blue-400/25 p-0">
                      <input
                        data-row-idx={fIdx}
                        data-col="liters"
                        aria-label={`Row ${row.serial} ${db.unit.toLowerCase()}`}
                        type="number"
                        min={0}
                        step="0.1"
                        inputMode="decimal"
                        value={row.liters || ''}
                        placeholder="0"
                        onKeyDown={(e) => handleCellKeyDown(e, fIdx, 'liters')}
                        onPaste={handleCellPaste}
                        onChange={(e) => updateRowField(row.id, 'liters', e.target.value)}
                        className="h-9 w-full bg-transparent px-2 text-center font-mono text-[13px] font-extrabold tabular-nums text-white placeholder:text-blue-200/35 focus:bg-emerald-500/20 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-emerald-400"
                      />
                    </td>

                    {/* 5. Remarks */}
                    <td className="border-r border-blue-400/25 p-0">
                      <input
                        data-row-idx={fIdx}
                        data-col="note"
                        aria-label={`Row ${row.serial} remarks`}
                        value={row.note ?? ''}
                        onKeyDown={(e) => handleCellKeyDown(e, fIdx, 'note')}
                        onChange={(e) => updateRowField(row.id, 'note', e.target.value)}
                        placeholder="-"
                        className="h-9 w-full bg-transparent px-2.5 text-xs text-blue-100 placeholder:text-blue-200/40 focus:bg-blue-500/20 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-sky-400"
                      />
                    </td>

                    {/* 6. Status Badge */}
                    <td className="border-r border-blue-400/25 px-1.5 text-center">
                      {row.needsReview ? (
                        <button
                          type="button"
                          onClick={() => handleConfirmRowReview(row.id)}
                          title="Tap after checking handwriting to mark confirmed"
                          className="inline-flex w-full items-center justify-center gap-1 rounded-md border border-amber-400/75 bg-amber-500/30 px-2 py-1 text-[10px] font-bold text-amber-100 whitespace-nowrap"
                        >
                          <AlertTriangle className="h-3 w-3 shrink-0 text-amber-300" aria-hidden="true" />
                          Review
                        </button>
                      ) : isReceived ? (
                        <button
                          type="button"
                          onClick={() => focusCell(fIdx, 'liters')}
                          className="inline-flex w-full items-center justify-center gap-1 rounded-md border border-emerald-400/60 bg-emerald-600/35 px-2 py-1 text-[10px] font-bold text-emerald-200 whitespace-nowrap"
                        >
                          <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-300" aria-hidden="true" />
                          Received
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => focusCell(fIdx, 'liters')}
                          className="inline-flex w-full items-center justify-center gap-1 rounded-md border border-amber-400/60 bg-amber-600/35 px-2 py-1 text-[10px] font-bold text-amber-200 whitespace-nowrap"
                        >
                          <Hourglass className="h-3 w-3 shrink-0 text-amber-300" aria-hidden="true" />
                          Pending
                        </button>
                      )}
                    </td>

                    {/* 7. Edit / Delete Action */}
                    <td className="px-1.5 text-center">
                      <div className="inline-flex items-center justify-center gap-1">
                        <button
                          type="button"
                          aria-label={`Edit row ${row.serial}`}
                          onClick={() => focusCell(fIdx, 'vehicle')}
                          className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-md bg-blue-600 text-white hover:bg-blue-500"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete row ${row.serial}`}
                          onClick={() => handleRemoveRow(row.id)}
                          className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-md bg-rose-600 text-white hover:bg-rose-500"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-blue-200/70">
                    No matching vehicles found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <datalist id="fleet-vehicle-list">
          {db.fleet.map((f) => (
            <option key={f.no} value={f.no}>
              {f.type}
            </option>
          ))}
        </datalist>
        <datalist id="machine-type-list">
          {MACHINE_TYPES.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>

        {dups.length > 0 && (
          <div className="flex items-center gap-2 border-t border-amber-400/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            Duplicate vehicle detected: {dups.join(', ')}
          </div>
        )}
        {scanReviewBanner && (
          <div className="flex items-center justify-between gap-2 border-t border-emerald-400/35 bg-emerald-950/55 px-3 py-2 text-xs font-medium text-emerald-100">
            <span>
              {scanReviewBanner}
              {reviewRowCount > 0 ? ` (${reviewRowCount} left to review)` : ''}
            </span>
            <button
              type="button"
              aria-label="Dismiss scan notice"
              onClick={() => setScanReviewBanner('')}
              className="rounded p-0.5 text-emerald-200/80 hover:text-white"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </section>

      {/* 4. Action Buttons Row (EXACT match to reference photo!) */}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <button
          type="button"
          onClick={() => handleAddRows(1)}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-b from-[#1E75FF] to-[#1255C9] px-4 py-2 text-xs font-bold text-white shadow-[0_4px_14px_rgba(30,117,255,0.35)] hover:from-[#2B82FF] hover:to-[#1960DB]"
        >
          <Plus className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
          Add Vehicle
        </button>

        <button
          type="button"
          onClick={() => handleAddRows(10)}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-blue-400/45 bg-[#0D2B63] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#133B85]"
        >
          <Grid className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
          +10 Rows
        </button>

        <button
          type="button"
          onClick={() => handleAddRows(50)}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-blue-400/45 bg-[#0D2B63] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#133B85]"
        >
          <Grid className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
          +50 Rows
        </button>

        <button
          type="button"
          onClick={handleCopyPrevDay}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-b from-[#FFE033] to-[#F5B800] px-4 py-2 text-xs font-extrabold text-slate-950 shadow-[0_4px_14px_rgba(245,184,0,0.28)] hover:from-[#FFE859] hover:to-[#FFC414]"
        >
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          Copy Previous Day
        </button>

        <button
          type="button"
          onClick={() => {
            setShowSearch(true);
            window.setTimeout(() => searchInputRef.current?.focus(), 40);
          }}
          className="col-span-2 inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-blue-400/45 bg-[#0C2552] px-4 py-2 text-xs font-bold text-white hover:bg-[#133575] sm:col-span-1 sm:ml-auto"
        >
          <Search className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
          Search
        </button>
      </div>

      {/* Compact Secondary Excel Tools Strip */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        {onOpenScanner && (
          <button
            type="button"
            onClick={onOpenScanner}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-400/50 bg-emerald-600/25 px-2.5 font-bold text-emerald-200 hover:bg-emerald-600/40"
          >
            <Camera className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
            Scan Notebook
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setAiEntryError('');
            setAiEntryOpen(true);
          }}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-sky-400/50 bg-sky-500/20 px-2.5 font-bold text-sky-100 hover:bg-sky-500/35"
        >
          <Sparkles className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
          AI Quick Entry
        </button>
        <button
          type="button"
          onClick={handleLoadAllFleet}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-blue-400/25 bg-[#0A1E42] px-2.5 font-semibold text-blue-100 hover:border-sky-400"
        >
          <Layers className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
          All Fleet ({db.fleet.length})
        </button>
        <button
          type="button"
          onClick={() => setShowAddFleet((v) => !v)}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-400/30 bg-[#0A1E42] px-2.5 font-semibold text-emerald-300 hover:border-emerald-400"
        >
          + Save to Fleet
        </button>
        <button
          type="button"
          onClick={() => {
            setErrorMsg('');
            setPasteModalOpen(true);
          }}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-blue-400/25 bg-[#0A1E42] px-2.5 font-semibold text-blue-100 hover:border-sky-400"
        >
          <ClipboardPaste className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
          Paste Excel
        </button>
        <button
          type="button"
          onClick={() => csvInputRef.current?.click()}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-blue-400/25 bg-[#0A1E42] px-2.5 font-semibold text-blue-100 hover:border-amber-400"
        >
          <FileUp className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
          Import CSV
        </button>
        <input
          ref={csvInputRef}
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/plain"
          className="hidden"
          onChange={(e) => {
            void handleImportCsvFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => handleExportCsv()}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 font-semibold text-emerald-200 hover:bg-emerald-500/25"
        >
          <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
          Export CSV
        </button>
        <span className="ml-auto font-mono text-[11px] text-blue-200/70">
          {rows.length} rows · {fueledCount} received
        </span>
      </div>

      {/* Inline Quick-Add Fleet Bar */}
      {showAddFleet && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-400/40 bg-[#0A2538] p-3">
          <input
            aria-label="New fleet vehicle number"
            placeholder="Vehicle No (e.g. EX 305)"
            value={newVeh}
            onChange={(e) => setNewVeh(e.target.value)}
            className="field min-h-[38px] flex-1 py-1.5 text-xs sm:max-w-[180px]"
          />
          <input
            aria-label="New fleet vehicle type"
            list="machine-type-list"
            placeholder="Type"
            value={newVehType}
            onChange={(e) => setNewVehType(e.target.value)}
            className="field min-h-[38px] w-36 py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={handleQuickAddFleet}
            className="h-[38px] rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 hover:bg-emerald-400"
          >
            Save
          </button>
        </div>
      )}

      {/* 5. Bottom 3-Column Section: Calculation Summary | Tank Balance | Calculate & Save */}
      <section className="grid gap-3 md:grid-cols-[1.15fr_1.15fr_0.95fr]">
        {/* Calculation Summary Card */}
        <div className="overflow-hidden rounded-2xl border border-blue-400/45 bg-gradient-to-b from-[#0A2452] to-[#061533] p-4 shadow-[0_8px_24px_rgba(0,0,0,0.32)]">
          <h2 className="mb-3 flex items-center gap-2 font-display text-sm font-extrabold text-white">
            <FileSpreadsheet className="h-4 w-4 text-sky-300" aria-hidden="true" />
            Calculation Summary
          </h2>

          <div className="space-y-1.5 font-mono text-xs tabular-nums">
            <div className="flex items-center justify-between text-blue-100">
              <span className="font-sans">Total Vehicles</span>
              <span className="font-bold text-white">: {activeRows.length}</span>
            </div>
            <div className="flex items-center justify-between text-blue-100">
              <span className="font-sans">Vehicle Diesel Total</span>
              <span className="font-bold text-white">
                : {vehSum.toLocaleString()} {abbr}
              </span>
            </div>
            <div className="flex items-center justify-between text-blue-100">
              <span className="font-sans">Meter Dispensed</span>
              <span className="font-bold text-white">
                : {liveDisp.toLocaleString()} {abbr}
              </span>
            </div>
          </div>

          <div
            className={`mt-3 flex items-center justify-between rounded-xl px-3 py-2 font-mono text-sm font-extrabold tabular-nums ${
              Math.abs(liveDiff) < 0.01
                ? 'border border-emerald-400/55 bg-emerald-600/30 text-emerald-200'
                : liveDiff > 0
                ? 'border border-rose-400/60 bg-rose-700/45 text-rose-100'
                : 'border border-amber-400/60 bg-amber-700/45 text-amber-100'
            }`}
          >
            <span className="flex items-center gap-1.5 font-sans text-xs font-bold">
              {Math.abs(liveDiff) < 0.01 ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-300" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
              )}
              {Math.abs(liveDiff) < 0.01 ? 'Matched' : liveDiff > 0 ? 'Shortage' : 'Over Entry'}
            </span>
            <span>
              : {Math.abs(liveDiff).toLocaleString()} {abbr}
            </span>
          </div>
        </div>

        {/* Tank Balance Card */}
        <div className="overflow-hidden rounded-2xl border border-emerald-400/55 bg-gradient-to-b from-[#0A3429] to-[#062019] p-4 shadow-[0_8px_24px_rgba(16,185,129,0.16)]">
          <h2 className="mb-3 flex items-center gap-2 font-display text-sm font-extrabold text-white">
            <Fuel className="h-4 w-4 text-[#84FF52]" aria-hidden="true" />
            {activeTank.name} Balance
          </h2>

          <div className="space-y-1.5 font-mono text-xs tabular-nums">
            <div className="flex items-center justify-between text-emerald-50/90">
              <span className="font-sans">Opening Balance</span>
              <span className="font-bold text-white">
                : {autoOpen.toLocaleString()} {abbr}
              </span>
            </div>
            <div className="flex items-center justify-between text-emerald-50/90">
              <span className="font-sans">+ Verified Refill</span>
              <span className="font-bold text-white">
                : {dayRefill.toLocaleString()} {abbr}
              </span>
            </div>
            {dayPendingRefill > 0 && (
              <div className="flex items-center justify-between text-amber-300">
                <span className="font-sans">Pending Verify</span>
                <span className="font-bold">
                  : {dayPendingRefill.toLocaleString()} {abbr}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between text-emerald-50/90">
              <span className="font-sans">- Meter Dispensed</span>
              <span className="font-bold text-white">
                : {liveDisp.toLocaleString()} {abbr}
              </span>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-emerald-400/35 pt-2.5 font-mono text-base font-extrabold tabular-nums text-[#D4FF38]">
            <span className="font-sans text-xs font-extrabold">Closing Balance</span>
            <span>
              : {liveClose.toLocaleString()} {abbr}
            </span>
          </div>
          <p className="mt-1 font-mono text-[10px] text-emerald-200/75 tabular-nums">
            Capacity: {activeTank.capacity.toLocaleString()} {abbr}
          </p>
        </div>

        {/* Large Calculate & Save Button */}
        <button
          type="button"
          onClick={handleSave}
          className="flex min-h-[116px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-emerald-300/60 bg-gradient-to-b from-[#1ED673] to-[#0E9C52] p-5 text-center text-white shadow-[0_10px_28px_rgba(16,185,129,0.35)] transition-transform hover:from-[#29E37F] hover:to-[#10AD5B] active:scale-[0.99]"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/20">
            <Calculator className="h-6 w-6 text-white" aria-hidden="true" />
          </span>
          <span className="font-display text-lg font-extrabold tracking-tight text-white">
            {saveLabel}
          </span>
          <span className="text-xs font-medium text-emerald-50/95">
            Save today&apos;s record
          </span>
        </button>
      </section>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-rose-400/40 bg-rose-600/20 px-4 py-3 text-xs font-semibold text-rose-100"
        >
          {errorMsg}
        </div>
      )}
      {statusMsg && !errorMsg && (
        <div
          role="status"
          className="rounded-xl border border-emerald-400/40 bg-emerald-600/20 px-4 py-3 text-xs font-semibold text-emerald-100"
        >
          {statusMsg}
        </div>
      )}

      {/* Daily Fuel Receipt Modal (auto-shown after saving!) */}
      {savedReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="saved-receipt-title"
            className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-blue-400/45 bg-[#071936] text-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-blue-400/30 bg-gradient-to-r from-[#0E3A85] to-[#0A47A9] px-5 py-3.5">
              <div>
                <h2 id="saved-receipt-title" className="font-display text-base font-extrabold">
                  Daily Fuel Receipt — {formatDisplayDate(savedReceipt.date)}
                </h2>
                <p className="font-mono text-[11px] text-blue-100">
                  {savedReceipt.receiptId} · {db.company}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close receipt"
                onClick={() => setSavedReceipt(null)}
                className="rounded-lg p-1.5 text-blue-100 hover:bg-white/15"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 font-mono tabular-nums">
                <div className="rounded-xl border border-blue-400/30 bg-[#0B2247] p-2.5">
                  <div className="font-sans text-[10px] text-blue-200">Prev → Today</div>
                  <div className="mt-0.5 font-bold text-white">
                    {savedReceipt.prevMeter} → {savedReceipt.todayMeter}
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-400/40 bg-emerald-950/60 p-2.5">
                  <div className="font-sans text-[10px] text-emerald-200">Dispensed</div>
                  <div className="mt-0.5 font-bold text-[#84FF52]">
                    {savedReceipt.dispensed} {abbr}
                  </div>
                </div>
                <div className="rounded-xl border border-blue-400/30 bg-[#0B2247] p-2.5">
                  <div className="font-sans text-[10px] text-blue-200">Vehicle Total</div>
                  <div className="mt-0.5 font-bold text-white">
                    {savedReceipt.vehSum} {abbr}
                  </div>
                </div>
                <div className="rounded-xl border border-amber-400/45 bg-amber-950/40 p-2.5">
                  <div className="font-sans text-[10px] text-amber-200">Closing Tank</div>
                  <div className="mt-0.5 font-bold text-[#D4FF38]">
                    {savedReceipt.closeTank.toLocaleString()} {abbr}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-blue-400/30">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-[#103B85] text-[10px] font-bold uppercase text-blue-50">
                    <tr>
                      <th className="px-2.5 py-2">#</th>
                      <th className="px-2.5 py-2">Vehicle</th>
                      <th className="px-2.5 py-2">Type</th>
                      <th className="px-2.5 py-2 text-right">Diesel ({abbr})</th>
                      <th className="px-2.5 py-2">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-400/20">
                    {savedReceipt.entries.map((entry) => (
                      <tr key={entry.id} className="odd:bg-[#081D40] even:bg-[#0C254F]">
                        <td className="px-2.5 py-1.5 font-mono text-blue-200">{entry.serial}</td>
                        <td className="px-2.5 py-1.5 font-bold text-white">{entry.vehicle}</td>
                        <td className="px-2.5 py-1.5 text-blue-100">{entry.type}</td>
                        <td className="px-2.5 py-1.5 text-right font-mono font-bold text-emerald-300">
                          {entry.liters}
                        </td>
                        <td className="px-2.5 py-1.5 text-blue-200/80">{entry.note || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="font-medium text-blue-100">{savedReceipt.summary}</p>

              <OfficeReportCard
                db={db}
                date={savedReceipt.date}
                defaultTankId={savedReceipt.tankId ?? activeTank.id}
                defaultLang="bn"
                defaultIncludeVehicles
                title="WhatsApp Report Message (EN / বাংলা)"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-blue-400/30 bg-[#06142C] px-5 py-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-500"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  Print / PDF
                </button>
                <button
                  type="button"
                  onClick={() => handleExportCsv(savedReceipt)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                >
                  <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                  Excel CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleShareReceipt(savedReceipt)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-400/40 bg-[#0C2552] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#133575]"
                >
                  {copiedReceipt ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Copy Receipt
                    </>
                  )}
                </button>
              </div>

              <div className="flex gap-2">
                {onOpenTank && (
                  <button
                    type="button"
                    onClick={() => {
                      setSavedReceipt(null);
                      onOpenTank();
                    }}
                    className="rounded-xl border border-amber-400/50 bg-amber-500/20 px-3.5 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/30"
                  >
                    Open Tank
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSavedReceipt(null)}
                  className="rounded-xl bg-white px-4 py-2 text-xs font-bold text-slate-900 hover:bg-blue-50"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Paste from Excel / WhatsApp Modal */}
      {pasteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="paste-excel-title"
            className="panel w-full max-w-lg space-y-4 p-5"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 id="paste-excel-title" className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Paste from Excel / WhatsApp
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Paste tab/comma rows or shorthand lines like `EX 301 60`.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close paste dialog"
                onClick={() => setPasteModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <textarea
              rows={7}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={`EX 301\tExcavator\t60\nEX 236\tExcavator\t50\nDM 105\tDumper\t100`}
              className="field font-mono text-xs leading-relaxed"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-lg border border-slate-200 p-0.5 text-xs dark:border-white/[0.1]">
                <button
                  type="button"
                  onClick={() => setPasteMode('replace')}
                  className={`rounded-md px-3 py-1 font-semibold ${
                    pasteMode === 'replace'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Replace Sheet
                </button>
                <button
                  type="button"
                  onClick={() => setPasteMode('append')}
                  className={`rounded-md px-3 py-1 font-semibold ${
                    pasteMode === 'append'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Add to Bottom
                </button>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPasteModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 dark:border-white/10 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handlePasteSubmit}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Load Rows
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit / Reset Previous Meter Modal */}
      {resetModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="meter-reset-title"
            className="panel w-full max-w-sm space-y-4 p-5"
          >
            <div>
              <h2 id="meter-reset-title" className="font-display text-base font-bold text-slate-900 dark:text-white">
                Set Previous / Starting Meter
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Enter yesterday&apos;s closing 6-digit meter reading. After you save today&apos;s entry, tomorrow&apos;s Previous Meter updates automatically.
              </p>
            </div>
            <div>
              <input
                type="number"
                min={0}
                step="any"
                inputMode="decimal"
                aria-label="Previous or starting meter reading"
                value={resetInput}
                onChange={(e) => setResetInput(e.target.value)}
                className="field font-mono text-base font-bold tabular-nums"
              />
              {resetInput.trim() !== '' && Number.isFinite(Number(resetInput)) && Number(resetInput) >= 0 && (
                <p className="mt-1.5 font-mono text-[11px] font-semibold text-sky-600 dark:text-sky-300">
                  6-digit display: {formatSixDigitMeter(Number(resetInput))}
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 dark:border-white/10 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const parsed = Number(resetInput);
                  const next = Number.isFinite(parsed) && parsed >= 0 ? round2(parsed) : 0;
                  if (!prevRec && !existingRec && onUpdateTankMeter) {
                    onUpdateTankMeter(next, activeTank.id);
                    setResetNew(null);
                    setStatusMsg(`Saved starting meter ${formatSixDigitMeter(next)} for ${activeTank.name}.`);
                  } else {
                    setResetNew(next);
                    setStatusMsg(`Previous meter set to ${formatSixDigitMeter(next)} for ${formatDisplayDate(date)}.`);
                  }
                  setResetModalOpen(false);
                }}
                className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
              >
                Save Meter
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Nahid AI Quick Text / Voice Entry Modal */}
      {aiEntryOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ai-quick-entry-title"
            className="panel w-full max-w-md space-y-4 p-5"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2
                  id="ai-quick-entry-title"
                  className="flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-white"
                >
                  <Sparkles className="h-4.5 w-4.5 text-sky-500" aria-hidden="true" />
                  Nahid AI Quick Entry
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Type or use your phone mic in বাংলা or English — Nahid AI adds the rows automatically.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close AI Quick Entry"
                onClick={() => setAiEntryOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <textarea
              rows={4}
              value={aiEntryText}
              onChange={(e) => setAiEntryText(e.target.value)}
              placeholder={'EX 301 120 liter, DT 104 85, meter 154600\nঅথবা: আজকে EX 301 নিছে ১২০ লিটার, WL 208 ৯০ লিটার'}
              aria-label="Quick fuel entries in Bengali or English"
              className="field resize-none text-xs leading-relaxed"
            />

            {aiEntryError && (
              <p role="alert" className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-300">
                {aiEntryError}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAiEntryOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 dark:border-white/10 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={aiEntryLoading || !aiEntryText.trim()}
                onClick={() => void handleAiQuickEntry()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-white hover:bg-sky-400 disabled:opacity-50"
              >
                {aiEntryLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {aiEntryLoading ? 'Reading…' : 'Add to Sheet'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
