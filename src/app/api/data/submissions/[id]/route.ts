import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import type { FormSubmission } from "@/lib/types";

// ============================================================
// PATCH /api/data/submissions/[id]  → actualizar envío global
// DELETE /api/data/submissions/[id] → eliminar envío global
// PATCH: cualquier usuario autenticado (necesario para que el
//        gestor pueda crear/actualizar sus envíos).
// DELETE: solo ADMINISTRADOR (preserva datos compartidos).
// ============================================================

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }
  const { id } = await params;

  let body: Partial<{
    data: Record<string, string>;
    status: FormSubmission["status"];
    driveFileId: string;
    driveFileUrl: string;
    driveFolderId: string;
    driveFolderName: string;
    errorMessage: string;
  }>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "JSON inválido" }, { status: 400 });
  }

  const existing = await db.submission.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ ok: false, message: "No encontrado" }, { status: 404 });
  }

  const updated = await db.submission.update({
    where: { id },
    data: {
      ...(body.data !== undefined ? { data: JSON.stringify(body.data) } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.driveFileId !== undefined ? { driveFileId: body.driveFileId } : {}),
      ...(body.driveFileUrl !== undefined ? { driveFileUrl: body.driveFileUrl } : {}),
      ...(body.driveFolderId !== undefined ? { driveFolderId: body.driveFolderId } : {}),
      ...(body.driveFolderName !== undefined ? { driveFolderName: body.driveFolderName } : {}),
      ...(body.errorMessage !== undefined ? { errorMessage: body.errorMessage } : {}),
      updatedById: user.id,
    },
  });

  let data: Record<string, string> = {};
  try {
    data = JSON.parse(updated.data) as Record<string, string>;
  } catch {}

  const typed: FormSubmission = {
    id: updated.id,
    templateId: updated.templateId,
    templateName: updated.templateName,
    data,
    createdAt: updated.createdAt.getTime(),
    driveFileId: updated.driveFileId ?? undefined,
    driveFileUrl: updated.driveFileUrl ?? undefined,
    driveFolderId: updated.driveFolderId ?? undefined,
    driveFolderName: updated.driveFolderName ?? undefined,
    status: updated.status as FormSubmission["status"],
    errorMessage: updated.errorMessage ?? undefined,
  };

  return NextResponse.json({ ok: true, data: typed });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }
  if (user.role !== "ADMINISTRADOR") {
    return NextResponse.json(
      { ok: false, message: "Solo los administradores pueden eliminar envíos" },
      { status: 403 }
    );
  }
  const { id } = await params;

  const existing = await db.submission.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ ok: false, message: "No encontrado" }, { status: 404 });
  }

  await db.submission.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
