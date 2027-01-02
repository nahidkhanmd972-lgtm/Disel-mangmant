import type {
  FleetVehicle,
  FuelRow,
  NotebookScanEntry,
  NotebookScanResult,
} from '../types/fuel';

export interface RawVisionEntry {
  vehicle_number?: unknown;
  vehicle_type?: unknown;
  liters?: unknown;
  confidence?: unknown;
  needs_review?: unknown;
  note?: unknown;
}

export interface RawVisionPayload {
  is_fuel_log?: unknown;
  rejection_reason?: unknown;
  date?: unknown;
  prev_meter?: unknown;
  today_meter?: unknown;
  entries?: unknown;
}

const CONFIDENCE_REVIEW_THRESHOLD = 0.8;

function round2Local(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Normalize handwritten vehicle labels ("ex  301" -> "EX 301") for matching. */
export function normalizeVehicleCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, ' ');
}

/** Strip spaces/dashes solely for fuzzy comparison between Gemini & Groq reads. */
function vehicleMatchKey(raw: string): string {
  return normalizeVehicleCode(raw).replace(/[^A-Z0-9]/g, '');
}

/** Validate YYYY-MM-DD and common handwritten DD.MM.YY / DD/MM/YYYY dates; return null for ambiguous or invalid strings. */
export function normalizeScanDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();

  let y: number;
  let m: number;
  let d: number;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  const dmyMatch = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/.exec(trimmed);

  if (isoMatch) {
    y = Number(isoMatch[1]);
    m = Number(isoMatch[2]);
    d = Number(isoMatch[3]);
  } else if (dmyMatch) {
    d = Number(dmyMatch[1]);
    m = Number(dmyMatch[2]);
    const rawYear = Number(dmyMatch[3]);
    y = dmyMatch[3].length === 2 ? 2000 + rawYear : rawYear;
  } else {
    return null;
  }

  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function parseNullableNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? round2Local(raw) : null;
  }
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/,/g, '').replace(/\s*(l|liters?|gal|gallons?)$/i, '').trim();
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) && parsed >= 0 ? round2Local(parsed) : null;
  }
  return null;
}

export function normalizeConfidence(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return 0.5;
  if (num > 1 && num <= 100) return round2Local(num / 100);
  return round2Local(Math.max(0, Math.min(1, num)));
}

export function normalizeRawEntries(raw: unknown): NotebookScanEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: NotebookScanEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as RawVisionEntry;
    const rawVehicle =
      typeof rec.vehicle_number === 'string' ? rec.vehicle_number : '';
    const vehicle_number = normalizeVehicleCode(rawVehicle);
    if (!vehicle_number) continue;

    const liters = parseNullableNumber(rec.liters);
    const confidence = normalizeConfidence(rec.confidence);
    const explicitReview = Boolean(rec.needs_review);
    const note =
      typeof rec.note === 'string' ? rec.note.trim().slice(0, 140) : '';
    const vehicle_type =
      typeof rec.vehicle_type === 'string' && rec.vehicle_type.trim()
        ? rec.vehicle_type.trim().slice(0, 40)
        : undefined;

    const needs_review =
      explicitReview ||
      liters === null ||
      confidence < CONFIDENCE_REVIEW_THRESHOLD ||
      /[?*]/.test(vehicle_number);

    out.push({
      vehicle_number,
      ...(vehicle_type ? { vehicle_type } : {}),
      liters,
      confidence,
      needs_review,
      note:
        note ||
        (liters === null
          ? 'Handwritten quantity unclear — enter manually'
          : needs_review
          ? 'Low confidence — verify handwriting'
          : ''),
    });
  }
  return out;
}

/** Deterministic exact total of scanned numeric liters (ignores null entries). */
export function computeScanTotal(entries: readonly NotebookScanEntry[]): number {
  let sum = 0;
  for (const entry of entries) {
    if (typeof entry.liters === 'number' && Number.isFinite(entry.liters) && entry.liters >= 0) {
      sum += entry.liters;
    }
  }
  return round2Local(sum);
}

/**
 * Reconcile primary Gemini Vision extraction with optional secondary Groq Vision
 * extraction using exact JavaScript comparison. Flags discrepancies for manual review
 * and never invents unclear quantities.
 */
export function reconcileScanResults(params: {
  gemini: RawVisionPayload;
  groq: RawVisionPayload | null;
  fleet: readonly FleetVehicle[];
  geminiModel: string;
  groqModel: string | null;
  groqError?: string;
}): NotebookScanResult {
  const fleetMap = new Map<string, string>();
  for (const f of params.fleet) {
    fleetMap.set(vehicleMatchKey(f.no), f.type);
  }

  const primaryEntries = normalizeRawEntries(params.gemini.entries);
  const geminiPrevMeter = parseNullableNumber(params.gemini.prev_meter);
  const geminiTodayMeter = parseNullableNumber(params.gemini.today_meter);
  const explicitRejection = params.gemini.is_fuel_log === false;
  const secondaryEntries =
    !explicitRejection && params.groq ? normalizeRawEntries(params.groq.entries) : null;

  const hasAnyFuelData =
    primaryEntries.length > 0 ||
    geminiPrevMeter !== null ||
    geminiTodayMeter !== null ||
    (secondaryEntries !== null && secondaryEntries.length > 0);

  if (explicitRejection || !hasAnyFuelData) {
    const rawReason =
      typeof params.gemini.rejection_reason === 'string'
        ? params.gemini.rejection_reason.trim().slice(0, 220)
        : '';
    return {
      is_fuel_log: false,
      rejection_reason:
        rawReason ||
        'This photo does not appear to be a fuel log notebook, vehicle diesel list, or pump meter reading. Please upload a clear photo of your fuel record.',
      date: null,
      entries: [],
      total_liters: 0,
      uncertain_count: 0,
      prev_meter: null,
      today_meter: null,
      gemini_model: params.geminiModel,
      groq_verification: {
        used: false,
        status: 'skipped',
        model: null,
        reason: 'Stopped because photo is not a valid fuel log.',
      },
    };
  }

  const usedGroqIndices = new Set<number>();
  let mismatches = 0;

  const merged: NotebookScanEntry[] = primaryEntries.map((gem) => {
    const key = vehicleMatchKey(gem.vehicle_number);
    const fleetType = fleetMap.get(key);
    const vehicle_type = gem.vehicle_type || fleetType || undefined;

    if (!secondaryEntries) {
      return {
        ...gem,
        ...(vehicle_type ? { vehicle_type } : {}),
        verification_status: 'gemini_only',
      };
    }

    const matchIdx = secondaryEntries.findIndex(
      (g, idx) => !usedGroqIndices.has(idx) && vehicleMatchKey(g.vehicle_number) === key
    );

    if (matchIdx === -1) {
      mismatches += 1;
      return {
        ...gem,
        ...(vehicle_type ? { vehicle_type } : {}),
        verification_status: 'gemini_only',
        needs_review: gem.needs_review || gem.confidence < 0.9,
        note: gem.note || 'Not detected by secondary check — please verify',
      };
    }

    usedGroqIndices.add(matchIdx);
    const groqEntry = secondaryEntries[matchIdx];
    const bothNumeric =
      typeof gem.liters === 'number' && typeof groqEntry.liters === 'number';
    const agreed = bothNumeric && Math.abs((gem.liters as number) - (groqEntry.liters as number)) < 0.01;

    if (agreed) {
      return {
        ...gem,
        ...(vehicle_type ? { vehicle_type } : {}),
        groq_liters: groqEntry.liters,
        verification_status: 'matched',
        confidence: round2Local(Math.max(gem.confidence, groqEntry.confidence)),
      };
    }

    mismatches += 1;
    const mismatchMsg = `Double-check quantity (detected ${gem.liters ?? '?'} or ${groqEntry.liters ?? '?'})`;
    return {
      ...gem,
      ...(vehicle_type ? { vehicle_type } : {}),
      groq_liters: groqEntry.liters,
      verification_status: 'mismatch',
      needs_review: true,
      note: gem.note ? `${gem.note} · ${mismatchMsg}` : mismatchMsg,
    };
  });

  // Include rows found only by Groq Vision so nothing from the notebook page is missed.
  if (secondaryEntries) {
    secondaryEntries.forEach((g, idx) => {
      if (usedGroqIndices.has(idx)) return;
      mismatches += 1;
      const fleetType = fleetMap.get(vehicleMatchKey(g.vehicle_number));
      merged.push({
        ...g,
        ...(g.vehicle_type || fleetType ? { vehicle_type: g.vehicle_type || fleetType } : {}),
        groq_liters: g.liters,
        verification_status: 'groq_only',
        needs_review: true,
        note: g.note
          ? `${g.note} · Please verify this row`
          : 'Additional row detected — please verify',
      });
    });
  }

  const total_liters = computeScanTotal(merged);
  const uncertain_count = merged.filter((e) => e.needs_review).length;

  const date =
    normalizeScanDate(params.gemini.date) ??
    (params.groq ? normalizeScanDate(params.groq.date) : null);

  const prev_meter = parseNullableNumber(params.gemini.prev_meter);
  const today_meter = parseNullableNumber(params.gemini.today_meter);

  const groq_verification = secondaryEntries
    ? {
        used: true,
        status: 'verified' as const,
        model: params.groqModel,
        mismatches,
      }
    : params.groqError
    ? {
        used: false,
        status: 'error' as const,
        model: params.groqModel,
        reason: params.groqError,
      }
    : {
        used: false,
        status: 'unavailable' as const,
        model: null,
        reason: 'Secondary visual check not active.',
      };

  return {
    is_fuel_log: true,
    date,
    entries: merged,
    total_liters,
    uncertain_count,
    prev_meter,
    today_meter,
    gemini_model: params.geminiModel,
    groq_verification,
  };
}

/** Extract clean JSON object text from raw model output (handles ```json fences). */
export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const candidates: string[] = [trimmed];

  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenceMatch && fenceMatch[1]) {
    candidates.unshift(fenceMatch[1].trim());
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

/** Convert reviewed notebook scan entries into Excel Calculator FuelRow drafts. */
export function scanEntriesToFuelRows(
  entries: readonly NotebookScanEntry[],
  fleet: readonly FleetVehicle[]
): FuelRow[] {
  const fleetMap = new Map<string, string>();
  for (const f of fleet) {
    fleetMap.set(vehicleMatchKey(f.no), f.type);
  }
  const stamp = Date.now();
  return entries.map((entry, idx) => {
    const vehicle = normalizeVehicleCode(entry.vehicle_number);
    const type = entry.vehicle_type?.trim() || fleetMap.get(vehicleMatchKey(vehicle)) || 'Machine';
    const liters = typeof entry.liters === 'number' && Number.isFinite(entry.liters) ? round2Local(entry.liters) : 0;
    const baseNote = entry.note?.trim() ?? '';
    return {
      id: `scan-${stamp}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      serial: idx + 1,
      vehicle,
      type,
      liters,
      time: '08:00',
      note: baseNote,
      needsReview: Boolean(entry.needs_review),
    };
  });
}

/** Rank Groq vision-capable model IDs from live /openai/v1/models listing. */
export function selectGroqVisionModel(rawIds: readonly string[]): string | null {
  const usable = rawIds.filter((id) => {
    if (!id || typeof id !== 'string') return false;
    if (/(whisper|tts|playai|orpheus|guard|safeguard|embed|rerank)/i.test(id)) return false;
    return /(llama-4-scout|llama-4-maverick|llama-3\.2.*vision|-vision\b|llava|pixtral|qwen.*vl)/i.test(
      id
    );
  });
  if (usable.length === 0) return null;
  const preferredOrder = [
    'meta-llama/llama-4-scout-17b-16e-instruct',
    'meta-llama/llama-4-maverick-17b-128e-instruct',
    'llama-3.2-90b-vision-preview',
    'llama-3.2-11b-vision-preview',
  ];
  const score = (id: string) => {
    const idx = preferredOrder.indexOf(id);
    if (idx !== -1) return idx;
    if (/llama-4-scout/i.test(id)) return 10;
    if (/llama-4-maverick/i.test(id)) return 11;
    if (/90b.*vision/i.test(id)) return 12;
    if (/vision/i.test(id)) return 20;
    return 50;
  };
  return [...new Set(usable)].sort((a, b) => score(a) - score(b))[0] ?? null;
}
