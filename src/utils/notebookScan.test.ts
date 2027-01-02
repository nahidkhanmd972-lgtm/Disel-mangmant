import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeScanTotal,
  extractJsonObject,
  normalizeScanDate,
  reconcileScanResults,
  scanEntriesToFuelRows,
  selectGroqVisionModel,
} from './notebookScan';

const FLEET = [
  { no: 'EX 301', type: 'Excavator' },
  { no: 'WL 208', type: 'Wheel Loader' },
];

test('reconcileScanResults computes exact JS total and preserves matched Gemini/Groq rows', () => {
  const result = reconcileScanResults({
    gemini: {
      date: '2026-12-31',
      entries: [
        { vehicle_number: 'ex  301', liters: 280, confidence: 0.98, needs_review: false },
        { vehicle_number: 'WL-208', liters: 40.5, confidence: 0.91, needs_review: false },
      ],
    },
    groq: {
      date: '2026-12-31',
      entries: [
        { vehicle_number: 'EX 301', liters: 280, confidence: 0.95 },
        { vehicle_number: 'WL 208', liters: 40.5, confidence: 0.9 },
      ],
    },
    fleet: FLEET,
    geminiModel: 'gemini-helium',
    groqModel: 'meta-llama/llama-4-scout-17b-16e-instruct',
  });

  assert.equal(result.date, '2026-12-31');
  assert.equal(result.total_liters, 320.5);
  assert.equal(result.uncertain_count, 0);
  assert.equal(result.entries[0].vehicle_type, 'Excavator');
  assert.equal(result.entries[0].verification_status, 'matched');
  assert.equal(result.groq_verification.used, true);
  assert.equal(result.groq_verification.mismatches, 0);
});

test('reconcileScanResults flags Gemini vs Groq disagreements and unclear null liters for review', () => {
  const result = reconcileScanResults({
    gemini: {
      date: 'bad-date',
      entries: [
        { vehicle_number: 'EX 301', liters: 80, confidence: 0.85 },
        { vehicle_number: 'DM 105', liters: null, confidence: 0.3, note: 'Smudged ink' },
      ],
    },
    groq: {
      date: '2026-12-30',
      entries: [
        { vehicle_number: 'EX 301', liters: 60, confidence: 0.82 },
        { vehicle_number: 'GR 112', liters: 70, confidence: 0.88 },
      ],
    },
    fleet: FLEET,
    geminiModel: 'gemini-helium',
    groqModel: 'meta-llama/llama-4-scout-17b-16e-instruct',
  });

  assert.equal(result.date, '2026-12-30');
  assert.equal(result.entries.length, 3);
  assert.equal(result.entries[0].verification_status, 'mismatch');
  assert.equal(result.entries[0].needs_review, true);
  assert.equal(result.entries[0].groq_liters, 60);
  assert.equal(result.entries[1].liters, null);
  assert.equal(result.entries[1].needs_review, true);
  assert.equal(result.entries[2].vehicle_number, 'GR 112');
  assert.equal(result.entries[2].verification_status, 'groq_only');
  assert.equal(result.entries[2].needs_review, true);
  assert.equal(result.total_liters, 150);
  assert.equal(result.uncertain_count, 3);
  assert.equal(result.groq_verification.mismatches, 3);
});

test('extractJsonObject handles fenced markdown JSON cleanly', () => {
  const parsed = extractJsonObject('```json\n{"date":"2026-12-31","entries":[]}\n```');
  assert.deepEqual(parsed, { date: '2026-12-31', entries: [] });
});

test('normalizeScanDate rejects invalid calendar dates and parses handwritten DD.MM.YY', () => {
  assert.equal(normalizeScanDate('2026-02-30'), null);
  assert.equal(normalizeScanDate('2026-12-31'), '2026-12-31');
  assert.equal(normalizeScanDate('22.12.26'), '2026-12-22');
  assert.equal(normalizeScanDate('05/01/2027'), '2027-01-05');
});

test('selectGroqVisionModel skips text-only models and picks Llama 4 Scout when available', () => {
  assert.equal(
    selectGroqVisionModel(['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'whisper-large-v3']),
    null
  );
  assert.equal(
    selectGroqVisionModel([
      'openai/gpt-oss-120b',
      'meta-llama/llama-4-maverick-17b-128e-instruct',
      'meta-llama/llama-4-scout-17b-16e-instruct',
    ]),
    'meta-llama/llama-4-scout-17b-16e-instruct'
  );
});

test('computeScanTotal and scanEntriesToFuelRows preserve exact JS sums and review flags', () => {
  const rows = scanEntriesToFuelRows(
    [
      { vehicle_number: 'EX 301', liters: 100.25, confidence: 0.99, needs_review: false },
      { vehicle_number: 'EX 236', liters: null, confidence: 0.4, needs_review: true, note: 'Unclear' },
    ],
    FLEET
  );
  assert.equal(rows[0].type, 'Excavator');
  assert.equal(rows[0].needsReview, false);
  assert.equal(rows[1].liters, 0);
  assert.equal(rows[1].needsReview, true);
  assert.equal(
    computeScanTotal([
      { vehicle_number: 'EX 301', liters: 100.25, confidence: 0.99, needs_review: false },
      { vehicle_number: 'EX 236', liters: 49.75, confidence: 0.9, needs_review: false },
    ]),
    150
  );
});

test('reconcileScanResults rejects non-fuel photos and ignores secondary guesses', () => {
  const rejected = reconcileScanResults({
    gemini: {
      is_fuel_log: false,
      rejection_reason: 'This is a selfie photo, not a fuel log notebook.',
      entries: [{ vehicle_number: 'FAKE 1', liters: 50, confidence: 0.2 }],
    },
    groq: {
      entries: [{ vehicle_number: 'EX 301', liters: 90, confidence: 0.4 }],
    },
    fleet: FLEET,
    geminiModel: 'nahid-ai',
    groqModel: 'nahid-ai',
  });
  assert.equal(rejected.is_fuel_log, false);
  assert.equal(rejected.entries.length, 0);
  assert.equal(rejected.total_liters, 0);
  assert.equal(rejected.groq_verification.status, 'skipped');
  assert.match(rejected.rejection_reason ?? '', /selfie/i);

  const empty = reconcileScanResults({
    gemini: { entries: [] },
    groq: null,
    fleet: FLEET,
    geminiModel: 'nahid-ai',
    groqModel: null,
  });
  assert.equal(empty.is_fuel_log, false);
  assert.equal(empty.entries.length, 0);
});
