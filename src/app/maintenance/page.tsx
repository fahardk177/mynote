import Link from "next/link";

export default function MaintenancePage() {
  return <main className="auth-shell"><section className="auth-promo"><Link className="brand" href="/"><span className="brand-mark">m</span><span>mynote<span className="brand-light"> cloud</span></span></Link><h1>Segera<br /><span>kembali.</span></h1><p>mynote Cloud sedang menjalani pemeliharaan. Catatan desktopmu tetap lokal dan tersedia seperti biasa.</p></section><section className="auth-card"><div className="feature-icon icon-cyan">↻</div><h2 style={{ marginTop: 18 }}>Kami sedang merapikan ruang.</h2><p>Sinkronisasi cloud dan dashboard akan aktif lagi setelah pemeliharaan selesai.</p><Link className="button button-outline" href="/">Kembali ke beranda</Link></section></main>;
}
