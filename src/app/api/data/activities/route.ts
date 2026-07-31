import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import type { Activity } from "@/lib/types";

// ============================================================
// POST /api/data/activities  → crear actividad (DATO GLOBAL)
// ============================================================
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }

  let body: { name?: string; description?: string; color?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "JSON inválido" }, { status: 400 });
  }

  const name = (body.name ?? "").trim();
  if (!name) {
    return NextResponse.json({ ok: false, message: "El nombre es obligatorio" }, { status: 400 });
  }

  const created = await db.activity.create({
    data: {
      name,
      description: body.description?.trim() || null,
      color: body.color ?? null,
      createdById: user.id,
      updatedById: user.id,
    },
  });

  const typed: Activity = {
    id: created.id,
    name: created.name,
    description: created.description ?? undefined,
    color: created.color ?? undefined,
    createdAt: created.createdAt.getTime(),
  };

  return NextResponse.json({ ok: true, data: typed });
}
