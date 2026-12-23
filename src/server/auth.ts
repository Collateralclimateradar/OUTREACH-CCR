import { and, count, eq, gt, lt, ne, sql } from "drizzle-orm";
import { randomToken, hashPassword, safeEqual, sha256, verifyPassword } from "./crypto";
import { db, rateLimits, sessions, users } from "./db";
import { AppError } from "./errors";

export const COOKIE = "ccr_session";
const DAYS = 14;
export type User = { id: string; email: string; name: string; role: "owner" | "member" };

const secure = () => (process.env.NODE_ENV === "production" && !(process.env.APP_URL ?? "").startsWith("http://") ? "; Secure" : "");
export const sessionCookie = (token: string) => `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DAYS * 86400}${secure()}`;
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure()}`;

export async function createSession(userId: string): Promise<string> {
  const token = randomToken();
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  await db.insert(sessions).values({ tokenHash: sha256(token), userId, expiresAt: new Date(Date.now() + DAYS * 864e5) });
  return token;
}

export async function userFromToken(token: string | undefined | null): Promise<User | null> {
  if (!token) return null;
  const [row] = await db.select({ id: users.id, email: users.email, name: users.name, role: users.role })
    .from(sessions).innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date()), eq(users.active, true)));
  return row ?? null;
}

export const endSession = (token: string) => db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));

/** Fixed-window limiter kept in Postgres, so it holds across instances. */
export async function rateLimit(key: string, max: number, seconds: number) {
  const reset = new Date(Date.now() + seconds * 1000);
  const [r] = await db.insert(rateLimits).values({ key, count: 1, resetAt: reset }).onConflictDoUpdate({
    target: rateLimits.key,
    set: {
      count: sql`case when ${rateLimits.resetAt} < now() then 1 else ${rateLimits.count} + 1 end`,
      resetAt: sql`case when ${rateLimits.resetAt} < now() then excluded.reset_at else ${rateLimits.resetAt} end`,
    },
  }).returning();
  if (r.count > max) throw new AppError("Too many attempts. Wait a few minutes and try again.", 429, "rate_limited");
}

export async function needsSetup() {
  const [r] = await db.select({ n: count() }).from(users);
  return r.n === 0;
}

export async function setupOwner(input: { email: string; name: string; password: string; setupToken?: string }) {
  const expected = process.env.SETUP_TOKEN;
  if (process.env.NODE_ENV === "production" && !expected) throw new AppError("Set SETUP_TOKEN on the server before creating the owner account.", 403, "setup_locked");
  if (expected && !safeEqual(expected, input.setupToken ?? "")) throw new AppError("The setup token is not correct.", 403, "setup_token");
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(727002)`);
    const [r] = await tx.select({ n: count() }).from(users);
    if (r.n > 0) throw new AppError("An owner account already exists. Sign in instead.", 409, "already_setup");
    const [u] = await tx.insert(users).values({ email: input.email.toLowerCase(), name: input.name, passwordHash, role: "owner" }).returning();
    return u;
  });
}

let dummy: Promise<string> | undefined;
export async function login(email: string, password: string) {
  const [u] = await db.select().from(users).where(eq(users.email, email.toLowerCase()));
  // Always do the hashing work, so timing does not reveal which emails exist.
  const ok = await verifyPassword(password, u?.passwordHash ?? (await (dummy ??= hashPassword("unused"))));
  if (!u || !ok || !u.active) throw new AppError("The email or password is not correct.", 401, "invalid_login");
  return u;
}

export async function changePassword(userId: string, current: string, next: string, keepToken: string) {
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u || !(await verifyPassword(current, u.passwordHash))) throw new AppError("Your current password is not correct.", 403);
  await db.update(users).set({ passwordHash: await hashPassword(next) }).where(eq(users.id, userId));
  await db.delete(sessions).where(and(eq(sessions.userId, userId), ne(sessions.tokenHash, sha256(keepToken))));
}
