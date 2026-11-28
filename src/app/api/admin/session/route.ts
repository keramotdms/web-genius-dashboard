import { NextRequest, NextResponse } from "next/server";
import {
  clientIp,
  clearLoginFailures,
  createSession,
  destroySession,
  getAdminAuth,
  isAdmin,
  loginThrottled,
  recordLoginFailure,
  setAdminPassword,
  verifyPassword,
} from "@/lib/admin-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** current admin state — used by the header login button */
export async function GET() {
  const auth = await getAdminAuth().catch(() => null);
  return NextResponse.json({
    ok: true,
    authenticated: await isAdmin(),
    hasPassword: Boolean(auth),
  });
}

/**
 * Sign in (or first-time setup). When no admin password exists yet, the first
 * password submitted becomes the admin password — setup and login share one
 * endpoint so the UI flow stays identical.
 */
export async function POST(req: NextRequest) {
  try {
    const ip = clientIp(req);
    if (loginThrottled(ip)) {
      return NextResponse.json(
        { ok: false, error: "Too many attempts. Try again in a few minutes." },
        { status: 429 }
      );
    }
    const body = await req.json().catch(() => ({}));
    const password = String(body?.password ?? "");
    if (password.length < 8) {
      return NextResponse.json(
        { ok: false, error: "Password must be at least 8 characters." },
        { status: 400 }
      );
    }

    const auth = await getAdminAuth();
    if (!auth) {
      // first-time setup — this password becomes the admin password
      await setAdminPassword(password);
      await createSession();
      clearLoginFailures(ip);
      return NextResponse.json({ ok: true, authenticated: true, setup: true });
    }

    if (!verifyPassword(password, auth.passwordHash)) {
      recordLoginFailure(ip);
      return NextResponse.json({ ok: false, error: "Wrong password." }, { status: 401 });
    }
    await createSession();
    clearLoginFailures(ip);
    return NextResponse.json({ ok: true, authenticated: true, setup: false });
  } catch (e) {
    console.error("POST /api/admin/session failed:", e);
    return NextResponse.json({ ok: false, error: "Login failed. Please try again." }, { status: 500 });
  }
}

export async function DELETE() {
  try {
    await destroySession();
    return NextResponse.json({ ok: true, authenticated: false });
  } catch (e) {
    console.error("DELETE /api/admin/session failed:", e);
    return NextResponse.json({ ok: false, error: "Logout failed" }, { status: 500 });
  }
}
