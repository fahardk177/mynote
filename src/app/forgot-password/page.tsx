"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

export default function ForgotPasswordPage() {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [resetUrl, setResetUrl] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const email = new FormData(event.currentTarget).get("email");
    try {
      const response = await fetch("/api/auth/password-reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error?.message || "Reset password gagal.");
      setMessage(result.message);
      setResetUrl(result.reset_url || "");
    } catch (issue) { setError(issue instanceof Error ? issue.message : "Reset password gagal."); }
    finally { setBusy(false); }
  }

  return <main className="auth-shell"><section className="auth-promo"><Link className="brand" href="/"><span className="brand-mark">m</span><span>mynote<span className="brand-light"> cloud</span></span></Link><h1>Akses bisa<br /><span>dipulihkan.</span></h1><p>Kami akan mengirim tautan reset satu kali yang berlaku selama 30 menit.</p></section><section className="auth-card"><h2>Lupa kata sandi?</h2><p>Masukkan email akunmu untuk menerima tautan reset.</p>
    {!message && <form onSubmit={submit}><div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" maxLength={254} required /></div>{error && <div className="form-error" role="alert">{error}</div>}<button className="button button-primary" disabled={busy}>{busy ? "Mengirim…" : "Kirim tautan reset"}</button></form>}
    {message && <div className="notice" role="status">{message}{resetUrl && <p><Link className="quiet-link" href={resetUrl}>Buka tautan reset lokal →</Link></p>}</div>}
    <div className="auth-foot"><Link href="/login">Kembali ke masuk</Link></div></section></main>;
}
