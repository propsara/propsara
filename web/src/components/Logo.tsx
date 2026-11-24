export function LogoMark({ size = 38 }: { size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="sp-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#34d399" /><stop offset="1" stopColor="#0f766e" /></linearGradient>
        <linearGradient id="sp-b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fde68a" /><stop offset="1" stopColor="#f59e0b" /></linearGradient>
      </defs>
      <rect width="48" height="48" rx="13" fill="url(#sp-a)" />
      <path d="M6 34 24 27l18 7-18 9z" fill="#fff" fillOpacity=".28" />
      <path d="M24 5.5c-6.1 0-10.8 4.5-10.8 10.3 0 7.4 10.8 18.4 10.8 18.4s10.8-11 10.8-18.4C34.8 10 30.1 5.5 24 5.5z" fill="url(#sp-b)" />
      <path d="M24 11.8l5.1 4.4v5.3h-3.6v-3.4h-3v3.4h-3.6v-5.3z" fill="#0b3a2b" />
    </svg>
  );
}

export default function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className={"logo" + (light ? " light" : "")}>
      <LogoMark />
      <span className="wordmark">
        <b>Sara</b><i>Props</i>
        <small>Plots &amp; Land</small>
      </span>
    </span>
  );
}
