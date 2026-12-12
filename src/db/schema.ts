import { boolean, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const proxyHistory = pgTable(
  "proxy_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: text("session_id").notNull(),
    url: text("url").notNull(),
    finalUrl: text("final_url").notNull(),
    title: text("title").notNull(),
    status: integer("status").notNull(),
    durationMs: integer("duration_ms").notNull().default(0),
    bytes: integer("bytes").notNull().default(0),
    contentType: text("content_type").notNull().default("unknown"),
    favorite: boolean("favorite").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("proxy_history_session_created_idx").on(table.sessionId, table.createdAt),
  ],
);
