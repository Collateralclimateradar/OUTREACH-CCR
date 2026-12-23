import { dispatch } from "@/server/api/router";
import "@/server/api/routes";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
export { dispatch as GET, dispatch as POST, dispatch as PATCH, dispatch as DELETE };
