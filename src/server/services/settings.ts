import { eq } from "drizzle-orm";
import { appSettings, db } from "../db";

export type Settings = {
  senderName: string; senderTitle: string; signature: string; postalAddress: string;
  timezone: string; dailyLimit: number; secondsBetween: number;
};
export const defaults: Settings = {
  senderName: "", senderTitle: "", signature: "", postalAddress: "", timezone: "Asia/Dubai", dailyLimit: 50, secondsBetween: 45,
};

export async function getSettings(): Promise<Settings> {
  const [r] = await db.select().from(appSettings).where(eq(appSettings.key, "general"));
  return { ...defaults, ...((r?.value as Partial<Settings>) ?? {}) };
}
export async function getValue<T>(key: string): Promise<T | null> {
  const [r] = await db.select().from(appSettings).where(eq(appSettings.key, key));
  return (r?.value as T) ?? null;
}
export async function setValue(key: string, value: unknown) {
  await db.insert(appSettings).values({ key, value }).onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
}
export async function saveSettings(patch: Partial<Settings>) {
  const next = { ...(await getSettings()), ...patch };
  await setValue("general", next);
  return next;
}
