import { asc, eq } from "drizzle-orm";
import { db, templates } from "../db";

const builtin = [
  {
    key: "intro-cro", name: "Introduction to a risk executive", kind: "outreach" as const, subject: "Physical climate risk in {{institution}}'s property collateral",
    body: `Dear {{first_name}},

I lead CCR – Collateral Climate Radar, a platform that helps UAE banks see physical climate risk across their real estate collateral: flood, coastal hazard, extreme heat and geographic concentration.

Given your role as {{position}} at {{institution}}, I would value your view on how collateral exposure of this kind is assessed today.

Would a 20-minute conversation in the coming weeks be convenient?

Kind regards,
{{sender_name}}
{{sender_title}}`,
  },
  {
    key: "credit", name: "Credit and collateral perspective", kind: "outreach" as const, subject: "Collateral location as a credit question",
    body: `Dear {{first_name}},

Two properties with the same valuation can carry very different flood or heat exposure. That difference is rarely visible in a collateral file.

CCR – Collateral Climate Radar brings it into view, by asset and by concentration, so that credit teams at institutions such as {{institution}} can weigh it alongside valuation.

May I show you how it works on a small, anonymised sample?

Kind regards,
{{sender_name}}
{{sender_title}}`,
  },
  {
    key: "pilot", name: "Pilot proposal", kind: "outreach" as const, subject: "A focused CCR pilot for {{institution}}",
    body: `Dear {{first_name}},

I would like to propose a limited pilot of CCR – Collateral Climate Radar with {{institution}}: a defined set of real estate collateral, assessed for physical climate hazards, with findings reviewed jointly with your team.

The scope, data handling and success criteria would be agreed with you beforehand.

Would you be open to a short call to discuss whether this is useful?

Kind regards,
{{sender_name}}
{{sender_title}}`,
  },
  {
    key: "follow-up", name: "Courteous follow-up", kind: "follow_up" as const, subject: "Following up",
    body: `Dear {{first_name}},

I am following up on my earlier note about physical climate risk in real estate collateral.

If this sits with a colleague, I would be grateful for a pointer to the right person. If the timing is not right, I am happy to return to it later.

Kind regards,
{{sender_name}}`,
  },
  {
    key: "after-meeting", name: "After a meeting", kind: "follow_up" as const, subject: "Thank you for your time",
    body: `Dear {{first_name}},

Thank you for the conversation. I will send the material we discussed and would welcome any questions from your team.

May I suggest a short call to agree the next step?

Kind regards,
{{sender_name}}`,
  },
];

export async function ensureTemplates() {
  await db.insert(templates).values(builtin.map((t, i) => ({ ...t, createdAt: new Date(Date.UTC(2020, 0, 1, 0, i)) }))).onConflictDoNothing({ target: templates.key });
}
export const listTemplates = () => db.select().from(templates).orderBy(asc(templates.kind), asc(templates.createdAt));
export const deleteTemplate = (id: string) => db.delete(templates).where(eq(templates.id, id));
