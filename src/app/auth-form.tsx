"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export default function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const registering = mode === "register";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const payload = Object.fromEntries(form.entries());
    if (registering) {
      const affiliateCode = new URLSearchParams(window.location.search).get("ref");
      if (affiliateCode) payload.affiliate_code = affiliateCode;
    }
    try {
      const response = await fetch(`/api/auth/${mode}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error?.message || "Tidak dapat masuk. Periksa data dan coba lagi.");
      const next = new URLSearchParams(window.location.search).get("next");
      const safeNext = next?.startsWith("/") && !next.startsWith("//") ? next : result.user.role === "ADMIN" ? "/admin" : "/dashboard";
      router.replace(safeNext);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Terjadi kesalahan. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-shell">
    <section className="auth-promo"><Link className="brand" href="/"><span className="brand-mark">m</span><span>mynote<span className="brand-light"> cloud</span></span></Link><h1>{registering ? <>Simpan ruang<br />untuk <span>ide baru.</span></> : <>Senang melihatmu<br /><span>kembali.</span></>}</h1><p>mynote berjalan offline-first di desktop. Cloud sync tersedia saat kamu butuh, tanpa mengambil alih catatan lokalmu.</p></section>
    <section className="auth-card"><h2>{registering ? "Buat akunmu" : "Masuk ke mynote"}</h2><p>{registering ? "Mulai dengan akun gratis. Tanpa kartu kredit." : "Masuk untuk mengelola perangkat dan sinkronisasi."}</p>
      <form onSubmit={submit}>
        {registering && <div className="field"><label htmlFor="name">Nama</label><input id="name" name="name" placeholder="Nama kamu" autoComplete="name" minLength={2} maxLength={80} required /></div>}
        <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" placeholder="nama@email.com" autoComplete="email" maxLength={254} required /></div>
        <div className="field"><label htmlFor="password">Kata sandi</label><input id="password" name="password" type="password" placeholder={registering ? "Minimal 10 karakter" : "Masukkan kata sandi"} autoComplete={registering ? "new-password" : "current-password"} minLength={registering ? 10 : 1} maxLength={128} required /></div>
        {error && <div className="form-error" role="alert">{error}</div>}
        <button className="button button-primary" type="submit" disabled={busy}>{busy ? "Memproses…" : registering ? "Buat akun" : "Masuk"} <span aria-hidden>↗</span></button>
      </form>
      {!registering && <div className="auth-foot" style={{ textAlign: "left" }}><Link href="/forgot-password">Lupa kata sandi?</Link></div>}
      <div className="auth-foot">{registering ? "Sudah punya akun? " : "Belum punya akun? "}<Link href={registering ? "/login" : "/register"}>{registering ? "Masuk" : "Daftar gratis"}</Link></div>
    </section>
  </main>;
}
