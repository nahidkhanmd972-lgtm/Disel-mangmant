export type Lang = 'en' | 'bn' | 'ms';
export type Role = 'boss' | 'staff';
export type Tab = 'store' | 'dash' | 'calc' | 'tank' | 'rep' | 'ai' | 'set';
export type FuelUnit = 'Liters' | 'Gallons';

export interface User {
  id: string;
  name: string;
  email: string;
  pass: string;
  role: Role;
  photoURL?: string;
  isGoogle?: boolean;
}

export interface FleetVehicle {
  no: string;
  type: string;
}

export interface FuelRow {
  id: string;
  serial: number;
  vehicle: string;
  type: string;
  liters: number;
  time: string;
  note?: string;
  needsReview?: boolean;
}

export interface FuelTank {
  id: string;
  name: string;
  capacity: number;
  openingTankSeed: number;
  meterTotal: number;
  tankBalance: number;
  note?: string;
  active?: boolean;
}

export interface Refill {
  id: string;
  tankId?: string;
  date: string;
  time?: string;
  qty: number;
  supplier: string;
  remarks?: string;
  verified?: boolean;
  verifiedAt?: string;
}

export interface TankDaySummary {
  date: string;
  openingBalance: number;
  newRefill: number;
  pendingRefill?: number;
  totalAvailable: number;
  dispensedToday: number;
  closingBalance: number;
}

export interface DayRec {
  date: string;
  tankId?: string;
  receiptId: string;
  prevMeter: number;
  todayMeter: number;
  dispensed: number;
  meterRollover?: boolean;
  entries: FuelRow[];
  vehSum: number;
  fueledCount: number;
  missing: string[];
  dups: string[];
  openTank: number;
  refill: number;
  closeTank: number;
  diff: number;
  summary: string;
  locked?: boolean;
}

export type FuelAlertSeverity = 'critical' | 'warning' | 'info';
export type FuelAlertCode =
  | 'shortage'
  | 'over'
  | 'low_stock'
  | 'over_capacity'
  | 'pending_refill'
  | 'usage_spike'
  | 'meter_rollover';

export interface FuelAlert {
  id: string;
  tankId: string;
  tankName: string;
  severity: FuelAlertSeverity;
  code: FuelAlertCode;
  titleEn: string;
  titleBn: string;
  detailEn: string;
  detailBn: string;
  delta?: number;
}

export type AiProviderId = 'gemini' | 'groq';
export type AiProviderMode = 'auto' | AiProviderId;

export interface AiVisionStatus {
  gemini: boolean;
  groq: boolean;
  groqModel: string | null;
}

export interface AiStatus {
  checked: boolean;
  connected: boolean;
  model: string;
  providers: {
    gemini: { connected: boolean; model: string };
    groq: { connected: boolean; model: string };
  };
  vision?: AiVisionStatus;
}

export type ScanVerificationStatus =
  | 'matched'
  | 'mismatch'
  | 'gemini_only'
  | 'groq_only';

export interface NotebookScanEntry {
  vehicle_number: string;
  vehicle_type?: string;
  liters: number | null;
  confidence: number;
  needs_review: boolean;
  note?: string;
  verification_status?: ScanVerificationStatus;
  groq_liters?: number | null;
}

export interface GroqVerificationInfo {
  used: boolean;
  status: 'verified' | 'unavailable' | 'skipped' | 'error';
  model: string | null;
  reason?: string;
  mismatches?: number;
}

export interface NotebookScanResult {
  is_fuel_log?: boolean;
  rejection_reason?: string;
  date: string | null;
  entries: NotebookScanEntry[];
  total_liters: number;
  uncertain_count: number;
  prev_meter?: number | null;
  today_meter?: number | null;
  gemini_model: string;
  groq_verification: GroqVerificationInfo;
}

export interface PendingScanDraft {
  id: string;
  date: string | null;
  prevMeter: number | null;
  todayMeter: number | null;
  rows: FuelRow[];
  uncertainCount: number;
  groqUsed: boolean;
  groqMismatches: number;
}

export interface DB {
  users: User[];
  company: string;
  unit: FuelUnit;
  meterTotal: number;
  tankBalance: number;
  tankCapacity?: number;
  openingTankSeed?: number;
  tanks?: FuelTank[];
  activeTankId?: string;
  aiPrimary?: AiProviderMode;
  apkUrl: string;
  fleet: FleetVehicle[];
  records: DayRec[];
  refills: Refill[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  provider?: AiProviderId;
  model?: string;
  fallbackFrom?: AiProviderId;
}
