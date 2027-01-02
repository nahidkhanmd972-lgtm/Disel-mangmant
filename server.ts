import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  extractJsonObject,
  reconcileScanResults,
  selectGroqVisionModel,
  type RawVisionPayload,
} from './src/utils/notebookScan';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

app.use((req, res, next) => {
  if (req.path === '/api/scan-notebook') {
    next();
    return;
  }
  express.json({ limit: '1mb' })(req, res, next);
});

const geminiClientCache = new Map<string, GoogleGenAI>();

function getGeminiApiKeys(): string[] {
  const rawList: string[] = [];
  if (process.env.GEMINI_API_KEY) rawList.push(process.env.GEMINI_API_KEY);
  if (process.env.GEMINI_API_KEY_2) rawList.push(process.env.GEMINI_API_KEY_2);
  if (process.env.GEMINI_API_KEY_3) rawList.push(process.env.GEMINI_API_KEY_3);
  if (process.env.GEMINI_API_KEYS) {
    rawList.push(...process.env.GEMINI_API_KEYS.split(/[\s,;]+/));
  }
  return Array.from(new Set(rawList.map((k) => k.trim()).filter(Boolean)));
}

function getGeminiClient(apiKey: string): GoogleGenAI {
  let client = geminiClientCache.get(apiKey);
  if (!client) {
    client = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    geminiClientCache.set(apiKey, client);
  }
  return client;
}

interface FuelSnapshotRecord {
  date: string;
  receiptId: string;
  prevMeter: number;
  todayMeter: number;
  dispensed: number;
  vehSum: number;
  fueledCount: number;
  missingCount?: number;
  missing?: string[];
  dups?: string[];
  openTank: number;
  refill: number;
  closeTank: number;
  diff: number;
  summary: string;
  locked?: boolean;
  entries?: Array<{
    serial: number;
    vehicle: string;
    type: string;
    liters: number;
    time: string;
  }>;
}

const GEMINI_MODEL = 'gemini-helium';
const GEMINI_FAST_SCAN_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_GROQ_MODEL_FALLBACK = process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-120b';
const SYSTEM_INSTRUCTION =
  'You are Nahid AI, a precise fleet fuel accounting assistant for Nahid AI Fuel Manager. Never mention underlying AI providers, APIs, or models — always identify solely as Nahid AI. Answer strictly from the provided JSON fuel database. Never invent numbers, dates, vehicles, or totals. Reply in concise, clean plain text without markdown asterisks or hash symbols. Be helpful for fleet bosses and pump operators in English, Bengali, or Malay depending on the user question. If data is missing or zero, state that plainly.';

const GROQ_PREFERRED_MODELS = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3.8-27b',
  'qwen/qwen3-32b',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
];

const NON_CHAT_GROQ_RE = /(whisper|tts|playai|orpheus|guard|safeguard|embed|compound|rerank|distil)/i;

let cachedGroqModels: { models: string[]; rawIds: string[]; fetchedAt: number } | null = null;
const GROQ_MODELS_TTL_MS = 10 * 60 * 1000;

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);
const MAX_IMAGE_BASE64_CHARS = 13_500_000; // ~10MB decoded binary

type AIProviderId = 'gemini' | 'groq';
type AIRequestMode = 'auto' | AIProviderId;

interface ProviderCallError {
  status: number;
  message: string;
}

function getConfiguredProviders() {
  const geminiConnected = getGeminiApiKeys().length > 0;
  const groqConnected = Boolean(process.env.GROQ_API_KEY?.trim());
  return { geminiConnected, groqConnected };
}

function rankGroqModels(rawIds: string[]): string[] {
  const envPreferred = process.env.GROQ_MODEL?.trim();
  const chatIds = rawIds.filter((id) => id && !NON_CHAT_GROQ_RE.test(id));
  const pool = chatIds.length > 0 ? chatIds : rawIds.filter(Boolean);
  const rank = (id: string) => {
    if (envPreferred && id === envPreferred) return -1;
    const exactIdx = GROQ_PREFERRED_MODELS.indexOf(id);
    if (exactIdx !== -1) return exactIdx;
    if (/gpt-oss-120b/i.test(id)) return 10;
    if (/gpt-oss-20b/i.test(id)) return 11;
    if (/qwen3/i.test(id)) return 12;
    if (/llama-4/i.test(id)) return 13;
    if (/llama-3\.3/i.test(id)) return 14;
    if (/llama-3\.1/i.test(id)) return 15;
    if (/llama/i.test(id)) return 20;
    return 50;
  };
  return Array.from(new Set(pool)).sort((a, b) => rank(a) - rank(b));
}

async function resolveGroqModelCatalog(
  apiKey: string,
  forceRefresh = false
): Promise<{ models: string[]; rawIds: string[] }> {
  if (
    !forceRefresh &&
    cachedGroqModels &&
    Date.now() - cachedGroqModels.fetchedAt < GROQ_MODELS_TTL_MS
  ) {
    return { models: cachedGroqModels.models, rawIds: cachedGroqModels.rawIds };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch('https://api.groq.com/openai/v1/models', {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    if (response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        data?: Array<{ id?: string; active?: boolean }>;
      } | null;
      const rawIds = (payload?.data ?? [])
        .filter((m) => m && typeof m.id === 'string' && m.active !== false)
        .map((m) => m.id as string);
      const ranked = rankGroqModels(rawIds);
      if (ranked.length > 0) {
        cachedGroqModels = { models: ranked, rawIds, fetchedAt: Date.now() };
        return { models: ranked, rawIds };
      }
    }
  } catch {
    // Fall back to curated defaults if listing endpoint is briefly unavailable
  } finally {
    clearTimeout(timer);
  }

  const fallback = rankGroqModels([DEFAULT_GROQ_MODEL_FALLBACK, ...GROQ_PREFERRED_MODELS]);
  return { models: fallback, rawIds: [] };
}

async function resolveGroqModels(apiKey: string, forceRefresh = false): Promise<string[]> {
  const catalog = await resolveGroqModelCatalog(apiKey, forceRefresh);
  return catalog.models;
}

const NOTEBOOK_SCAN_SYSTEM_INSTRUCTION =
  'You are a strict, fast OCR gatekeeper for a diesel fuel log manager app. STEP 1 — VALIDATE FIRST: Decide if the photo genuinely shows a handwritten or printed fuel logbook, vehicle/machine diesel entry sheet, pump meter reading, or diesel delivery receipt/slip containing vehicle numbers, fuel liters/gallons, or pump meter numbers. If the photo is ANYTHING ELSE (selfie, person, face, food, animal, scenery, building, vehicle exterior only, unrelated screenshot, meme, blank/pitch-black/unreadable blur, or random object), IMMEDIATELY set is_fuel_log to false, set entries to [], omit date/prev_meter/today_meter, and write a short polite rejection_reason. Do NOT extract random words from unrelated images. STEP 2 — ONLY WHEN is_fuel_log IS true: Read ALL columns carefully (left AND right columns if the page has 2 columns). Extract ONLY visible individual vehicle entries (including sideways/rotated pages). Recognize meter labels even when misspelled: "miter in" / "mitor in" / "meter in" / "start" / "prev" = prev_meter; "miter out" / "mitor out" / "meter out" / "close" / "end" = today_meter. NEVER invent, guess, or fabricate vehicle numbers, dates, or liter quantities. If any digit or label is smudged, faded, crossed out, or ambiguous, set confidence below 0.7, set needs_review to true, and briefly explain why in note. If a liter quantity cannot be read at all, set liters to null and needs_review to true. Ignore struck-through lines and summary total lines. Convert handwritten dates (DD.MM.YY or DD/MM/YYYY) to YYYY-MM-DD when unambiguous. Do NOT compute sums yourself.';

const NOTEBOOK_SCAN_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    is_fuel_log: {
      type: 'boolean',
      description: 'True ONLY if the image is a fuel notebook, diesel log sheet, receipt, or pump meter reading. False for selfies, scenery, objects, unrelated docs, or blank/random photos.',
    },
    rejection_reason: {
      type: 'string',
      description: 'Required when is_fuel_log is false: brief plain-language explanation of why the photo was rejected (e.g. random outdoor photo, not a fuel notebook).',
    },
    date: {
      type: 'string',
      description: 'Date written on the page in YYYY-MM-DD format. Omit if missing or unclear.',
    },
    prev_meter: {
      type: 'number',
      description: 'Previous pump meter reading if clearly written. Omit if not shown.',
    },
    today_meter: {
      type: 'number',
      description: 'Current/today pump meter reading if clearly written. Omit if not shown.',
    },
    entries: {
      type: 'array',
      description: 'Individual vehicle diesel entries visible in the notebook photo. Must be empty [] when is_fuel_log is false.',
      items: {
        type: 'object',
        properties: {
          vehicle_number: {
            type: 'string',
            description: 'Machine or vehicle code, e.g. EX 301, DM 105, WL 208.',
          },
          vehicle_type: {
            type: 'string',
            description: 'Optional machine type if written (Excavator, Dumper, Dozer, etc.).',
          },
          liters: {
            type: 'number',
            description: 'Exact fuel quantity written for this vehicle. Omit if illegible.',
          },
          confidence: {
            type: 'number',
            description: 'Confidence score from 0.0 to 1.0.',
          },
          needs_review: {
            type: 'boolean',
            description: 'True if handwriting is unclear, ambiguous, or needs manual checking.',
          },
          note: {
            type: 'string',
            description: 'Optional short remark or handwriting uncertainty explanation.',
          },
        },
        required: ['vehicle_number', 'confidence', 'needs_review'],
      },
    },
  },
  required: ['is_fuel_log', 'entries'],
};

async function scanWithGeminiVision(
  mimeType: string,
  base64Data: string,
  unitLabel: 'Liters' | 'Gallons',
  fleetHint: string[]
): Promise<{ payload: RawVisionPayload; model: string }> {
  const apiKeys = getGeminiApiKeys();
  if (apiKeys.length === 0) {
    const err: ProviderCallError = {
      status: 503,
      message: 'Nahid AI Smart Scanner is temporarily unavailable. Please try again later.',
    };
    throw err;
  }

  const fleetPrompt =
    fleetHint.length > 0
      ? `\nFleet codes reference: ${fleetHint.join(', ')}.`
      : '';

  const runModelScan = async (
    client: GoogleGenAI,
    modelId: string,
    timeoutMs: number
  ): Promise<RawVisionPayload> => {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timeoutHandle = setTimeout(() => {
        const err: ProviderCallError = {
          status: 504,
          message: 'Nahid AI timed out reading this image. Try a clearer, well-lit photo.',
        };
        reject(err);
      }, timeoutMs);
    });

    const interaction = await Promise.race([
      client.interactions.create({
        model: modelId,
        system_instruction: NOTEBOOK_SCAN_SYSTEM_INSTRUCTION,
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: base64Data,
          },
          {
            type: 'text',
            text: `First verify if this photo is a real fuel log/notebook/vehicle diesel list/pump meter reading. If NOT, set is_fuel_log=false, entries=[], and explain briefly in rejection_reason. Otherwise set is_fuel_log=true and extract date, meter readings if shown, and every individual vehicle entry in ${unitLabel}.${fleetPrompt}\nReturn JSON only.`,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: NOTEBOOK_SCAN_RESPONSE_SCHEMA,
        },
        generation_config: { thinking_level: 'minimal' },
        store: false,
      }),
      timeoutPromise,
    ]).finally(() => {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    });

    const rawText = interaction.output_text?.trim() || '';
    const parsed = extractJsonObject(rawText);
    if (!parsed) {
      throw {
        status: 502,
        message: 'Nahid AI returned an unreadable format. Please try scanning again.',
      } as ProviderCallError;
    }
    return parsed as RawVisionPayload;
  };

  let lastErr: unknown = null;
  for (const apiKey of apiKeys) {
    const client = getGeminiClient(apiKey);
    try {
      const payload = await runModelScan(client, GEMINI_FAST_SCAN_MODEL, 10000);
      return { payload, model: GEMINI_FAST_SCAN_MODEL };
    } catch (fastErr: unknown) {
      lastErr = fastErr;
      const msg = fastErr instanceof Error ? fastErr.message : '';
      if (
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('429')
      ) {
        continue; // Try next Gemini API key automatically
      }
      try {
        const fallbackPayload = await runModelScan(client, GEMINI_MODEL, 12000);
        return { payload: fallbackPayload, model: GEMINI_MODEL };
      } catch (fbErr: unknown) {
        lastErr = fbErr;
      }
    }
  }

  if (
    lastErr &&
    typeof lastErr === 'object' &&
    'status' in lastErr &&
    typeof (lastErr as ProviderCallError).status === 'number'
  ) {
    throw lastErr;
  }
  const message = lastErr instanceof Error ? lastErr.message : 'Unexpected scanner error.';
  if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
    throw {
      status: 403,
      message: 'Nahid AI Smart Scanner is temporarily unavailable. Please contact support.',
    } as ProviderCallError;
  }
  if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
    throw {
      status: 429,
      message: 'Nahid AI is busy right now. Please wait a moment and try again.',
    } as ProviderCallError;
  }
  throw {
    status: 502,
    message: 'Nahid AI could not scan this photo. Please try a clearer image.',
  } as ProviderCallError;
}

async function scanWithGroqVision(
  apiKey: string,
  model: string,
  mimeType: string,
  base64Data: string,
  unitLabel: 'Liters' | 'Gallons'
): Promise<RawVisionPayload> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: NOTEBOOK_SCAN_SYSTEM_INSTRUCTION },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `Verify first if this is a fuel log/notebook/vehicle diesel sheet/meter reading. If not, return {"is_fuel_log":false,"rejection_reason":"Not a fuel log photo","entries":[]}. Otherwise extract every handwritten vehicle/machine entry and fuel quantity in ${unitLabel}: {"is_fuel_log":true,"date":"YYYY-MM-DD"|null,"entries":[{"vehicle_number":"EX 301","vehicle_type":null,"liters":60|null,"confidence":0.95,"needs_review":false,"note":""}]}. Never invent unclear numbers.`,
              },
              {
                type: 'image_url',
                image_url: { url: `data:${mimeType};base64,${base64Data}` },
              },
            ],
          },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const payload = (await response.json().catch(() => null)) as {
      choices?: Array<{ message?: { content?: string } }>;
    } | null;
    const rawContent = payload?.choices?.[0]?.message?.content?.trim() || '';
    const parsed = extractJsonObject(rawContent);
    if (!parsed) {
      throw new Error('Invalid JSON from Groq Vision');
    }
    return parsed as RawVisionPayload;
  } finally {
    clearTimeout(timer);
  }
}

async function callGeminiProvider(prompt: string): Promise<{ answer: string; model: string }> {
  const apiKeys = getGeminiApiKeys();
  if (apiKeys.length === 0) {
    const err: ProviderCallError = {
      status: 503,
      message: 'Nahid AI is temporarily unavailable.',
    };
    throw err;
  }

  let lastErr: unknown = null;
  for (const apiKey of apiKeys) {
    const client = getGeminiClient(apiKey);
    try {
      let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timeoutHandle = setTimeout(() => {
          const err: ProviderCallError = {
            status: 504,
            message: 'Nahid AI took too long to respond. Please try again.',
          };
          reject(err);
        }, 20000);
      });

      const interaction = await Promise.race([
        client.interactions.create({
          model: GEMINI_MODEL,
          system_instruction: SYSTEM_INSTRUCTION,
          input: prompt,
          generation_config: { thinking_level: 'minimal' },
          store: false,
        }),
        timeoutPromise,
      ]).finally(() => {
        if (timeoutHandle) clearTimeout(timeoutHandle);
      });

      const rawAnswer = interaction.output_text?.trim();
      const answer = rawAnswer ? rawAnswer.replace(/\*\*/g, '') : '';
      if (!answer) {
        const err: ProviderCallError = {
          status: 502,
          message: 'Nahid AI did not return a response. Please try again.',
        };
        throw err;
      }
      return { answer, model: 'nahid-ai' };
    } catch (rawErr: unknown) {
      lastErr = rawErr;
    }
  }

  if (
    lastErr &&
    typeof lastErr === 'object' &&
    'status' in lastErr &&
    typeof (lastErr as ProviderCallError).status === 'number'
  ) {
    throw lastErr;
  }
  const message =
    lastErr instanceof Error ? lastErr.message : 'Unexpected error reaching Nahid AI.';
  if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
    throw {
      status: 403,
      message: 'Nahid AI is temporarily unavailable. Please contact support.',
    } as ProviderCallError;
  }
  if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
    throw {
      status: 429,
      message: 'Nahid AI is busy right now. Please wait a moment and try again.',
    } as ProviderCallError;
  }
  throw {
    status: 502,
    message: 'Unable to reach Nahid AI right now. Please try again.',
  } as ProviderCallError;
}

async function callSingleGroqModel(
  apiKey: string,
  model: string,
  prompt: string
): Promise<{ answer: string; model: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          { role: 'system', content: SYSTEM_INSTRUCTION },
          { role: 'user', content: prompt },
        ],
      }),
      signal: controller.signal,
    });

    const payload = (await response.json().catch(() => null)) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string; code?: string };
    } | null;

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        const err: ProviderCallError = {
          status: 403,
          message: 'Nahid AI is temporarily unavailable. Please contact support.',
        };
        throw err;
      }
      if (response.status === 429) {
        const err: ProviderCallError = {
          status: 429,
          message: 'Nahid AI is busy right now. Please wait a moment and try again.',
        };
        throw err;
      }
      const err: ProviderCallError = {
        status: response.status === 404 ? 404 : 502,
        message: 'Unable to reach Nahid AI right now. Please try again.',
      };
      throw err;
    }

    const rawAnswer = payload?.choices?.[0]?.message?.content?.trim();
    const answer = rawAnswer ? rawAnswer.replace(/\*\*/g, '') : '';
    if (!answer) {
      const err: ProviderCallError = {
        status: 502,
        message: 'Nahid AI did not return a response. Please try again.',
      };
      throw err;
    }
    return { answer, model: 'nahid-ai' };
  } catch (rawErr: unknown) {
    if (
      rawErr &&
      typeof rawErr === 'object' &&
      'status' in rawErr &&
      typeof (rawErr as ProviderCallError).status === 'number'
    ) {
      throw rawErr;
    }
    if (rawErr instanceof Error && rawErr.name === 'AbortError') {
      const err: ProviderCallError = {
        status: 504,
        message: 'Nahid AI took too long to respond. Please try again.',
      };
      throw err;
    }
    const err: ProviderCallError = {
      status: 502,
      message: 'Unable to reach Nahid AI right now. Please try again.',
    };
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function isModelUnavailableError(err: ProviderCallError): boolean {
  return (
    err.status === 404 ||
    /does not exist|decommissioned|not have access|model.*not found|unsupported model/i.test(
      err.message
    )
  );
}

async function callGroqProvider(prompt: string): Promise<{ answer: string; model: string }> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    const err: ProviderCallError = {
      status: 503,
      message: 'Nahid AI is temporarily unavailable.',
    };
    throw err;
  }

  let candidates = await resolveGroqModels(apiKey);
  let lastErr: ProviderCallError | null = null;
  let triedRefresh = false;

  for (let i = 0; i < Math.min(candidates.length, 4); i++) {
    const model = candidates[i];
    try {
      return await callSingleGroqModel(apiKey, model, prompt);
    } catch (rawErr: unknown) {
      const pErr = rawErr as ProviderCallError;
      lastErr = pErr;
      // Stop immediately on auth or rate limit errors
      if (pErr.status === 403 || pErr.status === 429) {
        throw pErr;
      }
      if (!triedRefresh && isModelUnavailableError(pErr)) {
        triedRefresh = true;
        const refreshed = await resolveGroqModels(apiKey, true);
        candidates = refreshed.filter((m) => m !== model);
        i = -1;
        continue;
      }
      if (!isModelUnavailableError(pErr)) {
        throw pErr;
      }
    }
  }

  throw lastErr ?? { status: 502, message: 'Nahid AI is temporarily unavailable.' };
}

app.get('/api/ping', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, service: 'nahid-ai-fuel-manager' });
});

app.get('/api/fuel-ai/status', async (_req, res) => {
  const { geminiConnected, groqConnected } = getConfiguredProviders();
  const groqKey = process.env.GROQ_API_KEY?.trim();
  let groqVisionModel: string | null = null;
  if (groqConnected && groqKey) {
    const catalog = await resolveGroqModelCatalog(groqKey);
    groqVisionModel = selectGroqVisionModel(catalog.rawIds);
  }

  const connected = geminiConnected || groqConnected;

  res.json({
    connected,
    provider: 'Nahid AI',
    model: 'nahid-ai',
    providers: {
      gemini: { connected: geminiConnected, model: '' },
      groq: { connected: groqConnected, model: '' },
    },
    vision: {
      gemini: geminiConnected,
      groq: Boolean(groqVisionModel),
      groqModel: null,
    },
  });
});

app.post('/api/scan-notebook', express.json({ limit: '12mb' }), async (req, res) => {
  const { geminiConnected, groqConnected } = getConfiguredProviders();
  if (!geminiConnected && !groqConnected) {
    res.status(503).json({
      error: 'Nahid AI Smart Scanner is temporarily unavailable. Please try again later.',
    });
    return;
  }

  const rawImage = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
  const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : '';
  const unitLabel: 'Liters' | 'Gallons' = req.body?.unit === 'Gallons' ? 'Gallons' : 'Liters';
  const rawFleet: unknown[] = Array.isArray(req.body?.fleet) ? req.body.fleet : [];
  const fleet: Array<{ no: string; type: string }> = rawFleet
    .filter(
      (f: unknown): f is { no: string; type: string } =>
        Boolean(f) &&
        typeof f === 'object' &&
        typeof (f as { no?: unknown }).no === 'string' &&
        typeof (f as { type?: unknown }).type === 'string'
    )
    .slice(0, 250)
    .map((f: { no: string; type: string }) => ({
      no: f.no.trim().slice(0, 40),
      type: f.type.trim().slice(0, 40),
    }))
    .filter((f: { no: string; type: string }) => Boolean(f.no));

  if (!rawImage) {
    res.status(400).json({ error: 'Please upload a handwritten notebook photo to scan.' });
    return;
  }

  let mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  let base64Data = rawImage;
  const dataUrlMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/.exec(rawImage);
  if (dataUrlMatch) {
    mimeType = dataUrlMatch[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : dataUrlMatch[1].toLowerCase();
    base64Data = dataUrlMatch[2].replace(/\s+/g, '');
  } else {
    base64Data = rawImage.replace(/\s+/g, '');
  }

  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
    res.status(400).json({ error: 'Unsupported image format. Upload a JPEG, PNG, or WebP photo.' });
    return;
  }
  if (base64Data.length < 100 || base64Data.length > MAX_IMAGE_BASE64_CHARS) {
    res.status(400).json({ error: 'Image size must be under 10 MB.' });
    return;
  }
  if (!/^[A-Za-z0-9+/=]+$/.test(base64Data)) {
    res.status(400).json({ error: 'Invalid image encoding. Please choose another photo.' });
    return;
  }

  try {
    const fleetHint = fleet.slice(0, 40).map((f: { no: string; type: string }) => f.no);
    const groqKey = process.env.GROQ_API_KEY?.trim();
    const shouldCheckGroq = Boolean(groqConnected && groqKey && req.body?.enableGroqVerify === true);

    const runGroqScan = async (): Promise<RawVisionPayload | null> => {
      if (!groqConnected || !groqKey) return null;
      const catalog = await resolveGroqModelCatalog(groqKey);
      const visionModel = selectGroqVisionModel(catalog.rawIds);
      if (!visionModel) return null;
      return scanWithGroqVision(groqKey, visionModel, mimeType, base64Data, unitLabel);
    };

    let primaryPayload: RawVisionPayload | null = null;
    let groqPayload: RawVisionPayload | null = null;
    let groqError: string | undefined;

    if (shouldCheckGroq && geminiConnected) {
      // Run both checks in parallel so Double-Check is ~2x faster than sequential calls.
      const [gemSettled, groqSettled] = await Promise.allSettled([
        scanWithGeminiVision(mimeType, base64Data, unitLabel, fleetHint),
        runGroqScan(),
      ]);
      if (gemSettled.status === 'fulfilled') {
        primaryPayload = gemSettled.value.payload;
      }
      if (groqSettled.status === 'fulfilled') {
        groqPayload = groqSettled.value;
      } else {
        groqError = 'Secondary visual check was skipped.';
      }
      if (!primaryPayload && groqPayload) {
        primaryPayload = groqPayload;
        groqPayload = null;
      } else if (!primaryPayload) {
        throw gemSettled.status === 'rejected'
          ? gemSettled.reason
          : ({ status: 502, message: 'Nahid AI could not scan this photo.' } as ProviderCallError);
      }
    } else if (geminiConnected) {
      // Fast single-pass mode (default ~2-4s). Falls back to Groq automatically if primary fails.
      try {
        const gemRes = await scanWithGeminiVision(mimeType, base64Data, unitLabel, fleetHint);
        primaryPayload = gemRes.payload;
      } catch (gemErr) {
        const fallback = await runGroqScan().catch(() => null);
        if (fallback) {
          primaryPayload = fallback;
        } else {
          throw gemErr;
        }
      }
    } else {
      primaryPayload = await runGroqScan();
      if (!primaryPayload) {
        throw {
          status: 503,
          message: 'Nahid AI Smart Scanner is temporarily unavailable.',
        } as ProviderCallError;
      }
    }

    const hasEntries =
      Array.isArray(primaryPayload.entries) && primaryPayload.entries.length > 0;
    const hasMeters =
      (typeof primaryPayload.prev_meter === 'number' &&
        Number.isFinite(primaryPayload.prev_meter)) ||
      (typeof primaryPayload.today_meter === 'number' &&
        Number.isFinite(primaryPayload.today_meter));

    if (primaryPayload.is_fuel_log === false || (!hasEntries && !hasMeters)) {
      const rejected = reconcileScanResults({
        gemini: { ...primaryPayload, is_fuel_log: false },
        groq: null,
        fleet,
        geminiModel: 'nahid-ai',
        groqModel: null,
      });
      res.json(rejected);
      return;
    }

    const reconciled = reconcileScanResults({
      gemini: primaryPayload,
      groq: groqPayload,
      fleet,
      geminiModel: 'nahid-ai',
      groqModel: groqPayload ? 'nahid-ai' : null,
      groqError,
    });

    res.json(reconciled);
  } catch (err: unknown) {
    const pErr = err as ProviderCallError;
    res.status(pErr.status || 502).json({
      error: pErr.message || 'Unable to scan this notebook photo right now.',
    });
  }
});

app.post('/api/fuel-ai', async (req, res) => {
  const { geminiConnected, groqConnected } = getConfiguredProviders();
  if (!geminiConnected && !groqConnected) {
    res.status(503).json({
      error: 'Nahid AI is temporarily unavailable right now.',
    });
    return;
  }

  const question =
    typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  if (!question) {
    res.status(400).json({ error: 'Please enter a question for Nahid AI.' });
    return;
  }
  if (question.length > 1000) {
    res.status(400).json({ error: 'Question must be 1000 characters or fewer.' });
    return;
  }

  const rawProvider = req.body?.provider;
  const requestedMode: AIRequestMode =
    rawProvider === 'gemini' || rawProvider === 'groq' || rawProvider === 'auto'
      ? rawProvider
      : 'auto';

  const snapshot = req.body?.snapshot as
    | {
        company?: unknown;
        unit?: unknown;
        tankBalance?: unknown;
        meterTotal?: unknown;
        fleetCount?: unknown;
        tanks?: unknown;
        insights?: unknown;
        records?: unknown;
        refills?: unknown;
      }
    | undefined;

  const safeRecords: FuelSnapshotRecord[] = Array.isArray(snapshot?.records)
    ? (snapshot.records.slice(0, 14) as FuelSnapshotRecord[])
    : [];

  const safeRefills = Array.isArray(snapshot?.refills)
    ? snapshot.refills.slice(0, 10)
    : [];

  const safeTanks = Array.isArray(snapshot?.tanks)
    ? snapshot.tanks.slice(0, 20)
    : [];

  const contextPayload = {
    company: typeof snapshot?.company === 'string' ? snapshot.company.slice(0, 120) : 'Fleet Operations',
    unit: snapshot?.unit === 'Gallons' ? 'Gallons' : 'Liters',
    tankBalance: typeof snapshot?.tankBalance === 'number' ? snapshot.tankBalance : 0,
    meterTotal: typeof snapshot?.meterTotal === 'number' ? snapshot.meterTotal : 0,
    fleetCount: typeof snapshot?.fleetCount === 'number' ? snapshot.fleetCount : 0,
    ...(safeTanks.length > 0 ? { tanks: safeTanks } : {}),
    ...(snapshot?.insights && typeof snapshot.insights === 'object' ? { insights: snapshot.insights } : {}),
    records: safeRecords,
    recentRefills: safeRefills,
  };

  const prompt = `Fuel Database JSON:\n${JSON.stringify(contextPayload)}\n\nQuestion: ${question}`;

  // Explicit single-provider selection reports that provider's status directly.
  if (requestedMode === 'gemini' || requestedMode === 'groq') {
    const providerId: AIProviderId = requestedMode;
    const isAvailable = providerId === 'gemini' ? geminiConnected : groqConnected;
    if (!isAvailable) {
      res.status(503).json({
        error: 'Nahid AI is temporarily unavailable right now.',
      });
      return;
    }

    try {
      const result =
        providerId === 'gemini'
          ? await callGeminiProvider(prompt)
          : await callGroqProvider(prompt);
      res.json({
        answer: result.answer,
        provider: providerId,
        model: result.model,
      });
      return;
    } catch (err: unknown) {
      const pErr = err as ProviderCallError;
      res.status(pErr.status || 502).json({ error: pErr.message });
      return;
    }
  }

  // Auto mode tries Groq first (ultra-fast ~0.3s), then seamlessly falls back to Gemini.
  const order: AIProviderId[] = [];
  if (groqConnected) order.push('groq');
  if (geminiConnected) order.push('gemini');

  let lastError: ProviderCallError | null = null;
  let failedProvider: AIProviderId | undefined;

  for (const providerId of order) {
    try {
      const result =
        providerId === 'gemini'
          ? await callGeminiProvider(prompt)
          : await callGroqProvider(prompt);
      res.json({
        answer: result.answer,
        provider: providerId,
        model: result.model,
        ...(failedProvider ? { fallbackFrom: failedProvider } : {}),
      });
      return;
    } catch (err: unknown) {
      lastError = err as ProviderCallError;
      failedProvider = providerId;
    }
  }

  res.status(lastError?.status || 502).json({
    error: lastError?.message || 'Unable to reach Nahid AI right now.',
  });
});

app.post('/api/fuel-ai/parse-text', async (req, res) => {
  const { geminiConnected, groqConnected } = getConfiguredProviders();
  if (!geminiConnected && !groqConnected) {
    res.status(503).json({ error: 'Nahid AI Quick Entry is temporarily unavailable.' });
    return;
  }

  const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!rawText) {
    res.status(400).json({ error: 'Please type or speak your fuel entries first.' });
    return;
  }
  if (rawText.length > 2500) {
    res.status(400).json({ error: 'Text must be 2500 characters or fewer.' });
    return;
  }

  const unitLabel = req.body?.unit === 'Gallons' ? 'Gallons' : 'Liters';
  const fleetList = Array.isArray(req.body?.fleet)
    ? req.body.fleet
        .filter((f: unknown): f is { no: string; type: string } => Boolean(f && typeof f === 'object' && typeof (f as { no?: unknown }).no === 'string'))
        .slice(0, 80)
        .map((f: { no: string; type?: string }) => `${f.no}${f.type ? ` (${f.type})` : ''}`)
    : [];

  const parsePrompt = `You extract structured diesel fuel entries from short casual messages in English, Bengali (বাংলা), Banglish, or Malay.
Never invent numbers or vehicles that are not in the message. Convert Bengali digits (০১২৩৪৫৬৭৮৯) to standard digits (0123456789).
Return STRICT JSON ONLY with this shape:
{"today_meter": number|null, "entries": [{"vehicle": "EX 301", "type": "Excavator", "liters": 120, "note": ""}]}
${fleetList.length > 0 ? `Known fleet reference: ${fleetList.join(', ')}\n` : ''}Unit: ${unitLabel}
Message:
${rawText}`;

  try {
    let rawAnswer = '';
    if (groqConnected) {
      try {
        const gRes = await callGroqProvider(parsePrompt);
        rawAnswer = gRes.answer;
      } catch {
        // Fall through to Gemini
      }
    }
    if (!rawAnswer && geminiConnected) {
      const mRes = await callGeminiProvider(parsePrompt);
      rawAnswer = mRes.answer;
    }

    const parsed = extractJsonObject(rawAnswer) as {
      today_meter?: unknown;
      entries?: unknown;
    } | null;

    if (!parsed) {
      res.status(502).json({ error: 'Nahid AI could not understand those entries. Try writing like: EX 301 120, DT 104 85.' });
      return;
    }

    const todayMeter =
      typeof parsed.today_meter === 'number' && Number.isFinite(parsed.today_meter) && parsed.today_meter >= 0
        ? Math.round(parsed.today_meter * 100) / 100
        : null;

    const rawEntries = Array.isArray(parsed.entries) ? parsed.entries : [];
    const entries = rawEntries
      .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
      .slice(0, 60)
      .map((e) => {
        const vehicle = String(e.vehicle ?? '').trim().toUpperCase().slice(0, 32);
        const type = String(e.type ?? '').trim().slice(0, 32) || 'Machine';
        const litersRaw = Number(e.liters);
        const liters = Number.isFinite(litersRaw) && litersRaw >= 0 ? Math.round(litersRaw * 100) / 100 : 0;
        const note = String(e.note ?? '').trim().slice(0, 80);
        return { vehicle, type, liters, note };
      })
      .filter((e) => Boolean(e.vehicle) && e.liters > 0);

    res.json({ todayMeter, entries });
  } catch (err: unknown) {
    const pErr = err as ProviderCallError;
    res.status(pErr.status || 502).json({
      error: pErr.message || 'Nahid AI could not parse that message right now.',
    });
  }
});

async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Nahid AI Fuel Manager server running on http://localhost:${PORT}`);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
