import Link from "next/link";

const rad = (deg: number) => ((deg - 90) * Math.PI) / 180;
const at = (r: number, deg: number) => `${(200 + r * Math.cos(rad(deg))).toFixed(2)} ${(200 + r * Math.sin(rad(deg))).toFixed(2)}`;

export default function Splash({ href }: { href: string }) {
  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden px-6">
      <svg aria-hidden viewBox="0 0 400 400" className="absolute left-1/2 top-1/2 w-[min(150vw,115vh)] landscape:w-[max(104vw,115vh)] -translate-x-1/2 -translate-y-1/2">
        <circle className="track" cx="200" cy="200" r="186" pathLength={1} fill="none" stroke="#3b3b42" strokeWidth=".5" />
        <g className="settle">
          {Array.from({ length: 60 }, (_, i) => (
            <path key={i} d={`M${at(i % 5 ? 180 : 172, i * 6)}L${at(184, i * 6)}`} stroke={i % 5 ? "#4a4b53" : "#a2a4ac"} strokeWidth={i % 5 ? 0.5 : 1} />
          ))}
        </g>
        <path className="hand" d={`M${at(150, 0)}L${at(184, 0)}`} stroke="#c8b38a" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
      <div className="settle relative text-center">
        <h1 className="sheen font-serif text-[clamp(2.6rem,11vw,7rem)] font-medium leading-[1.02] tracking-[-.01em]">KEEP HUSTLIN BOSS</h1>
        <p className="mt-6 text-silver">CCR Outreach</p>
        <Link href={href} className="mt-10 inline-flex min-h-12 items-center rounded-full border border-champagne px-9 text-champagne transition-colors hover:bg-champagne hover:text-obsidian">Enter</Link>
      </div>
    </main>
  );
}
