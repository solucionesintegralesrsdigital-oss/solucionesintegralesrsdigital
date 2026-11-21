import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import type { DocumentTemplate, TemplateField } from "@/lib/types";

// ============================================================
// POST /api/data/templates  → crear plantilla (DATO GLOBAL)
// ============================================================
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "No autenticado" }, { status: 401 });
  }

  let body: {
    name?: string;
    description?: string;
    icon?: string;
    fileName?: string;
    fileDataUrl?: string;
    fileSize?: number;
    mimeType?: string;
    folderId?: string;
    fields?: TemplateField[];
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "JSON inválido" }, { status: 400 });
  }

  const name = (body.name ?? "").trim();
  const description = (body.description ?? "").trim();
  if (!name) {
    return NextResponse.json({ ok: false, message: "El nombre es obligatorio" }, { status: 400 });
  }
  if (!body.fileDataUrl || !body.fileName) {
    return NextResponse.json({ ok: false, message: "Falta el archivo" }, { status: 400 });
  }

  const created = await db.template.create({
    data: {
      name,
      description,
      icon: body.icon ?? "FileText",
      fileName: body.fileName,
      fileDataUrl: body.fileDataUrl,
      fileSize: body.fileSize ?? 0,
      mimeType: body.mimeType ?? "application/octet-stream",
      folderId: body.folderId ?? null,
      fields: JSON.stringify(body.fields ?? []),
      createdById: user.id,
      updatedById: user.id,
    },
  });

  const typed: DocumentTemplate = {
    id: created.id,
    name: created.name,
    description: created.description,
    icon: created.icon,
    fileName: created.fileName,
    fileDataUrl: created.fileDataUrl,
    fileSize: created.fileSize,
    mimeType: created.mimeType,
    folderId: created.folderId ?? undefined,
    fields: body.fields ?? [],
    createdAt: created.createdAt.getTime(),
  };

  return NextResponse.json({ ok: true, data: typed });
}
