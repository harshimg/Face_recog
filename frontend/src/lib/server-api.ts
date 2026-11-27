import type { HealthResponse, IdentityOut } from "./types";

function getInternalBackendBase(): string {
  const boundUrl = process.env.BACKEND_URL;
  if (boundUrl) {
    return boundUrl.replace(/\/+$/, "");
  }
  return "http://127.0.0.1:8000";
}

export async function fetchInternalHealth(): Promise<HealthResponse> {
  const url = new URL("/api/health", getInternalBackendBase());
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Internal backend health check failed (${res.status})`);
  }
  return res.json() as Promise<HealthResponse>;
}

export async function fetchInternalIdentities(): Promise<IdentityOut[]> {
  const url = new URL("/api/identities", getInternalBackendBase());
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Internal backend identities fetch failed (${res.status})`);
  }
  return res.json() as Promise<IdentityOut[]>;
}
