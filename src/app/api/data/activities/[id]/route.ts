import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";

// ============================================================
// PATCH /api/data/activities/[id]  → actualizar actividad global
// DELETE /api/data/activities/[id] → eliminar actividad global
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

  let body: { name?: string; description?: string; color?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "JSON inválido" }, { status: 400 });
  }

  const existing = await db.activity.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ ok: false, message: "No encontrado" }, { status: 404 });
  }

  const updated = await db.activity.update({
    where: { id },
    data: {
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.description !== undefined ? { description: body.description.trim() || null } : {}),
      ...(body.color !== undefined ? { color: body.color } : {}),
      updatedById: user.id,
    },
  });

  return NextResponse.json({
    ok: true,
    data: {
      id: updated.id,
      name: updated.name,
      description: updated.description ?? undefined,
      color: updated.color ?? undefined,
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
      { ok: false, message: "Solo los administradores pueden eliminar actividades" },
      { status: 403 }
    );
  }
  const { id } = await params;

  const existing = await db.activity.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ ok: false, message: "No encontrado" }, { status: 404 });
  }

  await db.activity.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
