import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";

// ============================================================
// PATCH  /api/data/folders/[id]  → renombrar carpeta
// DELETE /api/data/folders/[id]  → eliminar carpeta
//
// REGLA DE NEGOCIO: Modificar y Eliminar SOLO se permiten si la
// carpeta está VACÍA (sin plantillas y sin formularios asociados).
// ============================================================

async function folderIsEmpty(id: string): Promise<boolean> {
  const [templates, submissions] = await Promise.all([
    db.template.count({ where: { folderId: id } }),
    db.submission.count({ where: { folderId: id } }),
  ]);
  return templates === 0 && submissions === 0;
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }
  const { id } = await params;

  let body: { name?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "JSON inválido" }, { status: 400 });
  }

  const name = (body.name ?? "").trim();
  if (!name) {
    return NextResponse.json({ ok: false, message: "El nombre es obligatorio" }, { status: 400 });
  }

  const folder = await db.folder.findUnique({ where: { id } });
  if (!folder) {
    return NextResponse.json({ ok: false, message: "Carpeta no encontrada" }, { status: 404 });
  }

  const duplicate = await db.folder.findFirst({ where: { name, id: { not: id } } });
  if (duplicate) {
    return NextResponse.json(
      { ok: false, message: "Ya existe una carpeta con ese nombre" },
      { status: 409 }
    );
  }

  if (!(await folderIsEmpty(id))) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "Solo se puede modificar una carpeta vacía: mueve o elimina primero sus plantillas y formularios",
      },
      { status: 409 }
    );
  }

  const updated = await db.folder.update({
    where: { id },
    data: { name, updatedById: user.id },
  });

  return NextResponse.json({
    ok: true,
    data: { id: updated.id, name: updated.name, createdAt: updated.createdAt.getTime() },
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
  const { id } = await params;

  const folder = await db.folder.findUnique({ where: { id } });
  if (!folder) {
    return NextResponse.json({ ok: false, message: "Carpeta no encontrada" }, { status: 404 });
  }

  if (!(await folderIsEmpty(id))) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "Solo se puede eliminar una carpeta vacía: mueve o elimina primero sus plantillas y formularios",
      },
      { status: 409 }
    );
  }

  await db.folder.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
