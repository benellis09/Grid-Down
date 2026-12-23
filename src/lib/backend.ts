// One place for data calls. Online, the app uses the FastAPI server (runs in Postgres).
// When the server cannot be reached, it falls back to the offline story engine, which
// keeps runs and chapters in this browser.
import type { NewRunPayload, Run, RunBundle, SavePoint } from "@/types";
import {
  localChoose,
  localCreateRun,
  localCreateRunSave,
  localDeleteRun,
  localDeleteSave,
  localGetRun,
  localListAllSaves,
  localListRuns,
  localListRunSaves,
  localResumeSave,
} from "@/lib/localEngine";

export type BackendMode = "server" | "offline";

let mode: BackendMode | null = null;
let probe: Promise<BackendMode> | null = null;

export function detectBackend(): Promise<BackendMode> {
  if (mode) return Promise.resolve(mode);
  if (!probe) {
    probe = (async () => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3000);
        const res = await fetch("/api/health", { signal: controller.signal, cache: "no-store" });
        clearTimeout(timer);
        // Static hosts can answer unknown paths with the HTML page, so check the JSON body.
        const data = res.ok ? ((await res.json().catch(() => null)) as { ok?: boolean } | null) : null;
        mode = data?.ok === true ? "server" : "offline";
      } catch {
        mode = "offline";
      }
      return mode;
    })();
  }
  return probe;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`Request failed: ${res.status}`);
  return (await res.json()) as T;
}

export async function listRuns(): Promise<Run[]> {
  if ((await detectBackend()) === "offline") return localListRuns();
  const data = await request<{ runs?: Run[] }>("/api/runs");
  return data.runs ?? [];
}

export async function createRun(payload: NewRunPayload): Promise<RunBundle> {
  if ((await detectBackend()) === "offline") return localCreateRun(payload);
  return request<RunBundle>("/api/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function getRun(id: string): Promise<RunBundle> {
  if ((await detectBackend()) === "offline") return localGetRun(id);
  return request<RunBundle>(`/api/runs/${id}`);
}

export async function deleteRun(id: string): Promise<void> {
  if ((await detectBackend()) === "offline") return localDeleteRun(id);
  await fetch(`/api/runs/${id}`, { method: "DELETE" });
}

export async function choose(runId: string, index: number): Promise<RunBundle> {
  if ((await detectBackend()) === "offline") return localChoose(runId, index);
  return request<RunBundle>(`/api/runs/${runId}/choose`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ index }),
  });
}

export async function listAllSaves(): Promise<SavePoint[]> {
  if ((await detectBackend()) === "offline") return localListAllSaves();
  const data = await request<{ saves?: SavePoint[] }>("/api/saves");
  return data.saves ?? [];
}

export async function resumeSave(saveId: number): Promise<RunBundle> {
  if ((await detectBackend()) === "offline") return localResumeSave(saveId);
  return request<RunBundle>(`/api/saves/${saveId}/resume`, { method: "POST" });
}

export async function deleteSave(id: number): Promise<void> {
  if ((await detectBackend()) === "offline") return localDeleteSave(id);
  await fetch(`/api/saves/${id}`, { method: "DELETE" });
}

export async function listRunSaves(runId: string): Promise<SavePoint[]> {
  if ((await detectBackend()) === "offline") return localListRunSaves(runId);
  const data = await request<{ saves?: SavePoint[] }>(`/api/runs/${runId}/saves`);
  return data.saves ?? [];
}

export async function createRunSave(runId: string, name: string): Promise<SavePoint> {
  if ((await detectBackend()) === "offline") return localCreateRunSave(runId, name);
  return request<SavePoint>(`/api/runs/${runId}/saves`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
}
