"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { fetchHealth } from "@/lib/api";
import type { HealthResponse } from "@/lib/types";

export type EngineConnectionState = "idle" | "connecting" | "connected" | "error";

interface AppContextValue {
  threshold: number;
  setThreshold: (val: number) => void;
  health: HealthResponse | null;
  apiOnline: boolean;
  wsState: EngineConnectionState;
  setWsState: (state: EngineConnectionState) => void;
  refreshHealth: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [threshold, setThreshold] = useState<number>(0.45);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [apiOnline, setApiOnline] = useState<boolean>(false);
  const [wsState, setWsState] = useState<EngineConnectionState>("idle");

  const refreshHealth = useCallback(async () => {
    try {
      const data = await fetchHealth();
      setHealth(data);
      setApiOnline(true);
    } catch {
      setApiOnline(false);
    }
  }, []);

  useEffect(() => {
    refreshHealth();
    const timer = setInterval(refreshHealth, 10000);
    return () => clearInterval(timer);
  }, [refreshHealth]);

  return (
    <AppContext.Provider
      value={{
        threshold,
        setThreshold,
        health,
        apiOnline,
        wsState,
        setWsState,
        refreshHealth,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useAppContext must be used inside AppProvider");
  }
  return ctx;
}
