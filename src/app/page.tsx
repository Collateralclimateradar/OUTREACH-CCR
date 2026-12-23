import Splash from "@/components/Splash";
import { currentUser } from "@/server/session";

export const dynamic = "force-dynamic";
export default async function Home() {
  return <Splash href={(await currentUser()) ? "/dashboard" : "/login"} />;
}
