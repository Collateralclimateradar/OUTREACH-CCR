"use client";
import { LoadError } from "@/components/ui";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <main className="grid min-h-dvh place-items-center"><LoadError message="The page ran into a problem. Your data is safe." retry={reset} /></main>;
}
