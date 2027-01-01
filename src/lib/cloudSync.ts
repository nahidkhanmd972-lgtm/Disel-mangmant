import type { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { DB, DayRec, FleetVehicle, FuelRow, Refill } from '../types/fuel';
import { recalculateTankState } from '../utils/fuelLogic';
import { firestoreDb, handleFirestoreError, OperationType } from './firebase';

const MAX_STR = {
  displayName: 80,
  email: 160,
  photoURL: 400,
  company: 120,
  receiptId: 64,
  summary: 500,
  time: 20,
  supplier: 120,
  remarks: 240,
  id: 80,
  vehicle: 40,
  type: 40,
  note: 140,
};

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;
const VALID_DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

function clampStr(raw: unknown, maxLen: number): string {
  return typeof raw === 'string' ? raw.trim().slice(0, maxLen) : '';
}

function safeNum(raw: unknown, fallback = 0, min?: number, max?: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  let val = n;
  if (typeof min === 'number' && val < min) val = min;
  if (typeof max === 'number' && val > max) val = max;
  return val;
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, MAX_STR.id);
  return VALID_ID_RE.test(cleaned) ? cleaned : `id-${Date.now()}`;
}

function sanitizeFleet(fleet: readonly FleetVehicle[]): FleetVehicle[] {
  return fleet
    .slice(0, 250)
    .map((f) => ({
      no: clampStr(f.no, MAX_STR.vehicle).toUpperCase(),
      type: clampStr(f.type, MAX_STR.type) || 'Machine',
    }))
    .filter((f) => Boolean(f.no));
}

function sanitizeEntries(entries: readonly FuelRow[]): FuelRow[] {
  return entries.slice(0, 250).map((e, idx) => ({
    id: sanitizeId(e.id || `row-${idx + 1}`),
    serial: Math.max(1, Math.min(250, Math.round(safeNum(e.serial, idx + 1, 1, 250)))),
    vehicle: clampStr(e.vehicle, MAX_STR.vehicle).toUpperCase(),
    type: clampStr(e.type, MAX_STR.type) || 'Machine',
    liters: safeNum(e.liters, 0, 0, 1000000),
    time: clampStr(e.time || '08:00', MAX_STR.time) || '08:00',
    note: clampStr(e.note, MAX_STR.note),
    needsReview: Boolean(e.needsReview),
  }));
}

function sanitizeStringList(list: readonly string[] | undefined): string[] {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, 250)
    .map((s) => clampStr(s, MAX_STR.vehicle))
    .filter(Boolean);
}

function buildRecordPayload(uid: string, rec: DayRec) {
  const entries = sanitizeEntries(rec.entries);
  return {
    ownerId: uid,
    date: rec.date,
    receiptId: clampStr(rec.receiptId, MAX_STR.receiptId) || `NF-${rec.date.replace(/-/g, '')}`,
    prevMeter: safeNum(rec.prevMeter, 0, 0),
    todayMeter: safeNum(rec.todayMeter, 0, 0),
    dispensed: safeNum(rec.dispensed, 0, 0),
    entries,
    vehSum: safeNum(rec.vehSum, 0, 0),
    fueledCount: Math.min(250, Math.max(0, Math.round(safeNum(rec.fueledCount, 0, 0, 250)))),
    missing: sanitizeStringList(rec.missing),
    dups: sanitizeStringList(rec.dups),
    openTank: safeNum(rec.openTank, 0),
    refill: safeNum(rec.refill, 0, 0),
    closeTank: safeNum(rec.closeTank, 0),
    diff: safeNum(rec.diff, 0),
    summary: clampStr(rec.summary, MAX_STR.summary),
    locked: Boolean(rec.locked),
  };
}

function buildRefillPayload(uid: string, refill: Refill) {
  const id = sanitizeId(refill.id);
  const payload: Record<string, unknown> = {
    ownerId: uid,
    id,
    date: refill.date,
    qty: safeNum(refill.qty, 1, 0.01, 10000000),
    supplier: clampStr(refill.supplier, MAX_STR.supplier),
  };
  const time = clampStr(refill.time, MAX_STR.time);
  const remarks = clampStr(refill.remarks, MAX_STR.remarks);
  if (time) payload.time = time;
  if (remarks) payload.remarks = remarks;
  return { id, payload };
}

function buildWorkspaceBase(fbUser: FirebaseUser, localDb: DB) {
  const fallbackName = fbUser.email?.split('@')[0] || 'User';
  const payload: Record<string, unknown> = {
    ownerId: fbUser.uid,
    displayName: clampStr(fbUser.displayName || fallbackName, MAX_STR.displayName) || 'User',
    email: clampStr(fbUser.email || '', MAX_STR.email),
    company: clampStr(localDb.company || 'Fleet Operations', MAX_STR.company),
    unit: localDb.unit === 'Gallons' ? 'Gallons' : 'Liters',
    meterTotal: safeNum(localDb.meterTotal, 0, 0),
    tankBalance: safeNum(localDb.tankBalance, 0),
    tankCapacity: safeNum(localDb.tankCapacity ?? 20000, 20000, 100, 10000000),
    openingTankSeed: safeNum(localDb.openingTankSeed ?? localDb.tankBalance ?? 0, 0),
    fleet: sanitizeFleet(localDb.fleet),
  };
  const photoURL = clampStr(fbUser.photoURL, MAX_STR.photoURL);
  if (photoURL) payload.photoURL = photoURL;
  return payload;
}

export async function ensureUserWorkspace(
  fbUser: FirebaseUser,
  seedDb: DB
): Promise<{ created: boolean; data: Record<string, unknown> }> {
  const uid = fbUser.uid;
  const path = `users/${uid}`;
  try {
    const ref = doc(firestoreDb, 'users', uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return { created: false, data: snap.data() };
    }
    const base = buildWorkspaceBase(fbUser, seedDb);
    await setDoc(ref, {
      ...base,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { created: true, data: base };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadUserCloudState(
  fbUser: FirebaseUser,
  localFallbackDb: DB
): Promise<{ db: DB; isNewWorkspace: boolean }> {
  const uid = fbUser.uid;
  const workspace = await ensureUserWorkspace(fbUser, localFallbackDb);
  const wsData = workspace.data;

  const recordsPath = `users/${uid}/records`;
  const refillsPath = `users/${uid}/refills`;

  let cloudRecords: DayRec[] = [];
  let cloudRefills: Refill[] = [];

  try {
    const recQuery = query(
      collection(firestoreDb, recordsPath),
      where('ownerId', '==', uid),
      limit(120)
    );
    const recSnap = await getDocs(recQuery);
    cloudRecords = recSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          date: String(data.date || d.id),
          receiptId: String(data.receiptId || ''),
          prevMeter: safeNum(data.prevMeter, 0, 0),
          todayMeter: safeNum(data.todayMeter, 0, 0),
          dispensed: safeNum(data.dispensed, 0, 0),
          entries: Array.isArray(data.entries) ? (data.entries as FuelRow[]) : [],
          vehSum: safeNum(data.vehSum, 0, 0),
          fueledCount: safeNum(data.fueledCount, 0, 0),
          missing: Array.isArray(data.missing) ? (data.missing as string[]) : [],
          dups: Array.isArray(data.dups) ? (data.dups as string[]) : [],
          openTank: safeNum(data.openTank, 0),
          refill: safeNum(data.refill, 0, 0),
          closeTank: safeNum(data.closeTank, 0),
          diff: safeNum(data.diff, 0),
          summary: String(data.summary || ''),
          locked: Boolean(data.locked),
        } satisfies DayRec;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, recordsPath);
  }

  try {
    const refillQuery = query(
      collection(firestoreDb, refillsPath),
      where('ownerId', '==', uid),
      limit(200)
    );
    const refillSnap = await getDocs(refillQuery);
    cloudRefills = refillSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          date: String(data.date || ''),
          time: typeof data.time === 'string' ? data.time : undefined,
          qty: safeNum(data.qty, 0, 0),
          supplier: String(data.supplier || ''),
          remarks: typeof data.remarks === 'string' ? data.remarks : undefined,
        } satisfies Refill;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, refillsPath);
  }

  const merged = recalculateTankState({
    ...localFallbackDb,
    company: typeof wsData.company === 'string' ? wsData.company : localFallbackDb.company,
    unit: wsData.unit === 'Gallons' ? 'Gallons' : 'Liters',
    meterTotal: safeNum(wsData.meterTotal, localFallbackDb.meterTotal, 0),
    tankBalance: safeNum(wsData.tankBalance, localFallbackDb.tankBalance),
    tankCapacity: safeNum(wsData.tankCapacity, localFallbackDb.tankCapacity ?? 20000, 100),
    openingTankSeed: safeNum(
      wsData.openingTankSeed,
      localFallbackDb.openingTankSeed ?? 0
    ),
    fleet: Array.isArray(wsData.fleet)
      ? sanitizeFleet(wsData.fleet as FleetVehicle[])
      : localFallbackDb.fleet,
    records: workspace.created ? localFallbackDb.records : cloudRecords,
    refills: workspace.created ? localFallbackDb.refills : cloudRefills,
  });

  // If this is a brand-new Google account and the device already had local records, leave them ready for manual/initial push.
  return { db: merged, isNewWorkspace: workspace.created };
}

export async function saveCloudWorkspaceSettings(
  fbUser: FirebaseUser,
  nextDb: DB
): Promise<void> {
  const uid = fbUser.uid;
  const path = `users/${uid}`;
  try {
    const ref = doc(firestoreDb, 'users', uid);
    await updateDoc(ref, {
      displayName:
        clampStr(fbUser.displayName || fbUser.email?.split('@')[0] || 'User', MAX_STR.displayName) ||
        'User',
      email: clampStr(fbUser.email || '', MAX_STR.email),
      ...(fbUser.photoURL ? { photoURL: clampStr(fbUser.photoURL, MAX_STR.photoURL) } : {}),
      company: clampStr(nextDb.company, MAX_STR.company),
      unit: nextDb.unit === 'Gallons' ? 'Gallons' : 'Liters',
      meterTotal: safeNum(nextDb.meterTotal, 0, 0),
      tankBalance: safeNum(nextDb.tankBalance, 0),
      tankCapacity: safeNum(nextDb.tankCapacity ?? 20000, 20000, 100, 10000000),
      openingTankSeed: safeNum(nextDb.openingTankSeed ?? nextDb.tankBalance ?? 0, 0),
      fleet: sanitizeFleet(nextDb.fleet),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function upsertCloudRecord(uid: string, rec: DayRec): Promise<void> {
  if (!VALID_DATE_RE.test(rec.date)) return;
  const path = `users/${uid}/records/${rec.date}`;
  try {
    const ref = doc(firestoreDb, 'users', uid, 'records', rec.date);
    const snap = await getDoc(ref);
    const payload = buildRecordPayload(uid, rec);
    if (snap.exists()) {
      await updateDoc(ref, {
        receiptId: payload.receiptId,
        prevMeter: payload.prevMeter,
        todayMeter: payload.todayMeter,
        dispensed: payload.dispensed,
        entries: payload.entries,
        vehSum: payload.vehSum,
        fueledCount: payload.fueledCount,
        missing: payload.missing,
        dups: payload.dups,
        openTank: payload.openTank,
        refill: payload.refill,
        closeTank: payload.closeTank,
        diff: payload.diff,
        summary: payload.summary,
        locked: payload.locked,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleCloudRecordLock(
  uid: string,
  date: string,
  locked: boolean
): Promise<void> {
  if (!VALID_DATE_RE.test(date)) return;
  const path = `users/${uid}/records/${date}`;
  try {
    await updateDoc(doc(firestoreDb, 'users', uid, 'records', date), {
      locked,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudRecord(uid: string, date: string): Promise<void> {
  if (!VALID_DATE_RE.test(date)) return;
  const path = `users/${uid}/records/${date}`;
  try {
    await deleteDoc(doc(firestoreDb, 'users', uid, 'records', date));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertCloudRefill(uid: string, refill: Refill): Promise<void> {
  if (!VALID_DATE_RE.test(refill.date) || refill.qty <= 0) return;
  const { id, payload } = buildRefillPayload(uid, refill);
  const path = `users/${uid}/refills/${id}`;
  try {
    const ref = doc(firestoreDb, 'users', uid, 'refills', id);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        date: payload.date,
        qty: payload.qty,
        supplier: payload.supplier,
        time: typeof payload.time === 'string' ? payload.time : '',
        remarks: typeof payload.remarks === 'string' ? payload.remarks : '',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudRefill(uid: string, refillId: string): Promise<void> {
  const id = sanitizeId(refillId);
  const path = `users/${uid}/refills/${id}`;
  try {
    await deleteDoc(doc(firestoreDb, 'users', uid, 'refills', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function uploadFullDbToCloud(
  fbUser: FirebaseUser,
  localDb: DB
): Promise<{ recordsCount: number; refillsCount: number; skippedLocked: number }> {
  const uid = fbUser.uid;
  await ensureUserWorkspace(fbUser, localDb);
  await saveCloudWorkspaceSettings(fbUser, localDb);

  const validRecords = localDb.records.filter((r) => VALID_DATE_RE.test(r.date)).slice(0, 120);
  const validRefills = localDb.refills
    .filter((rf) => VALID_DATE_RE.test(rf.date) && rf.qty > 0)
    .slice(0, 200);

  // Read existing doc IDs & lock states so updates preserve createdAt and never violate locked-record rules.
  const existingRecords = new Map<string, boolean>();
  const existingRefills = new Set<string>();
  try {
    const recSnap = await getDocs(
      query(
        collection(firestoreDb, `users/${uid}/records`),
        where('ownerId', '==', uid),
        limit(200)
      )
    );
    for (const d of recSnap.docs) {
      existingRecords.set(d.id, Boolean(d.data().locked));
    }

    const refillSnap = await getDocs(
      query(
        collection(firestoreDb, `users/${uid}/refills`),
        where('ownerId', '==', uid),
        limit(300)
      )
    );
    for (const d of refillSnap.docs) {
      existingRefills.add(d.id);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}`);
  }

  type BatchOp = {
    kind: 'set' | 'update';
    ref: ReturnType<typeof doc>;
    data: Record<string, unknown>;
  };

  const ops: BatchOp[] = [];
  let recordsCount = 0;
  let skippedLocked = 0;

  for (const rec of validRecords) {
    const payload = buildRecordPayload(uid, rec);
    const ref = doc(firestoreDb, 'users', uid, 'records', rec.date);
    if (existingRecords.has(rec.date)) {
      if (existingRecords.get(rec.date) === true) {
        skippedLocked += 1;
        continue;
      }
      ops.push({
        kind: 'update',
        ref,
        data: {
          receiptId: payload.receiptId,
          prevMeter: payload.prevMeter,
          todayMeter: payload.todayMeter,
          dispensed: payload.dispensed,
          entries: payload.entries,
          vehSum: payload.vehSum,
          fueledCount: payload.fueledCount,
          missing: payload.missing,
          dups: payload.dups,
          openTank: payload.openTank,
          refill: payload.refill,
          closeTank: payload.closeTank,
          diff: payload.diff,
          summary: payload.summary,
          locked: payload.locked,
          updatedAt: serverTimestamp(),
        },
      });
    } else {
      ops.push({
        kind: 'set',
        ref,
        data: { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      });
    }
    recordsCount += 1;
  }

  for (const rf of validRefills) {
    const { id, payload } = buildRefillPayload(uid, rf);
    const ref = doc(firestoreDb, 'users', uid, 'refills', id);
    if (existingRefills.has(id)) {
      ops.push({
        kind: 'update',
        ref,
        data: {
          date: payload.date,
          qty: payload.qty,
          supplier: payload.supplier,
          time: typeof payload.time === 'string' ? payload.time : '',
          remarks: typeof payload.remarks === 'string' ? payload.remarks : '',
          updatedAt: serverTimestamp(),
        },
      });
    } else {
      ops.push({
        kind: 'set',
        ref,
        data: { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      });
    }
  }

  try {
    for (let i = 0; i < ops.length; i += 350) {
      const batch = writeBatch(firestoreDb);
      for (const item of ops.slice(i, i + 350)) {
        if (item.kind === 'update') {
          batch.update(item.ref, item.data);
        } else {
          batch.set(item.ref, item.data, { merge: false });
        }
      }
      await batch.commit();
    }
    return { recordsCount, refillsCount: validRefills.length, skippedLocked };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}
