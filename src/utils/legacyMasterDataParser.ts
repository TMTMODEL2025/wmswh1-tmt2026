/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Employee,
  EMPLOYEE_GRADES,
  EmployeeGrade,
  Vehicle,
} from "../types/officer";
import { normalizeDepartmentName } from "../data/officerData";
import { resolveEmployeeAllowedSections } from "./sectionPermissions";
import { resolveVehicleType } from "./vehicleHelpers";

export interface FirestoreRestDocument {
  name?: string;
  fields?: Record<string, Record<string, unknown>>;
}

export interface FirestoreRestListResponse {
  documents?: FirestoreRestDocument[];
  nextPageToken?: string;
}

const VALID_WORK_SHIFTS = new Set(["day", "night"]);
const VALID_ACTIVE_STATUSES = new Set(["Active", "Inactive"]);
const MAX_PHOTO_URL_CHARS = 350000;

export function sanitizeFirestoreDocId(id: string): string {
  const cleaned = String(id || "")
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, "_")
    .slice(0, 128);
  return cleaned || `ID_${Date.now()}`;
}

export function decodeFirestoreRestValue(
  val: Record<string, unknown> | undefined
): unknown {
  if (!val || typeof val !== "object") return undefined;
  if ("stringValue" in val) return String(val.stringValue ?? "");
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("nullValue" in val) return null;
  if ("timestampValue" in val) return String(val.timestampValue ?? "");
  if ("arrayValue" in val) {
    const arr =
      (val.arrayValue as { values?: Record<string, unknown>[] })?.values || [];
    return arr.map((item) => decodeFirestoreRestValue(item));
  }
  if ("mapValue" in val) {
    const fields =
      (val.mapValue as { fields?: Record<string, Record<string, unknown>> })
        ?.fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      const decoded = decodeFirestoreRestValue(v);
      if (decoded !== undefined) {
        out[k] = decoded;
      }
    }
    return out;
  }
  return undefined;
}

export function extractDocIdFromRestName(name?: string): string {
  if (!name) return "";
  const parts = name.split("/");
  return decodeURIComponent(parts[parts.length - 1] || "");
}

export function decodeFirestoreRestDocument(
  docObj: FirestoreRestDocument
): { docId: string; data: Record<string, unknown> } | null {
  if (!docObj || !docObj.fields) return null;
  const docId = extractDocIdFromRestName(docObj.name);
  const data: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(docObj.fields)) {
    const decoded = decodeFirestoreRestValue(val);
    if (decoded !== undefined) {
      data[key] = decoded;
    }
  }
  return { docId, data };
}

export function stripUndefinedDeep<T>(obj: T): T {
  if (Array.isArray(obj)) {
    return obj
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (obj !== null && typeof obj === "object") {
    const cleaned: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      if (value !== undefined) {
        cleaned[key] = stripUndefinedDeep(value);
      }
    }
    return cleaned as T;
  }
  return obj;
}

/**
 * Builds a strictly READ-ONLY Firestore REST GET URL for listing a collection
 * with pagination support.
 */
export function buildLegacyCollectionGetUrl(params: {
  projectId: string;
  databaseId: string;
  collectionName: "wms_employees" | "wms_vehicles";
  pageSize?: number;
  pageToken?: string;
}): string {
  const { projectId, databaseId, collectionName, pageSize = 300, pageToken } = params;
  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/${encodeURIComponent(
    collectionName
  )}`;
  const search = new URLSearchParams();
  search.set("pageSize", String(Math.max(1, Math.min(1000, pageSize))));
  if (pageToken) {
    search.set("pageToken", pageToken);
  }
  return `${base}?${search.toString()}`;
}

/**
 * Normalizes and validates a decoded legacy employee record so it strictly conforms
 * to `tmt-wms-admin.rules` (`isValidWmsEmployee`).
 */
export function sanitizeLegacyEmployeeForAdmin(
  raw: Record<string, unknown>,
  fallbackDocId: string
): { docId: string; record: Employee; droppedOversizedPhoto: boolean } | null {
  const employeeIdRaw = String(raw.employeeId || fallbackDocId || "")
    .trim()
    .toUpperCase()
    .slice(0, 64);
  if (!employeeIdRaw) return null;

  const docId = sanitizeFirestoreDocId(employeeIdRaw);
  const employeeName = String(raw.employeeName || employeeIdRaw)
    .trim()
    .slice(0, 128);
  const role = String(raw.role || "Operator")
    .trim()
    .slice(0, 32) as Employee["role"];
  const employmentStatus: Employee["employmentStatus"] =
    raw.employmentStatus === "Inactive" ? "Inactive" : "Active";

  const rawGrade =
    typeof raw.employeeGrade === "string"
      ? raw.employeeGrade.trim().toUpperCase()
      : "";
  const validGrade = (EMPLOYEE_GRADES as readonly string[]).includes(rawGrade)
    ? (rawGrade as EmployeeGrade)
    : undefined;

  const rawWorkShift =
    typeof raw.workShift === "string" ? raw.workShift.trim().toLowerCase() : "";
  const validWorkShift = VALID_WORK_SHIFTS.has(rawWorkShift)
    ? (rawWorkShift as "day" | "night")
    : undefined;

  let photoUrl: string | undefined;
  let droppedOversizedPhoto = false;
  if (typeof raw.photoUrl === "string" && raw.photoUrl.length > 0) {
    if (raw.photoUrl.length <= MAX_PHOTO_URL_CHARS) {
      photoUrl = raw.photoUrl;
    } else {
      droppedOversizedPhoto = true;
    }
  }

  const normalizedDepartment =
    normalizeDepartmentName(String(raw.department || "")) || "-";

  // Copy extra fields safely while replacing rule-checked fields with validated values
  const cloned = { ...raw };
  delete cloned.photoUrl;
  delete cloned.employeeGrade;
  delete cloned.workShift;

  const baseEmployee: Employee = {
    ...(cloned as Partial<Employee>),
    id: docId,
    employeeId: employeeIdRaw,
    employeeName,
    department: normalizedDepartment,
    jobPosition: String(raw.jobPosition || "-"),
    role,
    phoneNumber: String(raw.phoneNumber || ""),
    employmentStatus,
    createdAt: String(raw.createdAt || ""),
    updatedAt: String(raw.updatedAt || ""),
  };

  if (validGrade) {
    baseEmployee.employeeGrade = validGrade;
  }
  if (validWorkShift) {
    baseEmployee.workShift = validWorkShift;
  }
  if (photoUrl) {
    baseEmployee.photoUrl = photoUrl;
  }

  const allowedSections = resolveEmployeeAllowedSections(baseEmployee).slice(
    0,
    10
  );
  baseEmployee.allowedSections = allowedSections;

  return {
    docId,
    record: stripUndefinedDeep(baseEmployee),
    droppedOversizedPhoto,
  };
}

/**
 * Normalizes and validates a decoded legacy vehicle record so it strictly conforms
 * to `tmt-wms-admin.rules` (`isValidWmsVehicle`).
 */
export function sanitizeLegacyVehicleForAdmin(
  raw: Record<string, unknown>,
  fallbackDocId: string
): { docId: string; record: Vehicle } | null {
  const vehicleIdRaw = String(raw.vehicleId || raw.number || fallbackDocId || "")
    .trim()
    .toUpperCase()
    .slice(0, 64);
  if (!vehicleIdRaw) return null;

  const docId = sanitizeFirestoreDocId(vehicleIdRaw);
  const resolvedType = resolveVehicleType({
    ...(raw as Partial<Vehicle>),
    vehicleId: vehicleIdRaw,
    vehicleType: (raw.vehicleType as Vehicle["vehicleType"]) || "Forklift",
  });
  const vehicleType = String(resolvedType || "Forklift").slice(
    0,
    32
  ) as Vehicle["vehicleType"];

  const activeStatus: Vehicle["activeStatus"] = VALID_ACTIVE_STATUSES.has(
    String(raw.activeStatus || "")
  )
    ? (String(raw.activeStatus) as Vehicle["activeStatus"])
    : "Active";

  const operationalStatus = String(raw.operationalStatus || "Available")
    .trim()
    .slice(0, 32) as Vehicle["operationalStatus"];

  const description = String(raw.description || "").slice(0, 256);
  const registrationNumber = String(
    raw.registrationNumber || `TMT-${vehicleIdRaw}`
  ).slice(0, 64);
  const department = (
    normalizeDepartmentName(String(raw.department || "")) || "MH"
  ).slice(0, 128);

  const cloned = { ...raw };
  delete cloned.capacityTon;
  delete cloned.engineType;

  const rawCapacity =
    typeof raw.capacityTon === "number"
      ? raw.capacityTon
      : typeof raw.capacityTon === "string" && raw.capacityTon.trim() !== ""
      ? Number(raw.capacityTon)
      : undefined;
  const validCapacityTon =
    typeof rawCapacity === "number" &&
    Number.isFinite(rawCapacity) &&
    rawCapacity >= 0 &&
    rawCapacity <= 1000
      ? rawCapacity
      : undefined;

  const rawEngineType =
    typeof raw.engineType === "string" && raw.engineType.trim() !== ""
      ? raw.engineType.trim().slice(0, 128)
      : undefined;

  const normalized: Vehicle = {
    ...(cloned as Partial<Vehicle>),
    id: docId,
    vehicleId: vehicleIdRaw,
    number: String(raw.number || vehicleIdRaw).slice(0, 64),
    vehicleType,
    type:
      vehicleType === "ElectricTractor"
        ? `หัวลากไฟฟ้า ${validCapacityTon ? `${validCapacityTon}T` : ""}`.trim()
        : String(raw.type || vehicleType),
    description,
    registrationNumber,
    activeStatus,
    operationalStatus,
    department,
    status:
      (raw.status as Vehicle["status"]) ||
      (operationalStatus === "Maintenance"
        ? "Maintenance"
        : activeStatus === "Inactive"
        ? "Inactive"
        : "Available"),
    createdAt: String(raw.createdAt || ""),
    updatedAt: String(raw.updatedAt || ""),
  };

  if (validCapacityTon !== undefined) {
    normalized.capacityTon = validCapacityTon;
  }
  if (rawEngineType !== undefined) {
    normalized.engineType = rawEngineType as Vehicle["engineType"];
  }

  return {
    docId,
    record: stripUndefinedDeep(normalized),
  };
}
