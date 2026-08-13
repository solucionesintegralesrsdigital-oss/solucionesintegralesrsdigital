import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import type {
  Activity,
  Company,
  DocumentTemplate,
  FormSubmission,
  TemplateField,
  DriveConfig,
} from "@/lib/types";

// ============================================================
// POST /api/data/migrate-local
// Recibe todo el estado localStorage del navegador y lo inserta
// en el backend. Solo debe usarse una vez (al primer login después
// de la migración a backend).
//
// IMPORTANTE — datos GLOBALES:
// Como empresas/actividades/plantillas/envíos ahora son compartidos
// por todos los usuarios, SOLO migramos si el backend está vacío.
// Si ya hay datos (creados por otro usuario u otra sesión previa),
// se ignoran los datos locales y se marca como migrado para no
// reintentar. La configuración de Drive también es global ahora
// (se guarda en AppConfig singleton) y se migra solo si AppConfig
// está vacío.
// ============================================================
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }

  let body: {
    companies?: Company[];
    activities?: Activity[];
    templates?: DocumentTemplate[];
    submissions?: FormSubmission[];
    driveConfig?: DriveConfig;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "JSON inválido" }, { status: 400 });
  }

  // Contar cuántos datos globales ya hay en el backend
  const [companyCount, activityCount, templateCount, submissionCount] = await Promise.all([
    db.company.count(),
    db.activity.count(),
    db.template.count(),
    db.submission.count(),
  ]);

  const backendHasData =
    companyCount > 0 || activityCount > 0 || templateCount > 0 || submissionCount > 0;

  // ---- Drive config: migra solo si AppConfig está vacío (global) ----
  const driveConfig = body.driveConfig;
  const existingAppConfig = await db.appConfig.findUnique({ where: { id: "singleton" } });
  if (
    !existingAppConfig &&
    driveConfig &&
    (driveConfig.clientId || driveConfig.apiKey || driveConfig.folderId)
  ) {
    await db.appConfig.create({
      data: {
        id: "singleton",
        driveClientId: driveConfig.clientId ?? "",
        driveApiKey: driveConfig.apiKey ?? "",
        driveFolderId: driveConfig.folderId ?? null,
        driveFolderName: driveConfig.folderName ?? null,
        driveUserEmail: driveConfig.userEmail ?? null,
      },
    });
  }

  // Si el backend ya tiene datos globales, NO migrar (evitar duplicados).
  // Se marca como migrado para no reintentar.
  if (backendHasData) {
    return NextResponse.json({
      ok: true,
      migrated: {
        companies: 0,
        activities: 0,
        templates: 0,
        submissions: 0,
        driveConfig: driveConfig ? true : false,
        skipped: true,
        reason: "El backend ya contiene datos globales; se omitió la migración para evitar duplicados.",
      },
    });
  }

  // ---- Migración completa (backend vacío) ----
  const companies = body.companies ?? [];
  const activities = body.activities ?? [];
  const templates = body.templates ?? [];
  const submissions = body.submissions ?? [];

  if (companies.length > 0) {
    await db.company.createMany({
      data: companies.map((c) => ({
        id: c.id,
        name: c.name,
        logoDataUrl: c.logoDataUrl ?? null,
        nit: c.nit ?? null,
        createdById: user.id,
        updatedById: user.id,
        createdAt: new Date(c.createdAt),
      })),
    });
  }

  if (activities.length > 0) {
    await db.activity.createMany({
      data: activities.map((a) => ({
        id: a.id,
        name: a.name,
        description: a.description ?? null,
        color: a.color ?? null,
        createdById: user.id,
        updatedById: user.id,
        createdAt: new Date(a.createdAt),
      })),
    });
  }

  if (templates.length > 0) {
    await db.template.createMany({
      data: templates.map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        icon: t.icon,
        fileName: t.fileName,
        fileDataUrl: t.fileDataUrl,
        fileSize: t.fileSize,
        mimeType: t.mimeType,
        fields: JSON.stringify(t.fields satisfies TemplateField[]),
        createdById: user.id,
        updatedById: user.id,
        createdAt: new Date(t.createdAt),
      })),
    });
  }

  if (submissions.length > 0) {
    await db.submission.createMany({
      data: submissions.map((s) => ({
        id: s.id,
        templateId: s.templateId,
        templateName: s.templateName,
        data: JSON.stringify(s.data ?? {}),
        status: s.status,
        driveFileId: s.driveFileId ?? null,
        driveFileUrl: s.driveFileUrl ?? null,
        driveFolderId: s.driveFolderId ?? null,
        driveFolderName: s.driveFolderName ?? null,
        errorMessage: s.errorMessage ?? null,
        createdById: user.id,
        updatedById: user.id,
        createdAt: new Date(s.createdAt),
      })),
    });
  }

  return NextResponse.json({
    ok: true,
    migrated: {
      companies: companies.length,
      activities: activities.length,
      templates: templates.length,
      submissions: submissions.length,
      driveConfig: driveConfig ? true : false,
      skipped: false,
    },
  });
}
