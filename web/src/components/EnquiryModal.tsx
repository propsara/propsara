import { useEffect, useRef, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { LeadForm } from "./bits";
import { T } from "../i18n";

/** Enquiry form in a dialog. Esc, the close button or a click outside closes it, and focus returns to where it was. */
export default function EnquiryModal({ plotId, title, onClose }: { plotId: number; title: string; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    box.current?.querySelector<HTMLElement>("input,textarea,button")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { onClose(); return; }
      if (e.key !== "Tab" || !box.current) return; // keep Tab inside the dialog
      const items = [...box.current.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),input:not([disabled]),textarea,select")];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = overflow; before?.focus?.(); };
  }, [onClose]);

  // React events bubble through portals, so stop them here: a click in the dialog must not reach the card underneath.
  const stop = (e: MouseEvent) => e.stopPropagation();
  return createPortal(
    <div className="modal-back" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="enq-title" ref={box} onClick={stop}>
        <button type="button" className="modal-x" aria-label="Close" onClick={onClose}>✕</button>
        <h2 id="enq-title"><T>Send an enquiry</T></h2>
        <p className="muted tiny" style={{ margin: "0 0 12px" }}>About: {title}</p>
        <LeadForm path="/enquiries" plotId={plotId} submitLabel="Send enquiry" extra={(g) => ({ message: g("message") })}>
          <div><label htmlFor="enq-msg"><T>Message</T></label><textarea id="enq-msg" name="message" rows={3} maxLength={1000} /></div>
        </LeadForm>
      </div>
    </div>,
    document.body,
  );
}
