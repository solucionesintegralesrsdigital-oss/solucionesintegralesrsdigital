// ============================================================
// prune-standalone.ts
// ------------------------------------------------------------
// Poda el bundle standalone generado por `next build` para
// reducir su tamaño antes del despliegue cloud.
//
// Acciones:
// 1) Elimina los WASM engines de Prisma para bases de datos
//    que no usamos (postgres, mysql, sqlserver, cockroachdb,
//    mongodb). Conserva solo sqlite. Ahorro: ~50 MB.
// 2) Elimina .prisma/client (duplicado de @prisma/client).
// 3) Elimina README, LICENSE, *.map y *.d.ts innecesarios.
// 4) Elimina carpetas `test`/`tests`/`__tests__` en node_modules.
// ============================================================

import { readdirSync, rmSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

const STANDALONE_DIR = "/home/z/my-project/.next/standalone";

function safeRm(path: string) {
  if (!existsSync(path)) return false;
  try {
    rmSync(path, { recursive: true, force: true });
    return true;
  } catch (e) {
    console.warn(`[prune] No se pudo eliminar ${path}:`, e);
    return false;
  }
}

function sizeHuman(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function dirSize(path: string): number {
  if (!existsSync(path)) return 0;
  let total = 0;
  const stack = [path];
  while (stack.length) {
    const cur = stack.pop()!;
    try {
      const entries = readdirSync(cur);
      for (const entry of entries) {
        const full = join(cur, entry);
        const st = statSync(full);
        if (st.isDirectory()) stack.push(full);
        else total += st.size;
      }
    } catch {
      /* ignore */
    }
  }
  return total;
}

console.log("[prune] Iniciando poda del standalone bundle...");

const beforeSize = dirSize(STANDALONE_DIR);
console.log(`[prune] Tamaño inicial: ${sizeHuman(beforeSize)}`);

// ------------------------------------------------------------
// 1) Poda Prisma: conservar solo engine SQLite
// ------------------------------------------------------------
const prismaRuntimeDir = join(
  STANDALONE_DIR,
  "node_modules/@prisma/client/runtime"
);
if (existsSync(prismaRuntimeDir)) {
  // Conservar solo archivos relacionados con SQLite y los genéricos
  const keep = new Set([
    "library.js",
    "library.mjs",
    "library.d.mts",
    "query_compiler_bg.sqlite.js",
    "query_compiler_bg.sqlite.mjs",
    "query_compiler_bg.sqlite.wasm-base64.js",
    "query_compiler_bg.sqlite.wasm-base64.mjs",
    "binary.js",
    "binary.mjs",
    "client.js",
    "client.mjs",
    "client.d.mts",
    "index-browser.js",
    "index-browser.mjs",
    "index-browser.d.mts",
    "edge.js",
    "edge.mjs",
    "edge-esm.js",
  ]);
  let removed = 0;
  for (const f of readdirSync(prismaRuntimeDir)) {
    if (!keep.has(f)) {
      if (safeRm(join(prismaRuntimeDir, f))) removed++;
    }
  }
  console.log(`[prune] Prisma runtime: ${removed} archivos eliminados`);
}

// .prisma/client duplicado
const prismaGenerated = join(STANDALONE_DIR, "node_modules/.prisma");
if (existsSync(prismaGenerated)) {
  const size = dirSize(prismaGenerated);
  if (safeRm(prismaGenerated)) {
    console.log(`[prune] .prisma/client eliminado: ${sizeHuman(size)}`);
  }
}

// ------------------------------------------------------------
// 2) Eliminar archivos innecesarios en node_modules
// ------------------------------------------------------------
let removedCount = 0;
let removedBytes = 0;

function pruneNodeModules(dir: string) {
  if (!existsSync(dir)) return;
  const entries = readdirSync(dir);
  for (const entry of entries) {
    const full = join(dir, entry);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      // Saltar carpetas que siempre conservamos
      if (entry === ".bin" || entry === ".prisma") continue;
      // Eliminar carpetas de tests, docs, examples
      if (
        entry === "test" ||
        entry === "tests" ||
        entry === "__tests__" ||
        entry === "__test__" ||
        entry === "docs" ||
        entry === "doc" ||
        entry === "examples" ||
        entry === "example" ||
        entry === "coverage" ||
        entry === "node_modules" // anidados
      ) {
        const size = dirSize(full);
        if (safeRm(full)) {
          removedCount++;
          removedBytes += size;
        }
        continue;
      }
      // Recursar
      pruneNodeModules(full);
    } else {
      // Eliminar archivos innecesarios
      const lower = entry.toLowerCase();
      if (
        lower.endsWith(".md") ||
        lower.endsWith(".markdown") ||
        lower.endsWith(".mdx") ||
        lower.endsWith(".ts") || // archivos fuente TS (no compilados)
        lower.endsWith(".cts") ||
        lower.endsWith(".mts") ||
        (lower.endsWith(".map") && !lower.endsWith(".css.map")) ||
        lower.endsWith(".flow") ||
        lower.endsWith(".coffee") ||
        lower.endsWith(".tsbuildinfo") ||
        lower === "license" ||
        lower === "license.md" ||
        lower === "license.txt" ||
        lower === "licence" ||
        lower === "licence.md" ||
        lower === "licence.txt" ||
        lower === "notice" ||
        lower === "notice.md" ||
        lower === "changelog" ||
        lower === "changelog.md" ||
        lower === "changelog.txt" ||
        lower === "history.md" ||
        lower === "authors" ||
        lower === "authors.md" ||
        lower === "readme" ||
        lower === "readme.md" ||
        lower === "readme.txt" ||
        lower === "todo" ||
        lower === "todo.md"
      ) {
        if (safeRm(full)) {
          removedCount++;
          removedBytes += st.size;
        }
      }
    }
  }
}

pruneNodeModules(join(STANDALONE_DIR, "node_modules"));
console.log(
  `[prune] node_modules limpiado: ${removedCount} archivos eliminados (${sizeHuman(removedBytes)})`
);

// ------------------------------------------------------------
// 3) Eliminar source maps del standalone server
// ------------------------------------------------------------
const serverMapsDir = join(STANDALONE_DIR, ".next/server");
if (existsSync(serverMapsDir)) {
  let mapsRemoved = 0;
  function rmMaps(dir: string) {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      let st;
      try {
        st = statSync(full);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        rmMaps(full);
      } else if (entry.endsWith(".map") || entry.endsWith(".tsbuildinfo")) {
        if (safeRm(full)) mapsRemoved++;
      }
    }
  }
  rmMaps(serverMapsDir);
  console.log(`[prune] Source maps eliminados: ${mapsRemoved}`);
}

const afterSize = dirSize(STANDALONE_DIR);
const saved = beforeSize - afterSize;
console.log("");
console.log(`[prune] Tamaño final: ${sizeHuman(afterSize)}`);
console.log(`[prune] Ahorro total: ${sizeHuman(saved)} (${((saved / beforeSize) * 100).toFixed(1)}%)`);
