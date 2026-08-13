import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import type { DriveConfig } from "@/lib/types";

// ============================================================
// Configuración GLOBAL de Google Drive (compartida por todos
// los usuarios). Se almacena en `AppConfig` (singleton).
//
// GET    → cualquier usuario autenticado (admin o gestor).
// POST   → solo ADMINISTRADOR.
// DELETE → solo ADMINISTRADOR.
// ============================================================

function readConfig(appConfig: any): DriveConfig {
  return {
    clientId: appConfig?.driveClientId ?? "",
    apiKey: appConfig?.driveApiKey ?? "",
    folderId: appConfig?.driveFolderId ?? null,
    folderName: appConfig?.driveFolderName ?? null,
    userEmail: appConfig?.driveUserEmail ?? null,
  };
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }

  const appConfig = await db.appConfig.findUnique({ where: { id: "singleton" } });
  return NextResponse.json({ ok: true, data: readConfig(appConfig) });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }
  if (user.role !== "ADMINISTRADOR") {
    return NextResponse.json(
      { ok: false, message: "Solo los administradores pueden modificar la configuración de Drive" },
      { status: 403 }
    );
  }

  let body: Partial<DriveConfig>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "JSON inválido" }, { status: 400 });
  }

  // Upsert del singleton global de AppConfig
  const updated = await db.appConfig.upsert({
    where: { id: "singleton" },
    create: {
      id: "singleton",
      driveClientId: body.clientId ?? "",
      driveApiKey: body.apiKey ?? "",
      driveFolderId: body.folderId ?? null,
      driveFolderName: body.folderName ?? null,
      driveUserEmail: body.userEmail ?? null,
    },
    update: {
      ...(body.clientId !== undefined ? { driveClientId: body.clientId } : {}),
      ...(body.apiKey !== undefined ? { driveApiKey: body.apiKey } : {}),
      ...(body.folderId !== undefined ? { driveFolderId: body.folderId } : {}),
      ...(body.folderName !== undefined ? { driveFolderName: body.folderName } : {}),
      ...(body.userEmail !== undefined ? { driveUserEmail: body.userEmail } : {}),
    },
  });

  return NextResponse.json({ ok: true, data: readConfig(updated) });
}

export async function DELETE() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }
  if (user.role !== "ADMINISTRADOR") {
    return NextResponse.json(
      { ok: false, message: "Solo los administradores pueden borrar la configuración de Drive" },
      { status: 403 }
    );
  }

  // Eliminar el singleton global
  await db.appConfig.deleteMany({ where: { id: "singleton" } });

  return NextResponse.json({ ok: true, data: readConfig(null) });
}
