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

/** One-tap share for cards: the phone's share sheet where there is one, otherwise a WhatsApp message. */
export function ShareButton({ title, text, path, className = "btn alt sm", iconOnly = false }: { title: string; text: string; path: string; className?: string; iconOnly?: boolean }) {
  const url = typeof window === "undefined" ? path : new URL(path, window.location.origin).href;
  async function go(e: { preventDefault(): void }) {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      e.preventDefault();
      try { await navigator.share({ title, text, url }); } catch { /* the person closed the share sheet */ }
    }
  }
  return (
    <a className={className} href={`https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`} target="_blank" rel="noopener noreferrer"
      onClick={go} aria-label={`Share ${title}`} title="Share on WhatsApp"><Icon name="share" size={15} />{iconOnly ? null : " Share"}</a>
  );
}
