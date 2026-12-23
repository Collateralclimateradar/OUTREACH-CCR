import type { Metadata } from "next";
import { redirect } from "next/navigation";
import LoginForm from "@/components/LoginForm";
import { needsSetup } from "@/server/auth";
import { currentUser } from "@/server/session";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";
export default async function Login() {
  if (await currentUser()) redirect("/dashboard");
  return <LoginForm setup={await needsSetup()} tokenRequired={!!process.env.SETUP_TOKEN || process.env.NODE_ENV === "production"} />;
}
