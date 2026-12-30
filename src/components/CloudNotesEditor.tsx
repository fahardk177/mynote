"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LockedNoteError, parseNoteContent, serializeNoteContent, type NoteChecklistItem, type NoteContent } from "@/lib/note-content";

type CloudNote = {
  id: string;
  group: string;
  pinned: boolean;
  deleted_at: string | null;
  updated_at: string;
  version: number;
  checklist: NoteChecklistItem[];
  payload: string;
};
type NoteDraft = {
  group: string;
  pinned: boolean;
  deleted_at: string | null;
  content: NoteContent;
};
type SaveStatus = "saved" | "saving" | "offline" | "conflict" | "failed";
type ApiFailure = {
  error?: {
    message?: string;
    details?: { server_note?: CloudNote };
  };
};

class NotesRequestError extends Error {
  constructor(message: string, readonly status: number, readonly body: ApiFailure) {
    super(message);
  }
}

async function notesRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
    cache: "no-store",
  });
  const body = await response.json().catch(() => ({})) as ApiFailure;
  if (!response.ok) throw new NotesRequestError(body.error?.message || "Permintaan gagal.", response.status, body);
  return body as T;
}

function sameDraft(left: NoteDraft | null, right: NoteDraft | null) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function dateTime(value: string) {
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export default function CloudNotesEditor({
  active,
  activeSubscription,
  onSaved,
}: {
  active: boolean;
  activeSubscription: boolean;
  onSaved: () => void;
}) {
  const [notes, setNotes] = useState<CloudNote[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState<NoteDraft | null>(null);
  const [savedDraft, setSavedDraft] = useState<NoteDraft | null>(null);
  const [contents, setContents] = useState<Record<string, NoteContent>>({});
  const [lockedReason, setLockedReason] = useState("");
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showTrash, setShowTrash] = useState(false);
  const [search, setSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState("");
  const [status, setStatus] = useState<SaveStatus>("saved");
  const saving = useRef(false);
  const activeNote = notes.find((note) => note.id === selectedId) ?? null;
  const dirty = Boolean(draft && !sameDraft(draft, savedDraft));

  const loadNotes = useCallback(async () => {
    if (!active || !activeSubscription) return;
    setLoading(true);
    setLoadError("");
    try {
      const result = await notesRequest<{ notes: CloudNote[] }>("/api/sync/notes");
      const nextContents: Record<string, NoteContent> = {};
      for (const note of result.notes) {
        try {
          nextContents[note.id] = parseNoteContent(note.payload, note.checklist);
        } catch (issue) {
          if (!(issue instanceof LockedNoteError)) throw issue;
        }
      }
      setNotes(result.notes);
      setContents(nextContents);
      setSelectedId((current) => current && result.notes.some((note) => note.id === current) ? current : "");
    } catch (issue) {
      setLoadError(issue instanceof Error ? issue.message : "Catatan gagal dimuat.");
    } finally {
      setLoading(false);
    }
  }, [active, activeSubscription]);

  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => { void loadNotes(); }, 0);
    return () => window.clearTimeout(timer);
  }, [active, loadNotes]);

  useEffect(() => {
    const updateStatus = () => setStatus(navigator.onLine ? "saved" : "offline");
    window.addEventListener("online", updateStatus);
    window.addEventListener("offline", updateStatus);
    const timer = window.setTimeout(() => {
      if (!navigator.onLine) setStatus("offline");
    }, 0);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", updateStatus);
      window.removeEventListener("offline", updateStatus);
    };
  }, []);

  const saveDraft = useCallback(async () => {
    if (!activeNote || !draft || sameDraft(draft, savedDraft) || saving.current) return false;
    if (!navigator.onLine) {
      setStatus("offline");
      return false;
    }
    saving.current = true;
    setStatus("saving");
    setSaveError("");
    const snapshot = draft;
    try {
      const result = await notesRequest<{ note: CloudNote }>(`/api/sync/notes/${encodeURIComponent(activeNote.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          expected_version: activeNote.version,
          expected_updated_at: activeNote.updated_at,
          group: snapshot.group,
          pinned: snapshot.pinned,
          deleted_at: snapshot.deleted_at,
          checklist: snapshot.content.checklist,
          payload: serializeNoteContent(snapshot.content),
        }),
      });
      setNotes((current) => current.map((note) => note.id === result.note.id ? result.note : note));
      setSavedDraft(snapshot);
      setContents((current) => ({ ...current, [result.note.id]: snapshot.content }));
      setStatus("saved");
      onSaved();
      return true;
    } catch (issue) {
      if (issue instanceof NotesRequestError && issue.status === 409) {
        const latest = issue.body.error?.details?.server_note;
        if (latest) setNotes((current) => current.map((note) => note.id === latest.id ? latest : note));
        setStatus("conflict");
        setSaveError(issue.message);
      } else {
        setStatus(!navigator.onLine ? "offline" : "failed");
        setSaveError(issue instanceof Error ? issue.message : "Catatan gagal disimpan.");
      }
      return false;
    } finally {
      saving.current = false;
    }
  }, [activeNote, draft, onSaved, savedDraft]);

  useEffect(() => {
    if (!dirty || status === "conflict" || status === "failed" || !activeNote) return;
    const timer = window.setTimeout(() => { void saveDraft(); }, 750);
    return () => window.clearTimeout(timer);
  }, [activeNote, dirty, draft, saveDraft, status]);

  const visibleNotes = useMemo(() => {
    const normalized = search.trim().toLocaleLowerCase("id-ID");
    return notes
      .filter((note) => Boolean(note.deleted_at) === showTrash)
      .filter((note) => !groupFilter || note.group === groupFilter)
      .filter((note) => {
        if (!normalized) return true;
        const content = contents[note.id];
        const searchable = `${content?.title ?? ""} ${content?.body ?? ""} ${note.group} ${note.id}`.toLocaleLowerCase("id-ID");
        return searchable.includes(normalized);
      })
      .sort((left, right) => Number(right.pinned) - Number(left.pinned) || right.updated_at.localeCompare(left.updated_at));
  }, [contents, groupFilter, notes, search, showTrash]);
  const groups = useMemo(() => [...new Set(notes.filter((note) => !note.deleted_at).map((note) => note.group).filter(Boolean))].sort(), [notes]);

  async function openNote(note: CloudNote) {
    if (dirty && !(await saveDraft())) return;
    setSelectedId(note.id);
    setSaveError("");
    setLockedReason("");
    setStatus("saved");
    try {
      const result = await notesRequest<{ note: CloudNote }>(`/api/sync/notes/${encodeURIComponent(note.id)}`);
      const content = parseNoteContent(result.note.payload, result.note.checklist);
      const nextDraft: NoteDraft = {
        group: result.note.group,
        pinned: result.note.pinned,
        deleted_at: result.note.deleted_at,
        content,
      };
      setNotes((current) => current.map((item) => item.id === note.id ? result.note : item));
      setContents((current) => ({ ...current, [note.id]: content }));
      setDraft(nextDraft);
      setSavedDraft(nextDraft);
    } catch (issue) {
      setDraft(null);
      setSavedDraft(null);
      if (issue instanceof LockedNoteError) setLockedReason(issue.message);
      else setSaveError(issue instanceof Error ? issue.message : "Catatan tidak dapat dibuka.");
    }
  }

  function updateDraft(update: (current: NoteDraft) => NoteDraft) {
    setDraft((current) => current ? update(current) : current);
    setStatus((current) => current === "failed" ? "saved" : current);
    setSaveError("");
  }

  async function applyServerVersion() {
    if (!activeNote) return;
    try {
      const content = parseNoteContent(activeNote.payload, activeNote.checklist);
      const latest: NoteDraft = {
        group: activeNote.group,
        pinned: activeNote.pinned,
        deleted_at: activeNote.deleted_at,
        content,
      };
      setDraft(latest);
      setSavedDraft(latest);
      setContents((current) => ({ ...current, [activeNote.id]: content }));
      setStatus("saved");
      setSaveError("");
    } catch (issue) {
      setSaveError(issue instanceof Error ? issue.message : "Versi server tidak dapat dibuka.");
    }
  }

  async function saveAsCopy() {
    if (!draft) return;
    const copyId = crypto.randomUUID();
    const now = new Date().toISOString();
    try {
      const result = await notesRequest<{ synced: number; ids: string[] }>("/api/sync/notes", {
        method: "POST",
        body: JSON.stringify({
          notes: [{
            id: copyId,
            group: draft.group,
            pinned: draft.pinned,
            deleted_at: null,
            updated_at: now,
            version: 1,
            checklist: draft.content.checklist,
            payload: serializeNoteContent(draft.content),
          }],
        }),
      });
      if (result.synced !== 1) throw new Error("Salinan tidak berhasil disimpan.");
      const copy: CloudNote = {
        id: copyId,
        group: draft.group,
        pinned: draft.pinned,
        deleted_at: null,
        updated_at: now,
        version: 1,
        checklist: draft.content.checklist,
        payload: serializeNoteContent(draft.content),
      };
      setNotes((current) => [copy, ...current]);
      setSelectedId(copyId);
      setContents((current) => ({ ...current, [copyId]: draft.content }));
      const copyDraft = { ...draft, deleted_at: null };
      setDraft(copyDraft);
      setSavedDraft(copyDraft);
      setStatus("saved");
      setSaveError("");
      onSaved();
    } catch (issue) {
      setStatus(!navigator.onLine ? "offline" : "failed");
      setSaveError(issue instanceof Error ? issue.message : "Salinan gagal disimpan.");
    }
  }

  if (!active) return null;
  if (!activeSubscription) {
    return <section className="panel panel-pad"><div className="panel-title">Editor cloud membutuhkan mynote Pro</div><div className="notice" style={{ marginTop: 12 }}>Catatan lokal tetap di desktop. Aktifkan langganan untuk membuka dan mengedit catatan cloud.</div></section>;
  }
  if (loading) return <div className="notes-skeleton"><div className="skeleton" /><div className="skeleton" /></div>;
  if (loadError) return <section className="panel panel-pad"><div className="notice notice-error">{loadError}</div><button className="button button-outline" style={{ marginTop: 14 }} onClick={() => void loadNotes()}>Coba lagi</button></section>;

  return <div className="cloud-notes-layout">
    <section className="panel cloud-notes-list">
      <div className="notes-list-heading"><div><div className="panel-title">{showTrash ? "Sampah" : "Semua catatan"}</div><div className="panel-subtitle">{visibleNotes.length} catatan</div></div><button className="button button-outline button-small" onClick={() => setShowTrash((value) => !value)}>{showTrash ? "Lihat catatan" : "Lihat Sampah"}</button></div>
      <label className="notes-search"><span aria-hidden>⌕</span><input aria-label="Cari catatan" placeholder="Cari judul, isi, atau grup" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <label className="notes-filter-label" htmlFor="notes-group-filter">Grup</label>
      <select id="notes-group-filter" className="admin-filter" value={groupFilter} onChange={(event) => setGroupFilter(event.target.value)}>
        <option value="">Semua grup</option>{groups.map((group) => <option key={group} value={group}>{group}</option>)}
      </select>
      <div className="notes-list-items">
        {visibleNotes.map((note) => {
          const content = contents[note.id];
          return <button className={`cloud-note-item ${selectedId === note.id ? "is-selected" : ""}`} key={note.id} onClick={() => void openNote(note)}>
            <span className="cloud-note-item-heading"><b>{content?.title || `Catatan ${note.id.slice(0, 8)}`}</b>{note.pinned && <span className="note-pin" aria-label="Disematkan">PIN</span>}</span>
            <span className="cloud-note-item-preview">{content?.body?.trim() || (note.deleted_at ? "Di Sampah" : note.group || "Belum ada pratinjau")}</span>
            <span className="cloud-note-item-meta">{note.group || "Tanpa grup"} · v{note.version}</span>
          </button>;
        })}
        {!visibleNotes.length && <div className="notes-empty">{showTrash ? "Sampah kosong." : "Belum ada catatan cloud. Sinkronkan dari desktop untuk mulai."}</div>}
      </div>
    </section>

    <section className="panel cloud-note-editor">
      {!activeNote ? <div className="notes-editor-empty"><span className="notes-lock-icon">✎</span><strong>Pilih catatan untuk mulai</strong><span>Catatan standar dapat dibuka tanpa kunci tambahan.</span></div> : lockedReason ? <div className="notes-editor-empty"><span className="notes-lock-icon">⌑</span><strong>Catatan Private/Locked</strong><span>{lockedReason}</span><div className="notes-encryption-footnote">Mode ini opsional untuk masa depan. Catatan standar akun tetap dapat dibuka dan diedit tanpa passphrase.</div></div> : !draft ? <div className="notes-editor-empty"><span className="notes-lock-icon">✎</span><strong>{saveError || "Catatan tidak dapat dibuka"}</strong><button className="button button-outline" onClick={() => void openNote(activeNote)}>Coba lagi</button></div> : <>
        <div className="notes-editor-toolbar">
          <div className={`notes-save-state state-${status}`} role="status"><i />{status === "saving" ? "Saving…" : status === "conflict" ? "Conflict" : status === "offline" ? "Offline" : status === "failed" ? "Gagal menyimpan" : "Saved"}</div>
          <div className="notes-editor-actions">
            <button className="button button-outline button-small" disabled={!dirty || status === "saving" || status === "conflict"} onClick={() => void saveDraft()}>{status === "saving" ? "Menyimpan…" : status === "failed" ? "Coba lagi" : "Simpan"}</button>
          </div>
        </div>
        {saveError && <div className="notice notice-error notes-save-error" role="alert">{saveError}</div>}
        {status === "conflict" && <div className="notes-conflict" role="alert"><div><b>Editan desktop lebih baru.</b><span>Versi lokalmu tetap tersimpan di editor. Pilih tindakan untuk melanjutkan.</span></div><div className="notes-conflict-actions"><button className="button button-outline button-small" onClick={() => void applyServerVersion()}>Pakai Versi Terbaru</button><button className="button button-primary button-small" onClick={() => void saveAsCopy()}>Simpan sebagai Salinan</button></div></div>}
        <div className="notes-editor-fields">
          <input className="notes-title-input" aria-label="Judul catatan" placeholder="Judul catatan" value={draft.content.title} onChange={(event) => updateDraft((current) => ({ ...current, content: { ...current.content, title: event.target.value } }))} />
          <div className="notes-editor-meta">
            <label><span>Grup</span><input aria-label="Grup catatan" placeholder="Tanpa grup" value={draft.group} onChange={(event) => updateDraft((current) => ({ ...current, group: event.target.value }))} /></label>
            <label className="notes-pin-control"><input type="checkbox" checked={draft.pinned} onChange={(event) => updateDraft((current) => ({ ...current, pinned: event.target.checked }))} /> Sematkan</label>
            {draft.deleted_at ? <button className="button button-outline button-small" onClick={() => updateDraft((current) => ({ ...current, deleted_at: null }))}>Pulihkan</button> : <button className="button button-outline button-small" onClick={() => {
              if (window.confirm("Pindahkan catatan ini ke Sampah? Kamu bisa memulihkannya nanti.")) {
                updateDraft((current) => ({ ...current, deleted_at: new Date().toISOString() }));
              }
            }}>Pindahkan ke Sampah</button>}
          </div>
          <textarea className="notes-body-input" aria-label="Isi catatan" placeholder="Mulai tulis catatan…" value={draft.content.body} onChange={(event) => updateDraft((current) => ({ ...current, content: { ...current.content, body: event.target.value } }))} />
          <div className="notes-checklist-editor">
            <div className="notes-checklist-heading"><b>Checklist</b><button className="quiet-link" onClick={() => updateDraft((current) => ({
              ...current,
              content: { ...current.content, checklist: [...current.content.checklist, { id: crypto.randomUUID(), text: "", checked: false, position: current.content.checklist.length }] },
            }))}>+ Tambah item</button></div>
            {draft.content.checklist.map((item, index) => <div className="notes-checklist-row" key={item.id}>
              <input aria-label={`Checklist selesai ${index + 1}`} type="checkbox" checked={item.checked} onChange={(event) => updateDraft((current) => ({
                ...current,
                content: { ...current.content, checklist: current.content.checklist.map((entry) => entry.id === item.id ? { ...entry, checked: event.target.checked } : entry) },
              }))} />
              <input aria-label={`Teks checklist ${index + 1}`} placeholder="Item checklist" value={item.text} onChange={(event) => updateDraft((current) => ({
                ...current,
                content: { ...current.content, checklist: current.content.checklist.map((entry) => entry.id === item.id ? { ...entry, text: event.target.value } : entry) },
              }))} />
              <button className="icon-button" aria-label={`Hapus item checklist ${index + 1}`} onClick={() => updateDraft((current) => ({
                ...current,
                content: { ...current.content, checklist: current.content.checklist.filter((entry) => entry.id !== item.id) },
              }))}>×</button>
            </div>)}
            {!draft.content.checklist.length && <div className="notes-checklist-empty">Belum ada item checklist.</div>}
          </div>
          <div className="notes-editor-footer">v{activeNote.version} · Diperbarui {dateTime(activeNote.updated_at)} · Enkripsi at-rest server, HTTPS saat dikirim</div>
        </div>
      </>}
    </section>
  </div>;
}
