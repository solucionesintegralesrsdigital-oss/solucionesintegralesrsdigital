import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";

// ============================================================
// POST /api/data/folders  → crear carpeta (DATO GLOBAL)
// ============================================================
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }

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

  const exists = await db.folder.findUnique({ where: { name } });
  if (exists) {
    return NextResponse.json(
      { ok: false, message: "Ya existe una carpeta con ese nombre" },
      { status: 409 }
    );
  }

  const created = await db.folder.create({
    data: { name, createdById: user.id, updatedById: user.id },
  });

  return NextResponse.json({
    ok: true,
    data: { id: created.id, name: created.name, createdAt: created.createdAt.getTime() },
  });
}
