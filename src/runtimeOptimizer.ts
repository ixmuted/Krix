// Krix Runtime Memory Governor, OOM Defense, Smart Command Rerouting & HTTP Fast-Path Optimizer
// Designed to keep Render 512 MB containers safely within a 400 MB RAM budget with zero OOM crashes.

import fs from "node:fs";
import zlib from "node:zlib";
import v8 from "node:v8";
import type { Request, Response, NextFunction } from "express";

// ---------------------------------------------------------------------------
// 1. Memory Budget & Pressure State Machine (400 MB Hard Ceiling)
// ---------------------------------------------------------------------------

export const RAM_HARD_LIMIT_MB = Math.min(
  450,
  Math.max(256, Number(process.env.KRIX_RAM_LIMIT_MB) || 400),
);
export const RAM_ELEVATED_MB = Math.round(RAM_HARD_LIMIT_MB * 0.65); // ~260 MB
export const RAM_HIGH_MB = Math.round(RAM_HARD_LIMIT_MB * 0.80); // ~320 MB
export const RAM_CRITICAL_MB = Math.round(RAM_HARD_LIMIT_MB * 0.91); // ~364 MB
export const RAM_ADMISSION_SHED_MB = Math.round(RAM_HARD_LIMIT_MB * 0.94); // ~376 MB

export type MemoryPressure = "normal" | "elevated" | "high" | "critical";

export interface MemorySnapshot {
  rssMB: number;
  cgroupMB: number | null;
  effectiveMB: number;
  heapUsedMB: number;
  heapTotalMB: number;
  externalMB: number;
  arrayBuffersMB: number;
  limitMB: number;
  headroomMB: number;
  pressure: MemoryPressure;
  heavyActive: number;
  heavyQueued: number;
}

type PressureEvictor = (pressure: MemoryPressure) => void;
const pressureEvictors = new Set<PressureEvictor>();
let lastGcAt = 0;
let lastPressure: MemoryPressure = "normal";
let watchdogTimer: NodeJS.Timeout | null = null;
let lastCgroupReadAt = 0;
let cachedCgroupMB: number | null = null;

/** Read Linux cgroup v2 or v1 container memory usage (cached 1.5s to avoid sync syscall overhead). */
export function readCgroupMemoryMB(): number | null {
  const now = Date.now();
  if (now - lastCgroupReadAt < 1500) return cachedCgroupMB;
  lastCgroupReadAt = now;
  const paths = [
    "/sys/fs/cgroup/memory.current", // cgroup v2 (modern Render / Docker)
    "/sys/fs/cgroup/memory/memory.usage_in_bytes", // cgroup v1 fallback
  ];
  for (const p of paths) {
    try {
      const raw = fs.readFileSync(p, "utf8").trim();
      const bytes = Number(raw);
      if (Number.isFinite(bytes) && bytes > 0 && bytes < 1e14) {
        cachedCgroupMB = Math.round(bytes / (1024 * 1024));
        return cachedCgroupMB;
      }
    } catch {
      // Not available on this host
    }
  }
  cachedCgroupMB = null;
  return null;
}

export function getMemorySnapshot(): MemorySnapshot {
  const m = process.memoryUsage();
  const rssMB = Math.round(m.rss / (1024 * 1024));
  const cgroupMB = readCgroupMemoryMB();
  const effectiveMB = cgroupMB !== null ? Math.max(rssMB, cgroupMB) : rssMB;
  const headroomMB = Math.max(0, RAM_HARD_LIMIT_MB - effectiveMB);

  let pressure: MemoryPressure = "normal";
  if (effectiveMB >= RAM_CRITICAL_MB) pressure = "critical";
  else if (effectiveMB >= RAM_HIGH_MB) pressure = "high";
  else if (effectiveMB >= RAM_ELEVATED_MB) pressure = "elevated";

  return {
    rssMB,
    cgroupMB,
    effectiveMB,
    heapUsedMB: Math.round(m.heapUsed / (1024 * 1024)),
    heapTotalMB: Math.round(m.heapTotal / (1024 * 1024)),
    externalMB: Math.round(m.external / (1024 * 1024)),
    arrayBuffersMB: Math.round(m.arrayBuffers / (1024 * 1024)),
    limitMB: RAM_HARD_LIMIT_MB,
    headroomMB,
    pressure,
    heavyActive: heavyActiveCount,
    heavyQueued: heavyWaiters.length,
  };
}

/** Register a cache eviction / idle-reaper callback invoked automatically on high/critical RAM. */
export function registerMemoryEvictor(fn: PressureEvictor): () => void {
  pressureEvictors.add(fn);
  return () => pressureEvictors.delete(fn);
}

/** Trigger emergency cache eviction + cooldown-protected V8 GC (when --expose-gc is enabled). */
export function runMemoryRelief(pressure: MemoryPressure = "high"): void {
  for (const fn of pressureEvictors) {
    try {
      fn(pressure);
    } catch {
      // Never let a relief hook throw
    }
  }
  const now = Date.now();
  const gcCooldown = pressure === "critical" ? 3000 : 10000;
  const g = globalThis as any;
  if (typeof g.gc === "function" && now - lastGcAt >= gcCooldown) {
    lastGcAt = now;
    try {
      g.gc();
    } catch {
      // Ignore
    }
  }
}

/** Best-effort Linux OOM-killer protection: lower parent Node badness score so children die first. */
export function protectParentFromOomKiller(): void {
  try {
    fs.writeFileSync("/proc/self/oom_score_adj", "-200");
  } catch {
    // Non-root or non-Linux host; ignore silently
  }
}

/** Mark a spawned sandbox child as first OOM-killer sacrifice (+800) so it never crashes Krix. */
export function markChildOomSacrifice(pid: number | undefined): void {
  if (!pid || pid <= 1) return;
  try {
    fs.writeFileSync(`/proc/${pid}/oom_score_adj`, "800");
  } catch {
    // Best-effort only
  }
}

/** Start the 5s background memory watchdog + OOM parent protection. */
export function startMemoryGovernor(): void {
  protectParentFromOomKiller();
  if (watchdogTimer) return;
  watchdogTimer = setInterval(() => {
    const snap = getMemorySnapshot();
    if (snap.pressure === "high" || snap.pressure === "critical") {
      runMemoryRelief(snap.pressure);
      if (snap.pressure !== lastPressure) {
        console.warn(
          `[mem-governor] Pressure=${snap.pressure} effective=${snap.effectiveMB}MB (rss=${snap.rssMB}MB, heap=${snap.heapUsedMB}MB, limit=${snap.limitMB}MB)`,
        );
      }
    }
    lastPressure = snap.pressure;
  }, 5000);
  watchdogTimer.unref();
}

// ---------------------------------------------------------------------------
// 2. Bounded LRU Cache (Zero-Dep, O(1) get/set, auto-evicts on RAM pressure)
// ---------------------------------------------------------------------------

export class BoundedLRUCache<K, V> {
  private map = new Map<K, { value: V; expiresAt: number }>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(maxEntries = 128, ttlMs = 5 * 60 * 1000) {
    this.maxEntries = Math.max(8, maxEntries);
    this.ttlMs = Math.max(1000, ttlMs);
    registerMemoryEvictor((pressure) => {
      if (pressure === "critical") {
        this.map.clear();
      } else if (pressure === "high") {
        const target = Math.floor(this.map.size / 2);
        let removed = 0;
        for (const k of this.map.keys()) {
          if (removed >= target) break;
          this.map.delete(k);
          removed++;
        }
      }
    });
  }

  get(key: K): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return undefined;
    }
    // Refresh LRU order
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key: K, value: V, customTtlMs?: number): void {
    if (this.map.has(key)) this.map.delete(key);
    while (this.map.size >= this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
    this.map.set(key, { value, expiresAt: Date.now() + (customTtlMs ?? this.ttlMs) });
  }

  delete(key: K): boolean {
    return this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}

// ---------------------------------------------------------------------------
// 3. Heavy-Command Concurrency Semaphore (Smart Priority Queue)
// ---------------------------------------------------------------------------

const MAX_CONCURRENT_HEAVY = 1;
const MAX_HEAVY_QUEUE = 6;
let heavyActiveCount = 0;
const heavyWaiters: Array<{ isOwner: boolean; resolve: () => void; reject: (e: Error) => void }> = [];

export function isHeavyCommand(cmd: string): boolean {
  return /\b(npm\s+(?:i|install|ci|update|audit|run\s+build|run\s+typecheck|test)|yarn\s+(?:install|add|build)|pnpm\s+(?:i|install|add|build)|bun\s+(?:i|install|add|build)|pip3?\s+install|uv\s+pip|tsc\b|esbuild\b|vite\s+build|webpack\b|next\s+build|rollup\b|cargo\s+(?:build|test|run)|rustc\b|go\s+(?:build|test|install)|g\+\+|gcc\b|clang\b|javac\b|gradle\b|mvn\b|make\b|cmake\b|ffmpeg\b|convert\b|magick\b|git\s+clone)\b/i.test(
    cmd,
  );
}

/** Acquire a heavy-command execution slot (owner gets priority; non-owner rejected if RAM is high). */
export async function acquireHeavySlot(
  isOwner: boolean,
  timeoutMs = 15000,
): Promise<() => void> {
  const snap = getMemorySnapshot();
  if (snap.pressure === "high" || snap.pressure === "critical") {
    runMemoryRelief(snap.pressure);
  }
  const afterRelief = getMemorySnapshot();

  // Hard OOM guard for non-owners
  if (!isOwner && afterRelief.effectiveMB >= RAM_HIGH_MB) {
    throw new Error(
      `Server memory is currently busy (${afterRelief.effectiveMB}/${afterRelief.limitMB} MB). Please retry this heavy command in a few seconds.`,
    );
  }
  // Safety guard for owner too: never let a heavy build push container over 400 MB
  if (isOwner && afterRelief.effectiveMB >= RAM_ADMISSION_SHED_MB) {
    throw new Error(
      `Owner OOM safety guard: container memory is at ${afterRelief.effectiveMB}/${afterRelief.limitMB} MB. Wait a moment for active processes to clear or kill background jobs via sandbox_ps before starting another heavy build.`,
    );
  }

  if (heavyActiveCount < MAX_CONCURRENT_HEAVY) {
    heavyActiveCount++;
    return releaseHeavySlot;
  }

  if (heavyWaiters.length >= MAX_HEAVY_QUEUE || (!isOwner && heavyWaiters.length >= 2)) {
    throw new Error(
      "Another build or install is already running in low-RAM mode. Please wait a few seconds and retry.",
    );
  }

  await new Promise<void>((resolve, reject) => {
    const entry = { isOwner, resolve, reject };
    const timer = setTimeout(() => {
      const idx = heavyWaiters.indexOf(entry);
      if (idx !== -1) heavyWaiters.splice(idx, 1);
      reject(new Error("Timed out waiting for another heavy build/install to finish."));
    }, timeoutMs);
    const wrappedResolve = () => {
      clearTimeout(timer);
      resolve();
    };
    entry.resolve = wrappedResolve;
    if (isOwner) {
      // Owner jumps ahead of non-owner queued builds
      const firstNonOwner = heavyWaiters.findIndex((w) => !w.isOwner);
      if (firstNonOwner === -1) heavyWaiters.push(entry);
      else heavyWaiters.splice(firstNonOwner, 0, entry);
    } else {
      heavyWaiters.push(entry);
    }
  });

  heavyActiveCount++;
  return releaseHeavySlot;
}

function releaseHeavySlot(): void {
  heavyActiveCount = Math.max(0, heavyActiveCount - 1);
  if (heavyActiveCount < MAX_CONCURRENT_HEAVY && heavyWaiters.length > 0) {
    const next = heavyWaiters.shift();
    next?.resolve();
  }
}

// ---------------------------------------------------------------------------
// 4. Role-Based Crash/OOM Command Guard + Smart Command Rerouting
// ---------------------------------------------------------------------------

const UNIVERSAL_CRASH_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  {
    re: /(?:169\.254\.169\.254|169\.254\.170\.2|metadata\.google\.internal|fd00:ec2::254)/i,
    reason: "Cloud instance metadata endpoints are blocked for security.",
  },
  { re: /:\s*\(\s*\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/, reason: "Fork bomb detected." },
  { re: /\b(?:fork|while\s+true)\b.*\b(?:&|\|\s*sh|\|\s*bash)\b/i, reason: "Unbounded background fork loop blocked." },
  { re: /\bdd\s+[^\n]*if=\/dev\/(?:zero|urandom|random)(?![^\n]*\bcount=)/i, reason: "Unbounded dd read from /dev/zero or /dev/urandom blocked." },
  { re: /\bcat\s+\/dev\/(?:zero|urandom|random)\b/i, reason: "Unbounded /dev/zero or /dev/urandom read blocked." },
  { re: /\byes\b\s*(?:\||>|$)/, reason: "Unbounded `yes` stream blocked to prevent memory/disk exhaustion." },
  { re: /\b(?:stress|stress-ng|memtester|sysbench)\b/i, reason: "Stress-testing utilities are blocked to protect container stability." },
  { re: /\b(?:xmrig|ethminer|cpuminer|minerd|nbminer|lolminer)\b/i, reason: "Crypto-mining binaries are blocked." },
];

const NON_OWNER_OOM_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  {
    re: /(?:\/proc\/(?:1|self)\/(?:environ|root|maps|mem)|\/app\/\.env|\b(?:KEY_ENCRYPTION_SECRET|SESSION_SECRET|AUDIT_HASH_SECRET|GOOGLE_CLIENT_SECRET)\b)/i,
    reason: "Inspecting server process memory or host secrets is blocked.",
  },
  { re: /\b(?:chromium|google-chrome|firefox|playwright|puppeteer|selenium|webdriver)\b/i, reason: "Headless browsers exceed standard user RAM limits (owner-only)." },
  { re: /\b(?:docker|podman|qemu|kvm|virtualbox)\b/i, reason: "Container/VM runtimes are disabled for standard users." },
  { re: /\b(?:cargo\s+build\s+--release|rustc\s+[^\n]*-O|g\+\+\s+[^\n]*-O3)\b/i, reason: "Heavy release/O3 native compilations are restricted to prevent OOM on standard accounts." },
  { re: /\b(?:gradle|gradlew|mvn|maven)\b/i, reason: "JVM build tools (Gradle/Maven) exceed standard user RAM limits." },
  { re: /\bmake\s+[^\n]*-j\s*(?:[2-9]|\d{2,})\b/, reason: "Parallel `make -j` builds are blocked for standard users; use single-threaded `make -j1`." },
  { re: /\bfind\s+\/(?:\s|$)/, reason: "Scanning root `/` is blocked for standard users." },
  { re: /\bgrep\s+[^\n]*-[^\s]*r[^\s]*\s+[^\n]*\s+\/(?:\s|$)/, reason: "Recursive grep on root `/` is blocked for standard users." },
  { re: /\b(?:python3?|node)\s+[^\n]*(?:10\s*\*\*\s*[89]|1e[89]|Array\(\s*1e[89]|\*\s*1024\s*\*\s*1024\s*\*\s*[2-9]\d{2})/i, reason: "Large memory-allocation one-liner blocked to prevent OOM." },
];

export interface CommandOptimizationResult {
  command: string;
  rerouted: boolean;
  notes: string[];
  heavy: boolean;
}

/**
 * Validates command safety (strict for non-owners; OOM-safe guardrails for owner)
 * and applies smart command rerouting to slash RAM usage & boost speed.
 */
export function guardAndOptimizeCommand(
  rawCommand: string,
  isOwner: boolean,
): CommandOptimizationResult {
  const cmd = String(rawCommand || "").trim();
  const notes: string[] = [];

  // 1. Universal crash-prevention (protects both owner & standard users from fork bombs / /dev/zero)
  for (const rule of UNIVERSAL_CRASH_PATTERNS) {
    if (rule.re.test(cmd)) {
      throw new Error(`OOM/Crash Guard: ${rule.reason}`);
    }
  }

  // 2. Non-owner OOM protection
  if (!isOwner) {
    for (const rule of NON_OWNER_OOM_PATTERNS) {
      if (rule.re.test(cmd)) {
        throw new Error(`Memory Safety Guard: ${rule.reason}`);
      }
    }
  }

  let optimized = cmd;
  let rerouted = false;
  const heavy = isHeavyCommand(cmd);
  const snap = getMemorySnapshot();

  // 3. Smart rerouting: npm install / npm ci -> low-RAM, fast flags
  if (/(?:^|[;&|]\s*)npm\s+(?:i|install|ci)\b/.test(optimized)) {
    const injectFlags: string[] = [];
    if (!/--no-audit\b/.test(optimized)) injectFlags.push("--no-audit");
    if (!/--no-fund\b/.test(optimized)) injectFlags.push("--no-fund");
    if (!/--no-progress\b/.test(optimized)) injectFlags.push("--no-progress");
    if (!/--prefer-offline\b/.test(optimized)) injectFlags.push("--prefer-offline");
    if (!/--maxsockets\b/.test(optimized)) injectFlags.push("--maxsockets=3");
    if (snap.pressure !== "normal" && !/--omit=optional\b/.test(optimized)) {
      injectFlags.push("--omit=optional");
    }
    if (injectFlags.length > 0) {
      optimized = optimized.replace(
        /(^|[;&|]\s*)(npm\s+(?:i|install|ci)\b)/,
        `$1$2 ${injectFlags.join(" ")}`,
      );
      rerouted = true;
      notes.push("npm low-RAM flags applied");
    }
  }

  // 4. Smart rerouting: pip install -> no-cache-dir + no-compile + no-version-check
  if (/(?:^|[;&|]\s*)(?:pip3?|python3?\s+-m\s+pip)\s+install\b/.test(optimized)) {
    const pipFlags: string[] = [];
    if (!/--no-cache-dir\b/.test(optimized)) pipFlags.push("--no-cache-dir");
    if (!/--disable-pip-version-check\b/.test(optimized)) pipFlags.push("--disable-pip-version-check");
    if (!/--no-compile\b/.test(optimized)) pipFlags.push("--no-compile");
    if (pipFlags.length > 0) {
      optimized = optimized.replace(
        /(^|[;&|]\s*)((?:pip3?|python3?\s+-m\s+pip)\s+install\b)/,
        `$1$2 ${pipFlags.join(" ")}`,
      );
      rerouted = true;
      notes.push("pip low-RAM flags applied");
    }
  }

  // 5. Smart rerouting: git clone without --depth -> shallow single-branch clone
  if (/(?:^|[;&|]\s*)git\s+clone\b/.test(optimized) && !/--depth\b|--mirror\b|--bare\b/.test(optimized)) {
    optimized = optimized.replace(
      /(^|[;&|]\s*)(git\s+clone\b)/,
      "$1$2 --depth=1 --single-branch",
    );
    rerouted = true;
    notes.push("git clone rerouted to shallow --depth=1");
  }

  // 6. Smart rerouting: make -jN -> cap to -j1 under tight RAM
  if (/\bmake\b/.test(optimized) && /\s-j\s*(?:[2-9]|\d{2,})\b/.test(optimized)) {
    optimized = optimized.replace(/\s-j\s*(?:[2-9]|\d{2,})\b/g, " -j1");
    rerouted = true;
    notes.push("make parallel jobs capped to -j1");
  }

  // 7. Smart rerouting: recursive grep without exclude-dir -> skip node_modules & .git
  if (/(?:^|[;&|]\s*)grep\s+[^\n]*-[^\s]*r/.test(optimized) && !/--exclude-dir/.test(optimized)) {
    optimized = optimized.replace(
      /(^|[;&|]\s*)(grep\b)/,
      "$1$2 --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist",
    );
    rerouted = true;
    notes.push("grep auto-excludes node_modules/.git/dist");
  }

  // 8. Smart CPU nice wrapper for heavy commands so Express/MCP stay responsive
  if (heavy && !/^\s*nice\b/.test(optimized) && !/[;&|]/.test(optimized)) {
    optimized = `nice -n 10 ${optimized}`;
    rerouted = true;
    notes.push("lowered CPU priority (nice -n 10)");
  }

  return { command: optimized, rerouted, notes, heavy };
}

// ---------------------------------------------------------------------------
// 5. Low-RAM Child Environment Injection (npm, Node, Python, Git, Go, Rust, JVM, ImageMagick)
// ---------------------------------------------------------------------------

const SERVER_ONLY_SECRET_VARS = [
  "KEY_ENCRYPTION_SECRET",
  "SESSION_SECRET",
  "AUDIT_HASH_SECRET",
  "MONGODB_URI",
  "MONGO_URL",
  "DATABASE_URL",
  "MCP_API_KEY",
  "GOOGLE_CLIENT_SECRET",
  "SMTP_PASS",
  "GMAIL_REFRESH_TOKEN",
  "GMAIL_CLIENT_SECRET",
  "RENDER_API_KEY",
  "GITHUB_TOKEN",
  "GH_TOKEN",
  "GITHUB_PERSONAL_ACCESS_TOKEN",
];

export function applyLowRamChildEnv(
  env: NodeJS.ProcessEnv,
  isOwner: boolean,
): NodeJS.ProcessEnv {
  for (const key of SERVER_ONLY_SECRET_VARS) {
    delete env[key];
  }
  const snap = getMemorySnapshot();
  // Calculate safe V8 old-space limit for child Node/npm/tsc processes based on real headroom
  const maxChildHeapMB = isOwner
    ? Math.max(96, Math.min(180, Math.floor(snap.headroomMB * 0.72)))
    : Math.max(64, Math.min(128, Math.floor(snap.headroomMB * 0.55)));

  const existingNodeOpts = String(env.NODE_OPTIONS || "").trim();
  const childNodeFlags = `--max-old-space-size=${maxChildHeapMB} --max-semi-space-size=4`;
  env.NODE_OPTIONS = existingNodeOpts
    ? `${existingNodeOpts.replace(/--max-old-space-size=\d+/g, "").trim()} ${childNodeFlags}`.trim()
    : childNodeFlags;

  // glibc arena & libuv threadpool caps (massive Linux RSS reduction)
  env.MALLOC_ARENA_MAX = "2";
  env.UV_THREADPOOL_SIZE = "2";

  // npm low-RAM & fast-path config
  env.npm_config_audit = "false";
  env.npm_config_fund = "false";
  env.npm_config_progress = "false";
  env.npm_config_prefer_offline = "true";
  env.npm_config_maxsockets = isOwner ? "3" : "2";
  env.npm_config_jobs = "1";
  env.npm_config_update_notifier = "false";
  env.npm_config_loglevel = "error";

  // Python / NumPy / OpenBLAS single-thread caps (prevents 200 MB thread-pool spikes)
  env.PIP_NO_CACHE_DIR = "1";
  env.PIP_DISABLE_PIP_VERSION_CHECK = "1";
  env.PYTHONDONTWRITEBYTECODE = "1";
  env.PYTHONUNBUFFERED = "1";
  env.OPENBLAS_NUM_THREADS = "1";
  env.OMP_NUM_THREADS = "1";
  env.MKL_NUM_THREADS = "1";
  env.VECLIB_MAXIMUM_THREADS = "1";
  env.NUMEXPR_NUM_THREADS = "1";

  // Git low-memory pack/gc limits
  env.GIT_PACK_WINDOW_MEMORY = "32m";
  env.GIT_PACK_SIZE_LIMIT = "64m";
  env.GIT_THREADS = "1";
  env.GIT_TERMINAL_PROMPT = "0";

  // Go / Rust / C++ / JVM / esbuild / ImageMagick caps
  env.GOMEMLIMIT = isOwner ? "150MiB" : "96MiB";
  env.GOGC = "50";
  env.GOMAXPROCS = "1";
  env.CARGO_BUILD_JOBS = "1";
  env.RAYON_NUM_THREADS = "1";
  env.ESBUILD_WORKER_THREADS = "1";
  env.MAKEFLAGS = "-j1";
  env.JAVA_TOOL_OPTIONS = isOwner
    ? "-Xmx128m -XX:MaxMetaspaceSize=64m -XX:+UseSerialGC"
    : "-Xmx80m -XX:MaxMetaspaceSize=48m -XX:+UseSerialGC";
  env.MAGICK_MEMORY_LIMIT = "96MiB";
  env.MAGICK_MAP_LIMIT = "128MiB";
  env.MAGICK_THREAD_LIMIT = "1";

  return env;
}

// ---------------------------------------------------------------------------
// 6. Express Middleware: Fast Streaming Compression + Memory Admission Control
// ---------------------------------------------------------------------------

/**
 * Lightweight zero-dependency Brotli/Gzip response compression for text/HTML/JSON/CSS/JS > 1 KB.
 * Uses low-memory compression levels (brotli quality 4 / gzip level 4) and skips SSE & binary streams.
 */
export function createFastCompressionMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    const path = req.path || "";
    if (
      req.method === "HEAD" ||
      path === "/sse" ||
      path === "/mcp" ||
      path.startsWith("/upload/") ||
      path.startsWith("/files/")
    ) {
      return next();
    }
    const acceptEncoding = String(req.headers["accept-encoding"] || "");
    const useBr = /\bbr\b/i.test(acceptEncoding);
    const useGzip = !useBr && /\bgzip\b/i.test(acceptEncoding);
    if (!useBr && !useGzip) return next();

    const origSend = res.send.bind(res);
    (res as any).send = (body: any) => {
      if (
        res.headersSent ||
        res.getHeader("Content-Encoding") ||
        body === undefined ||
        body === null
      ) {
        return origSend(body);
      }
      const ct = String(res.getHeader("Content-Type") || "");
      const isTextLike =
        typeof body === "string" ||
        /^(?:text\/|application\/(?:json|javascript|xml|xhtml)|image\/svg)/i.test(ct);
      if (!isTextLike) return origSend(body);

      const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), "utf8");
      if (buf.length < 1024) return origSend(body);

      try {
        const compressed = useBr
          ? zlib.brotliCompressSync(buf, {
              params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
            })
          : zlib.gzipSync(buf, { level: 4 });
        if (compressed.length < buf.length) {
          res.setHeader("Content-Encoding", useBr ? "br" : "gzip");
          res.setHeader("Vary", "Accept-Encoding");
          res.setHeader("Content-Length", String(compressed.length));
          return origSend(compressed);
        }
      } catch {
        // Fallback to uncompressed on any zlib error
      }
      return origSend(body);
    };
    next();
  };
}

/**
 * Memory Admission Control: sheds non-essential heavy routes with 503 Retry-After
 * when container memory approaches 400 MB so Krix stays online instead of OOM-crashing.
 */
export function createMemoryAdmissionMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    const p = req.path || "";
    // Always keep health, auth, static assets, and settings reachable
    if (
      p === "/healthz" ||
      p.startsWith("/auth/") ||
      p.startsWith("/settings") ||
      p.endsWith(".svg") ||
      p.endsWith(".css") ||
      p.endsWith(".ico")
    ) {
      return next();
    }
    const snap = getMemorySnapshot();
    if (snap.effectiveMB >= RAM_ADMISSION_SHED_MB) {
      runMemoryRelief("critical");
      const after = getMemorySnapshot();
      if (after.effectiveMB >= RAM_ADMISSION_SHED_MB) {
        res.setHeader("Retry-After", "5");
        res.status(503).json({
          error: "Server is temporarily shedding load to protect memory stability. Retry in 5 seconds.",
          memoryMB: after.effectiveMB,
          limitMB: after.limitMB,
        });
        return;
      }
    }
    next();
  };
}

/** Return V8 heap limit telemetry for diagnostics/healthz. */
export function getV8HeapLimitMB(): number {
  return Math.round(v8.getHeapStatistics().heap_size_limit / (1024 * 1024));
}
