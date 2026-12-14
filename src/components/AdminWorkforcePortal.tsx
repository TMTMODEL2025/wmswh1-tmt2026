/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import {
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  Clock,
  FileBarChart2,
  FileWarning,
  ShieldCheck,
  Users,
} from "lucide-react";
import {
  Employee,
  Vehicle,
  VehicleAssignment,
  WmsActivityLogRecord,
} from "../types/officer";
import { EmployeeManagement } from "./EmployeeManagement";
import { WorkforceShiftScheduleView } from "./WorkforceShiftScheduleView";
import { DailyAttendanceView } from "./DailyAttendanceView";
import { DailyOtPlanView } from "./DailyOtPlanView";
import { AdminDailyReportView } from "./AdminDailyReportView";
import { AdminLeaveCalendarView } from "./AdminLeaveCalendarView";
import { AdminWarningLettersView } from "./AdminWarningLettersView";
import { AppErrorBoundary } from "./AppErrorBoundary";

export type AdminWorkforceTab =
  | "workforce"
  | "shift_schedule"
  | "daily_attendance"
  | "ot_plan"
  | "daily_report"
  | "leave_calendar"
  | "warning_letters";

interface AdminWorkforcePortalProps {
  employees: Employee[];
  vehicles: Vehicle[];
  assignments: VehicleAssignment[];
  activityLogs?: WmsActivityLogRecord[];
  onUpdateEmployees: (updated: Employee[]) => void;
  onUpdateAssignments: (updated: VehicleAssignment[]) => void;
  onNavigateToAssignment?: () => void;
  onNavigateToVehicles?: () => void;
  onLogTransaction?: (activity: string, reference: string, status: string) => void;
  activeTab?: AdminWorkforceTab;
  onTabChange?: (tab: AdminWorkforceTab) => void;
}

export function AdminWorkforcePortal({
  employees,
  vehicles,
  assignments,
  onUpdateEmployees,
  onUpdateAssignments,
  onNavigateToAssignment,
  onNavigateToVehicles,
  onLogTransaction,
  activeTab: controlledTab,
  onTabChange,
}: AdminWorkforcePortalProps) {
  const [internalTab, setInternalTab] = useState<AdminWorkforceTab>("workforce");
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (tab: AdminWorkforceTab) => {
    setInternalTab(tab);
    onTabChange?.(tab);
  };

  return (
    <div className="space-y-3">
      {/* Top Portal Tabs (SAP Fiori Compact) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[#d9e0e5] bg-white px-3.5 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-[#1e3a5f] dark:bg-[#111e38] dark:shadow-none">
        <div
          role="tablist"
          aria-label="Admin & Workforce Portal Tabs"
          className="inline-flex h-[30px] items-stretch overflow-x-auto rounded-[4px] border border-[#b9c9d2] divide-x divide-[#b9c9d2] dark:border-[#1e3a5f] dark:divide-[#1e3a5f]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "workforce"}
            onClick={() => setActiveTab("workforce")}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3 !text-[12px] font-semibold !leading-none transition-colors cursor-pointer ${
              activeTab === "workforce"
                ? "bg-[#087eaf] text-white"
                : "bg-white text-[#1d2d3e] hover:bg-[#edf7fb] dark:bg-[#0c1930] dark:text-slate-200 dark:hover:bg-[#152b4f]"
            }`}
          >
            <Users size={13} />
            <span>ทะเบียนพนักงาน & สิทธิ์ส่วนงาน</span>
            <span className="font-mono text-[11px] font-semibold tabular-nums opacity-85">
              ({employees.length})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "shift_schedule"}
            onClick={() => setActiveTab("shift_schedule")}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3 !text-[12px] font-semibold !leading-none transition-colors cursor-pointer ${
              activeTab === "shift_schedule"
                ? "bg-[#087eaf] text-white"
                : "bg-white text-[#1d2d3e] hover:bg-[#edf7fb] dark:bg-[#0c1930] dark:text-slate-200 dark:hover:bg-[#152b4f]"
            }`}
          >
            <CalendarClock size={13} />
            <span>จัดตารางกะทำงาน</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "daily_attendance"}
            onClick={() => setActiveTab("daily_attendance")}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3 !text-[12px] font-semibold !leading-none transition-colors cursor-pointer ${
              activeTab === "daily_attendance"
                ? "bg-[#087eaf] text-white"
                : "bg-white text-[#1d2d3e] hover:bg-[#edf7fb] dark:bg-[#0c1930] dark:text-slate-200 dark:hover:bg-[#152b4f]"
            }`}
          >
            <ClipboardCheck size={13} />
            <span>เช็คชื่อประจำวัน</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "ot_plan"}
            onClick={() => setActiveTab("ot_plan")}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3 !text-[12px] font-semibold !leading-none transition-colors cursor-pointer ${
              activeTab === "ot_plan"
                ? "bg-[#087eaf] text-white"
                : "bg-white text-[#1d2d3e] hover:bg-[#edf7fb] dark:bg-[#0c1930] dark:text-slate-200 dark:hover:bg-[#152b4f]"
            }`}
          >
            <Clock size={13} />
            <span>วางแผน OT (Plan OT)</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "daily_report"}
            onClick={() => setActiveTab("daily_report")}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3 !text-[12px] font-semibold !leading-none transition-colors cursor-pointer ${
              activeTab === "daily_report"
                ? "bg-[#087eaf] text-white"
                : "bg-white text-[#1d2d3e] hover:bg-[#edf7fb] dark:bg-[#0c1930] dark:text-slate-200 dark:hover:bg-[#152b4f]"
            }`}
          >
            <FileBarChart2 size={13} />
            <span>รายงานประจำวัน</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "leave_calendar"}
            onClick={() => setActiveTab("leave_calendar")}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3 !text-[12px] font-semibold !leading-none transition-colors cursor-pointer ${
              activeTab === "leave_calendar"
                ? "bg-[#087eaf] text-white"
                : "bg-white text-[#1d2d3e] hover:bg-[#edf7fb] dark:bg-[#0c1930] dark:text-slate-200 dark:hover:bg-[#152b4f]"
            }`}
          >
            <CalendarDays size={13} />
            <span>ปฎิทิน</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "warning_letters"}
            onClick={() => setActiveTab("warning_letters")}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3 !text-[12px] font-semibold !leading-none transition-colors cursor-pointer ${
              activeTab === "warning_letters"
                ? "bg-[#087eaf] text-white"
                : "bg-white text-[#1d2d3e] hover:bg-[#edf7fb] dark:bg-[#0c1930] dark:text-slate-200 dark:hover:bg-[#152b4f]"
            }`}
          >
            <FileWarning size={13} />
            <span>ข้อมูลใบเตือน</span>
          </button>
        </div>

        <div className="hidden items-center gap-1.5 text-[11.5px] text-[#5b6770] xl:flex dark:text-slate-400">
          <ShieldCheck size={13} className="text-[#107e3e] dark:text-emerald-400" />
          <span>ฐานข้อมูลกลางสำหรับ Login รายส่วนงาน</span>
        </div>
      </div>

      <AppErrorBoundary key={activeTab} compact>
        {activeTab === "shift_schedule" ? (
          <WorkforceShiftScheduleView
            employees={employees}
            onUpdateEmployees={onUpdateEmployees}
            onLogTransaction={onLogTransaction}
          />
        ) : activeTab === "daily_attendance" ? (
          <DailyAttendanceView
            employees={employees}
            onLogTransaction={onLogTransaction}
          />
        ) : activeTab === "ot_plan" ? (
          <DailyOtPlanView
            employees={employees}
            onLogTransaction={onLogTransaction}
          />
        ) : activeTab === "daily_report" ? (
          <AdminDailyReportView
            employees={employees}
            onNavigateTab={setActiveTab}
            onLogTransaction={onLogTransaction}
          />
        ) : activeTab === "leave_calendar" ? (
          <AdminLeaveCalendarView
            employees={employees}
            onNavigateTab={setActiveTab}
          />
        ) : activeTab === "warning_letters" ? (
          <AdminWarningLettersView
            employees={employees}
            onLogTransaction={onLogTransaction}
          />
        ) : (
          <EmployeeManagement
            employees={employees}
            vehicles={vehicles}
            assignments={assignments}
            onUpdateEmployees={onUpdateEmployees}
            onUpdateAssignments={onUpdateAssignments}
            onNavigateToAssignment={onNavigateToAssignment}
            onNavigateToVehicles={onNavigateToVehicles}
            onLogTransaction={onLogTransaction}
            hideSubTabs
            hideAssignedVehicleColumn
          />
        )}
      </AppErrorBoundary>
    </div>
  );
}
