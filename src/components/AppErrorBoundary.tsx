/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { AlertTriangle, RotateCcw, Trash2 } from "lucide-react";
import { pruneStaleLocalStorageCaches } from "../utils/asyncStorageCache";

interface AppErrorBoundaryProps {
  children: React.ReactNode;
  compact?: boolean;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: "",
    };
  }

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || "เกิดข้อผิดพลาดในการแสดงผลหน้าจอ",
    };
  }

  componentDidCatch(error: Error): void {
    const msg = error?.message || "";
    if (
      msg.includes("QuotaExceededError") ||
      msg.includes("INTERNAL ASSERTION FAILED") ||
      msg.includes("firestore")
    ) {
      pruneStaleLocalStorageCaches({
        removeOrphanFirestoreKeys: true,
        aggressive: true,
      });
    }
    console.error("UI ErrorBoundary caught error:", error);
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false, errorMessage: "" });
  };

  private handleCleanCacheAndReload = (): void => {
    pruneStaleLocalStorageCaches({
      removeOrphanFirestoreKeys: true,
      aggressive: true,
    });
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { compact } = this.props;

    return (
      <div
        className={
          compact
            ? "rounded-[6px] border border-[#d9e0e5] bg-white p-6 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-[#1e3a5f] dark:bg-[#111e38]"
            : "flex min-h-screen items-center justify-center bg-[#f4f7fa] p-6 dark:bg-[#081224]"
        }
      >
        <div className="mx-auto max-w-[460px] rounded-[6px] border border-[#d9e0e5] bg-white p-5 text-left shadow-sm dark:border-[#1e3a5f] dark:bg-[#111e38]">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] bg-amber-50 text-[#c66900] dark:bg-amber-950/50 dark:text-amber-300">
              <AlertTriangle size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-[14px] font-bold text-[#1d2d3e] dark:text-slate-100">
                ไม่สามารถแสดงผลหน้านี้ได้ชั่วคราว
              </h2>
              <p className="mt-1 text-[12px] leading-relaxed text-[#5b6770] dark:text-slate-300">
                พบข้อผิดพลาดระหว่างโหลดข้อมูลหรือแคชในเบราว์เซอร์เต็ม คุณสามารถลองโหลดซ้ำหรือล้างแคชชั่วคราวในเครื่องได้โดยไม่กระทบข้อมูลบนระบบคลาวด์
              </p>
              {this.state.errorMessage && (
                <div className="mt-2.5 max-h-[76px] overflow-auto rounded-[4px] border border-[#e5eaee] bg-[#f7f9fb] px-2.5 py-1.5 font-mono text-[10.5px] text-[#5b6770] dark:border-[#1e3a5f] dark:bg-[#0c1930] dark:text-slate-400">
                  {this.state.errorMessage.slice(0, 320)}
                </div>
              )}
              <div className="mt-3.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={this.handleRetry}
                  className="inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-[4px] border border-[#087eaf] bg-[#087eaf] px-3 text-[11.5px] font-semibold text-white transition-colors hover:bg-[#075985]"
                >
                  <RotateCcw size={12} />
                  <span>ลองโหลดใหม่</span>
                </button>
                <button
                  type="button"
                  onClick={this.handleCleanCacheAndReload}
                  className="inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-[4px] border border-[#b9c9d2] bg-white px-3 text-[11.5px] font-semibold text-[#1d2d3e] transition-colors hover:border-[#087eaf] hover:bg-[#edf7fb] dark:border-[#1e3a5f] dark:bg-[#0d1b33] dark:text-slate-200 dark:hover:border-[#38bdf8] dark:hover:bg-[#152b4f]"
                >
                  <Trash2 size={12} />
                  <span>ล้างแคชในเครื่องและรีเฟรช</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
