// ============================================================
// seed-induccion-seacor.ts
// ------------------------------------------------------------
// Reemplazo del formato de inducciones por "Inducción SEACOR":
//
//   1. ELIMINA todas las plantillas cuyo nombre contenga
//      "inducción"/"reinducción" (el formato de inducciones anterior,
//      incluido el "Inducción SG-SST 2026 - SEACOR" viejo y
//      "Inducción SST 2027").
//   2. REGISTRA la plantilla "Inducción SEACOR" a partir del DOCX
//      adjuntado por el usuario (upload/Inducción SG-SST 2026 - SEACOR.docx)
//      con el cuestionario canónico de 13 preguntas (opción correcta,
//      tipo y valoración por pregunta — suma exactamente 100 pts) y los
//      campos complementarios: RESPONSABLE DE LA ACTIVIDAD (por defecto
//      "Soluciones Integrales RYS S.A.S"), FIRMA, FECHA, CALIFICACIÓN y
//      PARTICIPANTES (NOMBRES Y APELLIDOS / CÉDULA / FIRMA).
//
// Uso:
//   bun scripts/seed-induccion-seacor.ts
//   # o
//   npx tsx scripts/seed-induccion-seacor.ts
//
// Funciona con el cliente Prisma que esté generado (SQLite local o
// PostgreSQL para despliegue).
// ============================================================

import { PrismaClient } from "@prisma/client";
import { readFileSync } from "fs";
import {
  buildSeacorQuizField,
  buildSeacorExtraFields,
} from "../src/lib/quiz";

const db = new PrismaClient();

const DOCX_PATH =
  "/home/z/my-project/upload/Inducción SG-SST 2026 - SEACOR.docx";
const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const TEMPLATE_NAME = "Inducción SEACOR";

const norm = (s: string) =>
  (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

async function main() {
  // ---- 1. Eliminar los formatos de inducción anteriores ----
  const templates = await db.template.findMany({
    select: { id: true, name: true },
  });
  const oldInducciones = templates.filter((t) =>
    /induccion|reinduccion/.test(norm(t.name))
  );
  for (const t of oldInducciones) {
    await db.template.delete({ where: { id: t.id } });
    console.log("[seed] Formato de inducciones anterior ELIMINADO:", t.name);
  }
  if (oldInducciones.length === 0) {
    console.log("[seed] No había formatos de inducción anteriores que eliminar.");
  }

  // ---- 2. Registrar la plantilla "Inducción SEACOR" ----
  const buffer = readFileSync(DOCX_PATH);
  const fileDataUrl =
    "data:" + DOCX_MIME + ";base64," + buffer.toString("base64");
  const fields = [
    buildSeacorQuizField("Cuestionario"),
    ...buildSeacorExtraFields(),
  ];

  const payload = {
    name: TEMPLATE_NAME,
    description:
      "Cuestionario de inducción y/o reinducción SEACOR: 13 preguntas con valoración (100 pts en total), calificación automática, imagen por pregunta, tabla de participantes y nota de tratamiento de datos personales.",
    icon: "file-check",
    fileName: "Inducción SG-SST 2026 - SEACOR.docx",
    fileDataUrl,
    fileSize: buffer.byteLength,
    mimeType: DOCX_MIME,
    fields: JSON.stringify(fields),
  };

  const existing = await db.template.findFirst({
    where: { name: TEMPLATE_NAME },
    select: { id: true },
  });
  if (existing) {
    await db.template.update({ where: { id: existing.id }, data: payload });
    console.log("[seed] Plantilla ACTUALIZADA:", TEMPLATE_NAME);
  } else {
    await db.template.create({ data: payload });
    console.log("[seed] Plantilla CREADA:", TEMPLATE_NAME);
  }

  // ---- Resumen de verificación ----
  const created = await db.template.findFirst({
    where: { name: TEMPLATE_NAME },
  });
  const parsedFields = JSON.parse(created!.fields) as Array<{
    label: string;
    type: string;
    questions?: Array<{ prompt: string; valuation?: number; kind?: string }>;
  }>;
  const quiz = parsedFields.find((f) => f.type === "quiz");
  const totalValuation = (quiz?.questions ?? []).reduce(
    (s, q) => s + (typeof q.valuation === "number" ? q.valuation : 1),
    0
  );
  console.log("[seed] Preguntas del cuestionario:", quiz?.questions?.length);
  console.log(
    "[seed] Suma de valoraciones:",
    Math.round(totalValuation * 10) / 10,
    "pts"
  );
  console.log(
    "[seed] Campos:",
    parsedFields.map((f) => `${f.type}:${f.label}`).join(" | ")
  );
  console.log("[seed] Listo.");
}

main()
  .catch((e) => {
    console.error("[seed] ERROR:", e);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
