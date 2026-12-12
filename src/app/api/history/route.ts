import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { deleteHistory, listHistory, setFavorite } from "@/lib/history-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const COOKIE_NAME = "bare_session";

async function session() {
  const store = await cookies();
  const existing = store.get(COOKIE_NAME)?.value;
  return { id: existing || randomUUID(), isNew: !existing };
}

function withSessionCookie(response: NextResponse, isNew: boolean, id: string) {
  if (isNew) {
    response.cookies.set(COOKIE_NAME, id, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return response;
}

export async function GET() {
  const current = await session();
  try {
    const entries = current.isNew ? [] : await listHistory(current.id);
    return withSessionCookie(NextResponse.json({ entries }), current.isNew, current.id);
  } catch {
    return withSessionCookie(
      NextResponse.json({ entries: [], error: "History is temporarily unavailable." }, { status: 503 }),
      current.isNew,
      current.id,
    );
  }
}

export async function PATCH(request: Request) {
  const current = await session();
  if (current.isNew) return NextResponse.json({ error: "No active session." }, { status: 404 });
  try {
    const body = (await request.json()) as { id?: unknown; favorite?: unknown };
    if (typeof body.id !== "string" || typeof body.favorite !== "boolean") {
      return NextResponse.json({ error: "A history id and favorite state are required." }, { status: 400 });
    }
    const entry = await setFavorite(current.id, body.id, body.favorite);
    if (!entry) return NextResponse.json({ error: "History entry not found." }, { status: 404 });
    return NextResponse.json({ entry });
  } catch {
    return NextResponse.json({ error: "Could not update this entry." }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const current = await session();
  if (current.isNew) return NextResponse.json({ ok: true });
  const id = new URL(request.url).searchParams.get("id") || undefined;
  try {
    await deleteHistory(current.id, id);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Could not clear history." }, { status: 500 });
  }
}
