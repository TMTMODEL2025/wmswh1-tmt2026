/**
 * Pure 3D Overflow Skid (แคร่เสริมชั่วคราว — ขอบถนน) parsing & roadside alignment math.
 * Decoupled from Firebase/Three.js so it can be unit-tested cleanly via node:test.
 */

export type OverflowBuildingId3D = "E9" | "H2" | "F" | "E10";

export interface ParsedOverflowLocation3D {
  buildingId: OverflowBuildingId3D;
  gateId: string; // "H" for all Building H* overflow codes, or "E9" | "F" | "E10"
  rowId: "OV";
  slotNumber: number; // 1..99
  basketCode: string; // e.g. "H-OV01", "E9-OV01", "F-OV01", "E10-OV01"
  layer: 1;
  canonicalLocation: string; // e.g. "H-OV01"
  isOverflow: true;
}

export interface OverflowPlacement3D {
  basketCode: string;
  slotNumber: number;
  slotIndex: number;
  worldX: number;
  worldZ: number;
  /** Y rotation in radians so the A-frame head (local -X) faces baskets and open tip (local +X) faces road */
  rotationY: number;
}

export interface OverflowZoneBounds3D {
  centerX: number;
  centerZ: number;
  widthX: number;
  lengthZ: number;
  /** Direction (+1 or -1 on X) pointing toward the driving road */
  roadFacingSignX: 1 | -1;
}

// 3D Overflow Skid dimensions (1 world unit = 1 meter)
// Triangular A-frame 2.0m steel cradle rack placed perpendicular to the road:
// Head (A-frame backrest) faces the baskets; open twin-leg tip faces the road for forklift loading.
export const OVERFLOW_SKID_WIDTH_X = 2.86; // Rack length perpendicular to road (head-to-tip = E10_CRADLE_TOTAL_LENGTH_X)
export const OVERFLOW_SKID_LENGTH_Z = 1.44; // Rack width parallel to road (encloses 1.32m slit coil OD)
export const OVERFLOW_SKID_HEIGHT_Y = 1.96; // A-frame headboard peak height
export const OVERFLOW_SKID_PITCH_Z = 2.05; // Center-to-center spacing side-by-side along roadside line

/**
 * Parses temporary overflow skid barcodes into a unified 3D building coordinate.
 *
 * Key rule:
 * - ALL Building H overflow barcodes ("H-OV01", "H2-OV01", "H3-OV01", "H4-OV01", "อาคาร H3 OV01")
 *   map into a SINGLE unified roadside zone inside Building "H2" with canonical code "H-OV01".
 * - "E9-OV01" -> Building "E9" ("E9-OV01")
 * - "F-OV01", "F3-OV01" -> Building "F" ("F-OV01")
 * - "E10-OV01" -> Building "E10" ("E10-OV01")
 * - Returns null for non-overflow barcodes or unknown buildings (e.g. "I-OV01").
 */
export function parseOverflowBasketLocation3D(
  rawLocation?: string | null
): ParsedOverflowLocation3D | null {
  if (!rawLocation) return null;
  let cleaned = String(rawLocation).trim().toUpperCase();
  cleaned = cleaned.replace(/^อาคาร\s*/i, "").trim();
  if (!cleaned) return null;

  let buildingId: OverflowBuildingId3D | null = null;
  let gateId = "";
  let rest = "";

  if (/^E-?10(?![0-9])/.test(cleaned)) {
    buildingId = "E10";
    gateId = "E10";
    rest = cleaned.replace(/^E-?10\s*[-/_]?\s*/, "");
  } else if (/^E-?9(?![0-9])/.test(cleaned)) {
    buildingId = "E9";
    gateId = "E9";
    rest = cleaned.replace(/^E-?9\s*[-/_]?\s*/, "");
  } else if (/^H(?:\d+)?(?:\s*[-/_]\s*|\s*)OV/.test(cleaned)) {
    // H-OV01, H2-OV01, H3-OV01, H4-OV01, H3 OV01, HOV01 -> unified Building H2 roadside zone
    buildingId = "H2";
    gateId = "H";
    rest = cleaned.replace(/^H(?:\d+)?\s*[-/_]?\s*/, "");
  } else if (/^F(?:\d+)?(?:\s*[-/_]\s*|\s*)OV/.test(cleaned)) {
    buildingId = "F";
    gateId = "F";
    rest = cleaned.replace(/^F(?:\d+)?\s*[-/_]?\s*/, "");
  } else {
    return null;
  }

  const ovMatch = rest.match(
    /^OV\s*[-/_]?\s*(\d{1,2})(?:\s*[-/_]?\s*(?:L|LAYER|ชั้น)?[12])?$/i
  );
  if (!ovMatch) return null;

  const slotNumber = parseInt(ovMatch[1], 10);
  if (!Number.isFinite(slotNumber) || slotNumber < 1 || slotNumber > 99) {
    return null;
  }

  const padded = String(slotNumber).padStart(2, "0");
  const basketCode = `${gateId}-OV${padded}`;

  return {
    buildingId,
    gateId,
    rowId: "OV",
    slotNumber,
    basketCode,
    layer: 1,
    canonicalLocation: basketCode,
    isOverflow: true,
  };
}

/**
 * Maps a Master Space building ID ("H" | "F" | "E9" | "E10" | "I") to its 3D Building ID.
 */
export function mapMasterBuildingTo3D(
  masterBuildingId: string
): OverflowBuildingId3D | null {
  const clean = String(masterBuildingId || "").trim().toUpperCase();
  if (clean === "H" || clean === "H2" || clean === "H3" || clean === "H4") {
    return "H2";
  }
  if (clean === "E9" || clean === "F" || clean === "E10") {
    return clean;
  }
  return null;
}

/**
 * Computes clean sequential roadside world positions for triangular A-frame overflow racks.
 *
 * Orientation rule ("หันหัวแคร่ไปทางตะกร้า หันปลายแคร่มาทางถนน"):
 * - Local rack geometry has A-frame head at -X (-1.44) and open twin-leg tip at +X (+1.42).
 * - H2 (dual-road, baskets at +X, road at -X):
 *   worldX = halfCorridorX + 1.65 (5.20), rotationY = Math.PI
 *   -> A-frame head at +6.64 facing Gate H2 baskets (slot 01 left edge = 7.66),
 *   -> open tip at +3.78 facing central road (-X, road edge = 2.30).
 * - E9 / F (single-side, baskets at +X, exterior road at -X):
 *   worldX = -slabWidth / 2 + 1.65, rotationY = Math.PI
 *   -> A-frame head faces baskets (+X), open tip faces exterior road (-X).
 * - E10 (cradle building, ROW A racks at -X, center road at +X):
 *   worldX = -2.15, rotationY = 0
 *   -> A-frame head at -3.59 faces ROW A (-X), open tip at -0.73 faces center road (+X).
 */
export function computeRoadsideOverflowPlacements3D(params: {
  buildingId: OverflowBuildingId3D;
  codes: string[];
  slabWidth: number;
  halfCorridorX: number;
}): {
  placements: OverflowPlacement3D[];
  zoneBounds: OverflowZoneBounds3D | null;
  minRequiredSlabDepth: number;
} {
  const { buildingId, codes, slabWidth, halfCorridorX } = params;

  // Deduplicate & sort numerically by slotNumber (H-OV01, H-OV02, H-OV03...)
  const byCode = new Map<string, ParsedOverflowLocation3D>();
  for (const raw of codes) {
    const parsed = parseOverflowBasketLocation3D(raw);
    if (!parsed || parsed.buildingId !== buildingId) continue;
    if (!byCode.has(parsed.basketCode)) {
      byCode.set(parsed.basketCode, parsed);
    }
  }

  const ordered = Array.from(byCode.values()).sort(
    (a, b) => a.slotNumber - b.slotNumber
  );

  if (ordered.length === 0) {
    return {
      placements: [],
      zoneBounds: null,
      minRequiredSlabDepth: 0,
    };
  }

  let worldX: number;
  let rotationY: number;
  let roadFacingSignX: 1 | -1;

  if (buildingId === "H2") {
    // Gate H2 front edge: A-frame head toward +X baskets, open tip toward -X central road
    worldX = halfCorridorX + 1.65; // 3.55 + 1.65 = 5.20
    rotationY = Math.PI;
    roadFacingSignX = -1;
  } else if (buildingId === "E10") {
    // Left shoulder of E10 central road: A-frame head toward -X ROW A, open tip toward +X road
    worldX = -2.15;
    rotationY = 0;
    roadFacingSignX = 1;
  } else {
    // E9 & F: front edge inside slab: A-frame head toward +X baskets, open tip toward -X road
    worldX = -slabWidth / 2 + 1.65;
    rotationY = Math.PI;
    roadFacingSignX = -1;
  }

  const count = ordered.length;
  const totalLineSpanZ = (count - 1) * OVERFLOW_SKID_PITCH_Z;
  const startZ = -totalLineSpanZ / 2;

  const placements: OverflowPlacement3D[] = ordered.map((item, idx) => ({
    basketCode: item.basketCode,
    slotNumber: item.slotNumber,
    slotIndex: idx,
    worldX: Math.round(worldX * 1000) / 1000,
    worldZ: Math.round((startZ + idx * OVERFLOW_SKID_PITCH_Z) * 1000) / 1000,
    rotationY,
  }));

  const lengthZ = totalLineSpanZ + OVERFLOW_SKID_LENGTH_Z + 0.96;
  const zoneBounds: OverflowZoneBounds3D = {
    centerX: Math.round(worldX * 1000) / 1000,
    centerZ: 0,
    widthX: Math.round((OVERFLOW_SKID_WIDTH_X + 0.26) * 1000) / 1000,
    lengthZ: Math.round(lengthZ * 1000) / 1000,
    roadFacingSignX,
  };

  const minRequiredSlabDepth = Math.round((lengthZ + 2.8) * 1000) / 1000;

  return {
    placements,
    zoneBounds,
    minRequiredSlabDepth,
  };
}
