// ============================================================
// API /api/users/[id] — Actualización (PATCH) y borrado (DELETE)
// ------------------------------------------------------------
// Solo accesible a usuarios con rol ADMINISTRADOR.
// Un administrador no puede borrarse a sí mismo ni desactivarse
// a sí mismo (para evitar quedarse sin acceso).
// ============================================================
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  getCurrentUser,
  hashPassword,
  validateEmail,
  validateFullName,
  validatePassword,
  validateRole,
  validateStatus,
  validateUsername,
} from "@/lib/auth";

type Params = Promise<{ id: string }>;

// ---------------- PATCH: actualizar usuario ----------------
type UpdateBody = {
  username?: string;
  fullName?: string;
  email?: string;
  password?: string; // opcional — si viene, se cambia
  photoUrl?: string | null;
  role?: string;
  status?: string;
};

export async function PATCH(req: Request, { params }: { params: Params }) {
  const { id } = await params;
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  if (currentUser.role !== "ADMINISTRADOR") {
    return NextResponse.json(
      { error: "Solo los administradores pueden editar usuarios" },
      { status: 403 }
    );
  }

  // ¿Existe el usuario a editar?
  const existing = await db.docflowUser.findUnique({
    where: { id },
    select: { id: true, username: true, email: true, status: true },
  });
  if (!existing) {
    return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });
  }

  let body: UpdateBody;
  try {
    body = (await req.json()) as UpdateBody;
  } catch {
    return NextResponse.json(
      { error: "Cuerpo de la petición inválido" },
      { status: 400 }
    );
  }

  // Validar campos solo si vienen en el body
  const errors: Record<string, string> = {};
  if (body.username !== undefined) {
    const e = validateUsername(body.username.trim());
    if (e) errors.username = e;
  }
  if (body.fullName !== undefined) {
    const e = validateFullName(body.fullName.trim());
    if (e) errors.fullName = e;
  }
  if (body.email !== undefined) {
    const e = validateEmail(body.email.trim());
    if (e) errors.email = e;
  }
  if (body.password !== undefined && body.password !== "") {
    const e = validatePassword(body.password);
    if (e) errors.password = e;
  }
  if (body.role !== undefined) {
    const e = validateRole(body.role.toUpperCase());
    if (e) errors.role = e;
  }
  if (body.status !== undefined) {
    const e = validateStatus(body.status.toUpperCase());
    if (e) errors.status = e;
  }

  if (Object.keys(errors).length > 0) {
    return NextResponse.json(
      { error: "Validación fallida", fieldErrors: errors },
      { status: 400 }
    );
  }

  // Proteger auto-desactivación / auto-degradación
  if (currentUser.id === id) {
    if (body.status && body.status.toUpperCase() === "INACTIVO") {
      return NextResponse.json(
        { error: "No puedes desactivar tu propia cuenta" },
        { status: 400 }
      );
    }
    if (body.role && body.role.toUpperCase() === "GESTOR") {
      return NextResponse.json(
        { error: "No puedes degradar tu propio rol de administrador" },
        { status: 400 }
      );
    }
  }

  // Verificar duplicados si se está cambiando username o email
  const newUsername = body.username?.trim();
  const newEmail = body.email?.trim();
  if (newUsername || newEmail) {
    const dup = await db.docflowUser.findFirst({
      where: {
        AND: [
          { id: { not: id } },
          {
            OR: [
              ...(newUsername ? [{ username: newUsername }] : []),
              ...(newEmail ? [{ email: newEmail }] : []),
            ],
          },
        ],
      },
      select: { id: true, username: true, email: true },
    });
    if (dup) {
      if (newUsername && dup.username === newUsername) {
        return NextResponse.json(
          { error: "Ya existe un usuario con ese nombre de usuario" },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { error: "Ya existe un usuario con ese correo electrónico" },
        { status: 409 }
      );
    }
  }

  // Construir payload de actualización
  const data: Record<string, unknown> = {};
  if (newUsername) data.username = newUsername;
  if (body.fullName !== undefined) data.fullName = body.fullName.trim();
  if (newEmail) data.email = newEmail;
  if (body.photoUrl !== undefined) data.photoUrl = body.photoUrl?.trim() || null;
  if (body.role !== undefined) data.role = body.role.toUpperCase();
  if (body.status !== undefined) data.status = body.status.toUpperCase();
  if (body.password && body.password !== "") {
    data.passwordHash = await hashPassword(body.password);
  }

  const updated = await db.docflowUser.update({
    where: { id },
    data,
    select: {
      id: true,
      username: true,
      fullName: true,
      email: true,
      photoUrl: true,
      role: true,
      status: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  return NextResponse.json({ user: updated });
}

// ---------------- DELETE: borrar usuario ----------------
export async function DELETE(_req: Request, { params }: { params: Params }) {
  const { id } = await params;
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  if (currentUser.role !== "ADMINISTRADOR") {
    return NextResponse.json(
      { error: "Solo los administradores pueden eliminar usuarios" },
      { status: 403 }
    );
  }

  // No borrarse a sí mismo
  if (currentUser.id === id) {
    return NextResponse.json(
      { error: "No puedes eliminar tu propia cuenta" },
      { status: 400 }
    );
  }

  // ¿Existe?
  const existing = await db.docflowUser.findUnique({
    where: { id },
    select: { id: true, username: true },
  });
  if (!existing) {
    return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });
  }

  await db.docflowUser.delete({ where: { id } });

  return NextResponse.json({ ok: true, deletedId: id });
}
