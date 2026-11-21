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
// Devuelve TODOS los datos globales (compartidos por todos los
// usuarios) + la configuración de Drive del usuario autenticado.
// ============================================================
export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }

  const [companies, activities, templates, submissions, appConfig] = await Promise.all([
    db.company.findMany({ orderBy: { createdAt: "desc" } }),
    db.activity.findMany({ orderBy: { createdAt: "desc" } }),
    db.template.findMany({ orderBy: { createdAt: "desc" } }),
    db.submission.findMany({ orderBy: { createdAt: "desc" } }),
    db.appConfig.findUnique({ where: { id: "singleton" } }),
  ]);

  // Carpetas de organización documental: si aún no existen las 4 carpetas
  // SG-SST base, se crean (seed idempotente por nombre).
  const folders = await ensureDefaultFolders(user.id);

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
    folderId: t.folderId ?? undefined,
    fields: safeParseFields(t.fields),
    createdAt: t.createdAt.getTime(),
  }));

  const submissionsTyped: FormSubmission[] = submissions.map((s) => ({
    id: s.id,
    templateId: s.templateId,
    templateName: s.templateName,
    data: safeParseRecord(s.data),
    folderId: s.folderId ?? undefined,
    createdAt: s.createdAt.getTime(),
    driveFileId: s.driveFileId ?? undefined,
    driveFileUrl: s.driveFileUrl ?? undefined,
    driveFolderId: s.driveFolderId ?? undefined,
    driveFolderName: s.driveFolderName ?? undefined,
    status: s.status as FormSubmission["status"],
    errorMessage: s.errorMessage ?? undefined,
  }));

  const driveConfig: DriveConfig = {
    clientId: appConfig?.driveClientId ?? "",
    apiKey: appConfig?.driveApiKey ?? "",
    folderId: appConfig?.driveFolderId ?? null,
    folderName: appConfig?.driveFolderName ?? null,
    userEmail: appConfig?.driveUserEmail ?? null,
  };

  return NextResponse.json({
    ok: true,
    data: {
      companies: companiesTyped,
      activities: activitiesTyped,
      folders: foldersTyped(folders),
      templates: templatesTyped,
      submissions: submissionsTyped,
      driveConfig,
    },
  });
}

/** Carpetas SG-SST base: se crean una sola vez (upsert por nombre). */
const DEFAULT_FOLDERS = [
  "Comités SG-SST",
  "Gestión de Formación SG-SST",
  "Inspecciones SG-SST",
  "Inducciones SG-SST",
];

async function ensureDefaultFolders(userId: string) {
  await Promise.all(
    DEFAULT_FOLDERS.map((name) =>
      db.folder.upsert({
        where: { name },
        update: {},
        create: { name, createdById: userId, updatedById: userId },
      })
    )
  );
  return db.folder.findMany({ orderBy: { createdAt: "asc" } });
}

function foldersTyped(folders: { id: string; name: string; createdAt: Date }[]) {
  return folders.map((f) => ({
    id: f.id,
    name: f.name,
    createdAt: f.createdAt.getTime(),
  }));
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
// Borra TODOS los datos GLOBALES (empresas, actividades,
// plantillas, envíos) + la configuración de Drive del usuario.
// Solo disponible para ADMINISTRADORES.
// ============================================================
export async function DELETE() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }
  if (user.role !== "ADMINISTRADOR") {
    return NextResponse.json(
      { ok: false, message: "Solo los administradores pueden borrar todos los datos" },
      { status: 403 }
    );
  }

  await db.$transaction([
    db.submission.deleteMany(),
    db.template.deleteMany(),
    db.activity.deleteMany(),
    db.company.deleteMany(),
    // Limpiar también la configuración global de Drive
    db.appConfig.deleteMany({ where: { id: "singleton" } }),
  ]);

  return NextResponse.json({ ok: true });
}
