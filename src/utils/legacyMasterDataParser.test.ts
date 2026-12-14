import test from "node:test";
import assert from "node:assert/strict";
import {
  buildLegacyCollectionGetUrl,
  decodeFirestoreRestDocument,
  sanitizeLegacyEmployeeForAdmin,
  sanitizeLegacyVehicleForAdmin,
} from "./legacyMasterDataParser";

test("buildLegacyCollectionGetUrl builds read-only GET URL with pagination token", () => {
  const url = buildLegacyCollectionGetUrl({
    projectId: "winter-planet-qdzmz",
    databaseId: "ai-studio-remixtmtwmswareh-7d0f7add-9811-478f-92f1-4628735ba81d",
    collectionName: "wms_employees",
    pageSize: 300,
    pageToken: "abc123",
  });
  assert.ok(
    url.startsWith(
      "https://firestore.googleapis.com/v1/projects/winter-planet-qdzmz/databases/ai-studio-remixtmtwmswareh-7d0f7add-9811-478f-92f1-4628735ba81d/documents/wms_employees?"
    )
  );
  assert.ok(url.includes("pageSize=300"));
  assert.ok(url.includes("pageToken=abc123"));
});

test("decodeFirestoreRestDocument decodes strings, numbers, booleans, arrays, and maps", () => {
  const decoded = decodeFirestoreRestDocument({
    name: "projects/winter-planet-qdzmz/databases/db/documents/wms_employees/66110003",
    fields: {
      employeeId: { stringValue: "66110003" },
      employeeName: { stringValue: "สมชาย ใจดี" },
      role: { stringValue: "Supervisor" },
      employmentStatus: { stringValue: "Active" },
      allowedSections: {
        arrayValue: {
          values: [{ stringValue: "admin_hr" }, { stringValue: "fleet" }],
        },
      },
      meta: {
        mapValue: {
          fields: {
            level: { integerValue: "3" },
            verified: { booleanValue: true },
          },
        },
      },
    },
  });

  assert.ok(decoded);
  assert.equal(decoded.docId, "66110003");
  assert.equal(decoded.data.employeeName, "สมชาย ใจดี");
  assert.deepEqual(decoded.data.allowedSections, ["admin_hr", "fleet"]);
  assert.deepEqual(decoded.data.meta, { level: 3, verified: true });
});

test("sanitizeLegacyEmployeeForAdmin enforces tmt-wms-admin.rules bounds and drops oversized photos", () => {
  const oversizedPhoto = "data:image/jpeg;base64," + "A".repeat(360000);
  const result = sanitizeLegacyEmployeeForAdmin(
    {
      employeeId: " 66110003 ",
      employeeName: "สมชาย ใจดี",
      department: "Admin & Incoming",
      role: "Manager",
      employmentStatus: "Active",
      employeeGrade: "INVALID_GRADE",
      workShift: "evening",
      photoUrl: oversizedPhoto,
    },
    "66110003"
  );

  assert.ok(result);
  assert.equal(result.docId, "66110003");
  assert.equal(result.record.employeeId, "66110003");
  assert.equal(result.record.department, "A&I");
  assert.equal(result.record.employeeGrade, undefined);
  assert.equal(result.record.workShift, undefined);
  assert.equal(result.record.photoUrl, undefined);
  assert.equal(result.droppedOversizedPhoto, true);
  assert.ok(Array.isArray(result.record.allowedSections));
  assert.ok(result.record.allowedSections!.length <= 10);
});

test("sanitizeLegacyEmployeeForAdmin preserves valid photoUrl, grade, and workShift", () => {
  const smallPhoto = "data:image/jpeg;base64,abc123";
  const result = sanitizeLegacyEmployeeForAdmin(
    {
      employeeId: "65001122",
      employeeName: "วิชัย ทดสอบ",
      department: "MH",
      role: "Forklift Driver",
      employmentStatus: "Active",
      employeeGrade: "g4",
      workShift: "night",
      photoUrl: smallPhoto,
    },
    "65001122"
  );

  assert.ok(result);
  assert.equal(result.record.employeeGrade, "G4");
  assert.equal(result.record.workShift, "night");
  assert.equal(result.record.photoUrl, smallPhoto);
  assert.equal(result.droppedOversizedPhoto, false);
});

test("sanitizeLegacyVehicleForAdmin enforces tmt-wms-admin.rules bounds for vehicles", () => {
  const result = sanitizeLegacyVehicleForAdmin(
    {
      vehicleId: "FL-09",
      vehicleType: "Forklift",
      activeStatus: "Active",
      operationalStatus: "Available",
      department: "Material Handling - Fleet",
      capacityTon: 5.5,
      engineType: "Electric (Lithium)",
    },
    "FL-09"
  );

  assert.ok(result);
  assert.equal(result.docId, "FL-09");
  assert.equal(result.record.vehicleId, "FL-09");
  assert.equal(result.record.department, "MH");
  assert.equal(result.record.capacityTon, 5.5);
  assert.equal(result.record.activeStatus, "Active");
  assert.equal(result.record.operationalStatus, "Available");
});
