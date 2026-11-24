import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { api, errorText, photoUrl, uploadPhoto } from "../api";

export const MAX_PHOTOS = 8;

/** Shrinks a photo in the browser (max 1600px, JPEG) so uploads stay small and fast on mobile data. */
export async function resizeImage(file: File, maxEdge = 1600): Promise<Blob> {
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error(`"${file.name}" can't be read as an image. Try a JPEG or PNG.`); }
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const q of [0.82, 0.7, 0.55]) {
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", q));
    if (blob && blob.size <= 2.5 * 1024 * 1024) return blob;
  }
  throw new Error(`"${file.name}" is too large even after shrinking.`);
}

/** Uploads files to a listing one by one; returns the error messages of any that failed. */
export async function uploadAll(plotId: number, files: File[]): Promise<string[]> {
  const failures: string[] = [];
  for (const f of files) {
    try { await uploadPhoto(plotId, await resizeImage(f)); }
    catch (e) { failures.push(errorText(e)); }
  }
  return failures;
}

/** Choose photos before the listing exists (Post property). */
export function PhotoPicker({ files, onChange }: { files: File[]; onChange: (f: File[]) => void }) {
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach(URL.revokeObjectURL), [urls]);
  const add = (e: ChangeEvent<HTMLInputElement>) => {
    onChange([...files, ...Array.from(e.target.files ?? [])].slice(0, MAX_PHOTOS));
    e.target.value = "";
  };
  return (
    <div>
      <label htmlFor="pf-photos">Photos (up to {MAX_PHOTOS})</label>
      <input id="pf-photos" type="file" accept="image/*" multiple onChange={add} disabled={files.length >= MAX_PHOTOS} />
      {files.length > 0 && (
        <div className="photo-grid">{files.map((f, i) => (
          <div key={i} className="ph"><img src={urls[i]} alt="" />
            <button type="button" aria-label="Remove photo" onClick={() => onChange(files.filter((_, j) => j !== i))}>×</button></div>))}
        </div>)}
      <p className="muted">Clear daylight photos of the plot, boundary and access road build trust. Photos are shrunk automatically.</p>
    </div>
  );
}

/** Manage photos of an existing listing (Edit): changes apply immediately. */
export function PhotoManager({ plotId, ids, onChange }: { plotId: number; ids: number[]; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function add(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []).slice(0, MAX_PHOTOS - ids.length);
    e.target.value = "";
    if (!files.length) return;
    setBusy(true); setErr("");
    const failures = await uploadAll(plotId, files);
    if (failures.length) setErr(failures.join(" "));
    setBusy(false); onChange();
  }
  async function remove(id: number) {
    try { await api("DELETE", `/plots/${plotId}/photos/${id}`); onChange(); } catch (x) { setErr(errorText(x)); }
  }

  return (
    <div>
      <label htmlFor="pm-add">Photos ({ids.length}/{MAX_PHOTOS})</label>
      <div className="photo-grid">{ids.map((id) => (
        <div key={id} className="ph"><img src={photoUrl(id)} alt="" />
          <button type="button" aria-label="Delete photo" onClick={() => remove(id)}>×</button></div>))}</div>
      <input id="pm-add" type="file" accept="image/*" multiple onChange={add} disabled={busy || ids.length >= MAX_PHOTOS} />
      {busy && <p className="muted">Uploading…</p>}
      {err && <div className="alert" role="alert">{err}</div>}
    </div>
  );
}
