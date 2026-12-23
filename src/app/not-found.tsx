import { Empty, LinkButton } from "@/components/ui";
export default function NotFound() {
  return <main className="grid min-h-dvh place-items-center"><Empty title="This page does not exist" action={<LinkButton href="/dashboard">Go to the command center</LinkButton>}>The link may be old, or the record may have been removed.</Empty></main>;
}
