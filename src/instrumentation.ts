export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.DISABLE_WORKER === "true" || !process.env.DATABASE_URL) return;
  if (process.env.NODE_ENV === "production" && (process.env.ENCRYPTION_KEY ?? "").length < 32) throw new Error("ENCRYPTION_KEY must be set to at least 32 random characters.");
  (await import("./server/services/worker")).startWorker();
}
