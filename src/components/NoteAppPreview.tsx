"use client";

import { useState, type CSSProperties } from "react";

type ThemeColors = {
  preview_bg: string;
  preview_side: string;
  preview_accent: string;
};

type NoteAppPreviewProps = {
  compact?: boolean;
  interactive?: boolean;
  theme?: ThemeColors;
};

const notes = [
  { title: "Checklist Rencana Minggu Ini", preview: "Rapikan daftar prioritas dan..." },
  { title: "Catatan Rapat Tim", preview: "Poin diskusi dan tindak lanjut..." },
  { title: "Ide Fitur Baru", preview: "Kumpulan ide yang ingin dicoba..." },
];

const checklistItems = [
  "Review tampilan dashboard baru",
  "Rapikan dokumentasi",
  "Uji fitur catatan",
  "Kirim update progres",
];

function isLightColor(value: string) {
  const hex = /^#?([\da-f]{6})$/i.exec(value)?.[1];
  if (!hex) return true;

  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  return (red * 299 + green * 587 + blue * 114) / 1000 > 145;
}

export default function NoteAppPreview({ compact = false, interactive = false, theme }: NoteAppPreviewProps) {
  const [selectedNote, setSelectedNote] = useState(0);
  const [checked, setChecked] = useState([true, true, false, false]);
  const [pinned, setPinned] = useState(true);
  const [lightTheme, setLightTheme] = useState(false);
  const colors = theme ?? (lightTheme
    ? { preview_bg: "#e5f0f3", preview_side: "#dce9ed", preview_accent: "#6ac9ac" }
    : { preview_bg: "#1d2b33", preview_side: "#142128", preview_accent: "#70c3b0" });
  const light = isLightColor(colors.preview_bg);
  const style = {
    "--note-bg": colors.preview_bg,
    "--note-sidebar": colors.preview_side,
    "--note-accent": colors.preview_accent,
    "--note-text": light ? "#172a33" : "#f1f7f8",
    "--note-muted": light ? "#526b75" : "#a8b7bf",
    "--note-border": light ? "rgba(35,67,81,.16)" : "rgba(255,255,255,.16)",
    "--note-control": light ? "rgba(255,255,255,.48)" : "rgba(0,0,0,.18)",
  } as CSSProperties;

  return (
    <div
      className={`note-app-window${compact ? " note-app-window--compact" : ""}`}
      style={style}
      role="group"
      aria-label="Pratinjau interaktif jendela mynote"
    >
      <header className="note-app-titlebar">
        <strong>Catatan Saya</strong>
        <div className="note-app-title-actions">
          {interactive && (
            <button
              className="note-app-theme-toggle"
              type="button"
              onClick={() => setLightTheme((current) => !current)}
              aria-label={`Ganti ke tema ${lightTheme ? "gelap" : "terang"}`}
              title={`Ganti ke tema ${lightTheme ? "gelap" : "terang"}`}
            >
              ◐
            </button>
          )}
          <div className="note-app-controls" aria-hidden="true">
            <span>⚙</span><i /><i /><b>×</b>
          </div>
        </div>
      </header>
      <div className="note-app-workspace">
        <aside className="note-app-sidebar">
          <div className="note-app-toolbar">
            <div className="note-app-search"><span aria-hidden="true">⌕</span> Cari catatan...</div>
            <span className="note-app-new">+ Catatan Baru</span>
          </div>
          <div className="note-app-groups">
            <span className="note-app-group">Umum <i aria-hidden="true">⌄</i></span>
            <span className="note-app-add-group">+ Grup</span>
          </div>
          <div className="note-app-list">
            {notes.map((note, index) => (
              <button
                className={`note-app-card${selectedNote === index ? " is-selected" : ""}`}
                key={note.title}
                type="button"
                onClick={() => setSelectedNote(index)}
                aria-pressed={selectedNote === index}
              >
                <strong>{note.title}</strong>
                <p>{note.preview}</p>
                <time>{index === 0 ? "Hari ini" : index === 1 ? "Kemarin" : "Minggu ini"}</time>
              </button>
            ))}
          </div>
        </aside>
        <article className="note-app-editor">
          <header className="note-app-note-header">
            <div className="note-app-note-title">
              <h2>{notes[selectedNote].title}</h2>
              {interactive && (
                <button
                  type="button"
                  className={`note-app-pin${pinned ? " is-pinned" : ""}`}
                  aria-label={pinned ? "Lepas pin catatan" : "Pin catatan"}
                  aria-pressed={pinned}
                  onClick={() => setPinned((current) => !current)}
                >
                  {pinned ? "★" : "☆"}
                </button>
              )}
            </div>
            <p>Terakhir diubah: Hari ini · 10:24</p>
          </header>
          <div className="note-app-content">
            <p>Target prioritas yang perlu diselesaikan minggu ini:</p>
            <ul className="note-app-checklist">
              {checklistItems.map((item, index) => (
                <li className={checked[index] ? "is-done" : ""} key={item}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={checked[index]}
                    aria-label={`${checked[index] ? "Tandai belum selesai" : "Tandai selesai"}: ${item}`}
                    onClick={() => setChecked((current) => current.map((value, itemIndex) => itemIndex === index ? !value : value))}
                  >
                    {checked[index] && "✓"}
                  </button>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <h3>Catatan Tambahan</h3>
            <p className="note-app-extra">Pastikan semua prioritas sudah tercatat.</p>
          </div>
        </article>
      </div>
    </div>
  );
}
