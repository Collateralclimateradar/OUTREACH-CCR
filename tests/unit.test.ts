import { expect, test } from "vitest";
import { decrypt, encrypt, hashPassword, sign, unsign, verifyPassword } from "@/server/crypto";
import { mapPerson } from "@/server/providers/apollo";
import { buildMime, parseMessage } from "@/server/providers/google";
import { collectEmails } from "@/server/providers/snov";
import { domainOf, parseCsv, render } from "@/lib/domain";

test("secrets round-trip and reject tampering", () => {
  const s = encrypt({ apiKey: "secret" });
  expect(s).not.toContain("secret");
  expect(decrypt(s)).toEqual({ apiKey: "secret" });
  const parts = s.split(".");
  parts[3] = Buffer.from("tampered!").toString("base64url");
  expect(() => decrypt(parts.join("."))).toThrow();
});

test("signed tokens are bound to their purpose", () => {
  const t = sign("unsubscribe", "a@b.com");
  expect(unsign("unsubscribe", t)).toBe("a@b.com");
  expect(unsign("apollo-phone", t)).toBeNull();
  expect(unsign("unsubscribe", `${t}x`)).toBeNull();
});

test("passwords are salted and verified", async () => {
  const a = await hashPassword("correct horse"), b = await hashPassword("correct horse");
  expect(a).not.toBe(b);
  expect(await verifyPassword("correct horse", a)).toBe(true);
  expect(await verifyPassword("wrong", a)).toBe(false);
});

test("personalisation reports missing values instead of leaving gaps", () => {
  expect(render("Dear {{first_name}} at {{ institution }}", { first_name: "Sara", institution: " " })).toEqual({ text: "Dear Sara at {{institution}}", missing: ["institution"] });
});

test("CSV handles quotes, commas, line breaks and a byte-order mark", () => {
  expect(parseCsv('\ufeffName,Job Title\r\n"Bank, The","Head\nof ""Risk"""\r\n\r\n')).toEqual([{ name: "Bank, The", job_title: 'Head\nof "Risk"' }]);
});

test("domains are normalised", () => {
  expect(domainOf("https://www.ADCB.com/en?x=1")).toBe("adcb.com");
  expect(domainOf("not a site")).toBeNull();
});

test("Apollo placeholders are never treated as real contact details", () => {
  const p = mapPerson({ id: "1", first_name: "Sara", last_name_obfuscated: "Al***i", email: "email_not_unlocked@domain.com", has_email: true });
  expect(p.email).toBeNull();
  expect(p).toMatchObject({ hasEmail: true, lastNameHidden: true, emailStatus: "unverified" });
});

test("Snov.io addresses are read from every documented nesting", () => {
  expect(collectEmails([{ email: "A@b.com", result: { smtp_status: "valid" } }])).toEqual([{ email: "a@b.com", status: "verified" }]);
  expect(collectEmails([{ people: "X", result: [{ email: "c@d.com", smtp_status: "not_valid" }] }])).toEqual([{ email: "c@d.com", status: "invalid" }]);
});

test("email headers cannot be injected and Arabic subjects survive", () => {
  const raw = buildMime({ from: "a@b.com", fromName: 'X"\r\nBcc: evil@x.com', to: "c@d.com", subject: "Hi\r\nBcc: evil@x.com", body: "سلام" });
  expect(raw.split("\r\n\r\n")[0].split("\r\n").filter((l) => /^bcc:/i.test(l))).toEqual([]);
  const subject = "مخاطر المناخ على الضمانات العقارية في الإمارات العربية المتحدة";
  const head = buildMime({ from: "a@b.com", fromName: "X", to: "c@d.com", subject, body: "" }).split("\r\nMIME-Version")[0];
  const words = [...head.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)];
  expect(words.every((w) => w[0].length <= 75)).toBe(true);
  expect(words.map((w) => Buffer.from(w[1], "base64").toString()).join("")).toBe(subject);
});

test("Gmail messages prefer plain text and fall back to HTML", () => {
  const b = (s: string) => ({ data: Buffer.from(s).toString("base64url") });
  const m = (payload: any) => parseMessage({ id: "1", threadId: "t", internalDate: "1000", payload: { headers: [{ name: "From", value: "Sara <Sara@Bank.com>" }], ...payload } });
  expect(m({ mimeType: "multipart/alternative", parts: [{ mimeType: "text/html", body: b("<p>html</p>") }, { mimeType: "text/plain", body: b("plain") }] })).toMatchObject({ body: "plain", from: "sara@bank.com" });
  expect(m({ mimeType: "text/html", body: b("<style>x{}</style><p>One</p><p>Two &amp; three</p>") }).body).toBe("One\nTwo & three");
});
