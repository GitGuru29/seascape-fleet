import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Camera, ImagePlus, Eye, RefreshCw, Trash2 } from "lucide-react";
import { Dialog } from "../../components/Dialog";
import type { Inspection, Inspections } from "../inspections/model";
import { hash, maxPhotos, type Photo } from "./api";
import { prepare, sampleImage } from "./prepare";

type Pending = { photoId: string; itemId: string | null; file?: Blob };
export function usePhotos(api: Inspections, i: Inspection) {
  const [itemId, setItem] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const query = useQuery({
    queryKey: ["evidence", api.role, i.id],
    queryFn: () => api.evidence.list(i.id),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const photos = query.data?.photos ?? [];
  const blocked =
    !query.data ||
    query.isError ||
    working ||
    !!pending ||
    photos.some((x) => x.status !== "ready");
  const upload = async (source: () => Promise<Blob>, retry?: Pending) => {
    if (lock.current) return;
    lock.current = true;
    setWorking(true);
    setError("");
    const entry = retry ?? { photoId: crypto.randomUUID(), itemId };
    try {
      const file = await source();
      setPending({ ...entry, file });
      await api.evidence.upload(i.id, entry.photoId, entry.itemId, file);
      const result = await query.refetch();
      if (!result.data?.photos.some((x) => x.photoId === entry.photoId && x.status === "ready"))
        throw new Error("Upload was not confirmed. Retry to verify this photo.");
      setPending(null);
      setItem(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cannot attach this image. Try again.");
    } finally {
      setWorking(false);
      lock.current = false;
    }
  };
  const verify = async (id: string) => {
    if (lock.current) return;
    lock.current = true;
    setWorking(true);
    setError("");
    try {
      await api.evidence.verify(i.id, id);
      await query.refetch();
    } catch {
      setError(
        "Could not verify the saved photo. Wait 90 seconds and try again, or remove and reattach it.",
      );
    } finally {
      lock.current = false;
      setWorking(false);
    }
  };
  const remove = async (id: string) => {
    if (lock.current || !window.confirm("Remove this photo from the draft?")) return;
    lock.current = true;
    setWorking(true);
    setError("");
    try {
      await api.evidence.remove(i.id, id);
      if (pending?.photoId === id) setPending(null);
      await query.refetch();
    } catch {
      setError("Removal was not confirmed. Check your connection and retry.");
    } finally {
      lock.current = false;
      setWorking(false);
    }
  };
  return {
    itemId,
    setItem,
    pending,
    working,
    error,
    photos,
    blocked,
    upload,
    verify,
    remove,
    query,
  };
}
type Controller = ReturnType<typeof usePhotos>;
export function Attachments({
  api,
  record,
  control,
}: {
  api: Inspections;
  record: Inspection;
  control: Controller;
}) {
  const { query, itemId, setItem, working, error, pending, upload, remove, photos } = control;
  const enabled =
    !working && !pending && photos.length < maxPhotos && !!query.data && !query.isError;
  function filePicker(capture: boolean) {
    return (
      <label className="file-picker secondary">
        {capture ? (
          <>
            <Camera size={17} /> Camera
          </>
        ) : (
          <>
            <ImagePlus size={17} /> Choose photo
          </>
        )}
        <input
          type="file"
          accept="image/jpeg,image/png"
          capture={capture ? "environment" : undefined}
          disabled={!enabled}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file) void upload(() => prepare(file));
          }}
        />
      </label>
    );
  }
  return (
    <section id="evidence" tabIndex={-1} className="paper evidence">
      <div className="links">
        <h2>Photo evidence</h2>
        <span>
          {photos.length} / {maxPhotos}
        </span>
      </div>
      <small>
        Use synthetic images only. JPEG or PNG is converted to JPEG, up to 2 MiB per photo. Check
        that details stay legible.
      </small>
      <label>
        Attach to
        <select
          value={itemId ?? ""}
          disabled={!enabled}
          onChange={(e) => setItem(e.target.value || null)}
        >
          <option value="">Whole inspection</option>
          {record.template.items.map((k) => (
            <option value={k.id} key={k.id}>
              {k.section} · {k.label}
            </option>
          ))}
        </select>
      </label>
      <div className="photo-actions">
        {filePicker(false)}
        {filePicker(true)}
        {api.demo && (
          <button className="minor" disabled={!enabled} onClick={() => upload(sampleImage)}>
            Use sample image
          </button>
        )}
      </div>
      {working && <output>Waiting for confirmation…</output>}
      {error && (
        <p className="problem" role="alert">
          {error}
        </p>
      )}
      {pending && !working && (
        <div className="photo-actions">
          <button
            className="secondary"
            onClick={() => upload(() => Promise.resolve(pending.file!), pending)}
          >
            <RefreshCw size={16} /> Retry upload
          </button>
          <button className="minor" onClick={() => remove(pending.photoId)}>
            Remove failed photo
          </button>
        </div>
      )}
      <PhotoList api={api} record={record} control={control} editable />
    </section>
  );
}
function Preview({
  photo,
  api,
  id,
  close,
}: {
  photo: Photo;
  api: Inspections;
  id: string;
  close: () => void;
}) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  const fetchPhoto = useCallback(
    () => api.evidence.content(id, photo.photoId),
    [api.evidence, id, photo.photoId],
  );
  useEffect(() => {
    let live = true,
      src = "";
    void fetchPhoto()
      .then(async (blob) => {
        if ((await hash(blob)) !== photo.sha256) throw new Error();
        if (live) {
          src = URL.createObjectURL(blob);
          setUrl(src);
        }
      })
      .catch(() => {
        if (live) setError(true);
      });
    return () => {
      live = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [fetchPhoto, photo.sha256, attempt]);
  return (
    <Dialog title="Inspection evidence" close={close}>
      {error ? (
        <button
          className="minor"
          onClick={() => {
            setError(false);
            retry((n) => n + 1);
          }}
        >
          Image unavailable. Retry
        </button>
      ) : url ? (
        <div className="photo-preview">
          <img src={url} alt="Attached inspection evidence" />
        </div>
      ) : (
        <output>Verifying image…</output>
      )}
      <small>{Math.ceil(photo.bytes / 1024)} KB · SHA-256</small>
      <code>{photo.sha256}</code>
    </Dialog>
  );
}
export function PhotoList({
  api,
  record,
  control,
  editable = false,
}: {
  api: Inspections;
  record: Inspection;
  control: Controller;
  editable?: boolean;
}) {
  const [selected, setSelected] = useState<Photo | null>(null);
  const { photos, query, working, pending, remove, verify } = control;
  if (query.isError)
    return (
      <button className="minor" onClick={() => query.refetch()}>
        Evidence unavailable. Retry
      </button>
    );
  if (!query.data) return <output>Checking evidence…</output>;
  const sync = {
    none: "No job",
    synced: "Synced",
    pending: "Pending",
    attention: "Needs administrator attention",
  }[query.data.syncStatus];
  return (
    <>
      {record.state === "submitted" && (
        <div className="photo-actions">
          <strong>
            {query.data.mode === "mock" ? "Mock register" : "Google Sheets"} · {sync}
          </strong>
          <button className="minor" disabled={query.isFetching} onClick={() => query.refetch()}>
            Refresh status
          </button>
        </div>
      )}
      {!photos.length && !pending && <small>No photos attached.</small>}
      {photos
        .filter((p) => p.photoId !== pending?.photoId)
        .map((p) => (
          <div className="photo-line" key={p.photoId}>
            <span>
              {record.template.items.find((k) => k.id === p.itemId)?.label ?? "Whole inspection"}
              <small>
                {p.status === "ready"
                  ? "Verified · " + Math.ceil(p.bytes / 1024) + " KB"
                  : "Incomplete · Verify or reattach before submitting"}
              </small>
            </span>
            {p.status === "ready" && (
              <button className="minor" onClick={() => setSelected(p)}>
                <Eye size={16} /> Preview
              </button>
            )}
            {editable && p.status !== "ready" && (
              <button className="minor" disabled={working} onClick={() => verify(p.photoId)}>
                <RefreshCw size={16} />
                Verify
              </button>
            )}
            {editable && (
              <button className="minor" disabled={working} onClick={() => remove(p.photoId)}>
                <Trash2 size={16} /> Remove
              </button>
            )}
          </div>
        ))}
      {selected && (
        <Preview close={() => setSelected(null)} api={api} id={record.id} photo={selected} />
      )}
    </>
  );
}
