import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  setSessionCookie,
  verifyPassword,
  validateUsername,
} from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { username, password } = body ?? {};

    const errors: Record<string, string> = {};
    const uErr = validateUsername(username ?? "");
    if (uErr) errors.username = uErr;
    if (!password) errors.password = "La contraseña es obligatoria";

    if (Object.keys(errors).length > 0) {
      return NextResponse.json(
        { ok: false, errors, message: "Datos inválidos" },
        { status: 400 }
      );
    }

    const normalized = (username as string).trim().toLowerCase();
    const user = await db.docflowUser.findUnique({
      where: { username: normalized },
    });

    if (!user) {
      return NextResponse.json(
        { ok: false, errors: { username: "Usuario no encontrado" }, message: "Credenciales inválidas" },
        { status: 401 }
      );
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      return NextResponse.json(
        { ok: false, errors: { password: "Contraseña incorrecta" }, message: "Credenciales inválidas" },
        { status: 401 }
      );
    }

    if (user.status !== "ACTIVO") {
      return NextResponse.json(
        { ok: false, errors: { username: "Tu cuenta está inactiva. Contacta al administrador." }, message: "Cuenta inactiva" },
        { status: 403 }
      );
    }

    await setSessionCookie(user.id, user.username, user.role);

    return NextResponse.json({
      ok: true,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        email: user.email,
        photoUrl: user.photoUrl,
        role: user.role,
        status: user.status,
      },
      message: "Sesión iniciada",
    });
  } catch (e: any) {
    console.error("[login] error:", e);
    return NextResponse.json(
      { ok: false, message: e?.message ?? "Error interno" },
      { status: 500 }
    );
  }
}
