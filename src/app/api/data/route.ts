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

// Estas rutas SIEMPRE deben ser dinámicas (dependen del usuario en sesión)
export const dynamic = "force-dynamic";

// ============================================================
// GET /api/data
// Devuelve todos los datos del usuario autenticado en una sola
// llamada. Se usa al iniciar la app para poblar el store.
// ============================================================
export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }

  const [companies, activities, templates, submissions, driveSetting] = await Promise.all([
    db.company.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
    }),
    db.activity.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
    }),
    db.template.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
    }),
    db.submission.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
    }),
    db.driveSetting.findUnique({ where: { userId: user.id } }),
  ]);

  // Mapear a los tipos del frontend
  const companiesTyped: Company[] = companies.map((c) => ({
    id: c.id,
    name: c.name,
    logoDataUrl: c.logoDataUrl,
    nit: c.nit ?? undefined,
    createdAt: c.createdAt.getTime(),
  }));

  const activitiesTyped: Activity[] = activities.map((a) => ({
    id: a.id,
    name: a.name,
    description: a.description ?? undefined,
    color: a.color ?? undefined,
    createdAt: a.createdAt.getTime(),
  }));

  const templatesTyped: DocumentTemplate[] = templates.map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    icon: t.icon,
    fileName: t.fileName,
    fileDataUrl: t.fileDataUrl,
    fileSize: t.fileSize,
    mimeType: t.mimeType,
    fields: safeParseFields(t.fields),
    createdAt: t.createdAt.getTime(),
  }));

  const submissionsTyped: FormSubmission[] = submissions.map((s) => ({
    id: s.id,
    templateId: s.templateId,
    templateName: s.templateName,
    data: safeParseRecord(s.data),
    createdAt: s.createdAt.getTime(),
    driveFileId: s.driveFileId ?? undefined,
    driveFileUrl: s.driveFileUrl ?? undefined,
    driveFolderId: s.driveFolderId ?? undefined,
    driveFolderName: s.driveFolderName ?? undefined,
    status: s.status as FormSubmission["status"],
    errorMessage: s.errorMessage ?? undefined,
  }));

  const driveConfig: DriveConfig = {
    clientId: driveSetting?.clientId ?? "",
    apiKey: driveSetting?.apiKey ?? "",
    folderId: driveSetting?.folderId ?? null,
    folderName: driveSetting?.folderName ?? null,
    userEmail: driveSetting?.userEmail ?? null,
  };

  return NextResponse.json({
    ok: true,
    data: {
      companies: companiesTyped,
      activities: activitiesTyped,
      templates: templatesTyped,
      submissions: submissionsTyped,
      driveConfig,
    },
  });
}

function safeParseFields(s: string): TemplateField[] {
  try {
    return JSON.parse(s) as TemplateField[];
  } catch {
    return [];
  }
}

function safeParseRecord(s: string): Record<string, string> {
  try {
    return JSON.parse(s) as Record<string, string>;
  } catch {
    return {};
  }
}

// ============================================================
// DELETE /api/data
// Borra TODOS los datos del usuario autenticado (empresas,
// actividades, plantillas, envíos y configuración de Drive).
// ============================================================
export async function DELETE() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }

  await db.$transaction([
    db.submission.deleteMany({ where: { userId: user.id } }),
    db.template.deleteMany({ where: { userId: user.id } }),
    db.activity.deleteMany({ where: { userId: user.id } }),
    db.company.deleteMany({ where: { userId: user.id } }),
    db.driveSetting.deleteMany({ where: { userId: user.id } }),
  ]);

  return NextResponse.json({ ok: true });
}
