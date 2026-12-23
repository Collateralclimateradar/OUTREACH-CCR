import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE, userFromToken } from "./auth";

export const currentUser = async () => userFromToken((await cookies()).get(COOKIE)?.value);
export async function requireUser() {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}
