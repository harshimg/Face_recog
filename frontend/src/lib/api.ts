import type {
  HealthResponse,
  IdentityOut,
  LogsPageOut,
  RecognitionResponse,
} from "./types";

export function getApiBase(): string {
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
  }
  if (typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:8000`;
  }
  return "http://127.0.0.1:8000";
}

export function getWsRecognizeUrl(): string {
  const base =
    process.env.NEXT_PUBLIC_WS_URL?.replace(/\/+$/, "") ||
    getApiBase().replace(/^http/i, "ws");
  return `${base}/ws/recognize`;
}

export function resolveMediaUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (path.startsWith("http://") || path.startsWith("https://") || path.startsWith("data:")) {
    return path;
  }
  return `${getApiBase()}${path.startsWith("/") ? "" : "/"}${path}`;
}

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) detail = String(data.detail);
    } catch {
      // ignore non-json error
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(`${getApiBase()}/api/health`, { cache: "no-store" });
  return handleJson<HealthResponse>(res);
}

export async function recognizeImage(
  blob: Blob,
  threshold: number,
  source = "image",
  logEvents = true
): Promise<RecognitionResponse> {
  const form = new FormData();
  form.append("image", blob, "frame.jpg");
  form.append("threshold", String(threshold));
  form.append("source", source);
  form.append("log_events", String(logEvents));

  const res = await fetch(`${getApiBase()}/api/recognize/image`, {
    method: "POST",
    body: form,
  });
  return handleJson<RecognitionResponse>(res);
}

export async function fetchIdentities(search = ""): Promise<IdentityOut[]> {
  const params = new URLSearchParams();
  if (search.trim()) params.set("search", search.trim());
  const qs = params.toString();
  const res = await fetch(`${getApiBase()}/api/identities${qs ? `?${qs}` : ""}`, {
    cache: "no-store",
  });
  return handleJson<IdentityOut[]>(res);
}

export async function enrollIdentity(params: {
  name: string;
  metadata?: string;
  identityId?: string;
  image: Blob;
}): Promise<IdentityOut> {
  const form = new FormData();
  form.append("name", params.name);
  form.append("metadata", params.metadata || "");
  if (params.identityId) {
    form.append("identity_id", params.identityId);
  }
  form.append("image", params.image, "enroll.jpg");

  const res = await fetch(`${getApiBase()}/api/identities`, {
    method: "POST",
    body: form,
  });
  return handleJson<IdentityOut>(res);
}

export async function deleteIdentity(id: string): Promise<void> {
  const res = await fetch(`${getApiBase()}/api/identities/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  await handleJson<{ deleted: boolean }>(res);
}

export async function fetchLogs(params: {
  status?: "all" | "recognized" | "unknown";
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<LogsPageOut> {
  const qs = new URLSearchParams();
  if (params.status) qs.set("status", params.status);
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.offset) qs.set("offset", String(params.offset));

  const res = await fetch(`${getApiBase()}/api/logs?${qs.toString()}`, {
    cache: "no-store",
  });
  return handleJson<LogsPageOut>(res);
}

export async function clearLogs(): Promise<void> {
  const res = await fetch(`${getApiBase()}/api/logs`, { method: "DELETE" });
  await handleJson<{ cleared: boolean }>(res);
}

export function getExportCsvUrl(status: "all" | "recognized" | "unknown", search = ""): string {
  const qs = new URLSearchParams({ status });
  if (search.trim()) qs.set("search", search.trim());
  return `${getApiBase()}/api/logs/export?${qs.toString()}`;
}
