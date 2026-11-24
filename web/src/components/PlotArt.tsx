const PALETTES: [string, string][] = [
  ["#2b5fb8", "#0b2f3a"], ["#12667a", "#0b3340"], ["#3a6fd0", "#16367f"], ["#d4a937", "#7a5a17"], ["#1d7f93", "#1d4b9c"],
];

/** Generated survey-map style artwork, used when a listing has no photo. */
export default function PlotArt({ id }: { id: number }) {
  const [a, b] = PALETTES[id % PALETTES.length];
  const gid = `g${id}`;
  const skew = (id * 7) % 18;
  return (
    <svg viewBox="0 0 300 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>
        <linearGradient id={`s${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset=".45" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".4" /></linearGradient>
        <pattern id={`p${id}`} width="30" height="30" patternUnits="userSpaceOnUse"><path d="M30 0H0V30" fill="none" stroke="#fff" strokeOpacity=".14" /></pattern>
      </defs>
      <rect width="300" height="150" fill={`url(#${gid})`} />
      <rect width="300" height="150" fill={`url(#p${id})`} />
      <path d={`M${150 + skew} 28 L${248 - skew} 66 L${150 - skew / 2} 112 L${52 + skew} 70 Z`} fill="#fff" fillOpacity=".2" stroke="#fff" strokeOpacity=".75" strokeWidth="1.5" strokeDasharray="5 4" />
      <circle cx={150 + skew / 3} cy="66" r="6" fill="#fcd34d" stroke="#fff" strokeWidth="2" />
      <rect width="300" height="150" fill={`url(#s${id})`} />
    </svg>
  );
}
