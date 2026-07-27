// ============================================================
// Auth helpers — DocFlow Móvil
// ------------------------------------------------------------
// JWT simple firmado con HMAC-SHA256 usando Web Crypto API.
// Sesión persistida en cookie httpOnly.
// ============================================================
import bcrypt from "bcryptjs";
import { db } from "./db";
import { cookies } from "next/headers";

const SESSION_COOKIE = "docflow_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 días
const SECRET = process.env.AUTH_SECRET || "docflow-movil-dev-secret-change-in-prod";

// ---------------- Encoding helpers ----------------

function strToBuf(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

function bufToB64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64UrlToStr(b64: string): string {
  const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
  const std = (b64 + pad).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(std);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function hmacSign(message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    strToBuf(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, strToBuf(message));
  return bufToB64Url(sig);
}

// ---------------- JWT ----------------

type JWTPayload = {
  sub: string; // user id
  username: string;
  role: string;
  iat: number;
  exp: number;
};

async function signToken(payload: Omit<JWTPayload, "iat" | "exp">): Promise<string> {
  const header = { alg: "HS256", typ: "JWT" };
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: JWTPayload = {
    ...payload,
    iat: now,
    exp: now + SESSION_MAX_AGE_SECONDS,
  };
  const headerB64 = bufToB64Url(strToBuf(JSON.stringify(header)));
  const payloadB64 = bufToB64Url(strToBuf(JSON.stringify(fullPayload)));
  const data = `${headerB64}.${payloadB64}`;
  const sig = await hmacSign(data);
  return `${data}.${sig}`;
}

async function verifyToken(token: string): Promise<JWTPayload | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sig] = parts;
  const expectedSig = await hmacSign(`${headerB64}.${payloadB64}`);
  if (sig !== expectedSig) return null;
  try {
    const payload = JSON.parse(b64UrlToStr(payloadB64)) as JWTPayload;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

// ---------------- Password ----------------

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

// ---------------- Session management (server-side) ----------------

export async function setSessionCookie(userId: string, username: string, role: string) {
  const token = await signToken({ sub: userId, username, role });
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

export async function getSessionCookie(): Promise<string | undefined> {
  const store = await cookies();
  return store.get(SESSION_COOKIE)?.value;
}

export async function getCurrentUser() {
  const token = await getSessionCookie();
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload) return null;
  const user = await db.docflowUser.findUnique({
    where: { id: payload.sub },
    select: {
      id: true,
      username: true,
      fullName: true,
      email: true,
      photoUrl: true,
      role: true,
      status: true,
      createdAt: true,
    },
  });
  if (!user) return null;
  if (user.status !== "ACTIVO") return null;
  return user;
}

// ---------------- Validation helpers (shared by API + client) ----------------

export const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,30}$/;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PASSWORD_MIN = 8;

export function validateUsername(v: string): string | null {
  if (!v.trim()) return "El usuario es obligatorio";
  if (!USERNAME_REGEX.test(v))
    return "El usuario debe tener 3-30 caracteres: letras, números o guion bajo";
  return null;
}

export function validateFullName(v: string): string | null {
  if (!v.trim()) return "El nombre completo es obligatorio";
  if (v.trim().length < 3) return "El nombre debe tener al menos 3 caracteres";
  if (v.trim().length > 100) return "El nombre no debe superar 100 caracteres";
  return null;
}

export function validateEmail(v: string): string | null {
  if (!v.trim()) return "El correo es obligatorio";
  if (!EMAIL_REGEX.test(v)) return "Correo electrónico inválido";
  return null;
}

export function validatePassword(v: string): string | null {
  if (!v) return "La contraseña es obligatoria";
  if (v.length < PASSWORD_MIN) return `Mínimo ${PASSWORD_MIN} caracteres`;
  if (!/[a-z]/.test(v)) return "Debe incluir al menos una letra minúscula";
  if (!/[A-Z]/.test(v)) return "Debe incluir al menos una letra mayúscula";
  if (!/[0-9]/.test(v)) return "Debe incluir al menos un número";
  return null;
}

export function validateRole(v: string): string | null {
  if (v !== "ADMINISTRADOR" && v !== "GESTOR")
    return "Perfil inválido (debe ser ADMINISTRADOR o GESTOR)";
  return null;
}

export function validateStatus(v: string): string | null {
  if (v !== "ACTIVO" && v !== "INACTIVO")
    return "Estado inválido (debe ser ACTIVO o INACTIVO)";
  return null;
}
