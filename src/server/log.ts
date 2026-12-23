import { activities, auditLogs, db, notifications, type Db } from "./db";

export const activity = (v: { prospectId?: string | null; institutionId?: string | null; userId?: string | null; type: string; summary: string; createdAt?: Date }, tx: Db = db) =>
  tx.insert(activities).values(v);

export const audit = (v: { userId?: string | null; action: string; entity?: string; entityId?: string; meta?: Record<string, unknown>; ip?: string }, tx: Db = db) =>
  tx.insert(auditLogs).values(v);

export const notify = (v: { type: string; title: string; href?: string; dedupeKey?: string }, tx: Db = db) =>
  tx.insert(notifications).values(v).onConflictDoNothing();
