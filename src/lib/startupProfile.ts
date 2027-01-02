import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "@/lib/api";

interface IpcTiming {
  name: string;
  startMs: number;
  durationMs: number;
}

interface ResourceTimingSummary {
  name: string;
  initiatorType: string;
  startMs: number;
  responseEndMs: number;
  durationMs: number;
}

let mainModuleReadyMs: number | null = null;
let firstHomeFrameMs: number | null = null;
let homeDataReadyMs: number | null = null;
let appBootstrapDone = false;
let homeDataDone = false;
let reported = false;
let enabledPromise: Promise<{ enabled: boolean; rustOffsetMs: number }> | null = null;

const ipcTimings: IpcTiming[] = [];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function getProfileState(): Promise<{ enabled: boolean; rustOffsetMs: number }> {
  if (enabledPromise) return enabledPromise;
  if (!isTauriRuntime()) {
    enabledPromise = Promise.resolve({ enabled: false, rustOffsetMs: 0 });
    return enabledPromise;
  }
  const tBefore = performance.now();
  enabledPromise = invoke<number | null>("startup_profile_ping")
    .then((rustElapsedMs) => {
      const tAfter = performance.now();
      if (typeof rustElapsedMs !== "number") {
        ipcTimings.length = 0;
        return { enabled: false, rustOffsetMs: 0 };
      }
      const midpoint = (tBefore + tAfter) / 2;
      return { enabled: true, rustOffsetMs: rustElapsedMs - midpoint };
    })
    .catch(() => {
      ipcTimings.length = 0;
      return { enabled: false, rustOffsetMs: 0 };
    });
  return enabledPromise;
}

export function markMainModuleReady() {
  if (mainModuleReadyMs === null) {
    mainModuleReadyMs = performance.now();
  }
  void getProfileState();
}

export function markFirstHomeFrame() {
  if (firstHomeFrameMs !== null) return;
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      if (firstHomeFrameMs === null) {
        firstHomeFrameMs = performance.now();
        void tryFlushReport();
      }
    });
  });
}

export function markAppBootstrapDone() {
  appBootstrapDone = true;
  checkHomeDataReady();
}

export function markHomeDataDone() {
  homeDataDone = true;
  checkHomeDataReady();
}

function checkHomeDataReady() {
  if (!appBootstrapDone || !homeDataDone || homeDataReadyMs !== null) return;
  window.requestAnimationFrame(() => {
    if (homeDataReadyMs === null) {
      homeDataReadyMs = performance.now();
      void tryFlushReport();
    }
  });
}

export function measureStartupIpc<T>(name: string, fn: () => Promise<T>): Promise<T> {
  if (reported) return fn();
  const startMs = performance.now();
  return fn().finally(() => {
    if (reported) return;
    ipcTimings.push({
      name,
      startMs: round2(startMs),
      durationMs: round2(performance.now() - startMs),
    });
  });
}

async function tryFlushReport() {
  if (reported || firstHomeFrameMs === null || homeDataReadyMs === null) return;
  const state = await getProfileState();
  if (!state.enabled || reported) return;
  reported = true;

  const nav = performance.getEntriesByType("navigation")[0] as
    | PerformanceNavigationTiming
    | undefined;
  const resources: ResourceTimingSummary[] = (
    performance.getEntriesByType("resource") as PerformanceResourceTiming[]
  )
    .filter((r) => r.name.endsWith(".js") || r.name.endsWith(".css"))
    .map((r) => ({
      name: r.name.split("/").pop() ?? r.name,
      initiatorType: r.initiatorType,
      startMs: round2(r.startTime),
      responseEndMs: round2(r.responseEnd),
      durationMs: round2(r.duration),
    }));

  const off = state.rustOffsetMs;
  const payload = {
    rustOffsetMs: round2(off),
    webview: {
      domInteractiveMs: nav ? round2(nav.domInteractive) : null,
      domContentLoadedMs: nav ? round2(nav.domContentLoadedEventEnd) : null,
      mainModuleReadyMs: mainModuleReadyMs !== null ? round2(mainModuleReadyMs) : null,
      firstHomeFrameMs: round2(firstHomeFrameMs),
      homeDataReadyMs: round2(homeDataReadyMs),
    },
    fromProcessStart: {
      webviewNavStartMs: round2(off),
      mainModuleReadyMs: mainModuleReadyMs !== null ? round2(off + mainModuleReadyMs) : null,
      firstHomeFrameMs: round2(off + firstHomeFrameMs),
      homeDataReadyMs: round2(off + homeDataReadyMs),
    },
    resources,
    ipcs: ipcTimings,
  };

  try {
    await invoke("startup_profile_report", { payload: JSON.stringify(payload) });
  } catch {
    // ignore
  }
}
