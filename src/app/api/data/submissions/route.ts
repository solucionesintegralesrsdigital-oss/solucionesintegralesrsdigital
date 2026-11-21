import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import type { FormSubmission } from "@/lib/types";

// ============================================================
// POST /api/data/submissions  → crear envío (DATO GLOBAL)
// Cualquier usuario autenticado puede crear un envío para
// cualquier plantilla existente.
// ============================================================
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }

  let body: {
    templateId?: string;
    templateName?: string;
    data?: Record<string, string>;
    status?: FormSubmission["status"];
    driveFileId?: string;
    driveFileUrl?: string;
    driveFolderId?: string;
    driveFolderName?: string;
    errorMessage?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "JSON inválido" }, { status: 400 });
  }

  if (!body.templateId || !body.templateName) {
    return NextResponse.json(
      { ok: false, message: "templateId y templateName son obligatorios" },
      { status: 400 }
    );
  }

  // Validar que la plantilla exista
  const tpl = await db.template.findUnique({ where: { id: body.templateId } });
  if (!tpl) {
    return NextResponse.json(
      { ok: false, message: "Plantilla no encontrada" },
      { status: 404 }
    );
  }

  const created = await db.submission.create({
    data: {
      templateId: body.templateId,
      templateName: body.templateName,
      // La carpeta del formulario se hereda de la carpeta de su plantilla
      folderId: tpl.folderId ?? null,
      data: JSON.stringify(body.data ?? {}),
      status: body.status ?? "draft",
      driveFileId: body.driveFileId ?? null,
      driveFileUrl: body.driveFileUrl ?? null,
      driveFolderId: body.driveFolderId ?? null,
      driveFolderName: body.driveFolderName ?? null,
      errorMessage: body.errorMessage ?? null,
      createdById: user.id,
      updatedById: user.id,
    },
  });

  const typed: FormSubmission = {
    id: created.id,
    templateId: created.templateId,
    templateName: created.templateName,
    folderId: created.folderId ?? undefined,
    data: body.data ?? {},
    createdAt: created.createdAt.getTime(),
    driveFileId: created.driveFileId ?? undefined,
    driveFileUrl: created.driveFileUrl ?? undefined,
    driveFolderId: created.driveFolderId ?? undefined,
    driveFolderName: created.driveFolderName ?? undefined,
    status: created.status as FormSubmission["status"],
    errorMessage: created.errorMessage ?? undefined,
  };

  return NextResponse.json({ ok: true, data: typed });
}
