import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  hashPassword,
  setSessionCookie,
  validateEmail,
  validateFullName,
  validatePassword,
  validateRole,
  validateStatus,
  validateUsername,
} from "@/lib/auth";

export const runtime = "nodejs";

const MAX_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      username,
      fullName,
      email,
      password,
      photoUrl,
      role,
      status,
    } = body ?? {};

    // -------- Validaciones --------
    const errors: Record<string, string> = {};

    const uErr = validateUsername(username ?? "");
    if (uErr) errors.username = uErr;
    else {
      const exists = await db.docflowUser.findUnique({
        where: { username: (username as string).trim().toLowerCase() },
      });
      if (exists) errors.username = "Este usuario ya está registrado";
    }

    const fErr = validateFullName(fullName ?? "");
    if (fErr) errors.fullName = fErr;

    const eErr = validateEmail(email ?? "");
    if (eErr) errors.email = eErr;
    else {
      const exists = await db.docflowUser.findUnique({
        where: { email: (email as string).trim().toLowerCase() },
      });
      if (exists) errors.email = "Este correo ya está registrado";
    }

    const pErr = validatePassword(password ?? "");
    if (pErr) errors.password = pErr;

    // Foto opcional
    if (photoUrl && typeof photoUrl === "string") {
      if (!photoUrl.startsWith("data:image/")) {
        errors.photo = "La foto debe ser una imagen (PNG o JPG)";
      } else if (photoUrl.length > MAX_PHOTO_BYTES * 1.4) {
        // base64 ≈ 1.37x del binario
        errors.photo = "La foto no debe superar 2 MB";
      }
    }

    const rErr = validateRole(role ?? "");
    if (rErr) errors.role = rErr;

    // Estado por defecto ACTIVO al registrarse
    const finalStatus = status ?? "ACTIVO";
    const sErr = validateStatus(finalStatus);
    if (sErr) errors.status = sErr;

    if (Object.keys(errors).length > 0) {
      return NextResponse.json(
        { ok: false, errors, message: "Error de validación" },
        { status: 400 }
      );
    }

    // -------- Crear usuario --------
    const passwordHash = await hashPassword(password);
    const user = await db.docflowUser.create({
      data: {
        username: (username as string).trim().toLowerCase(),
        fullName: (fullName as string).trim(),
        email: (email as string).trim().toLowerCase(),
        passwordHash,
        photoUrl: photoUrl || null,
        role,
        status: finalStatus,
      },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        photoUrl: true,
        role: true,
        status: true,
      },
    });

    // -------- Iniciar sesión --------
    await setSessionCookie(user.id, user.username, user.role);

    return NextResponse.json({
      ok: true,
      user,
      message: "Cuenta creada y sesión iniciada",
    });
  } catch (e: any) {
    console.error("[register] error:", e);
    return NextResponse.json(
      { ok: false, message: e?.message ?? "Error interno" },
      { status: 500 }
    );
  }
}
