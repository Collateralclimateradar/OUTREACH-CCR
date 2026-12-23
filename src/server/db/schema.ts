import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const ts = (name: string) => timestamp(name, { withTimezone: true });
const created = () => ts("created_at").notNull().defaultNow();
const updated = () => ts("updated_at").notNull().defaultNow().$onUpdate(() => new Date());

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").$type<"owner" | "member">().notNull().default("member"),
  active: boolean("active").notNull().default(true),
  createdAt: created(),
});

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: ts("expires_at").notNull(),
  createdAt: created(),
});

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: ts("reset_at").notNull(),
});

export type ExternalIds = { apollo?: string; snov?: string };

export const institutions = pgTable("institutions", {
  id: id(),
  name: text("name").notNull(),
  country: text("country").notNull().default(""),
  website: text("website").notNull().default(""),
  domain: text("domain"),
  type: text("type").notNull().default("Commercial bank"),
  headquarters: text("headquarters").notNull().default(""),
  departments: text("departments").array().notNull().default(sql`'{}'::text[]`),
  phone: text("phone").notNull().default(""),
  notes: text("notes").notNull().default(""),
  relationship: text("relationship").notNull().default("prospect"),
  source: text("source").notNull().default("manual"),
  externalIds: jsonb("external_ids").$type<ExternalIds>().notNull().default({}),
  archivedAt: ts("archived_at"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [uniqueIndex("institutions_domain_uq").on(t.domain), index("institutions_name_ix").on(t.name)]);

export const prospects = pgTable("prospects", {
  id: id(),
  institutionId: uuid("institution_id").references(() => institutions.id, { onDelete: "set null" }),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull().default(""),
  email: text("email"),
  emailStatus: text("email_status").$type<"unverified" | "verified" | "risky" | "invalid">().notNull().default("unverified"),
  emailCheckedAt: ts("email_checked_at"),
  phone: text("phone").notNull().default(""),
  jobTitle: text("job_title").notNull().default(""),
  department: text("department").notNull().default(""),
  seniority: text("seniority").notNull().default(""),
  country: text("country").notNull().default(""),
  linkedinUrl: text("linkedin_url").notNull().default(""),
  stage: text("stage").notNull().default("identified"),
  priority: text("priority").notNull().default("medium"),
  context: text("context").notNull().default(""),
  notes: text("notes").notNull().default(""),
  source: text("source").notNull().default("manual"),
  externalIds: jsonb("external_ids").$type<ExternalIds>().notNull().default({}),
  lastContactedAt: ts("last_contacted_at"),
  repliedAt: ts("replied_at"),
  archivedAt: ts("archived_at"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [
  uniqueIndex("prospects_email_uq").on(t.email),
  index("prospects_institution_ix").on(t.institutionId),
  index("prospects_stage_ix").on(t.stage),
]);

export const suppressions = pgTable("suppressions", {
  email: text("email").primaryKey(),
  reason: text("reason").notNull(),
  createdAt: created(),
});

export const templates = pgTable("templates", {
  id: id(),
  key: text("key").unique(),
  name: text("name").notNull(),
  kind: text("kind").$type<"outreach" | "follow_up">().notNull().default("outreach"),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  createdAt: created(),
  updatedAt: updated(),
});

export type CampaignStatus = "draft" | "scheduled" | "active" | "paused" | "completed" | "cancelled";

export const campaigns = pgTable("campaigns", {
  id: id(),
  name: text("name").notNull(),
  status: text("status").$type<CampaignStatus>().notNull().default("draft"),
  subject: text("subject").notNull().default(""),
  body: text("body").notNull().default(""),
  followUpDays: integer("follow_up_days"),
  scheduledAt: ts("scheduled_at"),
  approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
  approvedAt: ts("approved_at"),
  completedAt: ts("completed_at"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: created(),
  updatedAt: updated(),
});

export const campaignRecipients = pgTable("campaign_recipients", {
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  prospectId: uuid("prospect_id").notNull().references(() => prospects.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.campaignId, t.prospectId] })]);

export const followUps = pgTable("follow_ups", {
  id: id(),
  prospectId: uuid("prospect_id").notNull().references(() => prospects.id, { onDelete: "cascade" }),
  campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
  dueAt: ts("due_at").notNull(),
  status: text("status").$type<"pending" | "done" | "cancelled">().notNull().default("pending"),
  statusReason: text("status_reason").notNull().default(""),
  priority: text("priority").notNull().default("medium"),
  nextAction: text("next_action").notNull().default("Send a follow-up email"),
  subject: text("subject").notNull().default(""),
  body: text("body").notNull().default(""),
  approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
  approvedAt: ts("approved_at"),
  completedAt: ts("completed_at"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index("follow_ups_due_ix").on(t.status, t.dueAt)]);

export type MessageStatus = "queued" | "sending" | "sent" | "failed" | "uncertain" | "cancelled" | "bounced" | "received";

export const emailMessages = pgTable("email_messages", {
  id: id(),
  prospectId: uuid("prospect_id").notNull().references(() => prospects.id, { onDelete: "cascade" }),
  campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
  followUpId: uuid("follow_up_id").references(() => followUps.id, { onDelete: "set null" }),
  clientKey: text("client_key"),
  kind: text("kind").$type<"campaign" | "follow_up" | "direct" | "external">().notNull(),
  direction: text("direction").$type<"out" | "in">().notNull(),
  status: text("status").$type<MessageStatus>().notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  fromEmail: text("from_email").notNull().default(""),
  toEmail: text("to_email").notNull().default(""),
  scheduledAt: ts("scheduled_at").notNull().defaultNow(),
  claimedAt: ts("claimed_at"),
  sentAt: ts("sent_at"),
  gmailMessageId: text("gmail_message_id"),
  gmailThreadId: text("gmail_thread_id"),
  rfcMessageId: text("rfc_message_id"),
  autoReply: boolean("auto_reply").notNull().default(false),
  error: text("error").notNull().default(""),
  approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: created(),
}, (t) => [
  // One message per prospect per campaign, one per follow-up, one per compose click.
  uniqueIndex("email_campaign_prospect_uq").on(t.campaignId, t.prospectId).where(sql`${t.kind} = 'campaign'`),
  uniqueIndex("email_follow_up_uq").on(t.followUpId),
  uniqueIndex("email_client_key_uq").on(t.clientKey),
  uniqueIndex("email_gmail_id_uq").on(t.gmailMessageId),
  index("email_queue_ix").on(t.status, t.scheduledAt),
  index("email_thread_ix").on(t.gmailThreadId),
  index("email_prospect_ix").on(t.prospectId),
]);

export const meetings = pgTable("meetings", {
  id: id(),
  prospectId: uuid("prospect_id").references(() => prospects.id, { onDelete: "set null" }),
  institutionId: uuid("institution_id").references(() => institutions.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  startsAt: ts("starts_at").notNull(),
  endsAt: ts("ends_at").notNull(),
  location: text("location").notNull().default(""),
  status: text("status").$type<"scheduled" | "completed" | "cancelled" | "no_show">().notNull().default("scheduled"),
  notes: text("notes").notNull().default(""),
  followUpActions: text("follow_up_actions").notNull().default(""),
  briefing: text("briefing").notNull().default(""),
  briefingAt: ts("briefing_at"),
  googleEventId: text("google_event_id"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index("meetings_start_ix").on(t.startsAt)]);

export const activities = pgTable("activities", {
  id: id(),
  prospectId: uuid("prospect_id").references(() => prospects.id, { onDelete: "cascade" }),
  institutionId: uuid("institution_id").references(() => institutions.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  type: text("type").notNull(),
  summary: text("summary").notNull(),
  createdAt: created(),
}, (t) => [index("activities_prospect_ix").on(t.prospectId, t.createdAt), index("activities_created_ix").on(t.createdAt)]);

export const auditLogs = pgTable("audit_logs", {
  id: id(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  entity: text("entity").notNull().default(""),
  entityId: text("entity_id").notNull().default(""),
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
  ip: text("ip").notNull().default(""),
  createdAt: created(),
}, (t) => [index("audit_created_ix").on(t.createdAt)]);

export const integrations = pgTable("integrations", {
  provider: text("provider").$type<"apollo" | "snov" | "google" | "ai">().primaryKey(),
  secret: text("secret").notNull(),
  account: text("account").notNull().default(""),
  status: text("status").$type<"configured" | "connected" | "error">().notNull(),
  lastError: text("last_error").notNull().default(""),
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
  checkedAt: ts("checked_at"),
  updatedAt: updated(),
});

export const notifications = pgTable("notifications", {
  id: id(),
  dedupeKey: text("dedupe_key").unique(),
  type: text("type").notNull(),
  title: text("title").notNull(),
  href: text("href").notNull().default(""),
  readAt: ts("read_at"),
  createdAt: created(),
});

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: updated(),
});

export const aiMessages = pgTable("ai_messages", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role").$type<"user" | "assistant">().notNull(),
  content: text("content").notNull(),
  createdAt: created(),
}, (t) => [index("ai_messages_user_ix").on(t.userId, t.createdAt)]);
