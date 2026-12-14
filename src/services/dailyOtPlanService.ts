/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  where,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "./firebase";
import { scheduleLocalStorageJsonWrite } from "../utils/asyncStorageCache";
import { addDaysToYmd, PrimaryShift } from "./weeklyShiftScheduleService";
import { getSafeDateYmd, isValidYmd } from "./dailyAttendanceService";

export const WMS_DAILY_OT_PLANS_COLLECTION = "wms_daily_ot_plans";
export const WMS_OT_PLAN_SETTINGS_COLLECTION = "wms_ot_plan_settings";
export const OT_TASK_PRESETS_DOC_ID = "task_presets";
const STORAGE_KEY_PREFIX = "tmt_wms_daily_ot_plan_v1_";
const OT_TASK_PRESETS_STORAGE_KEY = "tmt_wms_ot_task_presets_v1";

export const DEFAULT_OT_TIME_BY_SHIFT: Record<
  PrimaryShift,
  { startTime: string; endTime: string }
> = {
  day: { startTime: "17:30", endTime: "20:30" },
  night: { startTime: "05:30", endTime: "08:30" },
};

export const SUNDAY_DAY_OT_DEFAULT_TIME = {
  startTime: "08:00",
  endTime: "17:00",
};

export function isSundayYmd(dateYmd?: string): boolean {
  if (!dateYmd || !/^\d{4}-\d{2}-\d{2}$/.test(dateYmd.trim())) return false;
  const [y, m, d] = dateYmd.trim().split("-").map(Number);
  if (!y || !m || !d) return false;
  return new Date(y, m - 1, d, 12, 0, 0, 0).getDay() === 0;
}

export interface EmployeeDailyOtPlanEntry {
  otEnabled: boolean;
  shift: PrimaryShift;
  startTime: string; // "HH:mm"
  endTime: string; // "HH:mm"
  hours: number;
  taskOrNote?: string;
  plannedBy?: string;
  updatedAt?: string;
}

export interface DailyOtPlanDoc {
  id: string; // YYYY-MM-DD
  dateYmd: string; // YYYY-MM-DD
  entries: Record<string, EmployeeDailyOtPlanEntry>; // keyed by employeeId
  updatedAt: string;
  updatedBy?: string;
}

export interface OtTaskPresetsDoc {
  id: string; // "task_presets"
  savedTasks: string[];
  lastTaskByEmployee: Record<string, string>;
  updatedAt: string;
  updatedBy?: string;
}

export function getDefaultOtTimes(
  shift?: PrimaryShift | "off",
  dateYmd?: string
): {
  startTime: string;
  endTime: string;
} {
  if (shift === "night") {
    return { ...DEFAULT_OT_TIME_BY_SHIFT.night };
  }
  if (isSundayYmd(dateYmd)) {
    return { ...SUNDAY_DAY_OT_DEFAULT_TIME };
  }
  return { ...DEFAULT_OT_TIME_BY_SHIFT.day };
}

function isValidHm(val: unknown): val is string {
  return typeof val === "string" && /^\d{2}:\d{2}$/.test(val.trim());
}

function overlapMinutes(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

export function getSundayOtBreakdown(
  startTime: string,
  endTime: string
): { period1Hours: number; period2Hours: number; totalHours: number } {
  if (!isValidHm(startTime) || !isValidHm(endTime)) {
    return { period1Hours: 0, period2Hours: 0, totalHours: 0 };
  }
  const [sh, sm] = startTime.split(":").map(Number);
  const [eh, em] = endTime.split(":").map(Number);
  if (
    Number.isNaN(sh) ||
    Number.isNaN(sm) ||
    Number.isNaN(eh) ||
    Number.isNaN(em) ||
    sh > 23 ||
    eh > 23 ||
    sm > 59 ||
    em > 59
  ) {
    return { period1Hours: 0, period2Hours: 0, totalHours: 0 };
  }
  const startMin = sh * 60 + sm;
  let endMin = eh * 60 + em;
  if (endMin <= startMin) {
    endMin += 24 * 60;
  }
  const diffMin = endMin - startMin;
  if (diffMin <= 0 || diffMin > 20 * 60) {
    return { period1Hours: 0, period2Hours: 0, totalHours: 0 };
  }

  // Period 1: 08:00 (480) to 17:00 (1020), excluding 12:00-13:00 (720-780) lunch -> full span = 480 min (8 hrs)
  const period1Span = overlapMinutes(startMin, endMin, 8 * 60, 17 * 60);
  const lunchOverlap = overlapMinutes(startMin, endMin, 12 * 60, 13 * 60);
  const period1Min = Math.max(0, period1Span - lunchOverlap);

  // Any early work strictly before 08:00 (e.g., 05:30-08:00)
  const earlyMin = overlapMinutes(startMin, endMin, 0, 8 * 60);

  // Period 2: 17:30 (1050) onwards counted at actual duration (17:00-17:30 is evening break)
  const period2Min = overlapMinutes(startMin, endMin, 17 * 60 + 30, 48 * 60);

  const period1Hours = Math.round(((period1Min + earlyMin) / 60) * 100) / 100;
  const period2Hours = Math.round((period2Min / 60) * 100) / 100;
  const totalHours = Math.round(((period1Min + earlyMin + period2Min) / 60) * 100) / 100;

  return { period1Hours, period2Hours, totalHours };
}

export function calculateOtHours(
  startTime: string,
  endTime: string,
  dateYmd?: string
): number {
  if (!isValidHm(startTime) || !isValidHm(endTime)) return 0;
  if (isSundayYmd(dateYmd)) {
    return getSundayOtBreakdown(startTime, endTime).totalHours;
  }

  const [sh, sm] = startTime.split(":").map(Number);
  const [eh, em] = endTime.split(":").map(Number);
  if (
    Number.isNaN(sh) ||
    Number.isNaN(sm) ||
    Number.isNaN(eh) ||
    Number.isNaN(em) ||
    sh > 23 ||
    eh > 23 ||
    sm > 59 ||
    em > 59
  ) {
    return 0;
  }
  const startMin = sh * 60 + sm;
  let endMin = eh * 60 + em;
  if (endMin <= startMin) {
    endMin += 24 * 60;
  }
  const diffMin = endMin - startMin;
  if (diffMin <= 0 || diffMin > 16 * 60) return 0;
  return Math.round((diffMin / 60) * 100) / 100;
}

export function normalizeDailyOtPlanDoc(
  dateYmd: string,
  raw: Partial<DailyOtPlanDoc> | null | undefined
): DailyOtPlanDoc {
  const safeDate = getSafeDateYmd(dateYmd);
  const sanitizedEntries: Record<string, EmployeeDailyOtPlanEntry> = {};

  if (raw?.entries && typeof raw.entries === "object") {
    const keys = Object.keys(raw.entries).slice(0, 1000);
    for (const rawEmpId of keys) {
      const empId = String(rawEmpId).trim().slice(0, 64);
      if (!empId) continue;
      const item = raw.entries[rawEmpId];
      if (!item || typeof item !== "object") continue;

      const shift: PrimaryShift = item.shift === "night" ? "night" : "day";
      const defaults = getDefaultOtTimes(shift, safeDate);
      const startTime = isValidHm(item.startTime)
        ? item.startTime.trim()
        : defaults.startTime;
      const endTime = isValidHm(item.endTime) ? item.endTime.trim() : defaults.endTime;
      const otEnabled = Boolean(item.otEnabled);
      const hours = otEnabled ? calculateOtHours(startTime, endTime, safeDate) : 0;

      const cleanEntry: EmployeeDailyOtPlanEntry = {
        otEnabled,
        shift,
        startTime,
        endTime,
        hours,
      };

      if (typeof item.taskOrNote === "string" && item.taskOrNote.trim()) {
        cleanEntry.taskOrNote = item.taskOrNote.trim().slice(0, 200);
      }
      if (typeof item.plannedBy === "string" && item.plannedBy.trim()) {
        cleanEntry.plannedBy = item.plannedBy.trim().slice(0, 128);
      }
      if (typeof item.updatedAt === "string" && item.updatedAt.trim()) {
        cleanEntry.updatedAt = item.updatedAt.trim().slice(0, 64);
      }

      sanitizedEntries[empId] = cleanEntry;
    }
  }

  const docObj: DailyOtPlanDoc = {
    id: safeDate,
    dateYmd: safeDate,
    entries: sanitizedEntries,
    updatedAt: String(raw?.updatedAt || new Date().toISOString()).slice(0, 64),
  };

  if (raw?.updatedBy && String(raw.updatedBy).trim()) {
    docObj.updatedBy = String(raw.updatedBy).trim().slice(0, 128);
  }

  return docObj;
}

export function loadCachedDailyOtPlan(dateYmd: string): DailyOtPlanDoc | null {
  if (typeof window === "undefined") return null;
  const safeDate = getSafeDateYmd(dateYmd);
  try {
    const raw = window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${safeDate}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DailyOtPlanDoc>;
    return normalizeDailyOtPlanDoc(safeDate, parsed);
  } catch {
    return null;
  }
}

function saveCachedDailyOtPlan(record: DailyOtPlanDoc): void {
  scheduleLocalStorageJsonWrite(`${STORAGE_KEY_PREFIX}${record.dateYmd}`, () => record);
}

export function subscribeDailyOtPlan(
  dateYmd: string,
  onUpdate: (docData: DailyOtPlanDoc | null) => void,
  onError?: (error: unknown) => void
): () => void {
  const safeDate = getSafeDateYmd(dateYmd);
  try {
    const docRef = doc(db, WMS_DAILY_OT_PLANS_COLLECTION, safeDate);

    return onSnapshot(
      docRef,
      (snapshot) => {
        if (!snapshot.exists()) {
          onUpdate(null);
          return;
        }
        const normalized = normalizeDailyOtPlanDoc(
          safeDate,
          snapshot.data() as Partial<DailyOtPlanDoc>
        );
        saveCachedDailyOtPlan(normalized);
        onUpdate(normalized);
      },
      (error) => {
        try {
          handleFirestoreError(
            error,
            OperationType.GET,
            `${WMS_DAILY_OT_PLANS_COLLECTION}/${safeDate}`
          );
        } catch (handledErr) {
          console.error("DailyOtPlan subscription error:", handledErr);
        }
        onError?.(error);
      }
    );
  } catch (error) {
    try {
      handleFirestoreError(
        error,
        OperationType.GET,
        `${WMS_DAILY_OT_PLANS_COLLECTION}/${safeDate}`
      );
    } catch (handledErr) {
      console.error("DailyOtPlan subscription setup failed:", handledErr);
    }
    onError?.(error);
    return () => {};
  }
}

export async function fetchDailyOtPlan(dateYmd: string): Promise<DailyOtPlanDoc | null> {
  const safeDate = getSafeDateYmd(dateYmd);
  const docRef = doc(db, WMS_DAILY_OT_PLANS_COLLECTION, safeDate);
  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      return loadCachedDailyOtPlan(safeDate);
    }
    const normalized = normalizeDailyOtPlanDoc(
      safeDate,
      snap.data() as Partial<DailyOtPlanDoc>
    );
    saveCachedDailyOtPlan(normalized);
    return normalized;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.GET,
      `${WMS_DAILY_OT_PLANS_COLLECTION}/${safeDate}`
    );
    return loadCachedDailyOtPlan(safeDate);
  }
}

const memoryOtPlanCache = new Map<string, DailyOtPlanDoc>();

export async function fetchDailyOtPlansForRange(
  startYmd: string,
  endYmd: string
): Promise<Record<string, DailyOtPlanDoc>> {
  const safeStart = getSafeDateYmd(startYmd);
  const safeEnd = getSafeDateYmd(endYmd);
  const result: Record<string, DailyOtPlanDoc> = {};

  let cursor = safeStart;
  for (let i = 0; i < 370 && cursor <= safeEnd; i += 1) {
    const cached = memoryOtPlanCache.get(cursor) ?? loadCachedDailyOtPlan(cursor);
    if (cached) {
      result[cursor] = cached;
    }
    cursor = addDaysToYmd(cursor, 1);
  }

  try {
    const q = query(
      collection(db, WMS_DAILY_OT_PLANS_COLLECTION),
      where("dateYmd", ">=", safeStart),
      where("dateYmd", "<=", safeEnd),
      limit(400)
    );
    const snap = await getDocs(q);
    const fetchedDocs: DailyOtPlanDoc[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Partial<DailyOtPlanDoc>;
      const docYmd = isValidYmd(String(data?.dateYmd || docSnap.id))
        ? String(data?.dateYmd || docSnap.id)
        : null;
      if (!docYmd) return;
      const normalized = normalizeDailyOtPlanDoc(docYmd, data);
      memoryOtPlanCache.set(docYmd, normalized);
      result[docYmd] = normalized;
      fetchedDocs.push(normalized);
    });

    // Keep localStorage light by persisting only the newest 14 days
    fetchedDocs
      .sort((a, b) => b.dateYmd.localeCompare(a.dateYmd))
      .slice(0, 14)
      .forEach((docItem) => saveCachedDailyOtPlan(docItem));
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.LIST,
      `${WMS_DAILY_OT_PLANS_COLLECTION}:${safeStart}_${safeEnd}`
    );
  }

  return result;
}

export async function saveDailyOtPlan(record: DailyOtPlanDoc): Promise<DailyOtPlanDoc> {
  const normalized = normalizeDailyOtPlanDoc(record.dateYmd, {
    ...record,
    updatedAt: new Date().toISOString(),
  });
  memoryOtPlanCache.set(normalized.dateYmd, normalized);
  saveCachedDailyOtPlan(normalized);

  try {
    await setDoc(doc(db, WMS_DAILY_OT_PLANS_COLLECTION, normalized.id), normalized);
    return normalized;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `${WMS_DAILY_OT_PLANS_COLLECTION}/${normalized.id}`
    );
    throw error;
  }
}

export function normalizeOtTaskPresets(
  raw: Partial<OtTaskPresetsDoc> | null | undefined
): OtTaskPresetsDoc {
  const seenTasks = new Set<string>();
  const savedTasks: string[] = [];

  if (Array.isArray(raw?.savedTasks)) {
    for (const item of raw.savedTasks) {
      if (typeof item !== "string") continue;
      const cleaned = item.trim().slice(0, 200);
      if (!cleaned || seenTasks.has(cleaned)) continue;
      seenTasks.add(cleaned);
      savedTasks.push(cleaned);
      if (savedTasks.length >= 200) break;
    }
  }

  const lastTaskByEmployee: Record<string, string> = {};
  if (raw?.lastTaskByEmployee && typeof raw.lastTaskByEmployee === "object") {
    const keys = Object.keys(raw.lastTaskByEmployee).slice(0, 1000);
    for (const rawEmpId of keys) {
      const empId = String(rawEmpId).trim().slice(0, 64);
      const val = raw.lastTaskByEmployee[rawEmpId];
      if (!empId || typeof val !== "string") continue;
      const cleaned = val.trim().slice(0, 200);
      if (!cleaned) continue;
      lastTaskByEmployee[empId] = cleaned;
    }
  }

  const docObj: OtTaskPresetsDoc = {
    id: OT_TASK_PRESETS_DOC_ID,
    savedTasks,
    lastTaskByEmployee,
    updatedAt: String(raw?.updatedAt || new Date().toISOString()).slice(0, 64),
  };

  if (raw?.updatedBy && String(raw.updatedBy).trim()) {
    docObj.updatedBy = String(raw.updatedBy).trim().slice(0, 128);
  }

  return docObj;
}

export function loadCachedOtTaskPresets(): OtTaskPresetsDoc {
  const empty = normalizeOtTaskPresets(null);
  if (typeof window === "undefined") return empty;
  try {
    const raw = window.localStorage.getItem(OT_TASK_PRESETS_STORAGE_KEY);
    if (!raw) return empty;
    return normalizeOtTaskPresets(JSON.parse(raw) as Partial<OtTaskPresetsDoc>);
  } catch {
    return empty;
  }
}

function saveCachedOtTaskPresets(presets: OtTaskPresetsDoc): void {
  scheduleLocalStorageJsonWrite(OT_TASK_PRESETS_STORAGE_KEY, () => presets);
}

export function subscribeOtTaskPresets(
  onUpdate: (presets: OtTaskPresetsDoc) => void,
  onError?: (error: unknown) => void
): () => void {
  const docRef = doc(db, WMS_OT_PLAN_SETTINGS_COLLECTION, OT_TASK_PRESETS_DOC_ID);

  return onSnapshot(
    docRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        onUpdate(normalizeOtTaskPresets(null));
        return;
      }
      const normalized = normalizeOtTaskPresets(
        snapshot.data() as Partial<OtTaskPresetsDoc>
      );
      saveCachedOtTaskPresets(normalized);
      onUpdate(normalized);
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.GET,
        `${WMS_OT_PLAN_SETTINGS_COLLECTION}/${OT_TASK_PRESETS_DOC_ID}`
      );
      onError?.(error);
    }
  );
}

export async function saveOtTaskPresets(
  savedTasks: string[],
  lastTaskByEmployee: Record<string, string>,
  updatedBy?: string
): Promise<OtTaskPresetsDoc> {
  const normalized = normalizeOtTaskPresets({
    id: OT_TASK_PRESETS_DOC_ID,
    savedTasks,
    lastTaskByEmployee,
    updatedAt: new Date().toISOString(),
    updatedBy,
  });
  saveCachedOtTaskPresets(normalized);

  try {
    await setDoc(
      doc(db, WMS_OT_PLAN_SETTINGS_COLLECTION, OT_TASK_PRESETS_DOC_ID),
      normalized
    );
    return normalized;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `${WMS_OT_PLAN_SETTINGS_COLLECTION}/${OT_TASK_PRESETS_DOC_ID}`
    );
    throw error;
  }
}
