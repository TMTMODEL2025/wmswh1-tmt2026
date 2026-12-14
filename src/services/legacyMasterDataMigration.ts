/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Strictly READ-ONLY one-click importer that copies ONLY:
 *   1. `wms_employees` (พนักงาน)
 *   2. `wms_vehicles`  (รายชื่อรถ)
 * from the legacy backup Firebase project (`winter-planet-qdzmz`)
 * into the new isolated Admin Firebase project (`tmt-wms-admin`).
 *
 * SAFETY GUARANTEE:
 * - Only HTTP GET requests are ever sent to `winter-planet-qdzmz`.
 * - Zero writes, zero deletes, zero SDK connections are made to `winter-planet-qdzmz`.
 */

import { doc, setDoc, writeBatch } from "firebase/firestore";
import { dbAdmin } from "./firebase";
import {
  WMS_EMPLOYEES_COLLECTION,
  WMS_VEHICLES_COLLECTION,
  fetchWmsEmployeesOnce,
  fetchWmsVehiclesOnce,
} from "./authWorkforceService";
import {
  FirestoreRestListResponse,
  buildLegacyCollectionGetUrl,
  decodeFirestoreRestDocument,
  sanitizeLegacyEmployeeForAdmin,
  sanitizeLegacyVehicleForAdmin,
} from "../utils/legacyMasterDataParser";

const LEGACY_BACKUP_PROJECT_ID = "winter-planet-qdzmz";
const LEGACY_BACKUP_DATABASE_ID =
  "ai-studio-remixtmtwmswareh-7d0f7add-9811-478f-92f1-4628735ba81d";

export interface LegacyMasterMigrationProgress {
  phase:
    | "reading_employees"
    | "reading_vehicles"
    | "writing_employees"
    | "writing_vehicles"
    | "refreshing"
    | "done";
  message: string;
  employeesFound: number;
  employeesWritten: number;
  vehiclesFound: number;
  vehiclesWritten: number;
}

export interface LegacyMasterMigrationResult {
  success: boolean;
  employeesFound: number;
  employeesWritten: number;
  vehiclesFound: number;
  vehiclesWritten: number;
  droppedOversizedPhotos: number;
  skippedRecords: string[];
  error?: string;
}

function isPermissionDeniedError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || "").toLowerCase();
  const msg = String((err as Error)?.message || err || "").toLowerCase();
  return (
    code.includes("permission-denied") ||
    msg.includes("missing or insufficient permissions") ||
    msg.includes("permission_denied") ||
    msg.includes("403")
  );
}

/**
 * Strictly READ-ONLY HTTP GET pagination reader against the legacy Firestore database.
 */
async function fetchLegacyCollectionReadOnly(
  collectionName: "wms_employees" | "wms_vehicles"
): Promise<Array<{ docId: string; data: Record<string, unknown> }>> {
  const results: Array<{ docId: string; data: Record<string, unknown> }> = [];
  let pageToken: string | undefined;
  let guardPages = 0;

  while (guardPages < 30) {
    guardPages += 1;
    const url = buildLegacyCollectionGetUrl({
      projectId: LEGACY_BACKUP_PROJECT_ID,
      databaseId: LEGACY_BACKUP_DATABASE_ID,
      collectionName,
      pageSize: 300,
      pageToken,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let response: Response;
    try {
      response = await fetch(url, {
        method: "GET",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      if (response.status === 403) {
        throw new Error(
          `ไม่ได้รับสิทธิ์อ่านข้อมูล ${collectionName} จากฐานข้อมูลเดิม (${LEGACY_BACKUP_PROJECT_ID})`
        );
      }
      throw new Error(
        `ไม่สามารถอ่านข้อมูล ${collectionName} จากฐานข้อมูลเดิมได้ (HTTP ${response.status})`
      );
    }

    const json = (await response.json()) as FirestoreRestListResponse;
    const docs = Array.isArray(json.documents) ? json.documents : [];
    for (const rawDoc of docs) {
      const decoded = decodeFirestoreRestDocument(rawDoc);
      if (decoded) {
        results.push(decoded);
      }
    }

    if (!json.nextPageToken) {
      break;
    }
    pageToken = json.nextPageToken;
  }

  return results;
}

async function writeRecordsInSafeBatches<T extends Record<string, unknown>>(params: {
  collectionName: "wms_employees" | "wms_vehicles";
  entries: Array<{ docId: string; record: T }>;
  batchSize?: number;
  onBatchWritten?: (writtenSoFar: number) => void;
}): Promise<{ written: number; skipped: string[] }> {
  const { collectionName, entries, batchSize = 15, onBatchWritten } = params;
  let written = 0;
  const skipped: string[] = [];

  for (let i = 0; i < entries.length; i += batchSize) {
    const chunk = entries.slice(i, i + batchSize);
    try {
      const batch = writeBatch(dbAdmin);
      for (const item of chunk) {
        batch.set(
          doc(dbAdmin, collectionName, item.docId),
          item.record,
          { merge: true }
        );
      }
      await batch.commit();
      written += chunk.length;
      onBatchWritten?.(written);
    } catch (batchErr) {
      if (isPermissionDeniedError(batchErr)) {
        throw new Error(
          "ฐานข้อมูลใหม่ (tmt-wms-admin) ยังปฏิเสธการเขียนข้อมูล — กรุณาคัดลอกไฟล์ firestore-rules/tmt-wms-admin.rules ไปวางใน Firebase Console → Firestore Database → Rules แล้วกด Publish ก่อนครับ"
        );
      }
      // Fallback: write documents individually so 1 malformed/oversized doc never blocks the rest
      for (const item of chunk) {
        try {
          await setDoc(
            doc(dbAdmin, collectionName, item.docId),
            item.record,
            { merge: true }
          );
          written += 1;
          onBatchWritten?.(written);
        } catch (singleErr) {
          if (isPermissionDeniedError(singleErr)) {
            throw new Error(
              "ฐานข้อมูลใหม่ (tmt-wms-admin) ยังปฏิเสธการเขียนข้อมูล — กรุณาตรวจสอบว่าได้กด Publish ไฟล์ firestore-rules/tmt-wms-admin.rules ใน Firebase Console แล้วหรือยัง"
            );
          }
          skipped.push(`${collectionName}/${item.docId}`);
        }
      }
    }
  }

  return { written, skipped };
}

/**
 * Copies ONLY `wms_employees` and `wms_vehicles` from legacy backup `winter-planet-qdzmz`
 * (strictly read-only HTTP GET) into the new `tmt-wms-admin` database.
 */
export async function migrateLegacyEmployeesAndVehiclesToAdmin(
  onProgress?: (progress: LegacyMasterMigrationProgress) => void
): Promise<LegacyMasterMigrationResult> {
  const progress: LegacyMasterMigrationProgress = {
    phase: "reading_employees",
    message: "กำลังอ่านรายชื่อพนักงานจากฐานข้อมูลเดิม (อ่านอย่างเดียว)...",
    employeesFound: 0,
    employeesWritten: 0,
    vehiclesFound: 0,
    vehiclesWritten: 0,
  };
  onProgress?.({ ...progress });

  try {
    // 1. Read employees (strictly HTTP GET)
    const rawEmployees = await fetchLegacyCollectionReadOnly(
      WMS_EMPLOYEES_COLLECTION
    );
    let droppedOversizedPhotos = 0;
    const sanitizedEmployees: Array<{
      docId: string;
      record: Record<string, unknown>;
    }> = [];

    for (const item of rawEmployees) {
      const cleaned = sanitizeLegacyEmployeeForAdmin(item.data, item.docId);
      if (cleaned) {
        if (cleaned.droppedOversizedPhoto) {
          droppedOversizedPhotos += 1;
        }
        sanitizedEmployees.push({
          docId: cleaned.docId,
          record: cleaned.record as unknown as Record<string, unknown>,
        });
      }
    }

    progress.employeesFound = sanitizedEmployees.length;
    progress.phase = "reading_vehicles";
    progress.message = `พบพนักงาน ${sanitizedEmployees.length} คน — กำลังอ่านรายชื่อรถจากฐานข้อมูลเดิม...`;
    onProgress?.({ ...progress });

    // 2. Read vehicles (strictly HTTP GET)
    const rawVehicles = await fetchLegacyCollectionReadOnly(
      WMS_VEHICLES_COLLECTION
    );
    const sanitizedVehicles: Array<{
      docId: string;
      record: Record<string, unknown>;
    }> = [];

    for (const item of rawVehicles) {
      const cleaned = sanitizeLegacyVehicleForAdmin(item.data, item.docId);
      if (cleaned) {
        sanitizedVehicles.push({
          docId: cleaned.docId,
          record: cleaned.record as unknown as Record<string, unknown>,
        });
      }
    }

    progress.vehiclesFound = sanitizedVehicles.length;

    if (sanitizedEmployees.length === 0 && sanitizedVehicles.length === 0) {
      return {
        success: false,
        employeesFound: 0,
        employeesWritten: 0,
        vehiclesFound: 0,
        vehiclesWritten: 0,
        droppedOversizedPhotos: 0,
        skippedRecords: [],
        error: "ไม่พบข้อมูลพนักงานหรือรายชื่อรถในฐานข้อมูลเดิม",
      };
    }

    // 3. Write employees to new `tmt-wms-admin`
    progress.phase = "writing_employees";
    progress.message = `กำลังบันทึกรายชื่อพนักงาน 0 / ${sanitizedEmployees.length} คน ลง tmt-wms-admin...`;
    onProgress?.({ ...progress });

    const empWrite = await writeRecordsInSafeBatches({
      collectionName: WMS_EMPLOYEES_COLLECTION,
      entries: sanitizedEmployees,
      batchSize: 15,
      onBatchWritten: (written) => {
        progress.employeesWritten = written;
        progress.message = `กำลังบันทึกรายชื่อพนักงาน ${written} / ${sanitizedEmployees.length} คน ลง tmt-wms-admin...`;
        onProgress?.({ ...progress });
      },
    });

    // 4. Write vehicles to new `tmt-wms-admin`
    progress.phase = "writing_vehicles";
    progress.message = `กำลังบันทึกรายชื่อรถ 0 / ${sanitizedVehicles.length} คัน ลง tmt-wms-admin...`;
    onProgress?.({ ...progress });

    const vehWrite = await writeRecordsInSafeBatches({
      collectionName: WMS_VEHICLES_COLLECTION,
      entries: sanitizedVehicles,
      batchSize: 25,
      onBatchWritten: (written) => {
        progress.vehiclesWritten = written;
        progress.message = `กำลังบันทึกรายชื่อรถ ${written} / ${sanitizedVehicles.length} คัน ลง tmt-wms-admin...`;
        onProgress?.({ ...progress });
      },
    });

    // 5. Refresh live app caches & subscribers from `tmt-wms-admin`
    progress.phase = "refreshing";
    progress.message = "กำลังอัปเดตข้อมูลเข้าสู่ระบบ...";
    onProgress?.({ ...progress });

    await Promise.allSettled([
      fetchWmsEmployeesOnce(),
      fetchWmsVehiclesOnce(true),
    ]);

    progress.phase = "done";
    progress.employeesWritten = empWrite.written;
    progress.vehiclesWritten = vehWrite.written;
    progress.message = `ดึงข้อมูลสำเร็จ! พนักงาน ${empWrite.written} คน และรายชื่อรถ ${vehWrite.written} คัน`;
    onProgress?.({ ...progress });

    return {
      success: true,
      employeesFound: sanitizedEmployees.length,
      employeesWritten: empWrite.written,
      vehiclesFound: sanitizedVehicles.length,
      vehiclesWritten: vehWrite.written,
      droppedOversizedPhotos,
      skippedRecords: [...empWrite.skipped, ...vehWrite.skipped],
    };
  } catch (err) {
    const errorMessage =
      err instanceof Error
        ? err.message
        : "เกิดข้อผิดพลาดระหว่างดึงข้อมูลจากฐานข้อมูลเดิม";
    return {
      success: false,
      employeesFound: progress.employeesFound,
      employeesWritten: progress.employeesWritten,
      vehiclesFound: progress.vehiclesFound,
      vehiclesWritten: progress.vehiclesWritten,
      droppedOversizedPhotos: 0,
      skippedRecords: [],
      error: errorMessage,
    };
  }
}
