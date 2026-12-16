import React, { useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  Filter,
  Layers,
  PackageCheck,
  RotateCcw,
  Search,
  Ship,
  Trash2,
  TrendingUp,
  Truck,
  Upload,
  X,
} from "lucide-react";
import { CoilStockRecord } from "../services/coilDataService";
import {
  CoilInboundPlanItem,
  INBOUND_ALL_DOORS,
  InboundStackTier,
  SpaceAdequacyStatus,
  computeCoilInboundCapacityPlan,
  formatYmdToThaiDisplay,
  getRowCapacityForTier,
  mergeInboundPlanItems,
  parseZmmr010SheetRows,
  parseZmmr010Text,
  resolveInboundTransportInfo,
} from "../utils/coilInboundPlan";
import { showToast } from "../utils/swalUtils";

interface CoilInboundPlanViewProps {
  isThai: boolean;
  coilStock: CoilStockRecord[];
  inboundPlanItems: CoilInboundPlanItem[];
  baseSlotsPerRow: number;
  onSaveInboundPlanItems: (nextItems: CoilInboundPlanItem[]) => Promise<void>;
  isSaving?: boolean;
}

// ============================================================================
// Compact SAP Fiori Control Tokens (Aligned with TransportOperations)
// Note: `!text-[...]` is required because global CSS sets `button, input, select { font: inherit; }`
// ============================================================================
const FIORI_PANEL =
  "overflow-hidden rounded-[6px] border border-[#d9e0e5] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-[#1e3a5f] dark:bg-[#111e38]";
const FIORI_PANEL_HEADER =
  "flex flex-wrap items-center justify-between gap-2 border-b border-[#d9e0e5] bg-[#f7f9fb] px-3.5 py-2 dark:border-[#1e3a5f] dark:bg-[#0d1b33]";

const FIORI_BTN_BASE =
  "inline-flex h-[30px] items-center justify-center gap-1.5 rounded-[4px] border px-2.5 !text-[11.5px] font-semibold leading-none whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-45";
const FIORI_BTN_ORANGE = `${FIORI_BTN_BASE} border-orange-600 bg-orange-600 text-white hover:border-orange-700 hover:bg-orange-700`;
const FIORI_BTN_SUCCESS = `${FIORI_BTN_BASE} border-[#107e3e] bg-[#107e3e] text-white hover:border-[#0d6933] hover:bg-[#0d6933] dark:border-emerald-600 dark:bg-emerald-600 dark:hover:border-emerald-700 dark:hover:bg-emerald-700`;
const FIORI_BTN_SECONDARY = `${FIORI_BTN_BASE} border-[#b9c9d2] bg-white text-[#075985] hover:border-[#087eaf] hover:bg-[#edf7fb] dark:border-[#1e3a5f] dark:bg-[#0d1b33] dark:text-[#38bdf8] dark:hover:border-[#38bdf8] dark:hover:bg-[#152b4f]`;
const FIORI_BTN_DANGER_GHOST = `${FIORI_BTN_BASE} border-[#fca5a5] bg-white text-[#b91c1c] hover:border-[#ef4444] hover:bg-[#fee2e2] dark:border-[#7f1d1d] dark:bg-[#0d1b33] dark:text-[#fca5a5] dark:hover:border-[#ef4444] dark:hover:bg-[#3b121b]`;

const FIORI_BTN_COMPACT_BASE =
  "inline-flex h-[26px] items-center justify-center gap-1 rounded-[4px] border px-2 !text-[11px] font-semibold leading-none whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-45";
const FIORI_BTN_COMPACT_SECONDARY = `${FIORI_BTN_COMPACT_BASE} border-[#b9c9d2] bg-white text-[#075985] hover:border-[#087eaf] hover:bg-[#edf7fb] dark:border-[#1e3a5f] dark:bg-[#0d1b33] dark:text-[#38bdf8] dark:hover:border-[#38bdf8] dark:hover:bg-[#152b4f]`;

const FIORI_CONTROL_INPUT =
  "h-[30px] rounded-[4px] border border-[#b9c9d2] bg-white px-2.5 !text-[11.5px] font-medium text-[#1d2d3e] placeholder:text-slate-400 transition-colors focus:border-[#087eaf] focus:outline-none dark:border-[#1e3a5f] dark:bg-[#0c1930] dark:text-slate-100 dark:focus:border-[#38bdf8]";
const FIORI_CONTROL_SELECT = `${FIORI_CONTROL_INPUT} cursor-pointer`;

const formatNumber = (n: number, decimals = 0): string =>
  Number(n || 0).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

const formatTons = (kg: number): string => formatNumber((Number(kg) || 0) / 1000, 2);

function getStatusBadgeStyle(status: SpaceAdequacyStatus): {
  bg: string;
  text: string;
  bar: string;
  labelTh: string;
  labelEn: string;
} {
  if (status === "overflow") {
    return {
      bg: "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800",
      text: "text-[#bb0000] dark:text-rose-400",
      bar: "bg-rose-500",
      labelTh: "พื้นที่ไม่พอ",
      labelEn: "Overflow",
    };
  }
  if (status === "tight") {
    return {
      bg: "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800",
      text: "text-[#b45309] dark:text-amber-400",
      bar: "bg-amber-500",
      labelTh: "พื้นที่ใกล้เต็ม",
      labelEn: "Tight (>=85%)",
    };
  }
  return {
    bg: "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800",
    text: "text-[#107e3e] dark:text-emerald-400",
    bar: "bg-emerald-500",
    labelTh: "พื้นที่เพียงพอ",
    labelEn: "Sufficient",
  };
}

export const CoilInboundPlanView: React.FC<CoilInboundPlanViewProps> = ({
  isThai,
  coilStock,
  inboundPlanItems,
  baseSlotsPerRow,
  onSaveInboundPlanItems,
  isSaving = false,
}) => {
  // Simulation settings (default 4-tier matches getMaxCoilsPerRow used across CoilManagement & 3D Warehouse)
  const [stackTier, setStackTier] = useState<InboundStackTier>(4);
  const [plannedDailyOutbound, setPlannedDailyOutbound] = useState<number>(0);
  const [deductStagedCoils, setDeductStagedCoils] = useState<boolean>(false);
  const [customCapacityInput, setCustomCapacityInput] = useState<string>("");

  // Filters
  const [selectedDateFilter, setSelectedDateFilter] = useState<string>("ALL");
  const [selectedVendorFilter, setSelectedVendorFilter] = useState<string>("ALL");
  const [selectedTransportFilter, setSelectedTransportFilter] = useState<string>("ALL");
  const [selectedArrivalFilter, setSelectedArrivalFilter] = useState<
    "ALL" | "pending" | "received"
  >("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Paste & Import Modal state
  const [isPasteModalOpen, setIsPasteModalOpen] = useState<boolean>(false);
  const [pasteText, setPasteText] = useState<string>("");
  const [importMode, setImportMode] = useState<"merge" | "replace_dates" | "replace_all">("merge");
  const [confirmClearAll, setConfirmClearAll] = useState<boolean>(false);
  const [confirmDeleteDate, setConfirmDeleteDate] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const customCapacityOverride = useMemo(() => {
    const parsed = parseInt(customCapacityInput.trim(), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [customCapacityInput]);

  // Compute live warehouse capacity & daily projection
  const summary = useMemo(
    () =>
      computeCoilInboundCapacityPlan(inboundPlanItems, coilStock, {
        baseSlotsPerRow,
        stackTier,
        customCapacityOverride,
        plannedDailyOutboundCoils: plannedDailyOutbound,
        deductStagedCoils,
      }),
    [
      inboundPlanItems,
      coilStock,
      baseSlotsPerRow,
      stackTier,
      customCapacityOverride,
      plannedDailyOutbound,
      deductStagedCoils,
    ]
  );

  // Pre-compute tier capacities for quick selector labels (62 total rows across 5 buildings)
  const totalWarehouseRows = useMemo(
    () => summary.buildingStats.reduce((sum, b) => sum + b.rowCount, 0),
    [summary.buildingStats]
  );

  const tierCapacities = useMemo(
    () => ({
      1: totalWarehouseRows * getRowCapacityForTier(baseSlotsPerRow, 1),
      2: totalWarehouseRows * getRowCapacityForTier(baseSlotsPerRow, 2),
      3: totalWarehouseRows * getRowCapacityForTier(baseSlotsPerRow, 3),
      4: totalWarehouseRows * getRowCapacityForTier(baseSlotsPerRow, 4),
    }),
    [totalWarehouseRows, baseSlotsPerRow]
  );

  // Live preview of pasted SAP ZMMR010 text
  const pastePreview = useMemo(() => {
    if (!pasteText.trim()) return null;
    return parseZmmr010Text(pasteText);
  }, [pasteText]);

  // Distinct vendor list for filter dropdown (uses Coil-prefix resolved displayVendorName)
  const vendorOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of summary.enrichedItems) {
      if (item.displayVendorName) set.add(item.displayVendorName);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [summary.enrichedItems]);

  const hasActiveTableFilters =
    selectedDateFilter !== "ALL" ||
    selectedVendorFilter !== "ALL" ||
    selectedTransportFilter !== "ALL" ||
    selectedArrivalFilter !== "ALL" ||
    searchQuery.trim().length > 0;

  // Filtered table rows
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return summary.enrichedItems.filter((item) => {
      if (selectedDateFilter !== "ALL" && item.delivDateYmd !== selectedDateFilter) {
        return false;
      }
      if (selectedVendorFilter !== "ALL" && item.displayVendorName !== selectedVendorFilter) {
        return false;
      }
      if (selectedTransportFilter !== "ALL") {
        if (selectedTransportFilter === "SEA_ALL") {
          if (!item.isSsiVendor || item.transportMode !== "sea") return false;
        } else if (selectedTransportFilter === "TRUCK") {
          if (!item.isSsiVendor || item.transportMode !== "truck") return false;
        } else if (selectedTransportFilter.startsWith("SEA::")) {
          const targetRemark2 = selectedTransportFilter.slice("SEA::".length);
          if (
            !item.isSsiVendor ||
            item.transportMode !== "sea" ||
            item.remark2Name !== targetRemark2
          ) {
            return false;
          }
        }
      }
      if (selectedArrivalFilter === "pending" && item.arrivalStatus !== "pending") {
        return false;
      }
      if (selectedArrivalFilter === "received" && item.arrivalStatus === "pending") {
        return false;
      }
      if (q) {
        const hay = [
          item.coilNo,
          item.displayVendorName,
          item.vendorName,
          item.vendorCode,
          item.purchDoc,
          item.material,
          item.shortText,
          item.heat,
          item.remark1,
          item.remark2,
          item.transportLabelTh,
          item.transportLabelEn,
          item.remark2Name,
          item.jobNo,
          item.delivDateRaw,
          item.delivDateYmd,
          item.assignedDoor || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    summary.enrichedItems,
    selectedDateFilter,
    selectedVendorFilter,
    selectedTransportFilter,
    selectedArrivalFilter,
    searchQuery,
  ]);

  const filteredWeightKg = useMemo(
    () => filteredItems.reduce((sum, it) => sum + (Number(it.grWeightKg) || 0), 0),
    [filteredItems]
  );

  // ============================================================================
  // Handlers
  // ============================================================================

  const handleResetFilters = () => {
    setSelectedDateFilter("ALL");
    setSelectedVendorFilter("ALL");
    setSelectedTransportFilter("ALL");
    setSelectedArrivalFilter("ALL");
    setSearchQuery("");
  };

  const handleConfirmPasteImport = async () => {
    if (!pastePreview || pastePreview.items.length === 0) {
      showToast(
        isThai
          ? "ไม่พบรายการม้วนที่ถูกต้อง กรุณาตรวจสอบข้อมูล ZMMR010"
          : "No valid ZMMR010 rows detected",
        "warning"
      );
      return;
    }

    const nextItems = mergeInboundPlanItems(inboundPlanItems, pastePreview.items, importMode);
    await onSaveInboundPlanItems(nextItems);
    setPasteText("");
    setIsPasteModalOpen(false);
    setSelectedDateFilter("ALL");
    setSelectedTransportFilter("ALL");
    showToast(
      isThai
        ? `นำเข้าแผน Inbound สำเร็จ ${pastePreview.items.length} ม้วน (${pastePreview.datesDetected.length} วัน)`
        : `Imported ${pastePreview.items.length} coils across ${pastePreview.datesDetected.length} date(s)`,
      "success"
    );
  };

  const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    try {
      const ext = file.name.toLowerCase();
      let parsedResult;

      if (ext.endsWith(".csv") || ext.endsWith(".tsv") || ext.endsWith(".txt")) {
        const text = await file.text();
        parsedResult = parseZmmr010Text(text);
      } else {
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: "array" });
        const allRows: unknown[][] = [];
        for (const sheetName of workbook.SheetNames) {
          const sheet = workbook.Sheets[sheetName];
          const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
            header: 1,
            raw: true,
            defval: "",
          });
          if (rows.length > 0) {
            const candidate = parseZmmr010SheetRows(rows);
            if (candidate.items.length > 0) {
              allRows.push(...rows);
              break;
            }
          }
        }
        parsedResult =
          allRows.length > 0
            ? parseZmmr010SheetRows(allRows)
            : parseZmmr010SheetRows(
                XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[workbook.SheetNames[0]], {
                  header: 1,
                  raw: true,
                  defval: "",
                })
              );
      }

      if (parsedResult.items.length === 0) {
        showToast(
          isThai
            ? "ไม่พบข้อมูลแผน ZMMR010 ในไฟล์นี้ กรุณาตรวจสอบคอลัมน์ Deliv. Date และ Coil"
            : "No valid ZMMR010 rows found in file",
          "warning"
        );
        return;
      }

      const nextItems = mergeInboundPlanItems(inboundPlanItems, parsedResult.items, importMode);
      await onSaveInboundPlanItems(nextItems);
      setSelectedDateFilter("ALL");
      setSelectedTransportFilter("ALL");
      showToast(
        isThai
          ? `นำเข้าไฟล์ ${file.name} สำเร็จ ${parsedResult.items.length} ม้วน (${parsedResult.datesDetected.length} วัน)`
          : `Imported ${parsedResult.items.length} coils from ${file.name}`,
        "success"
      );
    } catch (err) {
      console.error("Failed to parse ZMMR010 file:", err);
      showToast(
        isThai ? "ไม่สามารถอ่านไฟล์ Excel ได้ กรุณาลองใหม่" : "Failed to parse Excel file",
        "error"
      );
    }
  };

  const handleAssignItemDoor = async (itemId: string, door: string) => {
    const nextItems = inboundPlanItems.map((it) =>
      it.id === itemId ? { ...it, assignedDoor: door } : it
    );
    await onSaveInboundPlanItems(nextItems);
  };

  const handleBulkAssignDateDoor = async (delivDateYmd: string, door: string) => {
    const nextItems = inboundPlanItems.map((it) =>
      it.delivDateYmd === delivDateYmd ? { ...it, assignedDoor: door } : it
    );
    await onSaveInboundPlanItems(nextItems);
    showToast(
      door
        ? isThai
          ? `จัดสรรประตู ${door} ให้แผนวันที่ ${formatYmdToThaiDisplay(delivDateYmd)} แล้ว`
          : `Assigned Door ${door} for ${delivDateYmd}`
        : isThai
        ? `ยกเลิกการจัดสรรประตูของวันที่ ${formatYmdToThaiDisplay(delivDateYmd)} แล้ว`
        : `Cleared door assignment for ${delivDateYmd}`,
      "success"
    );
  };

  const handleDeleteSingleItem = async (itemId: string) => {
    const nextItems = inboundPlanItems.filter((it) => it.id !== itemId);
    await onSaveInboundPlanItems(nextItems);
  };

  const handleDeleteDateBatch = async (delivDateYmd: string) => {
    const nextItems = inboundPlanItems.filter((it) => it.delivDateYmd !== delivDateYmd);
    await onSaveInboundPlanItems(nextItems);
    setConfirmDeleteDate(null);
    if (selectedDateFilter === delivDateYmd) {
      setSelectedDateFilter("ALL");
    }
    showToast(
      isThai
        ? `ลบแผนแจ้งเข้าวันที่ ${formatYmdToThaiDisplay(delivDateYmd)} เรียบร้อย`
        : `Deleted inbound plan for ${delivDateYmd}`,
      "success"
    );
  };

  const handleClearAllPlans = async () => {
    await onSaveInboundPlanItems([]);
    setConfirmClearAll(false);
    handleResetFilters();
    showToast(
      isThai ? "ล้างข้อมูลแผน Inbound ทั้งหมดเรียบร้อย" : "Cleared all inbound plans",
      "success"
    );
  };

  const handleExportExcel = () => {
    if (summary.enrichedItems.length === 0) return;

    const dailySheetRows = summary.dailyPlan.map((d) => ({
      "Deliv. Date": d.delivDateDisplay,
      "Date (ISO)": d.delivDateYmd,
      "Planned Coils": d.totalCoils,
      "Already In Stock": d.alreadyReceivedCoils,
      "Pending Coils": d.pendingCoils,
      "Pending Weight (Tons)": Number((d.pendingWeightKg / 1000).toFixed(3)),
      "Planned Outbound/Day": d.plannedOutboundCoils,
      "Projected Occupied": d.projectedOccupiedCoils,
      "Warehouse Capacity": summary.effectiveCapacitySlots,
      "Free Slots After Day": d.freeSlotsAfterDay,
      "Shortage Slots": d.shortageSlots,
      "Utilization (%)": d.utilizationPct,
      Status: getStatusBadgeStyle(d.status).labelTh,
      Vendors: d.vendors
        .map((v) => {
          if (v.isSsi && v.transportBreakdown.length > 0) {
            const sub = v.transportBreakdown
              .map((g) =>
                g.mode === "sea"
                  ? `ทางเรือ ${g.remark2Name} (${g.totalCoils})`
                  : `ทางรถ (${g.totalCoils})`
              )
              .join(", ");
            return `${v.vendorName} (${v.totalCoils}: ${sub})`;
          }
          return `${v.vendorName} (${v.totalCoils})`;
        })
        .join(" | "),
    }));

    const detailSheetRows = summary.enrichedItems.map((it) => ({
      Status: it.status,
      "Deliv. Date": it.delivDateRaw || formatYmdToThaiDisplay(it.delivDateYmd),
      "Purch.Doc.": it.purchDoc,
      Item: it.item,
      Vendor: it.vendorCode,
      "Account Number of Vendor or Creditor": it.displayVendorName,
      Material: it.material,
      "Short Text": it.shortText,
      Heat: it.heat,
      Coil: it.coilNo,
      "GR Weight": it.grWeightKg,
      "Count.": it.countVal,
      "Remark 1": it.remark1,
      "Remark 2": it.remark2,
      "Transport Mode": it.transportLabelTh || "-",
      "Group Film": it.groupFilm,
      "Job no": it.jobNo,
      "Assigned Door": it.assignedDoor || "",
      "WMS Match Status":
        it.arrivalStatus === "pending"
          ? "รอรับเข้า"
          : it.arrivalStatus === "already_in_stock"
          ? `รับเข้าแล้ว (${it.matchedStockLocation || "-"})`
          : "จ่ายออกแล้ว",
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(dailySheetRows),
      "Daily_Space_Forecast"
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(detailSheetRows),
      "ZMMR010_Inbound_Plan"
    );
    const stamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `Coil_Inbound_Plan_${stamp}.xlsx`);
    showToast(
      isThai ? "ส่งออกไฟล์ Excel แผน Inbound เรียบร้อย" : "Exported Inbound Plan Excel",
      "success"
    );
  };

  const overallBadge = getStatusBadgeStyle(summary.overallStatus);

  return (
    <div className="space-y-2.5" data-testid="coil-inbound-plan-view">
      {/* ===================================================================== */}
      {/* 1. SAP Fiori Object Header + Flat 5-Column KPI Strip + Sim Controls   */}
      {/* ===================================================================== */}
      <section className={FIORI_PANEL}>
        {/* Header Bar */}
        <div className={FIORI_PANEL_HEADER}>
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] border border-orange-600 bg-orange-600 text-white">
              <Calendar size={14} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-[13px] font-bold text-[#1d2d3e] dark:text-white">
                  {isThai
                    ? "วาง Inbound เหล็กม้วน (SAP ZMMR010 - Vendor Packing List)"
                    : "Coil Inbound Capacity Planner (SAP ZMMR010)"}
                </h2>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-bold whitespace-nowrap ${overallBadge.text}`}
                  data-testid="overall-space-verdict"
                >
                  {summary.overallStatus === "overflow" ? (
                    <AlertTriangle size={12} />
                  ) : summary.overallStatus === "tight" ? (
                    <TrendingUp size={12} />
                  ) : (
                    <CheckCircle2 size={12} />
                  )}
                  <span>
                    {summary.overallStatus === "overflow"
                      ? isThai
                        ? `พื้นที่ไม่พอ — ขาดอีก ${formatNumber(summary.maxShortageSlots)} ช่อง${
                            summary.firstOverflowDateYmd
                              ? ` (เริ่ม ${formatYmdToThaiDisplay(summary.firstOverflowDateYmd)})`
                              : ""
                          }`
                        : `Shortage: ${formatNumber(summary.maxShortageSlots)} slots`
                      : summary.overallStatus === "tight"
                      ? isThai
                        ? `พื้นที่ใกล้เต็ม (สูงสุด ${summary.peakUtilizationPct}%)`
                        : `Tight Capacity (Peak ${summary.peakUtilizationPct}%)`
                      : isThai
                      ? `พื้นที่รองรับได้เพียงพอ (เหลือต่ำสุด ${formatNumber(
                          summary.minFreeSlotsAcrossDays
                        )} ช่อง)`
                      : `Sufficient Space (${formatNumber(summary.minFreeSlotsAcrossDays)} free)`}
                  </span>
                </span>
              </div>
              <p className="truncate text-[11px] text-[#6a6d70] dark:text-slate-400">
                {isThai
                  ? "นำเข้าแผนแจ้งเข้าม้วนจาก SAP ZMMR010 เพื่อตรวจสอบพื้นที่ว่างคลังรายวันและสะสม พร้อมเช็กม้วนที่รับเข้าแล้วอัตโนมัติ"
                  : "Import SAP ZMMR010 vendor packing lists to verify daily and cumulative Coil warehouse capacity."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsPasteModalOpen(true)}
              className={FIORI_BTN_ORANGE}
            >
              <ClipboardPaste size={13} className="shrink-0" />
              <span>{isThai ? "วางข้อมูล SAP ZMMR010" : "Paste SAP ZMMR010"}</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.tsv,.txt"
              onChange={handleExcelFileChange}
              className="hidden"
              aria-label={isThai ? "อัปโหลดไฟล์ Excel ZMMR010" : "Upload ZMMR010 Excel"}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isSaving}
              className={FIORI_BTN_SUCCESS}
            >
              <Upload size={13} className="shrink-0" />
              <span>{isThai ? "นำเข้า Excel / CSV" : "Import Excel"}</span>
            </button>

            {inboundPlanItems.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className={FIORI_BTN_SECONDARY}
                >
                  <Download size={13} className="shrink-0" />
                  <span>{isThai ? "ส่งออก Excel" : "Export"}</span>
                </button>

                {!confirmClearAll ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    className={FIORI_BTN_DANGER_GHOST}
                  >
                    <Trash2 size={13} className="shrink-0" />
                    <span>{isThai ? "ล้างแผนทั้งหมด" : "Clear All"}</span>
                  </button>
                ) : (
                  <div className="inline-flex h-[30px] items-center gap-1 rounded-[4px] border border-rose-300 bg-rose-50 px-2 dark:border-rose-700 dark:bg-rose-950/70">
                    <span className="text-[11px] font-bold text-rose-700 dark:text-rose-200 whitespace-nowrap">
                      {isThai ? "ยืนยันลบ?" : "Clear all?"}
                    </span>
                    <button
                      type="button"
                      onClick={handleClearAllPlans}
                      className="inline-flex h-[22px] items-center rounded-[3px] bg-rose-600 px-2 !text-[11px] font-bold leading-none text-white hover:bg-rose-700 cursor-pointer"
                    >
                      {isThai ? "ลบเลย" : "Yes"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="inline-flex h-[22px] items-center rounded-[3px] px-1.5 !text-[11px] font-semibold leading-none text-slate-600 hover:bg-white/60 dark:text-slate-300 cursor-pointer"
                    >
                      {isThai ? "ยกเลิก" : "No"}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* SAP Fiori Flat 5-Column KPI Summary Strip (Divided Hairline Grid — Matches TransportOperations) */}
        <div className="grid grid-cols-2 border-b border-[#d9e0e5] bg-white lg:grid-cols-5 dark:border-[#1e3a5f] dark:bg-[#111e38] [&>*:nth-child(odd)]:border-r [&>*:nth-child(-n+4)]:border-b lg:[&>*:not(:last-child)]:border-r lg:[&>*]:border-b-0 [&>*]:border-[#e5eaee] dark:[&>*]:border-[#1e3a5f]">
          {/* KPI 1: Effective Capacity */}
          <div className="flex min-w-0 flex-col justify-center px-3.5 py-2">
            <span className="truncate text-[11px] font-semibold whitespace-nowrap text-[#6a6d70] dark:text-slate-400">
              {isThai ? "ความจุคลังที่ใช้คำนวณ" : "Usable Warehouse Capacity"}
            </span>
            <div className="mt-0.5 flex items-baseline gap-1.5 whitespace-nowrap">
              <span className="font-mono text-[17px] font-bold leading-tight text-[#1d2d3e] tabular-nums dark:text-white">
                {formatNumber(summary.effectiveCapacitySlots)}
              </span>
              <span className="text-[11px] font-medium text-[#6a6d70] dark:text-slate-400">
                {isThai ? "ช่อง" : "slots"}
              </span>
            </div>
            <div className="truncate text-[10.5px] text-[#6a6d70] dark:text-slate-400">
              {customCapacityOverride
                ? isThai
                  ? `กำหนดเอง · ชั้น 1 พื้น ${formatNumber(summary.floorCapacitySlots)}`
                  : `Custom · Floor ${formatNumber(summary.floorCapacitySlots)}`
                : isThai
                ? `ซ้อน ${summary.stackTier} ชั้น · พื้น ${formatNumber(summary.floorCapacitySlots)} ช่อง`
                : `${summary.stackTier}-tier · Floor ${formatNumber(summary.floorCapacitySlots)}`}
            </div>
          </div>

          {/* KPI 2: Current Stock Occupied */}
          <div className="flex min-w-0 flex-col justify-center px-3.5 py-2">
            <span className="truncate text-[11px] font-semibold whitespace-nowrap text-[#6a6d70] dark:text-slate-400">
              {isThai ? "สต็อกปัจจุบันในคลัง" : "Current Stock Occupied"}
            </span>
            <div className="mt-0.5 flex items-baseline gap-1.5 whitespace-nowrap">
              <span className="font-mono text-[17px] font-bold leading-tight text-[#087eaf] tabular-nums dark:text-[#38bdf8]">
                {formatNumber(summary.startingOccupiedCoils)}
              </span>
              <span className="text-[11px] font-medium text-[#6a6d70] dark:text-slate-400">
                {isThai ? "ม้วน" : "coils"}
              </span>
            </div>
            <div className="truncate text-[10.5px] text-[#6a6d70] dark:text-slate-400 tabular-nums">
              {formatTons(summary.currentStockWeightKg)} {isThai ? "ตัน" : "T"}
              {summary.currentStagedCoils > 0
                ? isThai
                  ? ` · เตรียมเบิก ${summary.currentStagedCoils}`
                  : ` · Staged ${summary.currentStagedCoils}`
                : ""}
            </div>
          </div>

          {/* KPI 3: Free Space Right Now */}
          <div className="flex min-w-0 flex-col justify-center px-3.5 py-2">
            <span className="truncate text-[11px] font-semibold whitespace-nowrap text-[#6a6d70] dark:text-slate-400">
              {isThai ? "พื้นที่ว่างตอนนี้" : "Current Free Slots"}
            </span>
            <div className="mt-0.5 flex items-baseline gap-1.5 whitespace-nowrap">
              <span
                className={`font-mono text-[17px] font-bold leading-tight tabular-nums ${
                  summary.currentFreeSlots < 0
                    ? "text-[#bb0000] dark:text-rose-400"
                    : "text-[#107e3e] dark:text-emerald-400"
                }`}
              >
                {formatNumber(summary.currentFreeSlots)}
              </span>
              <span className="text-[11px] font-medium text-[#6a6d70] dark:text-slate-400">
                {isThai ? "ช่อง" : "slots"}
              </span>
            </div>
            <div className="truncate text-[10.5px] text-[#6a6d70] dark:text-slate-400 tabular-nums">
              {isThai
                ? `ใช้งานแล้ว ${summary.currentUtilizationPct}%`
                : `Current Util. ${summary.currentUtilizationPct}%`}
            </div>
          </div>

          {/* KPI 4: Pending Inbound Coils */}
          <div className="flex min-w-0 flex-col justify-center bg-orange-50/45 px-3.5 py-2 dark:bg-orange-950/20">
            <span className="truncate text-[11px] font-semibold whitespace-nowrap text-orange-800 dark:text-orange-300">
              {isThai ? "แผนแจ้งเข้ารอรับ (Pending)" : "Pending Planned Inbound"}
            </span>
            <div className="mt-0.5 flex items-baseline gap-1.5 whitespace-nowrap">
              <span
                className="font-mono text-[17px] font-bold leading-tight text-orange-700 tabular-nums dark:text-orange-300"
                data-testid="kpi-pending-coils"
              >
                {formatNumber(summary.totalPendingCoils)}
              </span>
              <span className="text-[11px] font-medium text-orange-700/80 dark:text-orange-300/80">
                {isThai ? "ม้วน" : "coils"}
              </span>
            </div>
            <div className="truncate text-[10.5px] text-orange-800/80 dark:text-orange-300/80 tabular-nums">
              {formatTons(summary.totalPendingWeightKg)} {isThai ? "ตัน" : "T"}
              {summary.totalAlreadyReceivedCoils > 0
                ? isThai
                  ? ` · รับแล้ว ${summary.totalAlreadyReceivedCoils}`
                  : ` · Rcvd ${summary.totalAlreadyReceivedCoils}`
                : ` · ${summary.dailyPlan.length} ${isThai ? "วันส่งมอบ" : "dates"}`}
            </div>
          </div>

          {/* KPI 5: Post-Inbound Free Space / Shortage */}
          <div
            className={`col-span-2 flex min-w-0 flex-col justify-center px-3.5 py-2 lg:col-span-1 ${
              summary.overallStatus === "overflow"
                ? "bg-[#fff5f5] dark:bg-red-950/30"
                : summary.overallStatus === "tight"
                ? "bg-[#fffbeb]/70 dark:bg-amber-950/20"
                : ""
            }`}
          >
            <span
              className={`truncate text-[11px] font-semibold whitespace-nowrap ${
                summary.overallStatus === "overflow"
                  ? "text-[#bb0000] dark:text-red-300"
                  : summary.overallStatus === "tight"
                  ? "text-[#b45309] dark:text-amber-300"
                  : "text-[#6a6d70] dark:text-slate-400"
              }`}
            >
              {summary.overallStatus === "overflow"
                ? isThai
                  ? "พื้นที่ขาด (จุดสูงสุด)"
                  : "Peak Space Shortage"
                : isThai
                ? "พื้นที่ว่างคงเหลือต่ำสุด"
                : "Min Free Slots After Plan"}
            </span>
            <div className="mt-0.5 flex items-baseline gap-1.5 whitespace-nowrap">
              <span
                className={`font-mono text-[17px] font-bold leading-tight tabular-nums ${
                  summary.overallStatus === "overflow"
                    ? "text-[#bb0000] dark:text-rose-400"
                    : summary.overallStatus === "tight"
                    ? "text-[#b45309] dark:text-amber-300"
                    : "text-[#107e3e] dark:text-emerald-400"
                }`}
                data-testid="kpi-min-free-slots"
              >
                {summary.overallStatus === "overflow"
                  ? `-${formatNumber(summary.maxShortageSlots)}`
                  : formatNumber(summary.minFreeSlotsAcrossDays)}
              </span>
              <span className="text-[11px] font-medium text-[#6a6d70] dark:text-slate-400">
                {isThai ? "ช่อง" : "slots"}
              </span>
            </div>
            <div className="truncate text-[10.5px] text-[#6a6d70] dark:text-slate-400 tabular-nums">
              {isThai
                ? `สูงสุด ${summary.peakUtilizationPct}% (${formatNumber(
                    summary.peakProjectedOccupiedCoils
                  )}/${formatNumber(summary.effectiveCapacitySlots)})`
                : `Peak ${summary.peakUtilizationPct}% (${formatNumber(
                    summary.peakProjectedOccupiedCoils
                  )}/${formatNumber(summary.effectiveCapacitySlots)})`}
            </div>
          </div>
        </div>

        {/* Compact Simulation Settings Strip */}
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 bg-[#f7f9fb] px-3.5 py-2 text-[11px] dark:bg-[#0d1b33]">
          {/* Stacking tier segmented switcher (Matches TransportOperations Team Switcher) */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 font-semibold text-[#4a5568] dark:text-slate-300">
              <Layers size={12} className="text-[#087eaf] dark:text-[#38bdf8]" />
              <span>{isThai ? "ระดับการซ้อนชั้น:" : "Stacking Tier:"}</span>
            </span>
            <div className="inline-flex h-[28px] items-center gap-0.5 rounded-[4px] border border-[#b9c9d2] bg-[#f2f5f7] p-0.5 dark:border-[#1e3a5f] dark:bg-[#0c162c]">
              {([1, 2, 3, 4] as InboundStackTier[]).map((tier) => {
                const isActive = !customCapacityOverride && stackTier === tier;
                return (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => {
                      setStackTier(tier);
                      setCustomCapacityInput("");
                    }}
                    className={`h-[22px] rounded-[3px] px-2 !text-[11px] font-semibold leading-none whitespace-nowrap transition-colors cursor-pointer ${
                      isActive
                        ? "bg-[#087eaf] text-white"
                        : "text-[#556b82] hover:text-[#1d2d3e] dark:text-slate-300 dark:hover:text-white"
                    }`}
                  >
                    {tier === 1
                      ? isThai
                        ? `ชั้น 1 พื้น (${formatNumber(tierCapacities[1])})`
                        : `Floor (${formatNumber(tierCapacities[1])})`
                      : isThai
                      ? `${tier} ชั้น (${formatNumber(tierCapacities[tier])})`
                      : `${tier}T (${formatNumber(tierCapacities[tier])})`}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Planned Daily Outbound Deduction */}
          <label className="inline-flex items-center gap-1.5 font-semibold text-[#4a5568] dark:text-slate-300">
            <span>{isThai ? "คาดการณ์จ่ายออก/วัน:" : "Est. Outbound/Day:"}</span>
            <input
              type="number"
              min={0}
              max={500}
              value={plannedDailyOutbound}
              onChange={(e) =>
                setPlannedDailyOutbound(Math.max(0, parseInt(e.target.value || "0", 10) || 0))
              }
              aria-label={isThai ? "คาดการณ์จ่ายออกต่อวัน (ม้วน)" : "Estimated daily outbound coils"}
              className="h-[28px] w-14 rounded-[4px] border border-[#b9c9d2] bg-white px-1.5 text-center font-mono !text-[11.5px] font-bold text-[#1d2d3e] tabular-nums focus:border-[#087eaf] focus:outline-none dark:border-[#1e3a5f] dark:bg-[#0c1930] dark:text-white"
            />
            <span className="text-[11px] font-normal text-[#6a6d70] dark:text-slate-400">
              {isThai ? "ม้วน/วัน" : "coils/day"}
            </span>
          </label>

          {/* Custom Capacity Override */}
          <label className="inline-flex items-center gap-1.5 font-semibold text-[#4a5568] dark:text-slate-300">
            <span>{isThai ? "กำหนดความจุเอง:" : "Custom Cap:"}</span>
            <input
              type="number"
              min={1}
              max={10000}
              placeholder={isThai ? "อัตโนมัติ" : "Auto"}
              value={customCapacityInput}
              onChange={(e) => setCustomCapacityInput(e.target.value)}
              aria-label={isThai ? "กำหนดความจุคลังเอง (ช่อง)" : "Custom warehouse capacity override"}
              className="h-[28px] w-20 rounded-[4px] border border-[#b9c9d2] bg-white px-2 text-center font-mono !text-[11.5px] font-bold text-[#1d2d3e] tabular-nums placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:border-[#087eaf] focus:outline-none dark:border-[#1e3a5f] dark:bg-[#0c1930] dark:text-white"
            />
            <span className="text-[11px] font-normal text-[#6a6d70] dark:text-slate-400">
              {isThai ? "ช่อง" : "slots"}
            </span>
          </label>

          {/* Deduct Staged Coils Toggle */}
          <label className="inline-flex cursor-pointer select-none items-center gap-1.5 font-semibold text-[#4a5568] dark:text-slate-300">
            <input
              type="checkbox"
              checked={deductStagedCoils}
              onChange={(e) => setDeductStagedCoils(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-[#b9c9d2] text-[#087eaf] focus:ring-[#087eaf]"
            />
            <span>
              {isThai
                ? `หักม้วนเตรียมเบิกออกแล้ว (${summary.currentStagedCoils} ม้วน)`
                : `Deduct staged coils (${summary.currentStagedCoils})`}
            </span>
          </label>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* 2. Building / Bay Real-Time Capacity Strip (Flat Divided Grid)        */}
      {/* ===================================================================== */}
      <section className={FIORI_PANEL}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#d9e0e5] bg-[#f7f9fb] px-3.5 py-1.5 dark:border-[#1e3a5f] dark:bg-[#0d1b33]">
          <h3 className="flex items-center gap-1.5 text-[12px] font-bold text-[#1d2d3e] dark:text-slate-100">
            <Building2 size={13} className="text-[#087eaf] dark:text-[#38bdf8]" />
            <span>
              {isThai
                ? `พื้นที่ว่างแยกตามกลุ่มอาคาร (ฐาน ${baseSlotsPerRow} ช่อง/แถว · ซ้อน ${stackTier} ชั้น)`
                : `Space Availability by Building (${baseSlotsPerRow} slots/row · ${stackTier}-tier)`}
            </span>
          </h3>
          {summary.unlocatedStockCoils > 0 && (
            <span className="text-[10.5px] font-semibold text-amber-700 dark:text-amber-300">
              {isThai
                ? `* มีสต็อกยังไม่ระบุประตูอาคาร ${formatNumber(summary.unlocatedStockCoils)} ม้วน (รวมอยู่ในยอดคลังรวมแล้ว)`
                : `* ${formatNumber(summary.unlocatedStockCoils)} stock coils without door code`}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 bg-white sm:grid-cols-3 lg:grid-cols-5 dark:bg-[#111e38] [&>*:not(:last-child)]:border-r [&>*]:border-[#e5eaee] dark:[&>*]:border-[#1e3a5f]">
          {summary.buildingStats.map((b) => {
            const st = getStatusBadgeStyle(b.status);
            const barWidth = Math.min(100, Math.max(0, b.utilizationPct));
            return (
              <div key={b.groupId} className="px-3 py-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11.5px] font-bold text-[#1d2d3e] dark:text-white">
                    {isThai ? b.labelTh : b.labelEn}
                  </span>
                  <span className="font-mono text-[10px] font-medium text-[#6a6d70] dark:text-slate-400">
                    {b.doors.join("/")} · {b.rowCount} {isThai ? "แถว" : "rows"}
                  </span>
                </div>
                <div className="mt-1 flex items-baseline justify-between text-[11px]">
                  <span className="text-[#6a6d70] dark:text-slate-300">
                    {isThai ? "ปัจจุบัน" : "Now"}:{" "}
                    <strong className="font-mono text-[#1d2d3e] tabular-nums dark:text-white">
                      {formatNumber(b.currentOccupiedCoils)}
                    </strong>
                    {b.allocatedPendingCoils > 0 && (
                      <span className="ml-1 font-mono font-bold text-orange-600 tabular-nums dark:text-orange-400">
                        +{formatNumber(b.allocatedPendingCoils)}
                      </span>
                    )}
                  </span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      b.projectedFreeSlots < 0
                        ? "text-[#bb0000] dark:text-rose-400"
                        : "text-[#107e3e] dark:text-emerald-400"
                    }`}
                  >
                    {b.projectedFreeSlots < 0
                      ? isThai
                        ? `ขาด ${formatNumber(b.shortageSlots)}`
                        : `-${formatNumber(b.shortageSlots)}`
                      : isThai
                      ? `ว่าง ${formatNumber(b.projectedFreeSlots)}`
                      : `${formatNumber(b.projectedFreeSlots)} free`}
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#e5eaee] dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all ${st.bar}`}
                    style={{ width: `${barWidth}%` }}
                  />
                </div>
                <div className="mt-0.5 flex items-center justify-between font-mono text-[10px] text-[#6a6d70] tabular-nums dark:text-slate-400">
                  <span>
                    {formatNumber(b.projectedOccupiedCoils)} / {formatNumber(b.totalCapacitySlots)}
                  </span>
                  <span>{b.utilizationPct}%</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Empty State OR Daily Space Forecast + Detailed Table */}
      {inboundPlanItems.length === 0 ? (
        <section className={`${FIORI_PANEL} p-7 text-center`}>
          <div className="mx-auto mb-2.5 flex h-11 w-11 items-center justify-center rounded-full border border-orange-200 bg-orange-50 text-orange-600 dark:border-orange-800 dark:bg-orange-950/50 dark:text-orange-400">
            <FileSpreadsheet size={20} />
          </div>
          <h3 className="text-[13.5px] font-bold text-[#1d2d3e] dark:text-white">
            {isThai
              ? "ยังไม่มีแผนแจ้งเข้าเหล็กม้วน (SAP ZMMR010)"
              : "No SAP ZMMR010 Inbound Plan Imported Yet"}
          </h3>
          <p className="mx-auto mt-1 max-w-lg text-[11.5px] text-[#6a6d70] dark:text-slate-400">
            {isThai
              ? "คัดลอกตาราง Vendor Packing List จาก SAP (ZMMR010) มาวาง หรืออัปโหลดไฟล์ Excel (.xlsx / .csv) เพื่อคำนวณความเพียงพอของพื้นที่คลังรายวันทันที"
              : "Paste your SAP ZMMR010 Vendor Packing List table or upload an Excel file to project daily warehouse space availability."}
          </p>
          <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setIsPasteModalOpen(true)}
              className={FIORI_BTN_ORANGE}
            >
              <ClipboardPaste size={13} />
              <span>{isThai ? "วางข้อมูลจาก SAP / Excel" : "Paste from SAP / Excel"}</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={FIORI_BTN_SUCCESS}
            >
              <Upload size={13} />
              <span>{isThai ? "อัปโหลดไฟล์ Excel (.xlsx)" : "Upload Excel (.xlsx)"}</span>
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* ================================================================= */}
          {/* 3. Daily Capacity Projection Panel (Grouped by Deliv. Date)       */}
          {/* ================================================================= */}
          <section className={FIORI_PANEL}>
            <div className={FIORI_PANEL_HEADER}>
              <div className="flex items-center gap-2">
                <Calendar size={14} className="text-orange-600 dark:text-orange-400" />
                <h3 className="text-[12.5px] font-bold text-[#1d2d3e] dark:text-white">
                  {isThai
                    ? `วิเคราะห์พื้นที่รองรับรายวันตามกำหนดส่งมอบ (${summary.dailyPlan.length} วัน)`
                    : `Daily Space Adequacy Forecast (${summary.dailyPlan.length} Delivery Dates)`}
                </h3>
              </div>

              {(selectedDateFilter !== "ALL" || selectedTransportFilter !== "ALL") && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDateFilter("ALL");
                    setSelectedTransportFilter("ALL");
                  }}
                  className={FIORI_BTN_COMPACT_SECONDARY}
                >
                  <RotateCcw size={11} />
                  <span>{isThai ? "ล้างตัวกรองวันที่/ขนส่ง" : "Reset filter"}</span>
                </button>
              )}
            </div>

            {/* Compact SSI Transport Breakdown Strip (Sea by Remark 2 vs Truck) */}
            {summary.ssiTransportSummary.totalCoils > 0 && (
              <div
                className="flex flex-wrap items-center gap-1.5 border-b border-[#e5eaee] bg-[#fafcfd] px-3.5 py-1.5 dark:border-[#1e3a5f] dark:bg-[#0b172c]"
                data-testid="ssi-transport-summary"
              >
                <span className="mr-0.5 text-[11px] font-bold text-[#4a5568] dark:text-slate-300">
                  {isThai
                    ? `สหวิริยาสตีล (${summary.ssiTransportSummary.totalCoils} ม้วน) แยกขนส่ง:`
                    : `SSI (${summary.ssiTransportSummary.totalCoils} coils) Transport:`}
                </span>

                {summary.ssiTransportSummary.seaTotalCoils > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedTransportFilter(
                        selectedTransportFilter === "SEA_ALL" ? "ALL" : "SEA_ALL"
                      )
                    }
                    className={`inline-flex h-[24px] items-center gap-1 rounded-[4px] border px-2 !text-[11px] font-semibold leading-none whitespace-nowrap transition-colors cursor-pointer ${
                      selectedTransportFilter === "SEA_ALL"
                        ? "border-[#087eaf] bg-[#087eaf] text-white"
                        : "border-[#b9d9eb] bg-[#edf7fb] text-[#075985] hover:border-[#087eaf] dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200"
                    }`}
                  >
                    <Ship size={11} className="shrink-0" />
                    <span>
                      {isThai ? "ทางเรือ รวม" : "Sea Total"}{" "}
                      {summary.ssiTransportSummary.seaTotalCoils} {isThai ? "ม้วน" : "c"} (
                      {formatTons(summary.ssiTransportSummary.seaTotalWeightKg)}T)
                    </span>
                  </button>
                )}

                {summary.ssiTransportSummary.seaGroupsByRemark2.map((g) => {
                  const key = `SEA::${g.remark2Name}`;
                  const active = selectedTransportFilter === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSelectedTransportFilter(active ? "ALL" : key)}
                      className={`inline-flex h-[24px] items-center gap-1 rounded-[4px] border px-2 !text-[11px] font-semibold leading-none whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? "border-indigo-600 bg-indigo-600 text-white"
                          : "border-[#b9c9d2] bg-white text-[#075985] hover:border-[#087eaf] dark:border-[#1e3a5f] dark:bg-[#111e38] dark:text-sky-200"
                      }`}
                    >
                      <Ship
                        size={11}
                        className={active ? "shrink-0 text-white" : "shrink-0 text-[#087eaf] dark:text-sky-400"}
                      />
                      <span>
                        {isThai ? "ทางเรือ" : "Sea"} · <strong>{g.remark2Name}</strong> (
                        {g.totalCoils} {isThai ? "ม้วน" : "c"} · {formatTons(g.totalWeightKg)}T)
                      </span>
                    </button>
                  );
                })}

                {summary.ssiTransportSummary.truckTotalCoils > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedTransportFilter(
                        selectedTransportFilter === "TRUCK" ? "ALL" : "TRUCK"
                      )
                    }
                    className={`inline-flex h-[24px] items-center gap-1 rounded-[4px] border px-2 !text-[11px] font-semibold leading-none whitespace-nowrap transition-colors cursor-pointer ${
                      selectedTransportFilter === "TRUCK"
                        ? "border-amber-600 bg-amber-600 text-white"
                        : "border-amber-300 bg-amber-50 text-amber-900 hover:border-amber-500 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                    }`}
                  >
                    <Truck size={11} className="shrink-0" />
                    <span>
                      {isThai ? "ทางรถ" : "Truck"} {summary.ssiTransportSummary.truckTotalCoils}{" "}
                      {isThai ? "ม้วน" : "c"} (
                      {formatTons(summary.ssiTransportSummary.truckTotalWeightKg)}T)
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Daily Forecast Grid */}
            <div className="grid grid-cols-1 gap-2 p-3 md:grid-cols-2 xl:grid-cols-3">
              {summary.dailyPlan.map((day) => {
                const badge = getStatusBadgeStyle(day.status);
                const isSelected = selectedDateFilter === day.delivDateYmd;
                const barWidth = Math.min(100, Math.max(0, day.utilizationPct));

                return (
                  <div
                    key={day.delivDateYmd}
                    data-testid={`daily-plan-card-${day.delivDateYmd}`}
                    className={`rounded-[5px] border p-2.5 transition-all ${
                      isSelected
                        ? "border-orange-500 bg-orange-50/40 ring-1 ring-orange-500/30 dark:bg-orange-950/20"
                        : "border-[#d9e0e5] bg-[#fbfcfd] hover:border-[#9eb4c4] dark:border-[#1e3a5f] dark:bg-[#0c1930] dark:hover:border-sky-700"
                    }`}
                  >
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedDateFilter(isSelected ? "ALL" : day.delivDateYmd)
                        }
                        className="group min-w-0 flex-1 text-left !text-[12px] cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[13px] font-bold text-[#1d2d3e] tabular-nums group-hover:text-orange-600 dark:text-white dark:group-hover:text-orange-400">
                            {day.delivDateDisplay}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-[3px] border px-1.5 py-0.5 text-[10px] font-bold leading-none ${badge.bg}`}
                          >
                            {day.status === "overflow"
                              ? isThai
                                ? `ขาด ${formatNumber(day.shortageSlots)} ช่อง`
                                : `-${formatNumber(day.shortageSlots)}`
                              : isThai
                              ? badge.labelTh
                              : badge.labelEn}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] font-normal text-[#6a6d70] dark:text-slate-400">
                          {isThai ? "รอเข้า" : "Pending"}{" "}
                          <strong className="font-mono text-orange-700 tabular-nums dark:text-orange-300">
                            {formatNumber(day.pendingCoils)} {isThai ? "ม้วน" : "coils"}
                          </strong>{" "}
                          ({formatTons(day.pendingWeightKg)} {isThai ? "ตัน" : "T"})
                          {day.alreadyReceivedCoils > 0 && (
                            <span className="ml-1 font-semibold text-[#107e3e] dark:text-emerald-400">
                              · {isThai ? "รับแล้ว" : "Rcvd"} {day.alreadyReceivedCoils}
                            </span>
                          )}
                        </div>
                      </button>

                      {/* Delete single date batch */}
                      {confirmDeleteDate === day.delivDateYmd ? (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDeleteDateBatch(day.delivDateYmd)}
                            className="inline-flex h-[22px] items-center rounded-[3px] bg-rose-600 px-2 !text-[10.5px] font-bold leading-none text-white cursor-pointer"
                          >
                            {isThai ? "ลบ" : "Del"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDate(null)}
                            className="inline-flex h-[22px] items-center rounded-[3px] px-1.5 !text-[10.5px] font-semibold leading-none text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            {isThai ? "ยกเลิก" : "No"}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteDate(day.delivDateYmd)}
                          aria-label={
                            isThai
                              ? `ลบแผนวันที่ ${day.delivDateDisplay}`
                              : `Delete plan for ${day.delivDateDisplay}`
                          }
                          title={isThai ? "ลบแผนวันนี้" : "Delete date batch"}
                          className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-[4px] text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 cursor-pointer"
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>

                    {/* Cumulative Space Progress Bar */}
                    <div className="mt-2">
                      <div className="mb-1 flex items-center justify-between text-[10.5px]">
                        <span className="text-[#4a5568] tabular-nums dark:text-slate-300">
                          {isThai ? "สะสมหลังรับเข้า:" : "Projected:"}{" "}
                          <strong className="font-mono text-[#1d2d3e] dark:text-white">
                            {formatNumber(day.projectedOccupiedCoils)}
                          </strong>{" "}
                          / {formatNumber(summary.effectiveCapacitySlots)} ({day.utilizationPct}%)
                        </span>
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            day.freeSlotsAfterDay < 0
                              ? "text-[#bb0000] dark:text-rose-400"
                              : "text-[#107e3e] dark:text-emerald-400"
                          }`}
                        >
                          {day.freeSlotsAfterDay >= 0
                            ? isThai
                              ? `ว่าง ${formatNumber(day.freeSlotsAfterDay)} ช่อง`
                              : `${formatNumber(day.freeSlotsAfterDay)} free`
                            : isThai
                            ? `ล้น ${formatNumber(day.shortageSlots)} ช่อง`
                            : `Over ${formatNumber(day.shortageSlots)}`}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#e5eaee] dark:bg-slate-800">
                        <div
                          className={`h-full rounded-full transition-all ${badge.bar}`}
                          style={{ width: `${barWidth}%` }}
                        />
                      </div>
                    </div>

                    {/* Vendors Breakdown */}
                    <div className="mt-2 space-y-1">
                      {day.vendors.slice(0, 5).map((v) => (
                        <div
                          key={`${v.vendorCode}-${v.vendorName}`}
                          className="rounded-[4px] border border-[#e5eaee] bg-white px-2 py-1 text-[10.5px] dark:border-[#1e3a5f] dark:bg-[#111e38]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-semibold text-[#1d2d3e] dark:text-slate-200">
                              {v.vendorName}
                            </span>
                            <span className="shrink-0 font-mono font-bold text-[#1d2d3e] tabular-nums dark:text-white">
                              {v.totalCoils} {isThai ? "ม้วน" : "c"} · {formatTons(v.totalWeightKg)}T
                            </span>
                          </div>

                          {/* SSI Transport Mode Breakdown (Sea split by Remark 2 vs Truck) */}
                          {v.isSsi && v.transportBreakdown.length > 0 && (
                            <div className="mt-1 space-y-1 border-t border-[#e5eaee] pt-1 dark:border-[#1e3a5f]/80">
                              {v.transportBreakdown.map((g) => {
                                const filterKey =
                                  g.mode === "sea" ? `SEA::${g.remark2Name}` : "TRUCK";
                                const isGroupActive =
                                  selectedDateFilter === day.delivDateYmd &&
                                  selectedTransportFilter === filterKey;
                                return (
                                  <button
                                    key={filterKey}
                                    type="button"
                                    onClick={() => {
                                      if (isGroupActive) {
                                        setSelectedTransportFilter("ALL");
                                      } else {
                                        setSelectedDateFilter(day.delivDateYmd);
                                        setSelectedTransportFilter(filterKey);
                                      }
                                    }}
                                    className={`flex h-[22px] w-full items-center justify-between gap-1.5 rounded-[3px] px-1.5 !text-[10.5px] leading-none transition-colors cursor-pointer ${
                                      isGroupActive
                                        ? g.mode === "sea"
                                          ? "bg-[#087eaf] text-white"
                                          : "bg-amber-600 text-white"
                                        : g.mode === "sea"
                                        ? "bg-[#edf7fb] text-[#075985] hover:bg-[#dff1fa] dark:bg-sky-950/45 dark:text-sky-200 dark:hover:bg-sky-950/75"
                                        : "bg-amber-50 text-amber-900 hover:bg-amber-100 dark:bg-amber-950/45 dark:text-amber-200 dark:hover:bg-amber-950/75"
                                    }`}
                                  >
                                    <span className="inline-flex min-w-0 items-center gap-1 truncate">
                                      {g.mode === "sea" ? (
                                        <Ship size={10} className="shrink-0" />
                                      ) : (
                                        <Truck size={10} className="shrink-0" />
                                      )}
                                      <span className="shrink-0 font-bold">
                                        {isThai ? g.labelTh : g.labelEn}
                                      </span>
                                      {g.mode === "sea" && g.remark2Name && (
                                        <span className="truncate font-mono font-semibold opacity-95">
                                          · {g.remark2Name}
                                        </span>
                                      )}
                                    </span>
                                    <span className="shrink-0 font-mono font-bold tabular-nums">
                                      {g.totalCoils} {isThai ? "ม้วน" : "c"} ·{" "}
                                      {formatTons(g.totalWeightKg)}T
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ))}
                      {day.vendors.length > 5 && (
                        <div className="pl-1 text-[10px] text-[#6a6d70] dark:text-slate-400">
                          + {day.vendors.length - 5} {isThai ? "ผู้ขายอื่น" : "more vendors"}
                        </div>
                      )}
                    </div>

                    {/* Quick Bulk Door Assignment */}
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-[#e5eaee] pt-2 dark:border-[#1e3a5f]">
                      <div className="flex flex-wrap items-center gap-1 text-[10.5px] font-semibold text-[#6a6d70] dark:text-slate-400">
                        <span>{isThai ? "จัดสรรประตู:" : "Assign door:"}</span>
                        {Object.entries(day.assignedByDoor).map(([door, count]) => (
                          <span
                            key={door}
                            className="inline-flex items-center rounded-[3px] bg-[#edf7fb] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#075985] dark:bg-sky-950/70 dark:text-sky-200"
                          >
                            {door}:{count}
                          </span>
                        ))}
                      </div>
                      <select
                        value=""
                        onChange={(e) => {
                          if (e.target.value === "__CLEAR__") {
                            void handleBulkAssignDateDoor(day.delivDateYmd, "");
                          } else if (e.target.value) {
                            void handleBulkAssignDateDoor(day.delivDateYmd, e.target.value);
                          }
                        }}
                        aria-label={
                          isThai
                            ? `จัดสรรประตูให้แผนวันที่ ${day.delivDateDisplay}`
                            : `Bulk assign door for ${day.delivDateDisplay}`
                        }
                        className="h-[26px] rounded-[4px] border border-[#b9c9d2] bg-white px-2 !text-[11px] font-semibold text-[#1d2d3e] cursor-pointer focus:border-[#087eaf] focus:outline-none dark:border-[#1e3a5f] dark:bg-[#111e38] dark:text-slate-200"
                      >
                        <option value="">{isThai ? "-- เลือกประตู --" : "-- Door --"}</option>
                        {INBOUND_ALL_DOORS.map((door) => (
                          <option key={door} value={door}>
                            {isThai ? `ประตู ${door}` : `Door ${door}`}
                          </option>
                        ))}
                        <option value="__CLEAR__">
                          {isThai ? "ล้างประตูที่จัดสรร" : "Clear assignment"}
                        </option>
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* ================================================================= */}
          {/* 4. SAP ZMMR010 Detailed Inbound Table Panel                       */}
          {/* ================================================================= */}
          <section className={FIORI_PANEL}>
            {/* Panel Header (Matches TransportOperations Table Panel Header) */}
            <div className={FIORI_PANEL_HEADER}>
              <div className="flex items-center gap-2">
                <FileSpreadsheet size={14} className="text-[#087eaf] dark:text-[#38bdf8]" />
                <h3 className="text-[12.5px] font-bold text-[#1d2d3e] dark:text-white">
                  {isThai
                    ? "รายการแผนแจ้งเข้าเหล็กม้วน (SAP ZMMR010)"
                    : "SAP ZMMR010 Inbound Coil List"}
                </h3>
                <span className="font-mono text-[11.5px] font-semibold text-[#6a6d70] tabular-nums dark:text-slate-400">
                  ({formatNumber(filteredItems.length)}/{formatNumber(summary.enrichedItems.length)})
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <span className="text-[11.5px] font-semibold text-[#4a5568] tabular-nums dark:text-slate-300">
                  {isThai ? "น้ำหนักรวม:" : "Weight:"}{" "}
                  <strong className="font-mono text-orange-700 dark:text-orange-300">
                    {formatTons(filteredWeightKg)} {isThai ? "ตัน" : "T"}
                  </strong>
                </span>
                {hasActiveTableFilters && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className={FIORI_BTN_COMPACT_SECONDARY}
                  >
                    <RotateCcw size={11} className="shrink-0" />
                    <span>{isThai ? "ล้างตัวกรอง" : "Reset"}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Uniform 30px Compact Filter Toolbar (Matches TransportOperations) */}
            <div className="flex flex-wrap items-center gap-2 border-b border-[#d9e0e5] bg-white px-3.5 py-2 dark:border-[#1e3a5f] dark:bg-[#0f1d36]">
              <div className="relative min-w-[200px] flex-1 max-w-[320px]">
                <Search
                  size={13}
                  className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[#6a6d70] dark:text-slate-400"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    isThai
                      ? "ค้นหา Coil, ผู้ขาย, PO, Material, Remark 2..."
                      : "Search Coil, Vendor, PO, Remark 2..."
                  }
                  className={`${FIORI_CONTROL_INPUT} w-full pl-8`}
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Filter size={12} className="shrink-0 text-[#6a6d70] dark:text-slate-400" />
                <select
                  value={selectedDateFilter}
                  onChange={(e) => setSelectedDateFilter(e.target.value)}
                  aria-label={isThai ? "กรองตามวันที่แจ้งเข้า" : "Filter by delivery date"}
                  className={FIORI_CONTROL_SELECT}
                >
                  <option value="ALL">{isThai ? "ทุกวันที่แจ้งเข้า" : "All Dates"}</option>
                  {summary.dailyPlan.map((d) => (
                    <option key={d.delivDateYmd} value={d.delivDateYmd}>
                      {d.delivDateDisplay} ({d.totalCoils})
                    </option>
                  ))}
                </select>

                <select
                  value={selectedVendorFilter}
                  onChange={(e) => setSelectedVendorFilter(e.target.value)}
                  aria-label={isThai ? "กรองตามผู้ขาย" : "Filter by vendor"}
                  className={`${FIORI_CONTROL_SELECT} max-w-[210px]`}
                >
                  <option value="ALL">{isThai ? "ทุกผู้ขาย (Vendor)" : "All Vendors"}</option>
                  {vendorOptions.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>

                {summary.ssiTransportSummary.totalCoils > 0 && (
                  <select
                    value={selectedTransportFilter}
                    onChange={(e) => setSelectedTransportFilter(e.target.value)}
                    aria-label={isThai ? "กรองตามประเภทขนส่ง สหวิริยา" : "Filter by SSI transport mode"}
                    className={`${FIORI_CONTROL_SELECT} max-w-[210px]`}
                  >
                    <option value="ALL">{isThai ? "ทุกประเภทขนส่ง" : "All Transport"}</option>
                    {summary.ssiTransportSummary.seaTotalCoils > 0 && (
                      <option value="SEA_ALL">
                        {isThai
                          ? `ทางเรือ ทั้งหมด (${summary.ssiTransportSummary.seaTotalCoils})`
                          : `Sea All (${summary.ssiTransportSummary.seaTotalCoils})`}
                      </option>
                    )}
                    {summary.ssiTransportSummary.seaGroupsByRemark2.map((g) => (
                      <option key={`SEA::${g.remark2Name}`} value={`SEA::${g.remark2Name}`}>
                        {isThai
                          ? `ทางเรือ · ${g.remark2Name} (${g.totalCoils})`
                          : `Sea · ${g.remark2Name} (${g.totalCoils})`}
                      </option>
                    ))}
                    {summary.ssiTransportSummary.truckTotalCoils > 0 && (
                      <option value="TRUCK">
                        {isThai
                          ? `ทางรถ (${summary.ssiTransportSummary.truckTotalCoils})`
                          : `Truck (${summary.ssiTransportSummary.truckTotalCoils})`}
                      </option>
                    )}
                  </select>
                )}

                <select
                  value={selectedArrivalFilter}
                  onChange={(e) =>
                    setSelectedArrivalFilter(
                      e.target.value as "ALL" | "pending" | "received"
                    )
                  }
                  aria-label={isThai ? "กรองตามสถานะรับเข้า" : "Filter by arrival status"}
                  className={FIORI_CONTROL_SELECT}
                >
                  <option value="ALL">{isThai ? "ทุกสถานะ" : "All Status"}</option>
                  <option value="pending">{isThai ? "รอรับเข้าเท่านั้น" : "Pending Only"}</option>
                  <option value="received">{isThai ? "รับเข้าคลังแล้ว" : "Already Received"}</option>
                </select>
              </div>
            </div>

            {/* Compact Data Table (Aligned with TransportOperations + 5 Orange Key Columns) */}
            <div className="max-h-[520px] overflow-x-auto overflow-y-auto">
              <table className="w-full border-collapse text-left text-[11.5px]">
                <thead className="sticky top-0 z-10 border-b border-[#d9e0e5] bg-[#f2f5f7] dark:border-[#1e3a5f] dark:bg-[#0a162b]">
                  <tr>
                    <th className="!px-2 !py-2 text-left font-bold whitespace-nowrap text-[#4a5568] dark:text-slate-300">
                      #
                    </th>
                    <th className="!px-2.5 !py-2 text-left font-bold whitespace-nowrap !bg-orange-100/90 !text-orange-900 border-b-2 border-orange-400 dark:!bg-orange-950/75 dark:!text-orange-200 dark:border-orange-500">
                      Deliv. Date
                    </th>
                    <th
                      className="!px-2.5 !py-2 text-left font-bold whitespace-nowrap !bg-orange-100/90 !text-orange-900 border-b-2 border-orange-400 dark:!bg-orange-950/75 dark:!text-orange-200 dark:border-orange-500"
                      title="Account Number of Vendor or Creditor"
                    >
                      {isThai ? "ผู้ขาย (Vendor)" : "Vendor"}
                    </th>
                    <th className="!px-2.5 !py-2 text-left font-bold whitespace-nowrap !bg-orange-100/90 !text-orange-900 border-b-2 border-orange-400 dark:!bg-orange-950/75 dark:!text-orange-200 dark:border-orange-500">
                      Coil
                    </th>
                    <th className="!px-2.5 !py-2 text-right font-bold whitespace-nowrap !bg-orange-100/90 !text-orange-900 border-b-2 border-orange-400 dark:!bg-orange-950/75 dark:!text-orange-200 dark:border-orange-500">
                      GR Weight
                    </th>
                    <th className="!px-2.5 !py-2 text-left font-bold whitespace-nowrap !bg-orange-100/90 !text-orange-900 border-b-2 border-orange-400 dark:!bg-orange-950/75 dark:!text-orange-200 dark:border-orange-500">
                      {isThai ? "Remark 2 / ขนส่ง" : "Remark 2 / Transport"}
                    </th>
                    <th className="!px-2.5 !py-2 text-left font-bold whitespace-nowrap text-[#4a5568] dark:text-slate-300">
                      PO / Item
                    </th>
                    <th className="!px-2.5 !py-2 text-left font-bold whitespace-nowrap text-[#4a5568] dark:text-slate-300">
                      Material / Short Text
                    </th>
                    <th className="!px-2.5 !py-2 text-left font-bold whitespace-nowrap text-[#4a5568] dark:text-slate-300">
                      Remark 1 / Job
                    </th>
                    <th className="!px-2 !py-2 text-center font-bold whitespace-nowrap text-[#4a5568] dark:text-slate-300">
                      {isThai ? "สถานะ" : "Status"}
                    </th>
                    <th className="!px-2 !py-2 text-center font-bold whitespace-nowrap text-[#4a5568] dark:text-slate-300">
                      {isThai ? "ประตู" : "Door"}
                    </th>
                    <th className="!px-2 !py-2 text-center font-bold whitespace-nowrap text-[#4a5568] dark:text-slate-300">
                      {isThai ? "ลบ" : "Del"}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5eaee] dark:divide-[#1e3a5f]">
                  {filteredItems.map((row, idx) => (
                    <tr
                      key={row.id}
                      className="transition-colors hover:bg-[#f5faff] dark:hover:bg-[#152544]"
                    >
                      <td className="!px-2 !py-1.5 font-mono text-[11px] text-[#6a6d70] tabular-nums dark:text-slate-400">
                        {idx + 1}
                      </td>

                      {/* Highlighted 1: Deliv. Date */}
                      <td className="!px-2.5 !py-1.5 font-mono font-bold whitespace-nowrap text-orange-900 tabular-nums !bg-orange-50/55 dark:!bg-orange-950/25 dark:text-orange-200">
                        {formatYmdToThaiDisplay(row.delivDateYmd)}
                      </td>

                      {/* Highlighted 2: Vendor Name (with Coil 00* -> G Steel, HB* -> G J Steel) */}
                      <td
                        className="max-w-[175px] !px-2.5 !py-1.5 !bg-orange-50/55 dark:!bg-orange-950/25"
                        title={`${row.displayVendorName}${row.vendorCode ? ` (${row.vendorCode})` : ""}`}
                      >
                        <div className="truncate font-semibold text-[#1d2d3e] dark:text-white">
                          {row.displayVendorName}
                        </div>
                        {row.vendorCode && (
                          <div className="font-mono text-[10px] text-[#6a6d70] dark:text-slate-400">
                            {row.vendorCode}
                          </div>
                        )}
                      </td>

                      {/* Highlighted 3: Coil No */}
                      <td className="!px-2.5 !py-1.5 font-mono font-bold whitespace-nowrap text-[#1d2d3e] !bg-orange-50/55 dark:!bg-orange-950/25 dark:text-white">
                        {row.coilNo}
                        {row.heat && (
                          <div className="text-[10px] font-normal text-[#6a6d70] dark:text-slate-400">
                            Heat: {row.heat}
                          </div>
                        )}
                      </td>

                      {/* Highlighted 4: GR Weight */}
                      <td className="!px-2.5 !py-1.5 text-right font-mono font-bold whitespace-nowrap text-[#1d2d3e] tabular-nums !bg-orange-50/55 dark:!bg-orange-950/25 dark:text-white">
                        {formatNumber(row.grWeightKg, 0)}
                        <div className="text-[10px] font-normal text-[#6a6d70] dark:text-slate-400">
                          {formatTons(row.grWeightKg)} T
                        </div>
                      </td>

                      {/* Highlighted 5: Remark 2 / SSI Transport Mode */}
                      <td className="!px-2.5 !py-1.5 font-semibold whitespace-nowrap text-orange-900 !bg-orange-50/55 dark:!bg-orange-950/25 dark:text-orange-200">
                        {row.isSsiVendor && row.transportMode === "sea" ? (
                          <div className="flex flex-col items-start gap-0.5">
                            <span className="inline-flex items-center gap-1 rounded-[3px] border border-sky-300 bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold leading-none text-sky-900 dark:border-sky-700 dark:bg-sky-950/75 dark:text-sky-200">
                              <Ship size={10} />
                              <span>{isThai ? "ทางเรือ" : "Sea"}</span>
                            </span>
                            <span className="font-mono text-[10.5px] font-semibold text-[#1d2d3e] dark:text-slate-200">
                              {row.remark2Name}
                            </span>
                          </div>
                        ) : row.isSsiVendor && row.transportMode === "truck" ? (
                          <span className="inline-flex items-center gap-1 rounded-[3px] border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold leading-none text-amber-900 dark:border-amber-700 dark:bg-amber-950/75 dark:text-amber-200">
                            <Truck size={10} />
                            <span>{isThai ? "ทางรถ" : "Truck"}</span>
                          </span>
                        ) : row.remark2 ? (
                          row.remark2
                        ) : (
                          <span className="font-normal text-slate-400">-</span>
                        )}
                      </td>

                      {/* Supporting: Purch.Doc / Item */}
                      <td className="!px-2.5 !py-1.5 font-mono whitespace-nowrap text-[#4a5568] dark:text-slate-300">
                        {row.purchDoc || "-"}
                        {row.item ? <span className="text-slate-400">/{row.item}</span> : null}
                      </td>

                      {/* Supporting: Material & Short Text */}
                      <td
                        className="max-w-[185px] !px-2.5 !py-1.5"
                        title={`${row.shortText} (${row.material})`}
                      >
                        <div className="truncate text-[#1d2d3e] dark:text-slate-100">
                          {row.shortText || "-"}
                        </div>
                        {row.material && (
                          <div className="truncate font-mono text-[10px] text-[#6a6d70] dark:text-slate-400">
                            {row.material}
                          </div>
                        )}
                      </td>

                      {/* Supporting: Remark 1 & Job no */}
                      <td className="!px-2.5 !py-1.5 whitespace-nowrap">
                        <div className="text-[#1d2d3e] dark:text-slate-200">
                          {row.remark1 || "-"}
                        </div>
                        {row.jobNo && (
                          <div className="font-mono text-[10px] text-[#087eaf] dark:text-sky-400">
                            {row.jobNo}
                          </div>
                        )}
                      </td>

                      {/* Live Stock Cross-Check Status */}
                      <td className="!px-2 !py-1.5 text-center whitespace-nowrap">
                        {row.arrivalStatus === "pending" ? (
                          <span className="inline-flex items-center rounded-[3px] bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold leading-none text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                            {isThai ? "รอรับเข้า" : "Pending"}
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 rounded-[3px] bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold leading-none text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                            title={row.matchedStockLocation || ""}
                          >
                            <PackageCheck size={10} />
                            <span>
                              {row.arrivalStatus === "already_in_stock"
                                ? isThai
                                  ? `รับแล้ว (${row.matchedStockLocation || "-"})`
                                  : `In Stock`
                                : isThai
                                ? "จ่ายออกแล้ว"
                                : "Issued"}
                            </span>
                          </span>
                        )}
                      </td>

                      {/* Inline Target Door Assignment */}
                      <td className="!px-2 !py-1.5 text-center whitespace-nowrap">
                        <select
                          value={row.assignedDoor || ""}
                          onChange={(e) => void handleAssignItemDoor(row.id, e.target.value)}
                          disabled={row.arrivalStatus !== "pending"}
                          aria-label={
                            isThai
                              ? `เลือกประตูจัดเก็บสำหรับม้วน ${row.coilNo}`
                              : `Select target door for coil ${row.coilNo}`
                          }
                          className="h-[24px] rounded-[4px] border border-[#b9c9d2] bg-white px-1.5 !text-[11px] font-bold text-[#1d2d3e] cursor-pointer disabled:opacity-50 dark:border-[#1e3a5f] dark:bg-[#0c1930] dark:text-slate-100"
                        >
                          <option value="">-</option>
                          {INBOUND_ALL_DOORS.map((door) => (
                            <option key={door} value={door}>
                              {door}
                            </option>
                          ))}
                        </select>
                      </td>

                      {/* Delete Row */}
                      <td className="!px-2 !py-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => void handleDeleteSingleItem(row.id)}
                          aria-label={
                            isThai ? `ลบม้วน ${row.coilNo}` : `Delete coil ${row.coilNo}`
                          }
                          className="inline-flex h-[24px] w-[24px] items-center justify-center rounded-[4px] text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 cursor-pointer"
                        >
                          <Trash2 size={12} />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredItems.length === 0 && (
                    <tr>
                      <td
                        colSpan={12}
                        className="px-4 py-8 text-center text-[12px] text-[#6a6d70] dark:text-slate-400"
                      >
                        {isThai
                          ? "ไม่พบรายการม้วนที่ตรงกับเงื่อนไขการค้นหา"
                          : "No coils match the current filters"}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* ===================================================================== */}
      {/* 5. SAP ZMMR010 Paste Modal                                            */}
      {/* ===================================================================== */}
      {isPasteModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label={isThai ? "วางข้อมูลแผน Inbound SAP ZMMR010" : "Paste SAP ZMMR010 Plan"}
        >
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[6px] border border-[#d9e0e5] bg-white shadow-2xl dark:border-[#1e3a5f] dark:bg-[#111e38]">
            {/* Modal Header */}
            <div className={FIORI_PANEL_HEADER}>
              <div>
                <h3 className="flex items-center gap-1.5 text-[13.5px] font-bold text-[#1d2d3e] dark:text-white">
                  <ClipboardPaste size={15} className="text-orange-600 dark:text-orange-400" />
                  <span>
                    {isThai
                      ? "วางข้อมูลแผนแจ้งเข้า SAP ZMMR010 (Vendor Packing List)"
                      : "Paste SAP ZMMR010 (Vendor Packing List)"}
                  </span>
                </h3>
                <p className="mt-0.5 text-[11px] text-[#6a6d70] dark:text-slate-400">
                  {isThai
                    ? "คัดลอกตารางจาก Excel / SAP แล้วกด Ctrl+V วางด้านล่าง (รองรับทั้ง 19 คอลัมน์และ Remark 2 แบบขึ้นบรรทัดใหม่)"
                    : "Copy table rows directly from SAP ZMMR010 or Excel and press Ctrl+V below."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPasteModalOpen(false)}
                aria-label={isThai ? "ปิดหน้าต่าง" : "Close modal"}
                className="flex h-[28px] w-[28px] items-center justify-center rounded-[4px] text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5">
              <textarea
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                rows={7}
                placeholder={
                  isThai
                    ? "Status\tDeliv. Date\tPurch.Doc.\tItem\tVendor\tAccount Number of Vendor or Creditor\tMaterial\tShort Text\tHeat\tCoil\tGR Weight\tCount.\tRemark 1\tRemark 2..."
                    : "Paste tab-separated or CSV rows from SAP ZMMR010 here..."
                }
                aria-label={isThai ? "ช่องวางข้อมูล SAP ZMMR010" : "SAP ZMMR010 paste area"}
                className="w-full rounded-[4px] border border-[#b9c9d2] bg-[#fafcfd] p-2.5 font-mono !text-[11.5px] text-[#1d2d3e] focus:border-[#087eaf] focus:outline-none dark:border-[#1e3a5f] dark:bg-[#091322] dark:text-slate-100"
              />

              {/* Import Mode Selector */}
              <div className="flex flex-wrap items-center gap-3 text-[11.5px]">
                <span className="font-bold text-[#32363a] dark:text-slate-200">
                  {isThai ? "รูปแบบการนำเข้า:" : "Import Mode:"}
                </span>
                {(
                  [
                    {
                      id: "merge",
                      th: "ผสานกับแผนเดิม (อัปเดตม้วนซ้ำ)",
                      en: "Merge with existing",
                    },
                    {
                      id: "replace_dates",
                      th: "แทนที่เฉพาะวันที่ที่มีในข้อมูลนี้",
                      en: "Replace matching dates",
                    },
                    {
                      id: "replace_all",
                      th: "ล้างแผนเดิมทั้งหมดแล้วนำเข้าใหม่",
                      en: "Replace entire plan",
                    },
                  ] as const
                ).map((opt) => (
                  <label
                    key={opt.id}
                    className="inline-flex cursor-pointer items-center gap-1.5 text-[#32363a] dark:text-slate-300"
                  >
                    <input
                      type="radio"
                      name="zmmr010_import_mode"
                      checked={importMode === opt.id}
                      onChange={() => setImportMode(opt.id)}
                      className="text-orange-600 focus:ring-orange-500"
                    />
                    <span className="font-semibold">{isThai ? opt.th : opt.en}</span>
                  </label>
                ))}
              </div>

              {/* Live Parse Preview */}
              {pastePreview && (
                <div className="space-y-2 rounded-[5px] border border-[#d9e0e5] bg-[#f7f9fb] p-2.5 dark:border-[#1e3a5f] dark:bg-[#0c1930]">
                  <div className="flex flex-wrap items-center gap-2 text-[11.5px] font-bold">
                    <span className="rounded-[4px] bg-emerald-100 px-2 py-0.5 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
                      {isThai
                        ? `อ่านได้ ${formatNumber(pastePreview.items.length)} ม้วน`
                        : `Parsed ${formatNumber(pastePreview.items.length)} coils`}
                    </span>
                    <span className="rounded-[4px] bg-orange-100 px-2 py-0.5 text-orange-800 dark:bg-orange-950/60 dark:text-orange-200">
                      {pastePreview.datesDetected.length} {isThai ? "วันส่งมอบ" : "dates"} (
                      {pastePreview.datesDetected.map(formatYmdToThaiDisplay).join(", ")})
                    </span>
                    <span className="font-mono text-[#1d2d3e] tabular-nums dark:text-slate-200">
                      {formatTons(pastePreview.totalWeightKg)} {isThai ? "ตัน" : "Tons"}
                    </span>
                  </div>

                  {pastePreview.warnings.length > 0 && (
                    <div className="space-y-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                      {pastePreview.warnings.map((w, idx) => (
                        <div key={idx}>• {w}</div>
                      ))}
                    </div>
                  )}

                  {pastePreview.items.length > 0 && (
                    <div className="max-h-[200px] overflow-x-auto rounded-[4px] border border-[#d9e0e5] bg-white dark:border-[#1e3a5f] dark:bg-[#111e38]">
                      <table className="w-full border-collapse text-[11px]">
                        <thead className="sticky top-0 bg-orange-100/80 text-orange-900 dark:bg-orange-950/50 dark:text-orange-200">
                          <tr>
                            <th className="!px-2 !py-1.5 text-left">Deliv. Date</th>
                            <th className="!px-2 !py-1.5 text-left">Vendor Name</th>
                            <th className="!px-2 !py-1.5 text-left">Coil</th>
                            <th className="!px-2 !py-1.5 text-right">GR Weight</th>
                            <th className="!px-2 !py-1.5 text-left">
                              {isThai ? "Remark 2 / ขนส่ง" : "Remark 2 / Transport"}
                            </th>
                            <th className="!px-2 !py-1.5 text-left">Short Text</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#e5eaee] dark:divide-[#1e3a5f]">
                          {pastePreview.items.slice(0, 8).map((row) => {
                            const transport = resolveInboundTransportInfo(row.vendorName, row.remark2);
                            return (
                              <tr key={row.id}>
                                <td className="!px-2 !py-1 font-mono font-bold whitespace-nowrap">
                                  {formatYmdToThaiDisplay(row.delivDateYmd)}
                                </td>
                                <td className="max-w-[190px] truncate !px-2 !py-1 font-semibold">
                                  {row.vendorName}
                                </td>
                                <td className="!px-2 !py-1 font-mono font-bold whitespace-nowrap">
                                  {row.coilNo}
                                </td>
                                <td className="!px-2 !py-1 text-right font-mono whitespace-nowrap tabular-nums">
                                  {formatNumber(row.grWeightKg, 0)}
                                </td>
                                <td className="!px-2 !py-1 whitespace-nowrap">
                                  {transport.isSsi && transport.transportMode === "sea" ? (
                                    <span className="inline-flex items-center gap-1 text-[10.5px]">
                                      <span className="inline-flex items-center gap-0.5 rounded-[3px] bg-sky-100 px-1.5 py-0.5 font-bold leading-none text-sky-900 dark:bg-sky-950/70 dark:text-sky-200">
                                        <Ship size={10} />
                                        {isThai ? "ทางเรือ" : "Sea"}
                                      </span>
                                      <span className="font-mono font-semibold">
                                        {transport.remark2Name}
                                      </span>
                                    </span>
                                  ) : transport.isSsi && transport.transportMode === "truck" ? (
                                    <span className="inline-flex items-center gap-0.5 rounded-[3px] bg-amber-100 px-1.5 py-0.5 text-[10.5px] font-bold leading-none text-amber-900 dark:bg-amber-950/70 dark:text-amber-200">
                                      <Truck size={10} />
                                      {isThai ? "ทางรถ" : "Truck"}
                                    </span>
                                  ) : (
                                    row.remark2 || "-"
                                  )}
                                </td>
                                <td className="max-w-[190px] truncate !px-2 !py-1 text-slate-500">
                                  {row.shortText}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      {pastePreview.items.length > 8 && (
                        <div className="border-t border-[#e5eaee] bg-[#f7f9fb] px-2 py-1 text-[10.5px] text-[#6a6d70] dark:border-[#1e3a5f] dark:bg-[#0c1930] dark:text-slate-400">
                          {isThai
                            ? `... และอีก ${pastePreview.items.length - 8} รายการ`
                            : `... and ${pastePreview.items.length - 8} more rows`}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-end gap-2 border-t border-[#d9e0e5] bg-[#f7f9fb] px-3.5 py-2 dark:border-[#1e3a5f] dark:bg-[#0d1b33]">
              <button
                type="button"
                onClick={() => setIsPasteModalOpen(false)}
                className={FIORI_BTN_SECONDARY}
              >
                {isThai ? "ยกเลิก" : "Cancel"}
              </button>
              <button
                type="button"
                disabled={!pastePreview || pastePreview.items.length === 0 || isSaving}
                onClick={() => void handleConfirmPasteImport()}
                className={FIORI_BTN_ORANGE}
              >
                <CheckCircle2 size={13} />
                <span>
                  {isThai
                    ? `ยืนยันนำเข้าแผน Inbound${
                        pastePreview && pastePreview.items.length > 0
                          ? ` (${formatNumber(pastePreview.items.length)} ม้วน)`
                          : ""
                      }`
                    : `Import Plan${
                        pastePreview && pastePreview.items.length > 0
                          ? ` (${formatNumber(pastePreview.items.length)} coils)`
                          : ""
                      }`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
