// ============================================================
// API /api/users — Listado (GET) y creación (POST)
// ------------------------------------------------------------
// Solo accesible a usuarios con rol ADMINISTRADOR.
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
  USERNAME_REGEX,
  EMAIL_REGEX,
} from "@/lib/auth";

// ---------------- GET: listado de usuarios ----------------
export async function GET() {
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    return NextResponse.json(
      { error: "No autenticado" },
      { status: 401 }
    );
  }
  if (currentUser.role !== "ADMINISTRADOR") {
    return NextResponse.json(
      { error: "Solo los administradores pueden ver el listado de usuarios" },
      { status: 403 }
    );
  }

  const users = await db.docflowUser.findMany({
    orderBy: { createdAt: "desc" },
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

  return NextResponse.json({ users });
}

// ---------------- POST: crear nuevo usuario ----------------
type CreateBody = {
  username?: string;
  fullName?: string;
  email?: string;
  password?: string;
  photoUrl?: string | null;
  role?: string;
  status?: string;
};

export async function POST(req: Request) {
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    return NextResponse.json(
      { error: "No autenticado" },
      { status: 401 }
    );
  }
  if (currentUser.role !== "ADMINISTRADOR") {
    return NextResponse.json(
      { error: "Solo los administradores pueden crear usuarios" },
      { status: 403 }
    );
  }

  let body: CreateBody;
  try {
    body = (await req.json()) as CreateBody;
  } catch {
    return NextResponse.json(
      { error: "Cuerpo de la petición inválido" },
      { status: 400 }
    );
  }

  const username = (body.username ?? "").trim();
  const fullName = (body.fullName ?? "").trim();
  const email = (body.email ?? "").trim();
  const password = body.password ?? "";
  const photoUrl = body.photoUrl?.trim() || null;
  const role = (body.role ?? "GESTOR").toUpperCase();
  const status = (body.status ?? "ACTIVO").toUpperCase();

  // Validaciones
  const errors: Record<string, string> = {};
  const eUser = validateUsername(username);
  if (eUser) errors.username = eUser;
  const eName = validateFullName(fullName);
  if (eName) errors.fullName = eName;
  const eEmail = validateEmail(email);
  if (eEmail) errors.email = eEmail;
  const ePwd = validatePassword(password);
  if (ePwd) errors.password = ePwd;
  const eRole = validateRole(role);
  if (eRole) errors.role = eRole;
  const eStatus = validateStatus(status);
  if (eStatus) errors.status = eStatus;

  if (Object.keys(errors).length > 0) {
    return NextResponse.json(
      { error: "Validación fallida", fieldErrors: errors },
      { status: 400 }
    );
  }

  // Verificar duplicados (username o email)
  const existing = await db.docflowUser.findFirst({
    where: {
      OR: [{ username }, { email }],
    },
    select: { id: true, username: true, email: true },
  });
  if (existing) {
    if (existing.username === username) {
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

  // Crear
  const passwordHash = await hashPassword(password);
  const created = await db.docflowUser.create({
    data: {
      username,
      fullName,
      email,
      passwordHash,
      photoUrl,
      role,
      status,
    },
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

  return NextResponse.json({ user: created }, { status: 201 });
}

// Exportar regex para reuso client-side si hace falta
export { USERNAME_REGEX, EMAIL_REGEX };
