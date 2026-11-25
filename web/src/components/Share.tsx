import Icon from "./Icon";

/** Share a plot on WhatsApp, the way most plots get passed around in India. One tap, no menu. */
export default function Share({ text, className = "" }: { title?: string; text: string; className?: string }) {
  const url = typeof window === "undefined" ? "" : window.location.href;
  return (
    <a className={"btn wa sm share-wa " + className} target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`}>
      <Icon name="whatsapp" size={16} /> Share on WhatsApp
    </a>
  );
}

/** One-tap share for cards: always a WhatsApp message (the phone's own share sheet also offers email and other apps, which is not wanted). */
export function ShareButton({ title, text, path, className = "btn alt sm", iconOnly = false }: { title: string; text: string; path: string; className?: string; iconOnly?: boolean }) {
  const url = typeof window === "undefined" ? path : new URL(path, window.location.origin).href;
  return (
    <a className={className} href={`https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`} target="_blank" rel="noopener noreferrer"
      aria-label={`Share ${title} on WhatsApp`} title="Share on WhatsApp"><Icon name={iconOnly ? "share" : "whatsapp"} size={iconOnly ? 18 : 15} />{iconOnly ? null : " Share"}</a>
  );
}
