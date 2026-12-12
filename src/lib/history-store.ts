import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { proxyHistory } from "@/db/schema";
import type { HistoryEntry } from "./proxy-shared";

type HistoryRow = typeof proxyHistory.$inferSelect;

// Used only when DATABASE_URL is unset. Ephemeral: entries live for the life of
// the server process and are lost on restart or redeploy.
const memory = new Map<string, HistoryEntry[]>();
const MEMORY_LIMIT = 60;

export function serializeHistory(row: HistoryRow): HistoryEntry {
  return {
    id: row.id,
    url: row.url,
    finalUrl: row.finalUrl,
    title: row.title,
    status: row.status,
    durationMs: row.durationMs,
    bytes: row.bytes,
    contentType: row.contentType,
    favorite: row.favorite,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listHistory(sessionId: string) {
  if (!db) return (memory.get(sessionId) ?? []).slice(0, MEMORY_LIMIT);
  const rows = await db
    .select()
    .from(proxyHistory)
    .where(eq(proxyHistory.sessionId, sessionId))
    .orderBy(desc(proxyHistory.createdAt))
    .limit(MEMORY_LIMIT);
  return rows.map(serializeHistory);
}

export async function saveHistory(entry: {
  sessionId: string;
  url: string;
  finalUrl: string;
  title: string;
  status: number;
  durationMs: number;
  bytes: number;
  contentType: string;
}) {
  if (!db) {
    const list = memory.get(entry.sessionId) ?? [];
    list.unshift({
      ...entry,
      id: randomUUID(),
      favorite: false,
      createdAt: new Date().toISOString(),
    });
    memory.set(entry.sessionId, list.slice(0, MEMORY_LIMIT));
    return;
  }
  try {
    await db.insert(proxyHistory).values(entry);
  } catch (error) {
    console.error("Unable to store proxy history", error);
  }
}

export async function setFavorite(sessionId: string, id: string, favorite: boolean) {
  if (!db) {
    const list = memory.get(sessionId) ?? [];
    const entry = list.find((item) => item.id === id);
    if (!entry) return null;
    entry.favorite = favorite;
    return entry;
  }
  const rows = await db
    .update(proxyHistory)
    .set({ favorite })
    .where(and(eq(proxyHistory.sessionId, sessionId), eq(proxyHistory.id, id)))
    .returning();
  return rows[0] ? serializeHistory(rows[0]) : null;
}

export async function deleteHistory(sessionId: string, id?: string) {
  if (!db) {
    if (!id) {
      memory.delete(sessionId);
      return;
    }
    const list = memory.get(sessionId) ?? [];
    memory.set(
      sessionId,
      list.filter((entry) => entry.id !== id),
    );
    return;
  }
  if (id) {
    await db.delete(proxyHistory).where(and(eq(proxyHistory.sessionId, sessionId), eq(proxyHistory.id, id)));
  } else {
    await db.delete(proxyHistory).where(eq(proxyHistory.sessionId, sessionId));
  }
}
