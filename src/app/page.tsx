import Link from "next/link";
import NoteAppPreview from "@/components/NoteAppPreview";
import { one } from "@/lib/db";
import { getEffectiveMode } from "@/lib/billing-mode";

export const dynamic = "force-dynamic";

export default function Home() {
  const effectiveMode = getEffectiveMode();
  const freePlan = one<{ name: string; max_files: number; max_file_size_mb: number }>(
    "SELECT name,max_files,max_file_size_mb FROM plans WHERE is_free=1 LIMIT 1",
  ) ?? { name: "Free", max_files: 5, max_file_size_mb: 50 };
  const proPlan = one<{ name: string; amount: number; max_files: number; max_file_size_mb: number }>(
    "SELECT name,amount,max_files,max_file_size_mb FROM plans WHERE active=1 AND is_free=0 AND archived=0 ORDER BY sort_order,name LIMIT 1",
  ) ?? { name: "Pro Bulanan", amount: 13000, max_files: 1000, max_file_size_mb: 100 };
  const currency = (amount: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(amount);

  return (
    <main className="landing">
      <nav className="topbar landing-nav" aria-label="Navigasi utama">
        <Link className="brand" href="/">
          <span className="brand-mark">m</span>
          <span>mynote<span className="brand-light"> cloud</span></span>
        </Link>
        <div className="nav-links">
          <Link href="/#features">Fitur</Link>
          <Link href="/#pricing">Harga</Link>
          <Link href="/login">Masuk</Link>
          <Link className="button button-small button-primary" href="/register">Mulai <span aria-hidden>↗</span></Link>
        </div>
      </nav>

      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow"><span className="live-dot" /> CATAT DI DESKTOP, LANJUTKAN DI WEB</div>
          <h1>Catat cepat.<br /><span>Lanjutkan di mana saja.</span></h1>
          <p>Catatan tetap tersimpan lokal dan bisa dipakai offline; saat tersambung, buka serta lanjutkan edit catatan yang sama di web.</p>
          <div className="hero-actions">
            <Link href="/register" className="button button-primary">Mulai gratis <span aria-hidden>↗</span></Link>
            <Link href="/#features" className="text-link">Lihat fitur <span aria-hidden>↓</span></Link>
          </div>
        </div>
        <div className="hero-art" aria-label="Pratinjau interaktif aplikasi mynote">
          <div className="glow glow-one" /><div className="glow glow-two" />
          <NoteAppPreview interactive />
        </div>
      </section>

      <section id="features" className="feature-section">
        <div className="section-heading">
          <span className="eyebrow">FITUR UTAMA</span>
          <h2>Ringkas untuk dipakai setiap hari.</h2>
          <p>Mulai dari catatan kecil sampai ruang kerja yang tertata.</p>
        </div>
        <div className="feature-grid">
          <article className="feature-card">
            <div className="feature-icon icon-cyan" aria-hidden>✎</div>
            <h3>Catat Instan di Desktop</h3>
            <p>Buka floating bubble dengan Alt + [ atau Alt + ]. Buka file .txt dan susun checklist tanpa berpindah alur.</p>
          </article>
          <article className="feature-card">
            <div className="feature-icon icon-violet" aria-hidden>↗</div>
            <h3>Lanjut Buka &amp; Edit di Web</h3>
            <p>Akses catatan yang sama lewat browser dan lanjutkan edit tanpa kode enkripsi tambahan.</p>
          </article>
          <article className="feature-card">
            <div className="feature-icon icon-amber" aria-hidden>◈</div>
            <h3>Tema &amp; Ruang Kerja Rapi</h3>
            <p>Sesuaikan tampilan, lalu kelola grup catatan dan Sampah dari Pengaturan.</p>
          </article>
        </div>
      </section>

      <section className="steps-section" aria-labelledby="steps-title">
        <div className="section-heading">
          <span className="eyebrow">MULAI DALAM TIGA LANGKAH</span>
          <h2 id="steps-title">Dari catatan ke ruang kerja.</h2>
        </div>
        <ol className="steps-grid">
          <li><span>01</span><strong>Pasang di Windows</strong><p>Siapkan mynote di desktop.</p></li>
          <li><span>02</span><strong>Catat &amp; atur grup</strong><p>Simpan ide, checklist, dan catatan penting.</p></li>
          <li><span>03</span><strong>Lanjut di web atau pasang tema</strong><p>Buka catatan dari browser dan pilih tampilan yang kamu suka.</p></li>
        </ol>
      </section>

      <section id="pricing" className="pricing-section">
        <div className="section-heading">
          <span className="eyebrow">HARGA SEDERHANA</span>
          <h2>Pro, sesuai kebutuhanmu.</h2>
          <p>{effectiveMode === "FREE_MODE" ? "Mulai tanpa biaya." : "Durasi 1–36 bulan saat checkout."}</p>
        </div>
        <div className="pricing-grid">
          <article className="price-card">
            <div className="price-name">{freePlan.name}</div>
            <div className="price-value">Gratis</div>
            <p>Mulai tanpa biaya.</p>
            <ul>
              <li><span aria-hidden>✓</span> Maks. {freePlan.max_files.toLocaleString("id-ID")} file tersimpan di cloud</li>
              <li><span aria-hidden>✓</span> Maks. {freePlan.max_file_size_mb.toLocaleString("id-ID")} MB per file</li>
            </ul>
            <Link className="button button-outline" href="/register">Mulai gratis <span aria-hidden>↗</span></Link>
          </article>
          <article className="price-card price-featured">
            <span className="popular-label">POPULER</span>
            <div className="price-name">{proPlan.name}</div>
            <div className="price-value">{effectiveMode === "FREE_MODE" ? "Gratis" : currency(proPlan.amount)}{effectiveMode !== "FREE_MODE" && <small>/ bulan</small>}</div>
            <p>{effectiveMode === "FREE_MODE" ? "Mode Gratis sedang aktif." : "Durasi 1–36 bulan saat checkout."}</p>
            <ul>
              <li><span aria-hidden>✓</span> Maks. {(effectiveMode === "FREE_MODE" ? freePlan.max_files : proPlan.max_files).toLocaleString("id-ID")} file tersimpan</li>
              <li><span aria-hidden>✓</span> Maks. {(effectiveMode === "FREE_MODE" ? freePlan.max_file_size_mb : proPlan.max_file_size_mb).toLocaleString("id-ID")} MB per file</li>
              <li><span aria-hidden>✓</span> Buka dan edit catatan lewat browser</li>
            </ul>
            <Link className="button button-primary" href="/register">{effectiveMode === "FREE_MODE" ? "Mulai gratis" : "Pilih Pro"} <span aria-hidden>↗</span></Link>
          </article>
        </div>
        {effectiveMode !== "FREE_MODE" && <p className="price-footnote">Pembayaran otomatis via QRIS, transfer bank, atau e-wallet.</p>}
      </section>

      <footer className="footer">
        <div className="footer-brand">
          <Link className="brand" href="/">
            <span className="brand-mark">m</span>
            <span>mynote</span>
          </Link>
          <span className="footer-tagline">Catat tenang, lanjutkan kapan saja.</span>
        </div>
        <nav className="footer-links" aria-label="Navigasi footer">
          <Link href="/#features">Fitur</Link>
          <Link href="/#pricing">Harga</Link>
          <Link href="/login">Masuk</Link>
          <Link href="/register">Daftar</Link>
        </nav>
        <span className="footer-copyright">© 2026 mynote</span>
      </footer>
    </main>
  );
}
