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
// en el backend para el usuario autenticado. Solo debe usarse una
// vez (al primer login después de la migración a backend).
//
// Body: {
//   companies: Company[],
//   activities: Activity[],
//   templates: DocumentTemplate[],
//   submissions: FormSubmission[],
//   driveConfig: DriveConfig
// }
//
// Para evitar duplicados, primero borra TODO lo que el usuario ya
// tenga en backend y luego inserta lo que llega del localStorage.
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

  const companies = body.companies ?? [];
  const activities = body.activities ?? [];
  const templates = body.templates ?? [];
  const submissions = body.submissions ?? [];
  const driveConfig = body.driveConfig;

  // Borramos lo existente (cascade se encarga de submissions ligadas a templates)
  await db.$transaction([
    db.submission.deleteMany({ where: { userId: user.id } }),
    db.template.deleteMany({ where: { userId: user.id } }),
    db.activity.deleteMany({ where: { userId: user.id } }),
    db.company.deleteMany({ where: { userId: user.id } }),
    db.driveSetting.deleteMany({ where: { userId: user.id } }),
  ]);

  // Insertamos companies
  if (companies.length > 0) {
    await db.company.createMany({
      data: companies.map((c) => ({
        id: c.id,
        userId: user.id,
        name: c.name,
        logoDataUrl: c.logoDataUrl ?? null,
        nit: c.nit ?? null,
        createdAt: new Date(c.createdAt),
      })),
    });
  }

  // Insertamos activities
  if (activities.length > 0) {
    await db.activity.createMany({
      data: activities.map((a) => ({
        id: a.id,
        userId: user.id,
        name: a.name,
        description: a.description ?? null,
        color: a.color ?? null,
        createdAt: new Date(a.createdAt),
      })),
    });
  }

  // Insertamos templates
  if (templates.length > 0) {
    await db.template.createMany({
      data: templates.map((t) => ({
        id: t.id,
        userId: user.id,
        name: t.name,
        description: t.description,
        icon: t.icon,
        fileName: t.fileName,
        fileDataUrl: t.fileDataUrl,
        fileSize: t.fileSize,
        mimeType: t.mimeType,
        fields: JSON.stringify(t.fields satisfies TemplateField[]),
        createdAt: new Date(t.createdAt),
      })),
    });
  }

  // Insertamos submissions (referenciando templateId que ya existe)
  if (submissions.length > 0) {
    await db.submission.createMany({
      data: submissions.map((s) => ({
        id: s.id,
        userId: user.id,
        templateId: s.templateId,
        templateName: s.templateName,
        data: JSON.stringify(s.data ?? {}),
        status: s.status,
        driveFileId: s.driveFileId ?? null,
        driveFileUrl: s.driveFileUrl ?? null,
        driveFolderId: s.driveFolderId ?? null,
        driveFolderName: s.driveFolderName ?? null,
        errorMessage: s.errorMessage ?? null,
        createdAt: new Date(s.createdAt),
      })),
    });
  }

  // Guardamos driveConfig
  if (driveConfig && (driveConfig.clientId || driveConfig.apiKey || driveConfig.folderId)) {
    await db.driveSetting.create({
      data: {
        userId: user.id,
        clientId: driveConfig.clientId ?? "",
        apiKey: driveConfig.apiKey ?? "",
        folderId: driveConfig.folderId ?? null,
        folderName: driveConfig.folderName ?? null,
        userEmail: driveConfig.userEmail ?? null,
      },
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
    },
  });
}
