import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import type { Company } from "@/lib/types";

// ============================================================
// POST /api/data/companies  → crear empresa (DATO GLOBAL)
// Cualquier usuario autenticado puede crear. Se registra
// createdById para auditoría.
// ============================================================
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }

  let body: { name?: string; logoDataUrl?: string | null; nit?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "JSON inválido" }, { status: 400 });
  }

  const name = (body.name ?? "").trim();
  if (!name) {
    return NextResponse.json({ ok: false, message: "El nombre es obligatorio" }, { status: 400 });
  }

  const created = await db.company.create({
    data: {
      name,
      logoDataUrl: body.logoDataUrl ?? null,
      nit: body.nit?.trim() || null,
      createdById: user.id,
      updatedById: user.id,
    },
  });

  const typed: Company = {
    id: created.id,
    name: created.name,
    logoDataUrl: created.logoDataUrl,
    nit: created.nit ?? undefined,
    createdAt: created.createdAt.getTime(),
  };

  return NextResponse.json({ ok: true, data: typed });
}
