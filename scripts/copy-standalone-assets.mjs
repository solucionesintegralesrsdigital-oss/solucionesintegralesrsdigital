// ============================================================
// copy-standalone-assets.mjs
// ------------------------------------------------------------
// Reemplaza `cp -r` (Unix-only) con un script Node cross-platform
// que copia los assets estáticos y públicos al standalone bundle.
// ============================================================

import { cpSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

const standaloneDir = join(root, ".next", "standalone");
const staticSrc = join(root, ".next", "static");
const staticDst = join(standaloneDir, ".next", "static");
const publicSrc = join(root, "public");
const publicDst = join(standaloneDir, "public");

if (!existsSync(standaloneDir)) {
  console.error("[copy-standalone] No existe .next/standalone — ¿falló next build?");
  process.exit(1);
}

// Copiar .next/static → standalone/.next/static
if (existsSync(staticSrc)) {
  mkdirSync(dirname(staticDst), { recursive: true });
  cpSync(staticSrc, staticDst, { recursive: true });
  console.log("[copy-standalone] .next/static copiado ✓");
} else {
  console.warn("[copy-standalone] .next/static no existe (¿build sin static?)");
}

// Copiar public/ → standalone/public
if (existsSync(publicSrc)) {
  cpSync(publicSrc, publicDst, { recursive: true });
  console.log("[copy-standalone] public/ copiado ✓");
} else {
  console.warn("[copy-standalone] public/ no existe");
}

// Copiar prisma/ → standalone/prisma (para que prisma db push funcione en cloud)
const prismaSrc = join(root, "prisma");
const prismaDst = join(standaloneDir, "prisma");
if (existsSync(prismaSrc)) {
  cpSync(prismaSrc, prismaDst, { recursive: true });
  console.log("[copy-standalone] prisma/ copiado ✓");
}

// Copiar db/ → standalone/db (base de datos SQLite inicial)
const dbSrc = join(root, "db");
const dbDst = join(standaloneDir, "db");
if (existsSync(dbSrc)) {
  cpSync(dbSrc, dbDst, { recursive: true });
  console.log("[copy-standalone] db/ copiado ✓");
}

// Copiar .env → standalone/.env
const envSrc = join(root, ".env");
const envDst = join(standaloneDir, ".env");
if (existsSync(envSrc)) {
  cpSync(envSrc, envDst);
  console.log("[copy-standalone] .env copiado ✓");
}

console.log("[copy-standalone] Done.");
