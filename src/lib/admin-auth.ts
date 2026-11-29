import { cookies } from "next/headers";
import crypto from "crypto";
import { db, ensureSchema } from "@/lib/db";

/**
 * Admin access control.
 *
 * Single-credential admin: the password is set up from the dashboard on first
 * use and stored as a scrypt hash in AdminAuth. Sessions are random tokens in
 * AdminSession referenced by an HttpOnly cookie — the DB row is the source of
 * truth, so logout and expiry always work and nothing sensitive ever sits in
 * the cookie itself. No new environment variables are needed in production.
 */

const COOKIE_NAME = "wg_admin_session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days (seconds)

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(password, salt, 64);
  const known = Buffer.from(hash, "hex");
  return known.length === test.length && crypto.timingSafeEqual(known, test);
}

export async function getAdminAuth() {
  await ensureSchema();
  return db.adminAuth.findFirst();
}

export async function setAdminPassword(password: string): Promise<void> {
  await ensureSchema();
  const existing = await db.adminAuth.findFirst();
  if (existing) throw new Error("Admin password already exists");
  await db.adminAuth.create({ data: { passwordHash: hashPassword(password) } });
}

/**
 * Change the admin password from the Admin CMS (current password required).
 * Every OTHER session is wiped, so a leaked password elsewhere can't keep
 * riding an old cookie — the device that made the change stays signed in.
 */
export async function changeAdminPassword(
  current: string,
  next: string
): Promise<"ok" | "no-password" | "wrong-current"> {
  await ensureSchema();
  const auth = await db.adminAuth.findFirst();
  if (!auth) return "no-password";
  if (!verifyPassword(current, auth.passwordHash)) return "wrong-current";
  await db.adminAuth.update({ where: { id: auth.id }, data: { passwordHash: hashPassword(next) } });
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  await db.adminSession.deleteMany({ where: token ? { token: { not: token } } : {} });
  return "ok";
}

export async function createSession(): Promise<void> {
  await ensureSchema();
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE * 1000);
  await db.adminSession.create({ data: { token, expiresAt } });
  // opportunistic cleanup of expired sessions
  await db.adminSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  const store = await cookies();
  store.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (token) {
    await ensureSchema();
    await db.adminSession.deleteMany({ where: { token } });
  }
  store.delete(COOKIE_NAME);
}

/** true when the current request carries a valid, unexpired admin session */
export async function isAdmin(): Promise<boolean> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (!token) return false;
  try {
    await ensureSchema();
    const session = await db.adminSession.findUnique({ where: { token } });
    if (!session) return false;
    if (session.expiresAt.getTime() < Date.now()) {
      await db.adminSession.deleteMany({ where: { token } });
      return false;
    }
    return true;
  } catch (e) {
    console.error("isAdmin check failed:", e);
    return false;
  }
}

/* ---------------- brute-force throttle (in-memory, per process) ---------------- */

const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const attempts = new Map<string, { count: number; windowStart: number }>();

export function loginThrottled(ip: string): boolean {
  const rec = attempts.get(ip);
  if (!rec) return false;
  if (Date.now() - rec.windowStart > WINDOW_MS) {
    attempts.delete(ip);
    return false;
  }
  return rec.count >= MAX_ATTEMPTS;
}

export function recordLoginFailure(ip: string): void {
  const rec = attempts.get(ip);
  if (!rec || Date.now() - rec.windowStart > WINDOW_MS) {
    attempts.set(ip, { count: 1, windowStart: Date.now() });
    return;
  }
  rec.count += 1;
}

export function clearLoginFailures(ip: string): void {
  attempts.delete(ip);
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd ? fwd.split(",")[0] : "").trim() || "local";
}
