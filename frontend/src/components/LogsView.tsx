"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw, Search, Trash2 } from "lucide-react";
import {
  clearLogs,
  fetchLogs,
  getExportCsvUrl,
  resolveMediaUrl,
} from "@/lib/api";
import type { RecognitionLogOut } from "@/lib/types";

type StatusFilter = "all" | "recognized" | "unknown";

export function LogsView() {
  const [items, setItems] = useState<RecognitionLogOut[]>([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchLogs({ status, search, limit: 150, offset: 0 });
      setItems(data.items);
      setTotal(data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load logs");
    } finally {
      setLoading(false);
    }
  }, [status, search]);

  useEffect(() => {
    const t = window.setTimeout(load, 150);
    return () => window.clearTimeout(t);
  }, [load]);

  const handleClear = async () => {
    try {
      await clearLogs();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to clear logs");
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#000000]">
      {/* Filter Bar */}
      <div className="shrink-0 border-b border-[#222222] bg-[#0A0A0A] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center border border-[#222222] bg-[#000000] p-0.5">
            {(["all", "recognized", "unknown"] as StatusFilter[]).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setStatus(opt)}
                className={`px-2.5 py-1 text-xs capitalize cursor-pointer ${
                  status === opt
                    ? "bg-[#111111] text-[#EDEDED] border border-[#333333]"
                    : "text-[#888888] hover:text-[#EDEDED] border border-transparent"
                }`}
              >
                {opt}
              </button>
            ))}
          </div>

          <div className="relative w-56">
            <Search
              className="w-3.5 h-3.5 text-[#555555] absolute left-2.5 top-1/2 -translate-y-1/2"
              strokeWidth={1.5}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search identity..."
              className="w-full border border-[#222222] bg-[#000000] pl-8 pr-2.5 py-1.5 text-xs text-[#EDEDED] placeholder-[#555555] focus:border-[#333333] focus:outline-none"
            />
          </div>

          <span className="tabular-metric text-[11px] text-[#888888]">
            {total} EVENTS
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={load}
            className="flex items-center gap-1.5 border border-[#222222] bg-[#000000] px-2.5 py-1.5 text-xs text-[#EDEDED] hover:border-[#333333] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>Refresh</span>
          </button>

          {items.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="flex items-center gap-1.5 border border-[#222222] bg-[#000000] px-2.5 py-1.5 text-xs text-[#888888] hover:text-[#F43F5E] hover:border-[#333333] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Clear</span>
            </button>
          )}

          <a
            href={getExportCsvUrl(status, search)}
            download="recognition_logs.csv"
            className="flex items-center gap-1.5 bg-[#FFFFFF] text-[#000000] px-3.5 py-1.5 text-xs font-medium hover:bg-[#EDEDED]"
          >
            <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>Export CSV</span>
          </a>
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto">
        {error && (
          <div className="m-4 border border-[#F43F5E] bg-[rgba(244,63,94,0.12)] px-3 py-2 text-xs text-[#F43F5E]">
            {error}
          </div>
        )}

        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 bg-[#0A0A0A] border-b border-[#222222] z-10">
            <tr className="h-9 font-mono-label text-[11px] uppercase tracking-[0.04em] text-[#888888]">
              <th className="px-4 font-medium w-16">Snapshot</th>
              <th className="px-4 font-medium">Timestamp</th>
              <th className="px-4 font-medium">Identity</th>
              <th className="px-4 font-medium">Status</th>
              <th className="px-4 font-medium w-48">Confidence</th>
              <th className="px-4 font-medium">Source</th>
              <th className="px-4 font-medium text-right">Threshold</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#222222] text-xs">
            {loading && items.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center tabular-metric text-[#888888]">
                  LOADING RECOGNITION LOGS...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center tabular-metric text-[#555555]">
                  NO RECOGNITION EVENTS RECORDED
                </td>
              </tr>
            ) : (
              items.map((log) => {
                const snap = resolveMediaUrl(log.snapshot_url);
                return (
                  <tr
                    key={log.id}
                    className="hover:bg-[#0A0A0A] transition-colors"
                  >
                    <td className="px-4 py-2">
                      <div className="w-9 h-9 border border-[#222222] bg-[#0A0A0A] overflow-hidden">
                        {snap ? (
                          <img
                            src={snap}
                            alt={log.name}
                            className="w-full h-full object-cover"
                          />
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-2 tabular-metric text-[#888888] whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-2 font-medium text-[#EDEDED]">
                      {log.name}
                    </td>
                    <td className="px-4 py-2">
                      <span
                        className={`tabular-metric text-[10px] px-1.5 py-0.5 border ${
                          log.is_recognized
                            ? "border-[#10B981] bg-[rgba(16,185,129,0.12)] text-[#10B981]"
                            : "border-[#F43F5E] bg-[rgba(244,63,94,0.12)] text-[#F43F5E]"
                        }`}
                      >
                        {log.is_recognized ? "RECOGNIZED" : "UNKNOWN"}
                      </span>
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-2.5">
                        <span className="tabular-metric w-12 text-[#EDEDED]">
                          {log.confidence.toFixed(1)}%
                        </span>
                        <div className="flex-1 h-1 bg-[#222222]">
                          <div
                            className="h-full"
                            style={{
                              width: `${Math.min(100, Math.max(0, log.confidence))}%`,
                              backgroundColor: log.is_recognized
                                ? "#10B981"
                                : "#F43F5E",
                            }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-2 tabular-metric uppercase text-[#888888]">
                      {log.source}
                    </td>
                    <td className="px-4 py-2 tabular-metric text-right text-[#888888]">
                      {log.threshold.toFixed(2)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
