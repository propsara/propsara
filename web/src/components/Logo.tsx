export function LogoMark({ size = 38 }: { size?: number }) {
  return <img src="/icon-192.png" width={size} height={size} alt="" aria-hidden="true" />;
}

export default function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className={"logo" + (light ? " light" : "")}>
      <LogoMark />
      <span className="wordmark">
        <b>Prop</b><i>Sara</i>
        <small>Amaravati Plots</small>
      </span>
    </span>
  );
}
