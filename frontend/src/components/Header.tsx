"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, Database, ScanFace, ScrollText } from "lucide-react";
import { useAppContext } from "./AppContext";

const NAV_ITEMS = [
  { href: "/", label: "Studio", icon: ScanFace },
  { href: "/registry", label: "Registry", icon: Database },
  { href: "/logs", label: "Logs", icon: ScrollText },
];

export function Header() {
  const pathname = usePathname();
  const { threshold, health, apiOnline, wsState } = useAppContext();

  const statusLabel =
    wsState === "connected"
      ? "WS: STREAMING"
      : apiOnline
      ? health?.model_ready
        ? "API: READY"
        : "API: WARMING"
      : "API: OFFLINE";

  const dotColor =
    wsState === "connected"
      ? "bg-[#3B82F6]"
      : apiOnline
      ? health?.model_ready
        ? "bg-[#10B981]"
        : "bg-[#F59E0B]"
      : "bg-[#F43F5E]";

  return (
    <header className="h-12 shrink-0 border-b border-[#222222] bg-[#0A0A0A] px-4 flex items-center justify-between gap-4 select-none">
      {/* Left: Brand & Engine Status */}
      <div className="flex items-center gap-4 min-w-0">
        <Link href="/" className="flex items-center gap-2.5 text-[#EDEDED] hover:text-white">
          <div className="w-6 h-6 border border-[#333333] bg-[#000000] flex items-center justify-center">
            <ScanFace className="w-3.5 h-3.5 text-[#EDEDED]" strokeWidth={1.5} />
          </div>
          <span className="font-mono-label text-xs font-medium tracking-[0.06em] uppercase whitespace-nowrap">
            VISION // MULTI-FACE
          </span>
        </Link>

        <div className="hidden sm:flex items-center gap-2 border border-[#222222] bg-[#000000] px-2.5 py-1">
          <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
          <span className="tabular-metric text-[11px] font-medium tracking-[0.04em] text-[#888888]">
            {statusLabel}
          </span>
        </div>
      </div>

      {/* Center: Segmented View Switcher */}
      <nav aria-label="Primary Views" className="flex items-center border border-[#222222] bg-[#000000] p-0.5">
        {NAV_ITEMS.map((item) => {
          const active =
            item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-1.5 px-3 py-1 text-xs transition-colors ${
                active
                  ? "bg-[#111111] text-[#EDEDED] border border-[#333333]"
                  : "text-[#888888] hover:text-[#EDEDED] border border-transparent"
              }`}
            >
              <Icon className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Right: Global Telemetry Readouts */}
      <div className="flex items-center gap-2.5">
        <div className="hidden md:flex items-center gap-1.5 border border-[#222222] bg-[#000000] px-2.5 py-1 text-[11px] text-[#888888] tabular-metric">
          <Activity className="w-3 h-3 text-[#888888]" strokeWidth={1.5} />
          <span>IDs: {health?.identity_count ?? 0}</span>
        </div>
        <div className="border border-[#222222] bg-[#000000] px-2.5 py-1 text-[11px] text-[#EDEDED] tabular-metric tracking-[0.03em]">
          THR: {threshold.toFixed(2)}
        </div>
      </div>
    </header>
  );
}
