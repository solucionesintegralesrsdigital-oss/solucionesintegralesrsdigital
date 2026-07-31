import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import type { DriveConfig } from "@/lib/types";

// ============================================================
// GET  /api/data/drive-config  → obtener config
// POST /api/data/drive-config  → upsert (guardar/actualizar)
// DELETE /api/data/drive-config → limpiar
// ============================================================

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }

  const setting = await db.driveSetting.findUnique({ where: { userId: user.id } });

  const config: DriveConfig = {
    clientId: setting?.clientId ?? "",
    apiKey: setting?.apiKey ?? "",
    folderId: setting?.folderId ?? null,
    folderName: setting?.folderName ?? null,
    userEmail: setting?.userEmail ?? null,
  };

  return NextResponse.json({ ok: true, data: config });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }

  let body: Partial<DriveConfig>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "JSON inválido" }, { status: 400 });
  }

  // Upsert: si existe actualiza, si no crea
  const updated = await db.driveSetting.upsert({
    where: { userId: user.id },
    create: {
      userId: user.id,
      clientId: body.clientId ?? "",
      apiKey: body.apiKey ?? "",
      folderId: body.folderId ?? null,
      folderName: body.folderName ?? null,
      userEmail: body.userEmail ?? null,
    },
    update: {
      ...(body.clientId !== undefined ? { clientId: body.clientId } : {}),
      ...(body.apiKey !== undefined ? { apiKey: body.apiKey } : {}),
      ...(body.folderId !== undefined ? { folderId: body.folderId } : {}),
      ...(body.folderName !== undefined ? { folderName: body.folderName } : {}),
      ...(body.userEmail !== undefined ? { userEmail: body.userEmail } : {}),
    },
  });

  const config: DriveConfig = {
    clientId: updated.clientId,
    apiKey: updated.apiKey,
    folderId: updated.folderId,
    folderName: updated.folderName,
    userEmail: updated.userEmail,
  };

  return NextResponse.json({ ok: true, data: config });
}

export async function DELETE() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }

  // Mantener el row pero vaciar campos (o eliminar). Eliminamos.
  await db.driveSetting.deleteMany({ where: { userId: user.id } });

  return NextResponse.json({
    ok: true,
    data: {
      clientId: "",
      apiKey: "",
      folderId: null,
      folderName: null,
      userEmail: null,
    } satisfies DriveConfig,
  });
}
