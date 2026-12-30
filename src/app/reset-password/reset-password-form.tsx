"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

export default function ResetPasswordForm({ token }: { token: string }) {
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const password = form.get("password");
    const confirmation = form.get("confirmation");
    if (password !== confirmation) {
      setError("Konfirmasi kata sandi tidak cocok.");
      setBusy(false);
      return;
    }
    try {
      const response = await fetch("/api/auth/reset-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, password }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error?.message || "Reset password gagal.");
      setDone(true);
    } catch (issue) { setError(issue instanceof Error ? issue.message : "Reset password gagal."); }
    finally { setBusy(false); }
  }

  return <main className="auth-shell"><section className="auth-promo"><Link className="brand" href="/"><span className="brand-mark">m</span><span>mynote<span className="brand-light"> cloud</span></span></Link><h1>Kembali ke<br /><span>ruangmu.</span></h1><p>Tautan reset hanya dapat digunakan sekali dan akan mencabut akses token desktop yang terhubung.</p></section><section className="auth-card"><h2>{done ? "Kata sandi diperbarui" : "Buat kata sandi baru"}</h2><p>{done ? "Masuk kembali menggunakan kata sandi barumu." : "Pilih kata sandi baru dengan minimal 10 karakter."}</p>
    {!done && <form onSubmit={submit}><div className="field"><label htmlFor="password">Kata sandi baru</label><input id="password" name="password" type="password" minLength={10} maxLength={128} autoComplete="new-password" required /></div><div className="field"><label htmlFor="confirmation">Ulangi kata sandi</label><input id="confirmation" name="confirmation" type="password" minLength={10} maxLength={128} autoComplete="new-password" required /></div>{error && <div className="form-error" role="alert">{error}</div>}<button className="button button-primary" disabled={busy || !token}>{busy ? "Memperbarui…" : "Simpan kata sandi baru"}</button></form>}
    {done && <Link className="button button-primary" href="/login">Masuk kembali ↗</Link>}{!token && !done && <div className="form-error">Token reset tidak tersedia. Minta tautan reset baru.</div>}
    <div className="auth-foot"><Link href="/forgot-password">Minta tautan reset baru</Link></div></section></main>;
}
