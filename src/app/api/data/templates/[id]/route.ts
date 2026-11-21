import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import type { TemplateField } from "@/lib/types";

// ============================================================
// PATCH /api/data/templates/[id]  → actualizar plantilla global
// DELETE /api/data/templates/[id] → eliminar (cascade borra submissions)
// PATCH: cualquier usuario autenticado.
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

  let body: {
    name?: string;
    description?: string;
    icon?: string;
    fileName?: string;
    fileDataUrl?: string;
    fileSize?: number;
    mimeType?: string;
    folderId?: string | null;
    fields?: TemplateField[];
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "JSON inválido" }, { status: 400 });
  }

  const existing = await db.template.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ ok: false, message: "No encontrado" }, { status: 404 });
  }

  const updated = await db.template.update({
    where: { id },
    data: {
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.description !== undefined ? { description: body.description.trim() } : {}),
      ...(body.icon !== undefined ? { icon: body.icon } : {}),
      ...(body.fileName !== undefined ? { fileName: body.fileName } : {}),
      ...(body.fileDataUrl !== undefined ? { fileDataUrl: body.fileDataUrl } : {}),
      ...(body.fileSize !== undefined ? { fileSize: body.fileSize } : {}),
      ...(body.mimeType !== undefined ? { mimeType: body.mimeType } : {}),
      ...(body.folderId !== undefined ? { folderId: body.folderId } : {}),
      ...(body.fields !== undefined ? { fields: JSON.stringify(body.fields) } : {}),
      updatedById: user.id,
    },
  });

  let fields: TemplateField[] = [];
  try {
    fields = JSON.parse(updated.fields) as TemplateField[];
  } catch {}

  return NextResponse.json({
    ok: true,
    data: {
      id: updated.id,
      name: updated.name,
      description: updated.description,
      icon: updated.icon,
      fileName: updated.fileName,
      fileDataUrl: updated.fileDataUrl,
      fileSize: updated.fileSize,
      mimeType: updated.mimeType,
      folderId: updated.folderId ?? undefined,
      fields,
      createdAt: updated.createdAt.getTime(),
    },
  });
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
      { ok: false, message: "Solo los administradores pueden eliminar plantillas" },
      { status: 403 }
    );
  }
  const { id } = await params;

  const existing = await db.template.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ ok: false, message: "No encontrado" }, { status: 404 });
  }

  // El cascade onDelete se encarga de borrar submissions
  await db.template.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
