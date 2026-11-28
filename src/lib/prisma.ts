import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'
import { attachDatabasePool } from '@vercel/functions'

// 1. Crear el pool de conexiones con configuración específica para Vercel
const pool = new Pool({
  connectionString: process.env.DATABASE_URL, // Debe ser la URL POOLED (ej. con puerto 5432 o del pooler)
  max: 5, // Ajusta según tu límite de conexiones y concurrencia
  idleTimeoutMillis: 5000, // Cierra conexiones inactivas antes de que Vercel suspenda la instancia
  connectionTimeoutMillis: 5000,
})

// 2. Escuchar errores para evitar crashes silenciosos
pool.on('error', (err) => {
  console.error('Unexpected error on idle client', err)
})

// 3. Adjuntar el pool para que Vercel espere a que se cierren las conexiones antes de suspender
// Esto es crítico para evitar timeouts al despertar la instancia
if (process.env.VERCEL) {
  attachDatabasePool(pool)
}

// 4. Crear el cliente de Prisma con el adaptador
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

if (!globalForPrisma.prisma) {
  globalForPrisma.prisma = new PrismaClient({
    adapter: new PrismaPg(pool),
  })
}

export const prisma = globalForPrisma.prisma   