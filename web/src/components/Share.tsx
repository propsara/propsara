import { useEffect, useRef, useState } from "react";
import Icon from "./Icon";

/** Share menu: WhatsApp first (the way most plots get passed around in India), then copy link and the phone's own share sheet. */
export default function Share({ title, text, className = "" }: { title: string; text: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const url = typeof window === "undefined" ? "" : window.location.href;
  const message = `${text}\n${url}`;
  const canNative = typeof navigator !== "undefined" && typeof navigator.share === "function";

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);

  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { window.prompt("Copy this link", url); }
  }
  return (
    <div className={"pop " + className} ref={box}>
      <button type="button" className="tool" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)}>
        <Icon name="share" size={17} /> Share
      </button>
      {open && <div className="pop-panel share-menu" role="menu">
        <a role="menuitem" className="btn wa" target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(message)}`} onClick={() => setOpen(false)}><Icon name="whatsapp" size={16} /> Share on WhatsApp</a>
        <button role="menuitem" type="button" className="btn alt" onClick={copy}>{copied ? <><Icon name="check" size={16} /> Link copied</> : <><Icon name="copy" size={16} /> Copy link</>}</button>
        {canNative && <button role="menuitem" type="button" className="btn alt" onClick={() => { void navigator.share({ title, text, url }).catch(() => {}); setOpen(false); }}><Icon name="more" size={16} /> More…</button>}
      </div>}
    </div>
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
