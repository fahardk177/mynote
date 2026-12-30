"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

type Summary = { users: number; active_subscriptions: number; revenue: number; pending_transactions: number; transactions: AdminTransaction[] };
type AdminTransaction = { reference: string; merchant_ref: string; amount: number; status: "PAID" | "PENDING" | "EXPIRED" | "FAILED"; payment_method: string; created_at: string; email?: string; product_type?: string };
type AdminUser = { id: string; email: string; name: string; role: string; status: "ACTIVE" | "SUSPENDED"; subscription_ends_at: string | null };
type AdminPlan = { id: string; name: string; amount: number; max_files: number; max_file_size_mb: number; is_free: number; active: number; status: "ACTIVE" | "DRAFT"; sort_order: number };
type AdminStorageAddon = { id: string; name: string; extra_files: number; extra_storage_mb: number; max_file_size_mb: number; price_idr: number; billing_type: "MONTHLY" | "ONE_TIME"; active: number };
type AdminTheme = { id: string; name: string; description: string; amount: number; preview_bg: string; preview_side: string; preview_accent: string; active: number; preview_url?: string | null };
type Settings = { maintenance: boolean; registration_enabled: boolean; payment_gateway_enabled: boolean; effective_mode: "FREE_MODE" | "PAID_MODE"; affiliate_commission_percent: number; affiliate_minimum_payout: number; tripay_mode: string; tripay_merchant_code: string; tripay_configured: boolean };
type AdminAffiliate = { user_id: string; code: string; status: "PENDING" | "ACTIVE" | "REJECTED"; created_at: string; name: string; email: string; total_earned: number; paid_referrals: number };
type AdminPayout = { id: string; affiliate_id: string; amount: number; bank_name: string; account_number: string; account_holder: string; status: "PENDING" | "PAID" | "REJECTED"; created_at: string; name: string; email: string };
type AdminTab = "overview" | "users" | "plans" | "storage-addons" | "themes" | "transactions" | "affiliates" | "settings";
const tabs: { id: AdminTab; label: string; glyph: string }[] = [
  { id: "overview", label: "Ringkasan", glyph: "⌂" }, { id: "users", label: "Pengguna", glyph: "◉" },
  { id: "plans", label: "Paket langganan", glyph: "▤" }, { id: "storage-addons", label: "Add-on penyimpanan", glyph: "↥" }, { id: "themes", label: "Theme marketplace", glyph: "◈" },
  { id: "transactions", label: "Transaksi TriPay", glyph: "↗" }, { id: "settings", label: "Pengaturan sistem", glyph: "⚙" },
  { id: "affiliates", label: "Affiliate & pencairan", glyph: "%" },
];
const currency = (amount: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(amount);
const day = (date: string) => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" }).format(new Date(date));

async function adminRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...init?.headers }, cache: "no-store" });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error?.message || "Aksi admin gagal.");
  return body as T;
}

function Badge({ status }: { status: AdminTransaction["status"] }) {
  const text = status === "PAID" ? "LUNAS" : status === "PENDING" ? "MENUNGGU" : status === "EXPIRED" ? "KEDALUWARSA" : "GAGAL";
  return <span className={`status-badge status-${status.toLowerCase()}`}>{text}</span>;
}

export default function AdminPage() {
  const router = useRouter();
  const [tab, setTab] = useState<AdminTab>("overview");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const [storageAddons, setStorageAddons] = useState<AdminStorageAddon[]>([]);
  const [addonGatewayEnabled, setAddonGatewayEnabled] = useState(false);
  const [themes, setThemes] = useState<AdminTheme[]>([]);
  const [transactions, setTransactions] = useState<AdminTransaction[]>([]);
  const [affiliates, setAffiliates] = useState<AdminAffiliate[]>([]);
  const [payouts, setPayouts] = useState<AdminPayout[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);

  const load = useCallback(async (selected: AdminTab = "overview") => {
    setLoading(true);
    setError("");
    try {
      if (selected === "overview") setSummary(await adminRequest<Summary>("/api/admin/overview"));
      if (selected === "users") setUsers((await adminRequest<{ users: AdminUser[] }>("/api/admin/users")).users);
      if (selected === "plans") setPlans((await adminRequest<{ plans: AdminPlan[] }>("/api/admin/plans")).plans);
      if (selected === "storage-addons") {
        const result = await adminRequest<{ addons: AdminStorageAddon[]; payment_gateway_enabled: boolean }>("/api/admin/storage-addons");
        setStorageAddons(result.addons);
        setAddonGatewayEnabled(result.payment_gateway_enabled);
      }
      if (selected === "themes") setThemes((await adminRequest<{ themes: AdminTheme[] }>("/api/admin/themes")).themes);
      if (selected === "transactions") setTransactions((await adminRequest<{ transactions: AdminTransaction[] }>("/api/admin/transactions")).transactions);
      if (selected === "affiliates") {
        const [affiliateResult, payoutResult] = await Promise.all([
          adminRequest<{ affiliates: AdminAffiliate[] }>("/api/admin/affiliates"),
          adminRequest<{ payouts: AdminPayout[] }>("/api/admin/affiliates/payouts"),
        ]);
        setAffiliates(affiliateResult.affiliates);
        setPayouts(payoutResult.payouts);
      }
      if (selected === "settings") setSettings(await adminRequest<Settings>("/api/admin/settings"));
    } catch (issue) { setError(issue instanceof Error ? issue.message : "Data admin gagal dimuat."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load("overview"); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  function switchTab(next: AdminTab) { setTab(next); void load(next); }
  async function act(key: string, task: () => Promise<unknown>, success: string, reload = tab) {
    setBusy(key);
    setError("");
    try { await task(); setNotice(success); await load(reload); }
    catch (issue) { setError(issue instanceof Error ? issue.message : "Aksi admin gagal."); }
    finally { setBusy(""); }
  }
  async function setUserStatus(user: AdminUser) {
    const status = user.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    if (!window.confirm(`${status === "SUSPENDED" ? "Nonaktifkan" : "Aktifkan"} akun ${user.email}?`)) return;
    await act(user.id, () => adminRequest(`/api/admin/users/${user.id}`, { method: "PATCH", body: JSON.stringify({ status }) }), `Status akun ${user.email} diperbarui.`);
  }
  async function manageSubscription(user: AdminUser, action: "grant" | "revoke") {
    if (action === "revoke" && !window.confirm(`Cabut semua langganan aktif milik ${user.email}?`)) return;
    await act(`sub-${user.id}`, () => adminRequest(`/api/admin/users/${user.id}`, { method: "POST", body: JSON.stringify(action === "revoke" ? { action } : { action, months: 3 }) }), `Langganan ${user.email} diperbarui.`);
  }
  async function createPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form).entries());
    await act("new-plan", () => adminRequest("/api/admin/plans", { method: "POST", body: JSON.stringify({ name: data.name, amount: Number(data.amount), max_files: Number(data.max_files), max_file_size_mb: Number(data.max_file_size_mb), sort_order: plans.length, status: data.status }) }), "Paket langganan dibuat.");
    form.reset();
  }
  async function createStorageAddon(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    await act("new-storage-addon", () => adminRequest("/api/admin/storage-addons", {
      method: "POST",
      body: JSON.stringify({
        name: values.name,
        extra_files: Number(values.extra_files),
        extra_storage_mb: Number(values.extra_storage_mb),
        max_file_size_mb: Number(values.max_file_size_mb),
        price_idr: Number(values.price_idr),
        billing_type: values.billing_type,
        active: values.active === "ACTIVE",
      }),
    }), "Add-on penyimpanan dibuat.");
    form.reset();
  }
  async function updateStorageAddon(event: FormEvent<HTMLFormElement>, addon: AdminStorageAddon) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    await act(`storage-addon-${addon.id}`, () => adminRequest(`/api/admin/storage-addons/${addon.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        name: values.name,
        extra_files: Number(values.extra_files),
        extra_storage_mb: Number(values.extra_storage_mb),
        max_file_size_mb: Number(values.max_file_size_mb),
        price_idr: Number(values.price_idr),
        billing_type: values.billing_type,
        active: values.active === "ACTIVE",
      }),
    }), `Add-on ${addon.name} diperbarui.`);
  }
  async function removeStorageAddon(addon: AdminStorageAddon) {
    if (!window.confirm(`Arsipkan add-on "${addon.name}"? Pembelian lama tetap mempertahankan kuotanya.`)) return;
    await act(`storage-addon-${addon.id}`, () => adminRequest(`/api/admin/storage-addons/${addon.id}`, { method: "DELETE" }), `Add-on ${addon.name} diarsipkan.`);
  }
  async function createTheme(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form).entries());
    await act("new-theme", () => adminRequest("/api/admin/themes", { method: "POST", body: JSON.stringify({ name: data.name, description: data.description, amount: Number(data.amount), preview_bg: data.preview_bg, preview_side: data.preview_side, preview_accent: data.preview_accent, active: data.active === "ACTIVE" }) }), "Tema marketplace dibuat.");
    form.reset();
  }
  async function recheck(transaction: AdminTransaction) {
    await act(transaction.reference, () => adminRequest(`/api/admin/transactions/${encodeURIComponent(transaction.reference)}/recheck`, { method: "POST" }), `Status ${transaction.reference} diperiksa ulang.`);
  }
  async function updateSetting(name: "maintenance" | "registration_enabled" | "payment_gateway_enabled", value: boolean) {
    await act(name, () => adminRequest("/api/admin/settings", { method: "PATCH", body: JSON.stringify({ [name]: value }) }), "Pengaturan sistem diperbarui.", "settings");
  }
  async function reviewAffiliate(affiliate: AdminAffiliate, status: "ACTIVE" | "REJECTED") {
    const action = status === "ACTIVE" ? "Setujui" : "Tolak";
    if (!window.confirm(`${action} pengajuan affiliate dari ${affiliate.email}?`)) return;
    await act(`affiliate-${affiliate.user_id}`, () => adminRequest("/api/admin/affiliates", { method: "PATCH", body: JSON.stringify({ user_id: affiliate.user_id, status }) }), `Pengajuan affiliate ${affiliate.email} ${status === "ACTIVE" ? "disetujui" : "ditolak"}.`);
  }
  async function reviewPayout(payout: AdminPayout, status: "PAID" | "REJECTED") {
    const action = status === "PAID" ? "Sudah ditransfer" : "Tolak";
    if (!window.confirm(`${action} pencairan ${currency(payout.amount)} untuk ${payout.name}?`)) return;
    await act(`payout-${payout.id}`, () => adminRequest(`/api/admin/affiliates/payouts/${payout.id}`, { method: "PATCH", body: JSON.stringify({ status }) }), `Permintaan pencairan ${payout.id} diperbarui.`);
  }
  async function saveAffiliateSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    await act("affiliate-settings", () => adminRequest("/api/admin/settings", { method: "PATCH", body: JSON.stringify({ affiliate_commission_percent: Number(values.affiliate_commission_percent), affiliate_minimum_payout: Number(values.affiliate_minimum_payout) }) }), "Pengaturan komisi affiliate diperbarui.", "settings");
  }
  async function setActive(type: "plans" | "themes", item: AdminPlan | AdminTheme) {
    const active = item.active !== 1;
    if (!active && !window.confirm(`Nonaktifkan "${item.name}"? Data historis tetap disimpan.`)) return;
    await act(item.id, () => adminRequest(`/api/admin/${type}/${item.id}`, { method: "PATCH", body: JSON.stringify({ active }) }), `${item.name} ${active ? "diaktifkan" : "dinonaktifkan"}.`);
  }
  async function updatePlan(event: FormEvent<HTMLFormElement>, plan: AdminPlan) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    const name = String(values.name ?? "").trim();
    const amount = Number(values.amount);
    const maxFiles = Number(values.max_files);
    const maxFileSizeMb = Number(values.max_file_size_mb);
    if (name.length < 2 || !Number.isInteger(amount) || amount < 0 || !Number.isInteger(maxFiles) || maxFiles < 0 || !Number.isInteger(maxFileSizeMb) || maxFileSizeMb < 1) {
      setError("Nama, harga, atau kuota paket tidak valid.");
      return;
    }
    await act(`plan-${plan.id}`, () => adminRequest(`/api/admin/plans/${plan.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name, amount, max_files: maxFiles, max_file_size_mb: maxFileSizeMb, status: String(values.status) }),
    }), `Paket ${plan.name} diperbarui.`);
  }
  async function editTheme(theme: AdminTheme) {
    const amountText = window.prompt(`Harga tema ${theme.name} dalam Rupiah (0 = gratis)`, String(theme.amount));
    if (amountText === null) return;
    const amount = Number(amountText);
    if (!Number.isInteger(amount) || amount < 0) {
      setError("Harga tema harus berupa bilangan Rupiah non-negatif.");
      return;
    }
    await act(theme.id, () => adminRequest(`/api/admin/themes/${theme.id}`, { method: "PATCH", body: JSON.stringify({ amount }) }), `Harga ${theme.name} diperbarui.`);
  }
  async function uploadPreview(event: FormEvent<HTMLFormElement>, theme: AdminTheme) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get("preview");
    if (!(file instanceof File) || file.size === 0) {
      setError("Pilih file PNG, JPEG, atau WebP terlebih dahulu.");
      return;
    }
    setBusy(`preview-${theme.id}`);
    setError("");
    try {
      const response = await fetch(`/api/admin/themes/${theme.id}/preview`, { method: "POST", body: new FormData(form), cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error?.message || "Upload preview gagal.");
      setNotice(`Preview ${theme.name} tersimpan.`);
      await load("themes");
    } catch (issue) { setError(issue instanceof Error ? issue.message : "Upload preview gagal."); }
    finally { setBusy(""); }
  }
  const isForbidden = error.includes("Akses admin");

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setError("");
    try {
      await adminRequest("/api/auth/logout", { method: "POST" });
      router.replace("/");
      router.refresh();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Gagal keluar dari akun.");
      setLoggingOut(false);
    }
  }

  return <div className="app-shell"><aside className="app-sidebar"><Link className="brand" href="/"><span className="brand-mark">m</span><span>mynote<span className="brand-light"> admin</span></span></Link><div className="workspace-label">ADMINISTRASI</div><nav className="side-nav" aria-label="Navigasi panel admin">{tabs.map((item) => <button key={item.id} className={tab === item.id ? "selected" : ""} onClick={() => switchTab(item.id)}><span className="nav-glyph">{item.glyph}</span>{item.label}</button>)}</nav><div className="sidebar-bottom"><Link className="quiet-link" href="/dashboard">← Kembali ke dashboard</Link></div></aside>
    <main className="app-main"><div className="app-top"><div className="crumb">Workspace <span>／</span> <b>Admin panel</b></div><div className="top-actions"><span className="status-pill"><i /> Akses terbatas</span><Link href="/dashboard">Dashboard pengguna ↗</Link></div></div><div className="page-head"><div><h1>{tabs.find((item) => item.id === tab)?.label}</h1><p>Kelola mynote Cloud dengan kontrol akses administrator.</p></div><div className="head-actions admin-head-actions"><button className="button button-outline button-small" disabled={loggingOut} onClick={() => void logout()}>{loggingOut ? "Keluar…" : "Keluar akun"}</button><button className="button button-outline button-small" onClick={() => void load(tab)}>↻ Muat ulang</button></div></div>
      {error && <div className="notice notice-error" role="alert" style={{ marginBottom: 14 }}>{error} {!isForbidden && <button className="quiet-link" onClick={() => void load()}>Coba lagi</button>}</div>}
      {notice && <div className="notice" role="status" style={{ marginBottom: 14 }}>{notice}</div>}
      {isForbidden ? <section className="panel panel-pad"><div className="empty-state"><strong>Akses admin diperlukan</strong><span>Akun ini tidak memiliki peran administrator.</span><Link className="button button-outline" href="/dashboard">Kembali ke dashboard</Link></div></section> : loading ? <div className="skeleton" style={{ height: 230 }} /> : null}
      {!loading && !isForbidden && tab === "overview" && summary && <><div className="admin-metrics"><div className="admin-card"><span>Total pengguna</span><strong>{summary.users.toLocaleString("id-ID")}</strong></div><div className="admin-card"><span>Langganan aktif</span><strong>{summary.active_subscriptions.toLocaleString("id-ID")}</strong></div><div className="admin-card"><span>Pendapatan sukses</span><strong>{currency(summary.revenue)}</strong></div><div className="admin-card"><span>Transaksi pending</span><strong>{summary.pending_transactions.toLocaleString("id-ID")}</strong></div></div><section className="panel panel-pad"><div className="panel-head"><div><div className="panel-title">Transaksi terbaru</div><div className="panel-subtitle">Status callback TriPay terbaru.</div></div><button className="quiet-link" onClick={() => switchTab("transactions")}>Semua transaksi →</button></div><div className="table-wrap"><table className="transaction-table"><thead><tr><th>REFERENCE / MERCHANT REF</th><th>JUMLAH</th><th>STATUS</th><th>TANGGAL</th></tr></thead><tbody>{summary.transactions.map((transaction) => <tr key={transaction.reference}><td><b>{transaction.reference}</b><br /><small>{transaction.merchant_ref}</small></td><td>{currency(transaction.amount)}</td><td><Badge status={transaction.status} /></td><td>{day(transaction.created_at)}</td></tr>)}</tbody></table></div></section></>}
      {!loading && !isForbidden && tab === "users" && <section className="panel panel-pad"><div className="panel-head"><div><div className="panel-title">Manajemen pengguna</div><div className="panel-subtitle">Maksimal 200 akun terbaru; perubahan langganan dicatat ke audit log.</div></div></div><div className="table-wrap"><table className="transaction-table"><thead><tr><th>PENGGUNA</th><th>PERAN / STATUS</th><th>PRO BERAKHIR</th><th>AKSI</th></tr></thead><tbody>{users.map((user) => <tr key={user.id}><td><b>{user.name}</b><br /><small>{user.email}</small></td><td>{user.role} · {user.status}</td><td>{user.subscription_ends_at ? day(user.subscription_ends_at) : "—"}</td><td><button className="quiet-link" disabled={busy === user.id} onClick={() => void setUserStatus(user)}>{user.status === "ACTIVE" ? "Nonaktifkan" : "Aktifkan"}</button>　<button className="quiet-link" disabled={busy === `sub-${user.id}`} onClick={() => void manageSubscription(user, "grant")}>+ 3 bln</button>　<button className="quiet-link" disabled={busy === `sub-${user.id}`} onClick={() => void manageSubscription(user, "revoke")}>Cabut Pro</button></td></tr>)}</tbody></table></div>{!users.length && <div className="empty-state"><strong>Belum ada pengguna</strong><span>Akun baru akan muncul di sini.</span></div>}</section>}
      {!loading && !isForbidden && tab === "plans" && <div className="stack">
        <section className="panel panel-pad">
          <div className="panel-title">Atur paket langganan</div>
          <div className="panel-subtitle">Harga bulanan dan kuota berkas dapat diubah dari panel ini.</div>
          <form className="admin-form" onSubmit={(event) => void createPlan(event)}>
            <div className="field"><label>Nama paket</label><input name="name" required minLength={2} placeholder="Pro Bulanan" /></div>
            <div className="field"><label>Harga per bulan (IDR; 0 = Free)</label><input name="amount" type="number" min={0} required placeholder="13000" /></div>
            <div className="field"><label>Maks. jumlah file</label><input name="max_files" type="number" min={0} max={1000000} defaultValue={1000} required /></div>
            <div className="field"><label>Maks. ukuran per file (MB)</label><input name="max_file_size_mb" type="number" min={1} max={10240} defaultValue={100} required /></div>
            <div className="field"><label>Status</label><select name="status" defaultValue="ACTIVE"><option value="ACTIVE">Aktif</option><option value="DRAFT">Draft</option></select></div>
            <button className="button button-primary" disabled={busy === "new-plan"}>Tambah paket</button>
          </form>
        </section>
        <section className="panel panel-pad">
          <div className="panel-title">Paket &amp; kuota</div>
          {plans.map((plan) => <div className="plan-admin-row" key={plan.id}>
            <form className="admin-form plan-edit-form" onSubmit={(event) => void updatePlan(event, plan)}>
              <div className="field"><label>Nama paket</label><input name="name" minLength={2} maxLength={80} defaultValue={plan.name} required /></div>
              <div className="field"><label>Harga per bulan (IDR)</label><input name="amount" type="number" min={0} max={100000000} defaultValue={plan.amount} readOnly={Boolean(plan.is_free)} required /></div>
              <div className="field"><label>Maks. jumlah file</label><input name="max_files" type="number" min={0} max={1000000} defaultValue={plan.max_files} required /></div>
              <div className="field"><label>Maks. ukuran per file (MB)</label><input name="max_file_size_mb" type="number" min={1} max={10240} defaultValue={plan.max_file_size_mb} required /></div>
              <div className="field"><label>Status</label>{plan.is_free ? <><input type="hidden" name="status" value="ACTIVE" /><input value="ACTIVE" readOnly aria-label="Status paket Free" /></> : <select name="status" defaultValue={plan.status}><option value="ACTIVE">ACTIVE</option><option value="DRAFT">DRAFT</option></select>}</div>
              <button className="button button-outline button-small" disabled={busy === `plan-${plan.id}`}>{busy === `plan-${plan.id}` ? "Menyimpan…" : "Simpan paket"}</button>
            </form>
          </div>)}
          {!plans.length && <div className="empty-state"><strong>Belum ada paket</strong><span>Tambahkan paket untuk mengatur harga dan kuota.</span></div>}
        </section>
      </div>}
      {!loading && !isForbidden && tab === "storage-addons" && <div className="stack">
        <section className="panel panel-pad">
          <div className="panel-title">Tambah add-on penyimpanan</div>
          <div className="panel-subtitle">Add-on menambah jumlah file dan kapasitas cloud di atas kuota paket dasar.</div>
          {!addonGatewayEnabled && <div className="notice" style={{ marginTop: 12 }}>Payment gateway nonaktif: pembelian add-on berbayar terkunci selama Mode Gratis. Paket tetap tersimpan dan bisa dibeli setelah gateway diaktifkan.</div>}
          <form className="admin-form storage-addon-form" onSubmit={(event) => void createStorageAddon(event)}>
            <div className="field"><label>Nama</label><input name="name" required minLength={2} placeholder="+50 File / +1 GB" /></div>
            <div className="field"><label>Tambahan file</label><input name="extra_files" type="number" min={0} max={1000000} defaultValue={50} required /></div>
            <div className="field"><label>Tambahan penyimpanan (MB)</label><input name="extra_storage_mb" type="number" min={0} max={10000000} defaultValue={1024} required /></div>
            <div className="field"><label>Maks. ukuran file (MB)</label><input name="max_file_size_mb" type="number" min={1} max={10240} defaultValue={100} required /></div>
            <div className="field"><label>Harga (IDR)</label><input name="price_idr" type="number" min={1} max={100000000} defaultValue={5000} required /></div>
            <div className="field"><label>Tipe tagihan</label><select name="billing_type" defaultValue="MONTHLY"><option value="MONTHLY">Bulanan (30 hari)</option><option value="ONE_TIME">Satu kali</option></select></div>
            <div className="field"><label>Status</label><select name="active" defaultValue="ACTIVE"><option value="ACTIVE">Aktif</option><option value="DRAFT">Draft/nonaktif</option></select></div>
            <button className="button button-primary" disabled={busy === "new-storage-addon"}>{busy === "new-storage-addon" ? "Menyimpan…" : "Tambah add-on"}</button>
          </form>
        </section>
        <section className="panel panel-pad">
          <div className="panel-title">Add-on penyimpanan</div>
          {storageAddons.map((addon) => <div className="plan-admin-row" key={addon.id}>
            <form className="admin-form storage-addon-edit-form" onSubmit={(event) => void updateStorageAddon(event, addon)}>
              <div className="field"><label>Nama</label><input name="name" defaultValue={addon.name} minLength={2} maxLength={80} required /></div>
              <div className="field"><label>Tambahan file</label><input name="extra_files" type="number" min={0} max={1000000} defaultValue={addon.extra_files} required /></div>
              <div className="field"><label>Tambahan penyimpanan (MB)</label><input name="extra_storage_mb" type="number" min={0} max={10000000} defaultValue={addon.extra_storage_mb} required /></div>
              <div className="field"><label>Maks. ukuran file (MB)</label><input name="max_file_size_mb" type="number" min={1} max={10240} defaultValue={addon.max_file_size_mb} required /></div>
              <div className="field"><label>Harga (IDR)</label><input name="price_idr" type="number" min={1} max={100000000} defaultValue={addon.price_idr} required /></div>
              <div className="field"><label>Tipe tagihan</label><select name="billing_type" defaultValue={addon.billing_type}><option value="MONTHLY">Bulanan</option><option value="ONE_TIME">Satu kali</option></select></div>
              <div className="field"><label>Status</label><select name="active" defaultValue={addon.active ? "ACTIVE" : "DRAFT"}><option value="ACTIVE">Aktif</option><option value="DRAFT">Draft/nonaktif</option></select></div>
              <button className="button button-outline button-small" disabled={busy === `storage-addon-${addon.id}`}>{busy === `storage-addon-${addon.id}` ? "Menyimpan…" : "Simpan add-on"}</button>
              {addon.active === 1 && <button className="quiet-link" type="button" disabled={busy === `storage-addon-${addon.id}`} onClick={() => void removeStorageAddon(addon)}>Arsipkan</button>}
            </form>
            <div className="panel-subtitle">{currency(addon.price_idr)} · {addon.billing_type === "MONTHLY" ? "per 30 hari" : "sekali bayar"} · {addon.active ? "Aktif" : "Draft/nonaktif"}</div>
          </div>)}
          {!storageAddons.length && <div className="empty-state"><strong>Belum ada add-on</strong><span>Buat paket tambahan untuk meningkatkan kuota akun.</span></div>}
        </section>
      </div>}
      {!loading && !isForbidden && tab === "themes" && <div className="stack"><section className="panel panel-pad"><div className="panel-title">Tambah tema</div><form className="admin-form theme-admin-form" onSubmit={(event) => void createTheme(event)}><div className="field"><label>Nama</label><input name="name" required minLength={2} placeholder="Moss & Paper" /></div><div className="field"><label>Deskripsi</label><input name="description" placeholder="Hangat dan tenang" /></div><div className="field"><label>Harga (IDR; 0 = gratis)</label><input name="amount" type="number" min={0} defaultValue={0} required /></div><div className="field"><label>Latar editor</label><input name="preview_bg" type="color" defaultValue="#e5f6fd" /></div><div className="field"><label>Sidebar</label><input name="preview_side" type="color" defaultValue="#f2fbff" /></div><div className="field"><label>Aksen pin</label><input name="preview_accent" type="color" defaultValue="#39d987" /></div><div className="field"><label>Status</label><select name="active" defaultValue="ACTIVE"><option value="ACTIVE">Aktif</option><option value="DRAFT">Draft</option></select></div><button className="button button-primary" disabled={busy === "new-theme"}>Buat tema</button></form></section><section className="panel panel-pad"><div className="panel-title">Tema marketplace</div>{themes.map((theme) => <div className="theme-admin-row" key={theme.id}>{theme.preview_url ? <Image className="theme-upload-preview" src={theme.preview_url} alt={`Preview ${theme.name}`} width={64} height={48} unoptimized /> : <div className="list-icon" style={{ background: theme.preview_bg, color: theme.preview_accent }}>◈</div>}<div className="list-main"><b>{theme.name}</b><small>{theme.active ? "Aktif" : "Draft/nonaktif"} · {theme.amount ? currency(theme.amount) : "Gratis"} · {theme.description}</small><form className="preview-upload" onSubmit={(event) => void uploadPreview(event, theme)}><input type="file" name="preview" accept="image/png,image/jpeg,image/webp" aria-label={`Unggah preview ${theme.name}`} required /><button className="quiet-link" disabled={busy === `preview-${theme.id}`}>{busy === `preview-${theme.id}` ? "Mengunggah…" : "Unggah preview"}</button></form></div><button className="quiet-link" onClick={() => void editTheme(theme)}>Ubah harga</button><button className="quiet-link" onClick={() => void setActive("themes", theme)}>{theme.active ? "Nonaktifkan" : "Aktifkan"}</button></div>)}{!themes.length && <div className="empty-state"><strong>Belum ada tema</strong><span>Tambahkan tema dan token warnanya untuk membuat pratinjau.</span></div>}</section></div>}
      {!loading && !isForbidden && tab === "transactions" && <section className="panel panel-pad"><div className="panel-head"><div><div className="panel-title">Transaksi TriPay</div><div className="panel-subtitle">Filter status, periksa reference, dan sinkronkan status langsung dari TriPay.</div></div><select aria-label="Filter status" className="admin-filter" onChange={async (event) => { const status = event.target.value; try { const result = await adminRequest<{ transactions: AdminTransaction[] }>(`/api/admin/transactions${status ? `?status=${status}` : ""}`); setTransactions(result.transactions); } catch (issue) { setError(issue instanceof Error ? issue.message : "Filter gagal."); } }}><option value="">Semua status</option><option value="PENDING">PENDING</option><option value="PAID">PAID</option><option value="EXPIRED">EXPIRED</option><option value="FAILED">FAILED</option></select></div><div className="table-wrap"><table className="transaction-table"><thead><tr><th>REFERENCE / MERCHANT_REF</th><th>PELANGGAN</th><th>JUMLAH</th><th>STATUS</th><th>AKSI</th></tr></thead><tbody>{transactions.map((transaction) => <tr key={transaction.reference}><td><b>{transaction.reference}</b><br /><small>{transaction.merchant_ref}</small></td><td>{transaction.email}</td><td>{currency(transaction.amount)}</td><td><Badge status={transaction.status} /></td><td>{transaction.status === "PENDING" && <button className="quiet-link" disabled={busy === transaction.reference} onClick={() => void recheck(transaction)}>{busy === transaction.reference ? "Mengecek…" : "Re-check"}</button>}</td></tr>)}</tbody></table></div>{!transactions.length && <div className="empty-state"><strong>Belum ada transaksi</strong><span>Transaksi TriPay akan muncul setelah checkout pertama.</span></div>}</section>}
      {!loading && !isForbidden && tab === "affiliates" && <div className="stack"><section className="panel panel-pad"><div className="panel-head"><div><div className="panel-title">Pengajuan affiliate</div><div className="panel-subtitle">Setujui atau tolak pendaftar program affiliate.</div></div></div>{affiliates.filter((affiliate) => affiliate.status === "PENDING").map((affiliate) => <div className="device-row" key={affiliate.user_id}><div className="device-name"><b>{affiliate.name} · {affiliate.email}</b><small>Diajukan {day(affiliate.created_at)}</small></div><button className="quiet-link" disabled={busy === `affiliate-${affiliate.user_id}`} onClick={() => void reviewAffiliate(affiliate, "ACTIVE")}>Setujui</button><button className="quiet-link" disabled={busy === `affiliate-${affiliate.user_id}`} onClick={() => void reviewAffiliate(affiliate, "REJECTED")}>Tolak</button></div>)}{!affiliates.some((affiliate) => affiliate.status === "PENDING") && <div className="empty-state"><span>Tidak ada pengajuan yang menunggu.</span></div>}</section>
        <section className="panel panel-pad"><div className="panel-title">Affiliate aktif</div><div className="table-wrap"><table className="transaction-table"><thead><tr><th>AFILIASI</th><th>KODE</th><th>REFERRAL BERHASIL</th><th>KOMISI TERKUMPUL</th></tr></thead><tbody>{affiliates.filter((affiliate) => affiliate.status === "ACTIVE").map((affiliate) => <tr key={affiliate.user_id}><td>{affiliate.name}<br /><small>{affiliate.email}</small></td><td className="tabular-nums">{affiliate.code}</td><td>{affiliate.paid_referrals}</td><td>{currency(affiliate.total_earned)}</td></tr>)}</tbody></table></div>{!affiliates.some((affiliate) => affiliate.status === "ACTIVE") && <div className="empty-state"><span>Belum ada affiliate aktif.</span></div>}</section>
        <section className="panel panel-pad"><div className="panel-title">Permintaan pencairan</div><div className="table-wrap"><table className="transaction-table"><thead><tr><th>AFILIASI</th><th>JUMLAH</th><th>TUJUAN TRANSFER</th><th>STATUS</th><th>AKSI</th></tr></thead><tbody>{payouts.map((payout) => <tr key={payout.id}><td>{payout.name}<br /><small>{payout.email}</small></td><td>{currency(payout.amount)}</td><td>{payout.bank_name} · {payout.account_number}<br /><small>{payout.account_holder}</small></td><td><span className={`status-badge status-${payout.status.toLowerCase()}`}>{payout.status === "PAID" ? "DIBAYAR" : payout.status === "PENDING" ? "MENUNGGU" : "DITOLAK"}</span></td><td>{payout.status === "PENDING" && <><button className="quiet-link" disabled={busy === `payout-${payout.id}`} onClick={() => void reviewPayout(payout, "PAID")}>Tandai dibayar</button>　<button className="quiet-link" disabled={busy === `payout-${payout.id}`} onClick={() => void reviewPayout(payout, "REJECTED")}>Tolak</button></>}</td></tr>)}</tbody></table></div>{!payouts.length && <div className="empty-state"><span>Belum ada permintaan pencairan.</span></div>}</section></div>}
      {!loading && !isForbidden && tab === "settings" && settings && <div className="stack"><section className="panel panel-pad"><div className="panel-title">Pengaturan sistem</div><div className="panel-subtitle">Perubahan penting dicatat ke audit log.</div><div className="settings-row"><div><b>Mode maintenance</b><small>Aktifkan saat pemeliharaan; status tersimpan di pengaturan sistem.</small></div><button className={`toggle ${settings.maintenance ? "on" : ""}`} role="switch" aria-checked={settings.maintenance} onClick={() => void updateSetting("maintenance", !settings.maintenance)}><i /></button></div><div className="settings-row"><div><b>Pendaftaran pengguna</b><small>Izinkan pengguna baru membuat akun.</small></div><button className={`toggle ${settings.registration_enabled ? "on" : ""}`} role="switch" aria-checked={settings.registration_enabled} onClick={() => void updateSetting("registration_enabled", !settings.registration_enabled)}><i /></button></div><div className="settings-row"><div><b>Payment gateway</b><small>{settings.payment_gateway_enabled ? "Mode berbayar aktif; checkout memakai harga dan kuota paket." : "Mode Gratis aktif; harga Pro disimpan tetapi pembayaran dinonaktifkan."}</small></div><button className={`toggle ${settings.payment_gateway_enabled ? "on" : ""}`} role="switch" aria-checked={settings.payment_gateway_enabled} onClick={() => void updateSetting("payment_gateway_enabled", !settings.payment_gateway_enabled)}><i /></button></div><div className="admin-config"><div><span>Mode efektif</span><b>{settings.effective_mode}</b></div><div><span>TriPay mode</span><b>{settings.tripay_mode}</b></div><div><span>Merchant code</span><b>{settings.tripay_merchant_code || "Belum diisi"}</b></div><div><span>Kredensial gateway</span><b>{settings.tripay_configured ? "Terkonfigurasi" : "Belum lengkap"}</b></div><p>API key dan private key hanya dibaca dari environment, tidak pernah ditampilkan atau disimpan di database.</p></div></section>
        <section className="panel panel-pad"><div className="panel-title">Komisi affiliate</div><div className="panel-subtitle">Komisi dihitung dari jumlah pembayaran langganan yang berhasil. Pengaturan baru berlaku untuk checkout selanjutnya.</div><form className="admin-form" onSubmit={(event) => void saveAffiliateSettings(event)}><div className="field"><label htmlFor="affiliate-percent">Komisi (%)</label><input id="affiliate-percent" name="affiliate_commission_percent" type="number" min={0} max={50} defaultValue={settings.affiliate_commission_percent} required /></div><div className="field"><label htmlFor="affiliate-minimum">Minimum pencairan (IDR)</label><input id="affiliate-minimum" name="affiliate_minimum_payout" type="number" min={1} max={100000000} defaultValue={settings.affiliate_minimum_payout} required /></div><button className="button button-primary" disabled={busy === "affiliate-settings"}>Simpan pengaturan affiliate</button></form></section></div>}
    </main>
  </div>;
}
