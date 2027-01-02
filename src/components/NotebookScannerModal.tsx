import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Code2,
  Loader2,
  Plus,
  RotateCcw,
  RotateCw,
  ScanLine,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AiStatus,
  DB,
  NotebookScanEntry,
  NotebookScanResult,
  PendingScanDraft,
} from '../types/fuel';
import { unitAbbr } from '../utils/fuelLogic';
import { computeScanTotal, scanEntriesToFuelRows } from '../utils/notebookScan';

interface NotebookScannerModalProps {
  open: boolean;
  db: DB;
  today: string;
  aiStatus: AiStatus;
  onClose: () => void;
  onLoadIntoCalculator: (draft: PendingScanDraft) => void;
}

const MAX_UPLOAD_EDGE_PX = 1024;
const JPEG_QUALITY = 0.76;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

async function compressNotebookImage(file: File): Promise<{
  dataUrl: string;
  mimeType: string;
  sizeKb: number;
}> {
  const mimeFallback = ALLOWED_TYPES.has(file.type) ? file.type : 'image/jpeg';
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });

  // Resize large phone camera photos cleanly via canvas while preserving legible handwriting.
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unsupported image format.'));
      el.src = rawUrl;
    });

    const maxSide = Math.max(img.naturalWidth, img.naturalHeight);
    if (maxSide <= MAX_UPLOAD_EDGE_PX && file.size <= 350_000) {
      return {
        dataUrl: rawUrl,
        mimeType: mimeFallback,
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
      };
    }

    const scale = maxSide > MAX_UPLOAD_EDGE_PX ? MAX_UPLOAD_EDGE_PX / maxSide : 1;
    const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
    const targetH = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        dataUrl: rawUrl,
        mimeType: mimeFallback,
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
      };
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const compressedUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
    const approxBytes = Math.round((compressedUrl.length * 3) / 4);
    return {
      dataUrl: compressedUrl,
      mimeType: 'image/jpeg',
      sizeKb: Math.max(1, Math.round(approxBytes / 1024)),
    };
  } catch {
    return {
      dataUrl: rawUrl,
      mimeType: mimeFallback,
      sizeKb: Math.max(1, Math.round(file.size / 1024)),
    };
  }
}

async function rotateDataUrl90(dataUrl: string): Promise<{ dataUrl: string; sizeKb: number }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not rotate image.'));
    el.src = dataUrl;
  });
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalHeight;
  canvas.height = img.naturalWidth;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  const rotatedUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  const approxBytes = Math.round((rotatedUrl.length * 3) / 4);
  return {
    dataUrl: rotatedUrl,
    sizeKb: Math.max(1, Math.round(approxBytes / 1024)),
  };
}

export function NotebookScannerModal({
  open,
  db,
  today,
  aiStatus,
  onClose,
  onLoadIntoCalculator,
}: NotebookScannerModalProps) {
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [mimeType, setMimeType] = useState<string>('image/jpeg');
  const [imageSizeKb, setImageSizeKb] = useState<number>(0);
  const [fileName, setFileName] = useState<string>('');
  const [scanning, setScanning] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [scanStage, setScanStage] = useState('');
  const [error, setError] = useState('');
  const [scanResult, setScanResult] = useState<NotebookScanResult | null>(null);
  const [editedDate, setEditedDate] = useState<string>(today);
  const [editedEntries, setEditedEntries] = useState<NotebookScanEntry[]>([]);
  const [doubleCheck, setDoubleCheck] = useState(false);
  const [showJson, setShowJson] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const abbr = unitAbbr(db.unit);
  const scannerReady = Boolean(aiStatus.vision?.gemini || aiStatus.vision?.groq || aiStatus.connected);

  useEffect(() => {
    if (!open) return;
    setError('');
  }, [open]);

  const liveTotal = useMemo(() => computeScanTotal(editedEntries), [editedEntries]);
  const liveUncertainCount = useMemo(
    () => editedEntries.filter((e) => e.needs_review || e.liters === null).length,
    [editedEntries]
  );

  const structuredJsonPreview = useMemo(() => {
    return JSON.stringify(
      {
        date: editedDate || null,
        entries: editedEntries.map((e) => ({
          vehicle_number: e.vehicle_number,
          liters: e.liters,
          confidence: e.confidence,
          needs_review: e.needs_review,
        })),
        total_liters: liveTotal,
      },
      null,
      2
    );
  }, [editedDate, editedEntries, liveTotal]);

  if (!open) return null;

  const resetScanner = () => {
    setPreviewUrl('');
    setFileName('');
    setImageSizeKb(0);
    setScanResult(null);
    setEditedEntries([]);
    setEditedDate(today);
    setShowJson(false);
    setError('');
    setScanStage('');
  };

  const handleSelectFile = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setScanResult(null);
    setEditedEntries([]);
    if (!file.type.startsWith('image/')) {
      setError('Please choose an image file (JPEG, PNG, or WebP).');
      return;
    }
    try {
      const processed = await compressNotebookImage(file);
      setPreviewUrl(processed.dataUrl);
      setMimeType(processed.mimeType);
      setImageSizeKb(processed.sizeKb);
      setFileName(file.name || 'notebook-photo.jpg');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load this photo.');
    }
  };

  const handleRotatePreview = async () => {
    if (!previewUrl || scanning || rotating) return;
    setRotating(true);
    setError('');
    try {
      const rotated = await rotateDataUrl90(previewUrl);
      setPreviewUrl(rotated.dataUrl);
      setMimeType('image/jpeg');
      setImageSizeKb(rotated.sizeKb);
    } catch {
      setError('Could not rotate this photo.');
    } finally {
      setRotating(false);
    }
  };

  const handleRunScan = async () => {
    if (!previewUrl) {
      setError('Upload or capture a handwritten notebook photo first.');
      return;
    }
    setError('');
    setScanning(true);
    setElapsedSec(0);
    setScanStage('Nahid AI is reading your notebook…');

    const startedAt = Date.now();
    const tickTimer = window.setInterval(() => {
      setElapsedSec(Math.max(1, Math.floor((Date.now() - startedAt) / 1000)));
    }, 500);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 22000);

    try {
      const response = await fetch('/api/scan-notebook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: previewUrl,
          mimeType,
          unit: db.unit,
          fleet: db.fleet,
          enableGroqVerify: doubleCheck,
        }),
        signal: controller.signal,
      });
      const payload = (await response.json()) as NotebookScanResult & { error?: string };
      if (!response.ok) {
        setError(payload.error || 'Could not scan this notebook photo.');
        return;
      }

      setScanResult(payload);
      setEditedDate(payload.date || today);
      setEditedEntries(payload.entries ?? []);
      setShowJson(false);
    } catch (err: unknown) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      setError(
        isTimeout
          ? 'Scanning took too long. Rotate upright or take a closer photo.'
          : 'Could not reach Nahid AI. Please check your connection.'
      );
    } finally {
      window.clearInterval(tickTimer);
      window.clearTimeout(timeoutId);
      setScanning(false);
      setElapsedSec(0);
      setScanStage('');
    }
  };

  const updateEntry = (
    idx: number,
    field: 'vehicle_number' | 'vehicle_type' | 'liters' | 'note',
    value: string
  ) => {
    setEditedEntries((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        if (field === 'liters') {
          if (value.trim() === '') {
            return { ...row, liters: null, needs_review: true };
          }
          const num = Number(value);
          return Number.isFinite(num) && num >= 0
            ? { ...row, liters: num, needs_review: false }
            : row;
        }
        if (field === 'vehicle_number') {
          return { ...row, vehicle_number: value.toUpperCase() };
        }
        return { ...row, [field]: value };
      })
    );
  };

  const toggleConfirmRow = (idx: number) => {
    setEditedEntries((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, needs_review: !row.needs_review } : row))
    );
  };

  const handleAddRow = () => {
    setEditedEntries((prev) => [
      ...prev,
      {
        vehicle_number: '',
        vehicle_type: '',
        liters: null,
        confidence: 1,
        needs_review: true,
        note: 'Added manually',
        verification_status: 'gemini_only',
      },
    ]);
  };

  const handleDeleteRow = (idx: number) => {
    setEditedEntries((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleLoadIntoCalculator = () => {
    const valid = editedEntries.filter(
      (e) => e.vehicle_number.trim() !== '' || (typeof e.liters === 'number' && e.liters > 0)
    );
    if (valid.length === 0) {
      setError('Add at least one vehicle row before loading into Calculator.');
      return;
    }

    const draftRows = scanEntriesToFuelRows(valid, db.fleet);
    onLoadIntoCalculator({
      id: `scan-${Date.now()}`,
      date: editedDate || null,
      prevMeter: scanResult?.prev_meter ?? null,
      todayMeter: scanResult?.today_meter ?? null,
      rows: draftRows,
      uncertainCount: valid.filter((e) => e.needs_review || e.liters === null).length,
      groqUsed: Boolean(scanResult?.groq_verification.used),
      groqMismatches: scanResult?.groq_verification.mismatches ?? 0,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-xs sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="scanner-modal-title"
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-emerald-400/45 bg-[#06142B] text-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-emerald-400/30 bg-gradient-to-r from-[#0A4D2A] via-[#0F7A42] to-[#083B23] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
              <ScanLine className="h-5 w-5 text-white" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 id="scanner-modal-title" className="font-display text-base font-extrabold leading-tight sm:text-lg">
                Nahid AI Smart Scanner
              </h2>
              <p className="text-[11px] text-emerald-100/90">
                Upload handwritten fuel log → Review &amp; edit → Confirm in Calculator
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close scanner"
            onClick={onClose}
            className="rounded-lg p-1.5 text-emerald-100 hover:bg-white/15"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs sm:p-5">
          {/* Nahid AI Scanner Status Bar */}
          <div className="flex items-center justify-between rounded-xl border border-blue-400/30 bg-[#0A2044] px-3.5 py-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="font-bold text-white">Nahid AI Smart Scanner</div>
                <div className="text-[10px] text-blue-200/80">Handwritten notebook recognition</div>
              </div>
            </div>
            <span
              className={`inline-flex shrink-0 items-center gap-1.5 text-[11px] font-bold ${
                scannerReady ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  scannerReady ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
                aria-hidden="true"
              />
              {scannerReady ? 'Ready' : 'Offline'}
            </span>
          </div>

          {/* Step 1: Upload / Capture Notebook Photo */}
          {!scanResult && (
            <div className="space-y-3">
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleSelectFile(e.dataTransfer.files?.[0]);
                }}
                className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-emerald-400/45 bg-[#081A36] p-5 text-center"
              >
                {previewUrl ? (
                  <div className="w-full space-y-3">
                    <img
                      src={previewUrl}
                      alt="Uploaded handwritten fuel notebook preview"
                      className="mx-auto max-h-64 rounded-xl border border-blue-400/35 object-contain"
                    />
                    <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-blue-200">
                      <span className="truncate max-w-[160px] font-semibold text-white">
                        {fileName}
                      </span>
                      <span>· {imageSizeKb} KB</span>
                      <button
                        type="button"
                        disabled={rotating || scanning}
                        onClick={() => void handleRotatePreview()}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/45 bg-emerald-500/15 px-2.5 py-1 font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
                      >
                        <RotateCw className="h-3 w-3" aria-hidden="true" />
                        Rotate 90°
                      </button>
                      <button
                        type="button"
                        disabled={scanning}
                        onClick={resetScanner}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-400/35 px-2.5 py-1 font-semibold text-sky-200 hover:bg-white/10 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        Change
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 py-3">
                    <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40">
                      <Camera className="h-7 w-7" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-white">
                        Upload or snap your handwritten fuel page
                      </p>
                      <p className="mt-0.5 text-xs text-blue-200/80">
                        Supports JPEG, PNG, or WebP. Clear lighting gives the best accuracy.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                      >
                        <Camera className="h-4 w-4" aria-hidden="true" />
                        Take Photo
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-blue-400/45 bg-[#0D2A5C] px-4 py-2 text-xs font-bold text-white hover:bg-[#143A7D]"
                      >
                        <Upload className="h-4 w-4 text-sky-300" aria-hidden="true" />
                        Choose Image
                      </button>
                    </div>
                  </div>
                )}

                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    void handleSelectFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/*"
                  className="hidden"
                  onChange={(e) => {
                    void handleSelectFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </div>

              {previewUrl && (
                <div className="space-y-2.5">
                  <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-blue-400/25 bg-[#091D42] px-3 py-2 text-xs text-blue-100/90">
                    <span>Double-check handwriting (2x verify, slightly slower)</span>
                    <input
                      type="checkbox"
                      checked={doubleCheck}
                      disabled={scanning}
                      onChange={(e) => setDoubleCheck(e.target.checked)}
                      className="h-4 w-4 rounded accent-emerald-500"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={scanning || !scannerReady}
                    onClick={() => void handleRunScan()}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#18C964] to-[#0FA653] px-5 py-3 text-sm font-extrabold text-white shadow-[0_8px_24px_rgba(24,201,100,0.28)] hover:from-[#22D970] hover:to-[#12B85D] disabled:opacity-60"
                  >
                    {scanning ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        {scanStage || 'Scanning…'}
                        {elapsedSec > 0 ? ` (${elapsedSec}s)` : ''}
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" aria-hidden="true" />
                        {doubleCheck ? 'Scan & Double-Check' : 'Fast Scan with Nahid AI'}
                      </>
                    )}
                  </button>
                </div>
              )}

              <p className="text-center text-[11px] text-blue-200/70">
                Unclear numbers are never invented — they are flagged for manual review. Nothing is saved until you confirm in the Calculator.
              </p>
            </div>
          )}

          {/* Rejected / Non-Fuel Photo Screen */}
          {scanResult && scanResult.is_fuel_log === false && (
            <div
              role="alert"
              data-testid="scanner-rejected-card"
              className="space-y-4 rounded-2xl border border-rose-400/50 bg-rose-950/35 p-5 text-center"
            >
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-300 ring-1 ring-rose-400/40">
                <ShieldAlert className="h-7 w-7" aria-hidden="true" />
              </span>
              <div className="space-y-1.5">
                <h3 className="font-display text-base font-extrabold text-white">
                  Not a Fuel Log Photo · স্ক্যান বন্ধ করা হয়েছে
                </h3>
                <p className="mx-auto max-w-md text-xs leading-relaxed text-rose-100/90">
                  {scanResult.rejection_reason ||
                    'This photo does not contain vehicle numbers, diesel liters, or pump meter readings.'}
                </p>
                <p className="mx-auto max-w-md text-[11px] text-rose-200/80">
                  শুধুমাত্র গাড়ির নাম্বার, তেলের লিটার বা খাতার/মিটারের পরিষ্কার ছবি দিন। কোনো ডেটা যোগ করা হয়নি।
                </p>
              </div>
              {previewUrl && (
                <img
                  src={previewUrl}
                  alt="Rejected non-fuel photo preview"
                  className="mx-auto max-h-40 rounded-xl border border-rose-400/35 object-contain opacity-80"
                />
              )}
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    resetScanner();
                    window.setTimeout(() => cameraInputRef.current?.click(), 50);
                  }}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                >
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  Take Fuel Photo
                </button>
                <button
                  type="button"
                  onClick={resetScanner}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-rose-300/40 bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/15"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Choose Another Image
                </button>
              </div>
            </div>
          )}

          {/* Step 2: Review Extracted Rows + Exact JS Math */}
          {scanResult && scanResult.is_fuel_log !== false && (
            <div className="space-y-3">
              {/* Summary Strip */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-xl border border-blue-400/35 bg-[#0A224A] p-2.5">
                  <label htmlFor="scan-review-date" className="block text-[10px] text-blue-200">
                    Detected Date
                  </label>
                  <input
                    id="scan-review-date"
                    type="date"
                    value={editedDate}
                    onChange={(e) => setEditedDate(e.target.value)}
                    className="mt-0.5 w-full bg-transparent font-mono text-xs font-bold text-white focus:outline-none"
                  />
                </div>
                <div className="rounded-xl border border-blue-400/35 bg-[#0A224A] p-2.5">
                  <div className="text-[10px] text-blue-200">Rows Found</div>
                  <div className="mt-0.5 font-mono text-base font-extrabold text-white">
                    {editedEntries.length}
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-400/45 bg-emerald-950/55 p-2.5">
                  <div className="text-[10px] text-emerald-200">JS Total ({abbr})</div>
                  <div className="mt-0.5 font-mono text-base font-extrabold text-[#84FF52]">
                    {liveTotal.toLocaleString()} {abbr}
                  </div>
                </div>
                <div
                  className={`rounded-xl border p-2.5 ${
                    liveUncertainCount > 0
                      ? 'border-amber-400/55 bg-amber-950/45'
                      : 'border-emerald-400/45 bg-emerald-950/45'
                  }`}
                >
                  <div className="text-[10px] text-amber-100">Needs Review</div>
                  <div
                    className={`mt-0.5 font-mono text-base font-extrabold ${
                      liveUncertainCount > 0 ? 'text-amber-300' : 'text-emerald-300'
                    }`}
                  >
                    {liveUncertainCount}
                  </div>
                </div>
              </div>

              {/* Verification Status Note */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-400/30 bg-[#091E40] px-3 py-2 text-[11px]">
                <span className="text-blue-100">
                  Scanned by <strong className="text-white">Nahid AI</strong>
                  {scanResult.groq_verification.used && (
                    <span className="text-emerald-300">
                      {' · '}Double-checked ({scanResult.groq_verification.mismatches ?? 0} to review)
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowJson((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-400/35 px-2.5 py-1 font-semibold text-sky-200 hover:bg-white/10"
                  >
                    <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {showJson ? 'Hide JSON' : 'View JSON'}
                  </button>
                  <button
                    type="button"
                    onClick={resetScanner}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-400/35 px-2.5 py-1 font-semibold text-blue-100 hover:bg-white/10"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    Rescan
                  </button>
                </div>
              </div>

              {showJson && (
                <pre className="max-h-44 overflow-auto rounded-xl border border-blue-400/30 bg-[#040D1E] p-3 font-mono text-[11px] text-emerald-300">
                  {structuredJsonPreview}
                </pre>
              )}

              {/* Editable Extracted Table */}
              <div className="overflow-x-auto rounded-xl border border-blue-400/40 bg-[#071936]">
                <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                  <thead className="bg-[#103B85] text-[11px] font-bold text-white">
                    <tr>
                      <th className="w-8 px-2 py-2 text-center">#</th>
                      <th className="w-28 px-2 py-2">Vehicle No.</th>
                      <th className="w-28 px-2 py-2">Type</th>
                      <th className="w-24 px-2 py-2 text-center">Diesel ({abbr})</th>
                      <th className="w-28 px-2 py-2 text-center">Check</th>
                      <th className="px-2 py-2">Note</th>
                      <th className="w-10 px-2 py-2 text-center">Del</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-400/20">
                    {editedEntries.map((row, idx) => {
                      const flagged = row.needs_review || row.liters === null;
                      return (
                        <tr
                          key={`${idx}-${row.vehicle_number}`}
                          className={flagged ? 'bg-amber-950/35' : 'odd:bg-[#071936] even:bg-[#0B2145]'}
                        >
                          <td className="px-2 py-1.5 text-center font-mono text-blue-200">
                            {idx + 1}
                          </td>
                          <td className="p-1">
                            <input
                              aria-label={`Scanned row ${idx + 1} vehicle number`}
                              value={row.vehicle_number}
                              onChange={(e) => updateEntry(idx, 'vehicle_number', e.target.value)}
                              className="w-full rounded bg-[#051228] px-2 py-1.5 font-bold uppercase text-white focus:outline-none focus:ring-1 focus:ring-sky-400"
                            />
                          </td>
                          <td className="p-1">
                            <input
                              aria-label={`Scanned row ${idx + 1} vehicle type`}
                              value={row.vehicle_type ?? ''}
                              placeholder="Machine"
                              onChange={(e) => updateEntry(idx, 'vehicle_type', e.target.value)}
                              className="w-full rounded bg-[#051228] px-2 py-1.5 text-blue-100 placeholder:text-blue-200/35 focus:outline-none focus:ring-1 focus:ring-sky-400"
                            />
                          </td>
                          <td className="p-1">
                            <input
                              aria-label={`Scanned row ${idx + 1} quantity`}
                              type="number"
                              min={0}
                              step="0.1"
                              value={row.liters === null ? '' : row.liters}
                              placeholder="?"
                              onChange={(e) => updateEntry(idx, 'liters', e.target.value)}
                              className={`w-full rounded bg-[#051228] px-2 py-1.5 text-center font-mono font-extrabold tabular-nums focus:outline-none focus:ring-1 focus:ring-emerald-400 ${
                                row.liters === null ? 'text-amber-300 ring-1 ring-amber-400/60' : 'text-white'
                              }`}
                            />
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => toggleConfirmRow(idx)}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-bold whitespace-nowrap ${
                                flagged
                                  ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                                  : row.verification_status === 'matched'
                                  ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                                  : 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                              }`}
                            >
                              {flagged ? (
                                <>
                                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                  Review
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                  {row.verification_status === 'matched' ? 'Matched' : `${Math.round(row.confidence * 100)}%`}
                                </>
                              )}
                            </button>
                          </td>
                          <td className="p-1">
                            <input
                              aria-label={`Scanned row ${idx + 1} note`}
                              value={row.note ?? ''}
                              placeholder="—"
                              onChange={(e) => updateEntry(idx, 'note', e.target.value)}
                              className="w-full rounded bg-[#051228] px-2 py-1.5 text-[11px] text-blue-100 placeholder:text-blue-200/35 focus:outline-none focus:ring-1 focus:ring-sky-400"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <button
                              type="button"
                              aria-label={`Delete scanned row ${idx + 1}`}
                              onClick={() => handleDeleteRow(idx)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-rose-600/85 text-white hover:bg-rose-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}

                    {editedEntries.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-4 py-6 text-center text-blue-200/70">
                          No entries detected. Add rows manually or try a clearer photo.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <button
                type="button"
                onClick={handleAddRow}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-400/40 bg-[#0D2B63] px-3 py-2 text-xs font-bold text-white hover:bg-[#143B87]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Missing Row
              </button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-400/45 bg-rose-600/20 px-3.5 py-2.5 text-xs font-semibold text-rose-100"
            >
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-blue-400/30 bg-[#051024] px-4 py-3 sm:px-5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-blue-400/35 px-4 py-2 text-xs font-semibold text-blue-100 hover:bg-white/10"
          >
            Cancel
          </button>

          {scanResult && scanResult.is_fuel_log !== false && (
            <button
              type="button"
              onClick={handleLoadIntoCalculator}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-gradient-to-b from-[#1ED673] to-[#0E9C52] px-5 py-2 text-xs font-extrabold text-white shadow-[0_6px_18px_rgba(16,185,129,0.3)] hover:from-[#29E37F] hover:to-[#10AD5B]"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Load {editedEntries.length} Rows into Calculator
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
