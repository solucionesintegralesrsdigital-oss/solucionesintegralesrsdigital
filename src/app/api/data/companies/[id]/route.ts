import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";

// ============================================================
// PATCH /api/data/companies/[id]  → actualizar empresa global
// DELETE /api/data/companies/[id] → eliminar empresa global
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

  let body: { name?: string; logoDataUrl?: string | null; nit?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "JSON inválido" }, { status: 400 });
  }

  const existing = await db.company.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ ok: false, message: "No encontrado" }, { status: 404 });
  }

  const updated = await db.company.update({
    where: { id },
    data: {
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.logoDataUrl !== undefined ? { logoDataUrl: body.logoDataUrl } : {}),
      ...(body.nit !== undefined ? { nit: body.nit.trim() || null } : {}),
      updatedById: user.id,
    },
  });

  return NextResponse.json({
    ok: true,
    data: {
      id: updated.id,
      name: updated.name,
      logoDataUrl: updated.logoDataUrl,
      nit: updated.nit ?? undefined,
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
      { ok: false, message: "Solo los administradores pueden eliminar empresas" },
      { status: 403 }
    );
  }
  const { id } = await params;

  const existing = await db.company.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ ok: false, message: "No encontrado" }, { status: 404 });
  }

  await db.company.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
