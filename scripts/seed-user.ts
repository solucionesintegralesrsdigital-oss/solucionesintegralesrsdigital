// ============================================================
// seed-user.ts
// ------------------------------------------------------------
// Inserta (o actualiza) el usuario de prueba crodrigueza en la
// base de datos SQLite usando Prisma directamente.
//
// Uso:
//   bun scripts/seed-user.ts
//   # o
//   npx tsx scripts/seed-user.ts
// ============================================================

import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const db = new PrismaClient();

const SEED_USER = {
  username: "crodrigueza",
  fullName: "Camilo Rodriguez Ayubi",
  email: "camilojoserodriguezayubi@gmail.com",
  password: "cr0dr1G*",
  role: "ADMINISTRADOR",
  status: "ACTIVO",
};

async function main() {
  console.log("[seed] Buscando usuario existente:", SEED_USER.username);
  const existing = await db.docflowUser.findUnique({
    where: { username: SEED_USER.username },
    select: { id: true, username: true, email: true },
  });

  const passwordHash = await bcrypt.hash(SEED_USER.password, 10);

  if (existing) {
    console.log("[seed] Usuario ya existe, actualizando…");
    const updated = await db.docflowUser.update({
      where: { id: existing.id },
      data: {
        fullName: SEED_USER.fullName,
        email: SEED_USER.email,
        passwordHash,
        role: SEED_USER.role,
        status: SEED_USER.status,
      },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        role: true,
        status: true,
      },
    });
    console.log("[seed] Usuario actualizado:");
    console.log(JSON.stringify(updated, null, 2));
  } else {
    console.log("[seed] Creando nuevo usuario…");
    const created = await db.docflowUser.create({
      data: {
        username: SEED_USER.username,
        fullName: SEED_USER.fullName,
        email: SEED_USER.email,
        passwordHash,
        role: SEED_USER.role,
        status: SEED_USER.status,
      },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        role: true,
        status: true,
      },
    });
    console.log("[seed] Usuario creado:");
    console.log(JSON.stringify(created, null, 2));
  }

  console.log("");
  console.log("[seed] Listo. Credenciales para login:");
  console.log(`  Usuario:    ${SEED_USER.username}`);
  console.log(`  Contraseña: ${SEED_USER.password}`);
}

main()
  .catch((e) => {
    console.error("[seed] Error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
