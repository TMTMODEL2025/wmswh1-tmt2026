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
import {
  addDaysToYmd,
  formatLocalYmd,
  parseLocalYmd,
  PrimaryShift,
} from "./weeklyShiftScheduleService";

export const WMS_DAILY_ATTENDANCE_COLLECTION = "wms_daily_attendance";
export const WMS_ATTENDANCE_SETTINGS_COLLECTION = "wms_attendance_settings";
export const LEAVE_TYPES_CONFIG_DOC_ID = "leave_types";

const STORAGE_KEY_PREFIX = "tmt_wms_daily_attendance_v1_";
const CUSTOM_LEAVE_TYPES_STORAGE_KEY = "tmt_wms_custom_leave_types_v1";

export const DEFAULT_LEAVE_TYPES: readonly string[] = [
  "ลาป่วย",
  "ลากิจ",
  "ลาพักร้อน",
  "ลาคลอดบุตร",
  "ลาอุปสมบท",
  "ลาคล้ายวันเกิด",
  "ลาดูแลภรรยาคลอดบุตร",
  "อุบัติเหตุในงาน",
  "พักงาน",
  "อื่นๆ",
] as const;

export type DailyAttendanceStatus = "present" | "late" | "leave" | "absent" | "off";
export type LeaveNoticeType = "advance" | "emergency";
export const DEFAULT_OFF_LABEL = "วันหยุดประจำสัปดาห์";

export function getLeaveNoticeLabel(notice?: LeaveNoticeType): string {
  if (notice === "emergency") return "ลาฉุกเฉิน";
  if (notice === "advance") return "ลาล่วงหน้า";
  return "";
}

export interface EmployeeDailyAttendanceEntry {
  status: DailyAttendanceStatus;
  shift?: PrimaryShift | "off";
  leaveType?: string;
  leaveNoticeType?: LeaveNoticeType;
  offType?: string;
  checkInTime?: string; // "HH:mm"
  note?: string;
  checkedBy?: string;
  updatedAt?: string;
}

export interface DailyAttendanceDoc {
  id: string; // YYYY-MM-DD
  dateYmd: string; // YYYY-MM-DD
  entries: Record<string, EmployeeDailyAttendanceEntry>; // keyed by employeeId
  updatedAt: string;
  updatedBy?: string;
}

export interface AttendanceLeaveTypeConfigDoc {
  id: string; // "leave_types"
  customLeaveTypes: string[];
  updatedAt: string;
  updatedBy?: string;
}

const THAI_DAYS_FULL = [
  "อาทิตย์",
  "จันทร์",
  "อังคาร",
  "พุธ",
  "พฤหัสบดี",
  "ศุกร์",
  "เสาร์",
];

const THAI_MONTHS_SHORT = [
  "ม.ค.",
  "ก.พ.",
  "มี.ค.",
  "เม.ย.",
  "พ.ค.",
  "มิ.ย.",
  "ก.ค.",
  "ส.ค.",
  "ก.ย.",
  "ต.ค.",
  "พ.ย.",
  "ธ.ค.",
];

export function isValidYmd(ymd: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(ymd);
}

export function getSafeDateYmd(dateOrYmd?: Date | string): string {
  if (!dateOrYmd) return formatLocalYmd(new Date());
  if (typeof dateOrYmd === "string") {
    return isValidYmd(dateOrYmd) ? dateOrYmd : formatLocalYmd(new Date());
  }
  return formatLocalYmd(dateOrYmd);
}

export function formatThaiDateHeader(dateYmd: string): string {
  const d = parseLocalYmd(dateYmd);
  const dayName = THAI_DAYS_FULL[d.getDay()] || "";
  const monthName = THAI_MONTHS_SHORT[d.getMonth()] || "";
  const buddhistYear = d.getFullYear() + 543;
  return `วัน${dayName}ที่ ${d.getDate()} ${monthName} ${buddhistYear}`;
}

export function getCurrentHm(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

function sanitizeStatus(val: unknown): DailyAttendanceStatus | null {
  if (
    val === "present" ||
    val === "late" ||
    val === "leave" ||
    val === "absent" ||
    val === "off"
  ) {
    return val;
  }
  return null;
}

function sanitizeShift(val: unknown): PrimaryShift | "off" | undefined {
  if (val === "day" || val === "night" || val === "off") return val;
  return undefined;
}

export function normalizeDailyAttendanceDoc(
  dateYmd: string,
  raw: Partial<DailyAttendanceDoc> | null | undefined
): DailyAttendanceDoc {
  const safeDate = getSafeDateYmd(dateYmd);
  const sanitizedEntries: Record<string, EmployeeDailyAttendanceEntry> = {};

  if (raw?.entries && typeof raw.entries === "object") {
    const keys = Object.keys(raw.entries).slice(0, 1000);
    for (const rawEmpId of keys) {
      const empId = String(rawEmpId).trim().slice(0, 64);
      if (!empId) continue;
      const item = raw.entries[rawEmpId];
      if (!item || typeof item !== "object") continue;
      const status = sanitizeStatus(item.status);
      if (!status) continue;

      const cleanEntry: EmployeeDailyAttendanceEntry = { status };
      const shift = sanitizeShift(item.shift);
      if (shift) cleanEntry.shift = shift;

      if (status === "leave") {
        if (typeof item.leaveType === "string" && item.leaveType.trim()) {
          cleanEntry.leaveType = item.leaveType.trim().slice(0, 80);
        }
        if (item.leaveNoticeType === "advance" || item.leaveNoticeType === "emergency") {
          cleanEntry.leaveNoticeType = item.leaveNoticeType;
        }
      }
      if (status === "off") {
        cleanEntry.offType = DEFAULT_OFF_LABEL;
      }
      if (typeof item.checkInTime === "string" && item.checkInTime.trim()) {
        cleanEntry.checkInTime = item.checkInTime.trim().slice(0, 16);
      }
      if (typeof item.note === "string" && item.note.trim()) {
        cleanEntry.note = item.note.trim().slice(0, 200);
      }
      if (typeof item.checkedBy === "string" && item.checkedBy.trim()) {
        cleanEntry.checkedBy = item.checkedBy.trim().slice(0, 128);
      }
      if (typeof item.updatedAt === "string" && item.updatedAt.trim()) {
        cleanEntry.updatedAt = item.updatedAt.trim().slice(0, 64);
      }

      sanitizedEntries[empId] = cleanEntry;
    }
  }

  const docObj: DailyAttendanceDoc = {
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

export function loadCachedDailyAttendance(dateYmd: string): DailyAttendanceDoc | null {
  if (typeof window === "undefined") return null;
  const safeDate = getSafeDateYmd(dateYmd);
  try {
    const raw = window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${safeDate}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DailyAttendanceDoc>;
    return normalizeDailyAttendanceDoc(safeDate, parsed);
  } catch {
    return null;
  }
}

function saveCachedDailyAttendance(record: DailyAttendanceDoc): void {
  scheduleLocalStorageJsonWrite(`${STORAGE_KEY_PREFIX}${record.dateYmd}`, () => record);
}

export function subscribeDailyAttendance(
  dateYmd: string,
  onUpdate: (docData: DailyAttendanceDoc | null) => void,
  onError?: (error: unknown) => void
): () => void {
  const safeDate = getSafeDateYmd(dateYmd);
  try {
    const docRef = doc(db, WMS_DAILY_ATTENDANCE_COLLECTION, safeDate);

    return onSnapshot(
      docRef,
      (snapshot) => {
        if (!snapshot.exists()) {
          onUpdate(null);
          return;
        }
        const normalized = normalizeDailyAttendanceDoc(
          safeDate,
          snapshot.data() as Partial<DailyAttendanceDoc>
        );
        saveCachedDailyAttendance(normalized);
        onUpdate(normalized);
      },
      (error) => {
        try {
          handleFirestoreError(
            error,
            OperationType.GET,
            `${WMS_DAILY_ATTENDANCE_COLLECTION}/${safeDate}`
          );
        } catch (handledErr) {
          console.error("DailyAttendance subscription error:", handledErr);
        }
        onError?.(error);
      }
    );
  } catch (error) {
    try {
      handleFirestoreError(
        error,
        OperationType.GET,
        `${WMS_DAILY_ATTENDANCE_COLLECTION}/${safeDate}`
      );
    } catch (handledErr) {
      console.error("DailyAttendance subscription setup failed:", handledErr);
    }
    onError?.(error);
    return () => {};
  }
}

export async function fetchDailyAttendance(
  dateYmd: string
): Promise<DailyAttendanceDoc | null> {
  const safeDate = getSafeDateYmd(dateYmd);
  const docRef = doc(db, WMS_DAILY_ATTENDANCE_COLLECTION, safeDate);
  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      return loadCachedDailyAttendance(safeDate);
    }
    const normalized = normalizeDailyAttendanceDoc(
      safeDate,
      snap.data() as Partial<DailyAttendanceDoc>
    );
    saveCachedDailyAttendance(normalized);
    return normalized;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.GET,
      `${WMS_DAILY_ATTENDANCE_COLLECTION}/${safeDate}`
    );
    return loadCachedDailyAttendance(safeDate);
  }
}

const memoryAttendanceCache = new Map<string, DailyAttendanceDoc>();

export async function fetchMonthlyDailyAttendance(
  startYmd: string,
  endYmd: string
): Promise<Record<string, DailyAttendanceDoc>> {
  const safeStart = getSafeDateYmd(startYmd);
  const safeEnd = getSafeDateYmd(endYmd);
  const result: Record<string, DailyAttendanceDoc> = {};

  // Pre-seed from in-memory & localStorage cache for every date in range (up to 370 days / 1 full year)
  let cursor = safeStart;
  for (let i = 0; i < 370 && cursor <= safeEnd; i += 1) {
    const cached = memoryAttendanceCache.get(cursor) ?? loadCachedDailyAttendance(cursor);
    if (cached) {
      result[cursor] = cached;
    }
    cursor = addDaysToYmd(cursor, 1);
  }

  try {
    const q = query(
      collection(db, WMS_DAILY_ATTENDANCE_COLLECTION),
      where("dateYmd", ">=", safeStart),
      where("dateYmd", "<=", safeEnd),
      limit(400)
    );
    const snap = await getDocs(q);
    const fetchedDocs: DailyAttendanceDoc[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Partial<DailyAttendanceDoc>;
      const docYmd = isValidYmd(String(data?.dateYmd || docSnap.id))
        ? String(data?.dateYmd || docSnap.id)
        : null;
      if (!docYmd) return;
      const normalized = normalizeDailyAttendanceDoc(docYmd, data);
      memoryAttendanceCache.set(docYmd, normalized);
      result[docYmd] = normalized;
      fetchedDocs.push(normalized);
    });

    // Only write the newest 14 fetched dates into localStorage so full-year queries never fill 5 MB browser quota
    fetchedDocs
      .sort((a, b) => b.dateYmd.localeCompare(a.dateYmd))
      .slice(0, 14)
      .forEach((docItem) => saveCachedDailyAttendance(docItem));
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.LIST,
      `${WMS_DAILY_ATTENDANCE_COLLECTION}:${safeStart}_${safeEnd}`
    );
  }

  return result;
}

export async function saveDailyAttendance(
  record: DailyAttendanceDoc
): Promise<DailyAttendanceDoc> {
  const normalized = normalizeDailyAttendanceDoc(record.dateYmd, {
    ...record,
    updatedAt: new Date().toISOString(),
  });
  memoryAttendanceCache.set(normalized.dateYmd, normalized);
  saveCachedDailyAttendance(normalized);

  try {
    await setDoc(doc(db, WMS_DAILY_ATTENDANCE_COLLECTION, normalized.id), normalized);
    return normalized;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `${WMS_DAILY_ATTENDANCE_COLLECTION}/${normalized.id}`
    );
    throw error;
  }
}

export function sanitizeCustomLeaveTypes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const defaultSet = new Set(DEFAULT_LEAVE_TYPES);
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of raw) {
    if (typeof item !== "string") continue;
    const cleaned = item.trim().slice(0, 80);
    if (!cleaned || defaultSet.has(cleaned) || seen.has(cleaned)) continue;
    seen.add(cleaned);
    result.push(cleaned);
    if (result.length >= 100) break;
  }

  return result;
}

export function loadCachedCustomLeaveTypes(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_LEAVE_TYPES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return sanitizeCustomLeaveTypes(parsed);
  } catch {
    return [];
  }
}

function saveCachedCustomLeaveTypes(types: string[]): void {
  scheduleLocalStorageJsonWrite(CUSTOM_LEAVE_TYPES_STORAGE_KEY, () => types);
}

export function subscribeCustomLeaveTypes(
  onUpdate: (customLeaveTypes: string[]) => void,
  onError?: (error: unknown) => void
): () => void {
  try {
    const docRef = doc(db, WMS_ATTENDANCE_SETTINGS_COLLECTION, LEAVE_TYPES_CONFIG_DOC_ID);

    return onSnapshot(
      docRef,
      (snapshot) => {
        if (!snapshot.exists()) {
          onUpdate([]);
          return;
        }
        const data = snapshot.data() as Partial<AttendanceLeaveTypeConfigDoc>;
        const sanitized = sanitizeCustomLeaveTypes(data?.customLeaveTypes);
        saveCachedCustomLeaveTypes(sanitized);
        onUpdate(sanitized);
      },
      (error) => {
        try {
          handleFirestoreError(
            error,
            OperationType.GET,
            `${WMS_ATTENDANCE_SETTINGS_COLLECTION}/${LEAVE_TYPES_CONFIG_DOC_ID}`
          );
        } catch (handledErr) {
          console.error("CustomLeaveTypes subscription error:", handledErr);
        }
        onError?.(error);
      }
    );
  } catch (error) {
    try {
      handleFirestoreError(
        error,
        OperationType.GET,
        `${WMS_ATTENDANCE_SETTINGS_COLLECTION}/${LEAVE_TYPES_CONFIG_DOC_ID}`
      );
    } catch (handledErr) {
      console.error("CustomLeaveTypes subscription setup failed:", handledErr);
    }
    onError?.(error);
    return () => {};
  }
}

export async function saveCustomLeaveTypes(
  customLeaveTypes: string[],
  updatedBy?: string
): Promise<string[]> {
  const sanitized = sanitizeCustomLeaveTypes(customLeaveTypes);
  saveCachedCustomLeaveTypes(sanitized);

  const payload: AttendanceLeaveTypeConfigDoc = {
    id: LEAVE_TYPES_CONFIG_DOC_ID,
    customLeaveTypes: sanitized,
    updatedAt: new Date().toISOString(),
  };

  if (updatedBy && updatedBy.trim()) {
    payload.updatedBy = updatedBy.trim().slice(0, 128);
  }

  try {
    await setDoc(
      doc(db, WMS_ATTENDANCE_SETTINGS_COLLECTION, LEAVE_TYPES_CONFIG_DOC_ID),
      payload
    );
    return sanitized;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `${WMS_ATTENDANCE_SETTINGS_COLLECTION}/${LEAVE_TYPES_CONFIG_DOC_ID}`
    );
    throw error;
  }
}

