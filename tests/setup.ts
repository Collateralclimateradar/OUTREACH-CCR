process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://ccr:ccr@localhost:5432/ccr_test";
if (!/test/.test(new URL(process.env.DATABASE_URL).pathname)) throw new Error("Tests erase data. Use a database with 'test' in its name.");
process.env.ENCRYPTION_KEY = "test-encryption-key-that-is-long-enough";
process.env.APP_URL = "https://outreach.test";
process.env.GOOGLE_CLIENT_ID = "gid";
process.env.GOOGLE_CLIENT_SECRET = "gsecret";
process.env.CRON_SECRET = "cron";
for (const k of ["SETUP_TOKEN", "APOLLO_API_KEY", "SNOV_CLIENT_ID", "ANTHROPIC_API_KEY", "GOOGLE_ALLOWED_EMAIL"]) delete process.env[k];
