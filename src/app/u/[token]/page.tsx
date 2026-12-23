import type { Metadata } from "next";
import OptOut from "@/components/OptOut";
import { unsign } from "@/server/crypto";

export const metadata: Metadata = { title: { absolute: "Email preferences" } };
export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <OptOut token={token} email={unsign("unsubscribe", token)} />;
}
