"use client";

import Link from "next/link";
import NoteAppPreview from "@/components/NoteAppPreview";
import CloudNotesEditor from "@/components/CloudNotesEditor";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

type User = { id: string; email: string; name: string; role: "USER" | "ADMIN" };
type Plan = { id: string; name: string; amount: number };
type CloudFile = { id: string; name: string; content_type: string; size_bytes: number; created_at: string };
type FileQuota = {
  count: number;
  max_files: number;
  max_file_size_mb: number;
  is_free: boolean;
  base_max_files: number;
  addon_files: number;
  base_storage_mb: number;
  addon_storage_mb: number;
  storage_mb: number;
  used_storage_bytes: number;
};
type StorageAddon = { id: string; name: string; extra_files: number; extra_storage_mb: number; max_file_size_mb: number; price_idr: number; billing_type: "MONTHLY" | "ONE_TIME" };
type UserStorageAddon = { id: string; addon_id: string; status: "PENDING" | "ACTIVE" | "EXPIRED"; expires_at: string | null; created_at: string; billing_type: "MONTHLY" | "ONE_TIME"; extra_files: number; extra_storage_mb: number; max_file_size_mb: number };
type Theme = { id: string; name: string; description: string; amount: number; preview_bg: string; preview_side: string; preview_accent: string; owned: number; is_active: number };
type Device = { id: string; name: string; last_seen_at: string; created_at: string };
type Transaction = { reference: string; merchant_ref: string; amount: number; status: "PAID" | "PENDING" | "EXPIRED" | "FAILED"; payment_method: string; created_at: string };
type Account = { user: User; subscription: { status: string; ends_at: string; plan_name: string | null } | null; effective_mode: "FREE_MODE" | "PAID_MODE"; devices: Device[]; themes: Theme[]; transactions: Transaction[]; plans: Plan[]; notes: { count: number; quota_bytes: number; used_bytes: number; last_sync_at: string | null }; files: FileQuota; storage_addons: { available: StorageAddon[]; owned: UserStorageAddon[] } };
type Affiliate = {
  affiliate: { code: string; status: "PENDING" | "ACTIVE" | "REJECTED"; created_at: string } | null;
  commission_percent: number;
  minimum_payout: number;
  balance: number;
  total_earned: number;
  successful_payments: number;
  referral_url: string | null;
  commission_history: { transaction_reference: string; amount: number; rate: number; created_at: string; order_amount: number }[];
  payouts: { id: string; amount: number; bank_name: string; account_number: string; account_holder: string; status: "PENDING" | "PAID" | "REJECTED"; created_at: string; reviewed_at: string | null }[];
};
type Tab = "overview" | "devices" | "themes" | "notes" | "files" | "sync" | "billing" | "profile" | "affiliate";
type PairingQrPayload = { type: "mynote_pair"; pairing_code: string; expires_at: string };
type QRDetection = { rawValue: string };
type QRDetector = { detect(source: HTMLVideoElement): Promise<QRDetection[]> };
type BarcodeDetectorWindow = Window & { BarcodeDetector?: new (options: { formats: string[] }) => QRDetector };

const navigation: { id: Tab; label: string; glyph: string }[] = [
  { id: "overview", label: "Ringkasan", glyph: "⌂" },
  { id: "devices", label: "Perangkat", glyph: "▣" },
  { id: "themes", label: "Theme marketplace", glyph: "◈" },
  { id: "notes", label: "Catatan", glyph: "✎" },
  { id: "files", label: "Berkas cloud", glyph: "↥" },
  { id: "sync", label: "Cloud sync", glyph: "↻" },
  { id: "billing", label: "Langganan & tagihan", glyph: "▤" },
  { id: "affiliate", label: "Affiliate", glyph: "↗" },
  { id: "profile", label: "Profil", glyph: "◉" },
];

function rupiah(amount: number) {
  return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(amount);
}
function dateLabel(value: string) {
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
}
function fileSizeLabel(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
function storageCapacityLabel(megabytes: number) {
  return megabytes >= 1024 ? `${(megabytes / 1024).toLocaleString("id-ID", { maximumFractionDigits: 1 })} GB` : `${megabytes.toLocaleString("id-ID")} MB`;
}
function statusLabel(status: Transaction["status"]) {
  return status === "PAID" ? "LUNAS" : status === "PENDING" ? "MENUNGGU" : status === "EXPIRED" ? "KEDALUWARSA" : "GAGAL";
}
async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...init?.headers }, cache: "no-store" });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const failure = new Error(body?.error?.message || "Permintaan gagal. Coba lagi.") as Error & { code?: string };
    failure.code = body?.error?.code;
    throw failure;
  }
  return body as T;
}
function parsePairingQr(value: string): PairingQrPayload | null {
  try {
    const payload = JSON.parse(value) as Partial<PairingQrPayload>;
    if (payload.type !== "mynote_pair" || typeof payload.pairing_code !== "string" ||
      !/^[A-F0-9]{12}$/.test(payload.pairing_code) || typeof payload.expires_at !== "string" ||
      !Number.isFinite(Date.parse(payload.expires_at))) return null;
    return payload as PairingQrPayload;
  } catch {
    return null;
  }
}

function ThemePreview({ theme }: { theme: Theme }) {
  return <div className="theme-preview"><NoteAppPreview compact theme={theme} /></div>;
}

function TransactionStatus({ status }: { status: Transaction["status"] }) {
  return <span className={`status-badge status-${status.toLowerCase()}`}>{statusLabel(status)}</span>;
}

export default function DashboardPage() {
  const router = useRouter();
  const [account, setAccount] = useState<Account | null>(null);
  const [cloudFiles, setCloudFiles] = useState<CloudFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [fileBusy, setFileBusy] = useState("");
  const [fileLimitReached, setFileLimitReached] = useState(false);
  const [tab, setTab] = useState<Tab>("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState("");
  const [busy, setBusy] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("QRIS");
  const [subscriptionMonths, setSubscriptionMonths] = useState(1);
  const [affiliateInfo, setAffiliateInfo] = useState<Affiliate | null>(null);
  const [affiliateLoading, setAffiliateLoading] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const claimInProgress = useRef(false);

  const loadAccount = useCallback(async () => {
    setError("");
    try {
      const data = await requestJson<Account>("/api/account");
      setAccount(data);
    } catch (issue) {
      const message = issue instanceof Error ? issue.message : "Gagal memuat akun.";
      if (message.includes("Masuk")) {
        router.replace("/login?next=/dashboard");
        return;
      }
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [router]);
  const loadCloudFiles = useCallback(async () => {
    setFilesLoading(true);
    try {
      const result = await requestJson<{ files: CloudFile[]; quota: FileQuota }>("/api/cloud/files");
      setCloudFiles(result.files);
      setAccount((current) => current ? { ...current, files: result.quota } : current);
      setFileLimitReached(result.quota.count >= result.quota.max_files);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Berkas cloud gagal dimuat.");
    } finally {
      setFilesLoading(false);
    }
  }, []);
  const loadAffiliate = useCallback(async () => {
    setAffiliateLoading(true);
    try {
      setAffiliateInfo(await requestJson<Affiliate>("/api/affiliates"));
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Data affiliate gagal dimuat.");
    } finally {
      setAffiliateLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadAccount(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadAccount]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!account || !new URLSearchParams(window.location.search).has("payment")) return;
    const pending = account.transactions.find((transaction) => transaction.status === "PENDING");
    if (!pending) {
      window.history.replaceState({}, "", "/dashboard");
      return;
    }
    let attempts = 0;
    let checking = false;
    const poll = window.setInterval(async () => {
      if (checking) return;
      checking = true;
      attempts += 1;
      try {
        const result = await requestJson<{ transaction: { status: Transaction["status"] } }>(`/api/billing/transactions/${encodeURIComponent(pending.reference)}`);
        if (result.transaction.status !== "PENDING") {
          window.clearInterval(poll);
          window.history.replaceState({}, "", "/dashboard");
          setNotice(`Status pembayaran diperbarui: ${statusLabel(result.transaction.status)}.`);
          await loadAccount();
        } else if (attempts >= 24) {
          window.clearInterval(poll);
          window.history.replaceState({}, "", "/dashboard");
          setNotice("Pembayaran masih menunggu konfirmasi TriPay. Status bisa diperiksa kembali dari riwayat transaksi.");
        }
      } catch {
        if (attempts >= 24) window.clearInterval(poll);
      } finally { checking = false; }
    }, 2500);
    return () => window.clearInterval(poll);
  }, [account, loadAccount]);

  const activeSubscription = Boolean(account?.subscription && account.subscription.status === "ACTIVE" && new Date(account.subscription.ends_at) > new Date());
  const cloudAccess = account?.effective_mode === "FREE_MODE" || activeSubscription;
  const usedPercent = useMemo(() => account ? Math.min(100, Math.round(account.notes.used_bytes / account.notes.quota_bytes * 100)) : 0, [account]);
  const filePercent = useMemo(() => account?.files.max_files ? Math.min(100, Math.round(account.files.count / account.files.max_files * 100)) : 0, [account]);
  const initials = account?.user.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() ?? "M";
  function selectTab(next: Tab) {
    setTab(next);
    setError("");
    if (next === "affiliate") void loadAffiliate();
    if (next === "files") void loadCloudFiles();
  }

  async function logout() {
    try {
      await requestJson("/api/auth/logout", { method: "POST" });
      router.replace("/");
      router.refresh();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Gagal keluar dari akun.");
    }
  }
  async function uploadCloudFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!account) return;
    const form = event.currentTarget;
    const file = new FormData(form).get("file");
    if (!(file instanceof File)) {
      setError("Pilih berkas yang ingin diunggah.");
      return;
    }
    if (file.size > account.files.max_file_size_mb * 1024 * 1024) {
      setError(`Ukuran berkas melebihi batas ${account.files.max_file_size_mb} MB per file.`);
      return;
    }
    if (account.files.count >= account.files.max_files) {
      setFileLimitReached(true);
      setError(`Kuota paket ${account.files.is_free ? "Free" : "Pro"} sudah penuh (${account.files.count}/${account.files.max_files} file). Hapus berkas lama${account.files.is_free ? " atau upgrade ke Pro" : ""}.`);
      return;
    }
    setFileBusy("upload");
    setError("");
    try {
      const response = await fetch("/api/cloud/files", { method: "POST", body: new FormData(form), cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const failure = new Error(body?.error?.message || "Berkas gagal diunggah.") as Error & { code?: string };
        failure.code = body?.error?.code;
        throw failure;
      }
      form.reset();
      setNotice(`${file.name} berhasil diunggah.`);
      await Promise.all([loadCloudFiles(), loadAccount()]);
    } catch (issue) {
      if (issue instanceof Error && "code" in issue && issue.code === "FILE_QUOTA_EXCEEDED") setFileLimitReached(true);
      setError(issue instanceof Error ? issue.message : "Berkas gagal diunggah.");
    } finally {
      setFileBusy("");
    }
  }
  async function deleteCloudFile(file: CloudFile) {
    if (!window.confirm(`Hapus berkas "${file.name}" dari cloud? Aksi ini tidak dapat dibatalkan.`)) return;
    setFileBusy(file.id);
    setError("");
    try {
      await requestJson(`/api/cloud/files/${file.id}`, { method: "DELETE" });
      setNotice(`${file.name} sudah dihapus.`);
      await Promise.all([loadCloudFiles(), loadAccount()]);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Berkas gagal dihapus.");
    } finally {
      setFileBusy("");
    }
  }
  async function applyForAffiliate() {
    setBusy("affiliate-apply");
    setError("");
    try {
      await requestJson("/api/affiliates", { method: "POST" });
      setNotice("Pengajuan affiliate terkirim dan menunggu persetujuan admin.");
      await loadAffiliate();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Pengajuan affiliate gagal.");
    } finally {
      setBusy("");
    }
  }
  async function requestAffiliatePayout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form).entries());
    setBusy("affiliate-payout");
    setError("");
    try {
      await requestJson("/api/affiliates/payouts", {
        method: "POST",
        body: JSON.stringify({
          amount: Number(data.amount),
          bank_name: data.bank_name,
          account_number: data.account_number,
          account_holder: data.account_holder,
        }),
      });
      form.reset();
      setNotice("Permintaan pencairan terkirim untuk ditinjau admin.");
      await loadAffiliate();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Permintaan pencairan gagal.");
    } finally {
      setBusy("");
    }
  }
  async function copyAffiliateLink() {
    if (!affiliateInfo?.referral_url) return;
    try {
      await navigator.clipboard.writeText(affiliateInfo.referral_url);
      setNotice("Link affiliate disalin.");
    } catch {
      setError("Link tidak dapat disalin. Salin alamat link secara manual.");
    }
  }
  const claimPairingCode = useCallback(async (payload: PairingQrPayload) => {
    if (claimInProgress.current) return;
    claimInProgress.current = true;
    setBusy("pairing-claim");
    try {
      if (Date.parse(payload.expires_at) <= Date.now()) throw new Error("QR pairing sudah kedaluwarsa. Buat QR baru dari aplikasi desktop.");
      const result = await requestJson<{ device_name: string }>("/api/pairing/claim", {
        method: "POST",
        body: JSON.stringify({ pairing_code: payload.pairing_code }),
      });
      setScannerOpen(false);
      setScannerError("");
      setNotice(`Pairing ${result.device_name} disetujui. Aplikasi desktop akan tersambung otomatis.`);
      await loadAccount();
    } catch (issue) {
      setScannerOpen(false);
      setError(issue instanceof Error ? issue.message : "QR pairing tidak dapat dipasangkan.");
    } finally {
      claimInProgress.current = false;
      setBusy("");
    }
  }, [loadAccount]);

  useEffect(() => {
    if (!scannerOpen) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let scanTimer = 0;
    let detecting = false;
    const video = videoRef.current;

    async function startScanner() {
      const Detector = (window as BarcodeDetectorWindow).BarcodeDetector;
      if (!Detector) {
        setScannerError("Browser ini belum mendukung pemindaian QR. Coba Chrome atau Edge terbaru.");
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setScannerError("Kamera hanya tersedia melalui koneksi HTTPS. Buka aplikasi dengan alamat aman.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "environment" } });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        if (!video) throw new Error("Pratinjau kamera tidak tersedia.");
        video.srcObject = stream;
        await video.play();
        const detector = new Detector({ formats: ["qr_code"] });
        scanTimer = window.setInterval(async () => {
          if (detecting || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
          detecting = true;
          try {
            const [result] = await detector.detect(video);
            if (!result) return;
            const payload = parsePairingQr(result.rawValue);
            if (!payload) {
              setScannerError("QR tidak dikenali. Pindai QR pairing dari aplikasi mynote desktop.");
              setScannerOpen(false);
              return;
            }
            window.clearInterval(scanTimer);
            void claimPairingCode(payload);
          } catch {
            setScannerError("Pemindaian QR gagal. Coba arahkan kamera kembali ke QR.");
          } finally {
            detecting = false;
          }
        }, 250);
      } catch (issue) {
        setScannerError(issue instanceof Error && issue.name === "NotAllowedError"
          ? "Izin kamera ditolak. Izinkan akses kamera di browser lalu coba lagi."
          : "Kamera tidak dapat dibuka. Periksa kamera atau izin browser.");
      }
    }

    void startScanner();
    return () => {
      cancelled = true;
      window.clearInterval(scanTimer);
      stream?.getTracks().forEach((track) => track.stop());
      if (video) video.srcObject = null;
    };
  }, [scannerOpen, claimPairingCode]);
  async function revokeDevice(device: Device) {
    if (!window.confirm(`Cabut akses perangkat "${device.name}"? Perangkat ini harus dipasangkan ulang untuk sinkronisasi.`)) return;
    try {
      await requestJson(`/api/devices/${device.id}`, { method: "DELETE" });
      setNotice("Akses perangkat sudah dicabut.");
      await loadAccount();
    } catch (issue) { setError(issue instanceof Error ? issue.message : "Gagal mencabut perangkat."); }
  }
  async function buyPlan(plan: Plan) {
    const total = plan.amount * subscriptionMonths;
    if (!window.confirm(`Lanjutkan ke pembayaran ${subscriptionMonths} bulan ${plan.name} seharga ${rupiah(total)}?`)) return;
    setBusy(`plan-${plan.id}`);
    try {
      const result = await requestJson<{ checkout_url: string }>("/api/billing/checkout", {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ product_type: "PLAN", product_id: plan.id, method: paymentMethod, months: subscriptionMonths }),
      });
      window.location.assign(result.checkout_url);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Pembayaran tidak dapat dibuat.");
      setBusy("");
    }
  }
  async function buyStorageAddon(addon: StorageAddon) {
    if (account?.effective_mode === "FREE_MODE") {
      setError("Pembelian add-on terkunci selama Mode Gratis. Coba lagi setelah payment gateway diaktifkan.");
      return;
    }
    if (!window.confirm(`Beli add-on ${addon.name} seharga ${rupiah(addon.price_idr)}?`)) return;
    setBusy(`storage-addon-${addon.id}`);
    try {
      const result = await requestJson<{ checkout_url: string }>("/api/billing/checkout", {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ product_type: "STORAGE_ADDON", product_id: addon.id, method: paymentMethod }),
      });
      window.location.assign(result.checkout_url);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Checkout add-on tidak dapat dibuat.");
      setBusy("");
    }
  }
  async function chooseTheme(theme: Theme) {
    if (theme.owned) {
      try {
        await requestJson(`/api/themes/${theme.id}/activate`, { method: "POST" });
        setNotice(`${theme.name} menjadi tema aktif.`);
        await loadAccount();
      } catch (issue) { setError(issue instanceof Error ? issue.message : "Tema gagal diaktifkan."); }
      return;
    }
    if (theme.amount === 0) {
      try {
        await requestJson(`/api/themes/${theme.id}/install`, { method: "POST" });
        setNotice(`${theme.name} ditambahkan ke koleksimu.`);
        await loadAccount();
      } catch (issue) { setError(issue instanceof Error ? issue.message : "Tema gagal dipasang."); }
      return;
    }
    if (!window.confirm(`Beli tema ${theme.name} seharga ${rupiah(theme.amount)} melalui TriPay?`)) return;
    setBusy(theme.id);
    try {
      const result = await requestJson<{ checkout_url: string }>("/api/billing/checkout", {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ product_type: "THEME", product_id: theme.id, method: paymentMethod }),
      });
      window.location.assign(result.checkout_url);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Checkout tema gagal.");
      setBusy("");
    }
  }
  if (loading) return <div className="app-shell"><aside className="app-sidebar"><div className="brand"><span className="brand-mark">m</span><span>mynote<span className="brand-light"> cloud</span></span></div></aside><main className="app-main"><div className="skeleton" style={{ height: 110, marginTop: 40 }} /><div className="skeleton" style={{ height: 210, marginTop: 16 }} /></main></div>;
  if (!account) return <div className="auth-shell"><div className="auth-card"><h2>Belum bisa memuat akun</h2><p>{error || "Periksa koneksi lalu coba lagi."}</p><button className="button button-outline" onClick={() => { setLoading(true); void loadAccount(); }}>Coba lagi</button><div className="auth-foot"><Link href="/">Kembali ke beranda</Link></div></div></div>;

  const heading: Record<Tab, [string, string]> = {
    overview: ["Selamat datang kembali,", "Ruang catatanmu tersinkron dan siap dilanjutkan."],
    devices: ["Perangkat", "Kelola koneksi desktop dan kontrol akses akunmu."],
    themes: ["Theme marketplace", "Temukan suasana baru untuk ruang catatanmu."],
    notes: ["Catatan cloud", "Buka dan edit catatan tersinkron dengan dekripsi di browser."],
    files: ["Berkas cloud", "Simpan, unduh, dan kelola berkas cloud sesuai kuota paketmu."],
    sync: ["Cloud sync", "Status sinkronisasi dan metadata catatan yang tersimpan."],
    billing: ["Langganan & tagihan", "Paket mynote Pro dan riwayat pembayaran TriPay."],
    profile: ["Profil akun", "Informasi akun dan status langganan saat ini."],
    affiliate: ["Program affiliate", "Bagikan link langganan dan dapatkan komisi dari pembayaran berhasil."],
  };

  return <div className="app-shell">
    <aside className="app-sidebar">
      <Link className="brand" href="/"><span className="brand-mark">m</span><span>mynote<span className="brand-light"> cloud</span></span></Link>
      <div className="workspace-label">AKUN PRIBADI</div>
      <nav className="side-nav" aria-label="Navigasi dashboard">
        {navigation.map((item) => <button key={item.id} className={tab === item.id ? "selected" : ""} onClick={() => selectTab(item.id)}><span className="nav-glyph">{item.glyph}</span>{item.label}{item.id === "devices" && <span className="nav-count">{account.devices.length}</span>}</button>)}
        <button className="mobile-logout" onClick={() => void logout()}><span className="nav-glyph">↪</span>Keluar</button>
      </nav>
      <div className="sidebar-bottom">
        <div className="cloud-mini"><div className="cloud-mini-head"><span>Berkas cloud</span><span>{account.files.count}/{account.files.max_files}</span></div><div className="cloud-track"><i style={{ width: `${filePercent}%` }} /></div><p>Maks. {account.files.max_file_size_mb} MB/file</p></div>
        <div className="user-menu"><span className="avatar">{initials}</span><span><b>{account.user.name}</b><small>{account.effective_mode === "FREE_MODE" ? "Mode Gratis" : activeSubscription ? "mynote Pro" : "Paket Free"}</small></span><button className="logout" aria-label="Keluar dari akun" onClick={() => void logout()}>Keluar</button></div>
      </div>
    </aside>
    <main className="app-main">
      <div className="app-top"><div className="crumb">Workspace <span>／</span> <b>{navigation.find((item) => item.id === tab)?.label}</b></div><div className="top-actions"><span className="status-pill"><i /> {account.effective_mode === "FREE_MODE" ? "Mode Gratis" : activeSubscription ? "Pro aktif" : "Akun Free"}</span><span>{account.user.email}</span></div></div>
      <div className="page-head"><div><h1>{tab === "overview" ? `${heading[tab][0]} ${account.user.name.split(" ")[0]}.` : heading[tab][0]}</h1><p>{heading[tab][1]}</p></div><div className="head-actions">{account.user.role === "ADMIN" && <Link className="button button-outline" href="/admin">Admin panel ↗</Link>}{tab === "devices" && <button className="button button-primary button-small" disabled={Boolean(busy)} onClick={() => { setError(""); setScannerError(""); setScannerOpen((open) => !open); }}>{scannerOpen ? "Tutup pemindai" : "▦ Scan QR desktop"}</button>}</div></div>
      {error && <div className="notice notice-error" role="alert" style={{ marginBottom: 14 }}>{error} <button className="quiet-link" onClick={() => { setError(""); void loadAccount(); }}>Coba lagi</button></div>}
      {notice && <div className="notice" role="status" style={{ marginBottom: 14 }}>{notice}</div>}

      {tab === "overview" && <div className="dashboard-grid">
        <div className="stack">
          <section className="panel welcome-card"><div className="welcome-kicker">RUANG CATATANMU</div><h2>{cloudAccess ? "Semua ide, satu ruang." : "Mulai catat tanpa batas."}</h2><p>{account.effective_mode === "FREE_MODE" ? "Mode Gratis aktif: cloud sync dan fitur Pro tersedia tanpa pembayaran." : activeSubscription ? `Paket ${account.subscription?.plan_name ?? "Pro"} aktif hingga ${dateLabel(account.subscription!.ends_at)}. Sinkronisasi tersedia di semua perangkatmu.` : "Catatan tetap tersimpan lokal. Aktifkan Pro kapan saja untuk membawanya ke cloud."}</p>{!activeSubscription && account.effective_mode !== "FREE_MODE" && <button className="button button-primary" onClick={() => setTab("billing")}>Jelajahi mynote Pro <span>↗</span></button>}</section>
          <div className="metric-row"><div className="metric-card"><div className="metric-label">Catatan tersinkron</div><div className="metric-value">{account.notes.count}<small>catatan</small></div></div><div className="metric-card"><div className="metric-label">Perangkat terhubung</div><div className="metric-value">{account.devices.length}<small>aktif</small></div></div><div className="metric-card"><div className="metric-label">Tema koleksi</div><div className="metric-value">{account.themes.filter((theme) => theme.owned).length}<small>tema</small></div></div></div>
          <section className="panel panel-pad"><div className="panel-head"><div><div className="panel-title">Aktivitas pembayaran</div><div className="panel-subtitle">Transaksi terbaru di akunmu</div></div><button className="quiet-link" onClick={() => setTab("billing")}>Semua transaksi →</button></div>
            {account.transactions.length ? account.transactions.slice(0, 3).map((transaction) => <div className="list-row" key={transaction.reference}><div className="list-icon">↗</div><div className="list-main"><b className="tabular-nums">{transaction.reference}</b><small>{dateLabel(transaction.created_at)} · {transaction.payment_method}</small></div><div className="row-end">{rupiah(transaction.amount)}<div style={{ marginTop: 6, textAlign: "right" }}><TransactionStatus status={transaction.status} /></div></div></div>) : <div className="empty-state"><strong>Belum ada transaksi</strong><span>Riwayat pembayaran paket dan tema akan tampil di sini.</span></div>}
          </section>
        </div>
        <div className="stack">
          <section className="panel panel-pad"><div className="panel-head"><div><div className="panel-title">Status langganan</div><div className="panel-subtitle">Paket dan akses cloud saat ini</div></div><span className="status-pill"><i />{account.effective_mode === "FREE_MODE" ? "MODE GRATIS" : activeSubscription ? "AKTIF" : "FREE"}</span></div><div className="metric-value" style={{ marginTop: 22, fontSize: 19 }}>{account.effective_mode === "FREE_MODE" ? "Mode Gratis" : account.subscription?.plan_name ?? "Paket Free"}</div><div className="panel-subtitle" style={{ marginTop: 7 }}>{account.effective_mode === "FREE_MODE" ? "Fitur cloud tersedia tanpa langganan berbayar." : activeSubscription ? `Berakhir ${dateLabel(account.subscription!.ends_at)}` : "Sinkronisasi cloud memerlukan mynote Pro."}</div><button className="quiet-link" style={{ padding: "17px 0 0" }} onClick={() => setTab("billing")}>Lihat paket →</button></section>
          <section className="panel panel-pad"><div className="panel-head"><div><div className="panel-title">Perangkat aktif</div><div className="panel-subtitle">{account.devices.length} perangkat terhubung</div></div><button className="quiet-link" onClick={() => setTab("devices")}>Kelola →</button></div>
            {account.devices.length ? account.devices.slice(0, 3).map((device) => <div className="device-row" key={device.id}><div className="device-icon">▣</div><div className="device-name"><b>{device.name}</b><small>Aktif {dateLabel(device.last_seen_at)}</small></div><span className="device-state">Terhubung</span></div>) : <div className="empty-state"><strong>Belum ada perangkat</strong><span>Pasangkan aplikasi desktop untuk mulai sinkron.</span></div>}
          </section>
          <section className="panel panel-pad"><div className="panel-head"><div><div className="panel-title">Cloud sync</div><div className="panel-subtitle">Pemakaian ruang cloud</div></div><button className="quiet-link" onClick={() => setTab("sync")}>Detail →</button></div><div className="sync-preview"><div className="sync-line"><span>Kapasitas tersisa</span><b>{(100 - usedPercent).toFixed(0)}%</b></div><div className="sync-track"><i style={{ width: `${usedPercent}%` }} /></div></div></section>
          <section className="panel panel-pad"><div className="panel-head"><div><div className="panel-title">Berkas cloud</div><div className="panel-subtitle">Kuota paket {account.files.is_free ? "Free" : "Pro"}</div></div><button className="quiet-link" onClick={() => selectTab("files")}>Kelola →</button></div><div className="file-quota-metrics"><div className="metric-card"><div className="metric-label">Berkas tersimpan</div><div className="metric-value">{account.files.count} / {account.files.max_files}<small>file</small></div></div><div className="metric-card"><div className="metric-label">Batas per file</div><div className="metric-value">{account.files.max_file_size_mb}<small>MB</small></div></div></div></section>
        </div>
      </div>}

      {tab === "devices" && <div className="stack">
        <section className="panel panel-pad"><div className="panel-head"><div><div className="panel-title">Pasangkan aplikasi desktop</div><div className="panel-subtitle">Buka menu pairing di desktop, lalu pindai QR yang ditampilkan di sana.</div></div></div>
          {scannerOpen ? <div className="pairing-scanner"><video ref={videoRef} autoPlay muted playsInline aria-label="Kamera pemindai QR" /><div className="scanner-caption">Arahkan kamera ke QR pairing di aplikasi mynote desktop.</div>{scannerError && <div className="notice notice-error" role="alert">{scannerError}</div>}</div> : <div className="notice" style={{ marginTop: 14 }}>Kode pairing dibuat oleh aplikasi desktop dan berlaku selama 5 menit. Setelah QR terbaca, perangkat akan langsung disetujui untuk akun ini.</div>}
          {busy === "pairing-claim" && <div className="notice" role="status" style={{ marginTop: 12 }}>QR terbaca. Menghubungkan perangkat…</div>}
        </section>
        <section className="panel panel-pad"><div className="panel-head"><div><div className="panel-title">Perangkat terhubung</div><div className="panel-subtitle">Cabut perangkat yang tidak lagi kamu gunakan.</div></div><span className="pill">{account.devices.length} aktif</span></div>
          {account.devices.length ? account.devices.map((device) => <div className="device-row" key={device.id}><div className="device-icon">▣</div><div className="device-name"><b>{device.name}</b><small>Terakhir aktif {dateLabel(device.last_seen_at)} · Ditambahkan {dateLabel(device.created_at)}</small></div><span className="device-state">Aktif</span><button className="icon-button" title={`Cabut ${device.name}`} onClick={() => void revokeDevice(device)}>⋯</button></div>) : <div className="empty-state"><strong>Perangkat belum terhubung</strong><span>Hubungkan aplikasi desktop dengan QR pairing satu kali.</span></div>}
        </section>
        <section className="panel panel-pad"><div className="panel-title">Tentang keamanan perangkat</div><div className="panel-subtitle" style={{ lineHeight: 1.8 }}>Token perangkat disimpan dalam bentuk hash di server. Kamu dapat mencabut akses kapan saja; pairing berlaku selama 5 menit dan setiap kode hanya dapat ditukar satu kali.</div></section>
      </div>}

      {tab === "themes" && <div className="stack"><section className="panel panel-pad"><div className="panel-head"><div><div className="panel-title">Tema untuk ruangmu</div><div className="panel-subtitle">Pratinjau langsung dari jendela catatan mini.</div></div><span className="pill">{account.themes.length} tema</span></div>{account.effective_mode !== "FREE_MODE" && <div className="payment-method"><label htmlFor="theme-payment-method">Metode pembayaran</label><select id="theme-payment-method" className="admin-filter" value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}><option value="QRIS">QRIS</option><option value="BRIVA">Virtual account BRI</option><option value="BCAVA">Virtual account BCA</option><option value="DANA">DANA</option><option value="OVO">OVO</option></select></div>}
        {account.themes.length ? <div className="theme-grid" style={{ marginTop: 17 }}>{account.themes.map((theme) => <article className="theme-card" key={theme.id}><ThemePreview theme={theme} /><div className="theme-details"><div className="theme-name-row"><b>{theme.name}</b><span>{theme.is_active ? "AKTIF" : theme.owned ? "DIMILIKI" : theme.amount ? rupiah(theme.amount) : "GRATIS"}</span></div><p>{theme.description}</p><button className={`button ${theme.owned ? "button-outline" : "button-primary"}`} disabled={theme.is_active === 1 || busy === theme.id} onClick={() => void chooseTheme(theme)}>{theme.is_active ? "Tema aktif" : busy === theme.id ? "Memproses…" : theme.owned ? "Aktifkan tema" : theme.amount ? "Beli via TriPay" : "Pasang gratis"}</button></div></article>)}</div> : <div className="empty-state"><strong>Belum ada tema tersedia</strong><span>Marketplace akan menampilkan tema baru di sini.</span></div>}
      </section></div>}

      <CloudNotesEditor active={tab === "notes"} activeSubscription={cloudAccess} onSaved={() => { void loadAccount(); }} />

      {tab === "files" && <div className="stack">
        <section className="panel panel-pad">
          <div className="panel-head"><div><div className="panel-title">Kuota berkas</div><div className="panel-subtitle">Jumlah berkas dan ukuran maksimum per berkas.</div></div><span className="status-pill"><i />{account.files.is_free ? "FREE" : "PRO"}</span></div>
          <div className="file-quota-metrics">
            <div className="metric-card"><div className="metric-label">Berkas tersimpan</div><div className="metric-value">{account.files.count} / {account.files.max_files}<small>file</small></div></div>
            <div className="metric-card"><div className="metric-label">Batas per berkas</div><div className="metric-value">Maks. {account.files.max_file_size_mb}<small>MB/file</small></div></div>
          </div>
          <div className="storage-addon-summary">
            <div><span>Kuota file</span><strong>{account.files.base_max_files} + {account.files.addon_files} = {account.files.max_files} file</strong></div>
            <div><span>Kapasitas cloud</span><strong>{storageCapacityLabel(account.files.base_storage_mb)} + {storageCapacityLabel(account.files.addon_storage_mb)} = {storageCapacityLabel(account.files.storage_mb)}</strong></div>
            <div><span>Terpakai</span><strong>{fileSizeLabel(account.files.used_storage_bytes)} / {storageCapacityLabel(account.files.storage_mb)}</strong></div>
          </div>
          <form className="file-upload-form" onSubmit={(event) => void uploadCloudFile(event)}>
            <label htmlFor="cloud-file-upload">Pilih berkas</label>
            <input id="cloud-file-upload" name="file" type="file" required disabled={fileBusy === "upload"} />
            <button className="button button-primary" type="submit" disabled={fileBusy === "upload"}>{fileBusy === "upload" ? "Mengunggah…" : "Unggah berkas"}</button>
          </form>
          {fileLimitReached && account.files.is_free && <div className="notice file-upgrade-notice">Kuota Free sudah penuh. Berkas yang ada tetap bisa diunduh atau dihapus.<button className="button button-primary button-small" onClick={() => setTab("billing")}>Upgrade ke Pro <span aria-hidden>↗</span></button></div>}
          {fileLimitReached && !account.files.is_free && <div className="notice">Kuota paket sudah penuh. Hapus berkas yang tidak diperlukan untuk mengunggah lagi.</div>}
        </section>
        <section className="panel panel-pad">
          <div className="panel-head"><div><div className="panel-title">Add-on kapasitas penyimpanan</div><div className="panel-subtitle">Kuota aktif: paket dasar + kapasitas add-on yang sudah dibayar.</div></div>{account.effective_mode === "FREE_MODE" && <span className="status-badge status-pending">TERKUNCI</span>}</div>
          {account.effective_mode === "FREE_MODE" && <div className="notice" style={{ marginTop: 12 }}>Payment gateway nonaktif. Add-on berbayar tidak dapat dibeli saat Mode Gratis aktif.</div>}
          {account.storage_addons.owned.some((addon) => addon.status === "PENDING") && <div className="notice" style={{ marginTop: 12 }}>Pembayaran add-on sedang menunggu konfirmasi. Kuota tambahan aktif setelah pembayaran berhasil.</div>}
          {account.storage_addons.owned.some((addon) => addon.status === "ACTIVE") && <div className="storage-addon-active">
            <strong>Add-on aktif</strong>
            {account.storage_addons.owned.filter((addon) => addon.status === "ACTIVE").map((addon) => <div className="storage-addon-owned-row" key={addon.id}><span>+{addon.extra_files} file · +{storageCapacityLabel(addon.extra_storage_mb)} · maks. {addon.max_file_size_mb} MB/file</span><small>{addon.expires_at ? `Berakhir ${dateLabel(addon.expires_at)}` : "Sekali bayar · tanpa kedaluwarsa"}</small></div>)}
          </div>}
          <div className="storage-addon-grid">
            {account.storage_addons.available.map((addon) => <article className="storage-addon-card" key={addon.id}>
              {account.storage_addons.owned.some((owned) => owned.addon_id === addon.id && owned.status === "PENDING") && <span className="status-badge status-pending">PEMBAYARAN MENUNGGU</span>}
              <div className="storage-addon-card-head"><b>{addon.name}</b><span>{addon.billing_type === "MONTHLY" ? "BULANAN" : "SEKALI BAYAR"}</span></div>
              <div className="storage-addon-benefits"><span>+{addon.extra_files.toLocaleString("id-ID")} file</span><span>+{storageCapacityLabel(addon.extra_storage_mb)}</span><span>Maks. {addon.max_file_size_mb} MB/file</span></div>
              <div className="storage-addon-price">{rupiah(addon.price_idr)}<small>{addon.billing_type === "MONTHLY" ? " / 30 hari" : " sekali bayar"}</small></div>
              <button className={`button ${account.effective_mode === "FREE_MODE" ? "button-outline" : "button-primary"}`} disabled={busy === `storage-addon-${addon.id}` || account.effective_mode === "FREE_MODE" || account.storage_addons.owned.some((owned) => owned.addon_id === addon.id && owned.status === "PENDING")} onClick={() => void buyStorageAddon(addon)}>{account.effective_mode === "FREE_MODE" ? "Terkunci di Mode Gratis" : account.storage_addons.owned.some((owned) => owned.addon_id === addon.id && owned.status === "PENDING") ? "Menunggu pembayaran" : busy === `storage-addon-${addon.id}` ? "Membuka pembayaran…" : "Beli add-on"}</button>
            </article>)}
          </div>
          {!account.storage_addons.available.length && <div className="empty-state"><span>Belum ada add-on aktif untuk dibeli.</span></div>}
        </section>
        <section className="panel panel-pad">
          <div className="panel-head"><div><div className="panel-title">Berkas tersimpan</div><div className="panel-subtitle">{account.files.count} file di cloud</div></div><button className="quiet-link" onClick={() => void loadCloudFiles()}>↻ Muat ulang</button></div>
          {filesLoading ? <div className="skeleton" style={{ height: 110, marginTop: 16 }} /> : cloudFiles.length ? cloudFiles.map((file) => <div className="cloud-file-row" key={file.id}><div className="list-icon">↧</div><div className="list-main"><b>{file.name}</b><small>{fileSizeLabel(file.size_bytes)} · {dateLabel(file.created_at)}</small></div><a className="quiet-link" href={`/api/cloud/files/${file.id}`}>Unduh</a><button className="quiet-link" disabled={fileBusy === file.id} onClick={() => void deleteCloudFile(file)}>{fileBusy === file.id ? "Menghapus…" : "Hapus"}</button></div>) : <div className="empty-state"><strong>Belum ada berkas cloud</strong><span>Unggah berkas pertama untuk menyimpannya di akunmu.</span></div>}
        </section>
      </div>}

      {tab === "sync" && <div className="dashboard-grid"><div className="stack"><section className="panel panel-pad"><div className="panel-title">Status sinkronisasi</div><div className="panel-subtitle">Cloud sync tetap opsional; catatan lokal tidak dihapus saat offline.</div><div className="metric-row" style={{ marginTop: 17 }}><div className="metric-card"><div className="metric-label">Metadata catatan</div><div className="metric-value">{account.notes.count}</div></div><div className="metric-card"><div className="metric-label">Penggunaan cloud</div><div className="metric-value">{(account.notes.used_bytes / 1024 / 1024).toFixed(1)}<small>MB</small></div></div><div className="metric-card"><div className="metric-label">Sinkron terakhir</div><div className="metric-value" style={{ fontSize: 12 }}>{account.notes.last_sync_at ? dateLabel(account.notes.last_sync_at) : "Belum ada"}</div></div></div>{!cloudAccess && <div className="notice" style={{ marginTop: 16 }}>Langganan Pro aktif dibutuhkan untuk mengaktifkan API sync. <button className="quiet-link" onClick={() => setTab("billing")}>Lihat paket →</button></div>}</section>
          <section className="panel panel-pad"><div className="panel-title">Catatan tersinkron</div><div className="panel-subtitle">Catatan standar tersedia di editor web dengan enkripsi at-rest di server.</div><div className="empty-state"><span>{account.notes.count ? `${account.notes.count} catatan tersimpan; buka tab Catatan untuk membaca dan mengeditnya.` : "Belum ada catatan cloud. Hubungkan desktop dan aktifkan sinkronisasi."}</span></div><button className="quiet-link" onClick={() => setTab("notes")}>Buka editor →</button></section></div>
        <section className="panel panel-pad"><div className="panel-title">Aturan sinkronisasi</div><div className="list-row"><div className="list-main"><b>Version check</b><small>Konflik ditolak dengan HTTP 409 sebelum batch diterapkan.</small></div></div><div className="list-row"><div className="list-main"><b>Soft delete</b><small>deleted_at menjaga penghapusan ikut tersinkron.</small></div></div><div className="list-row"><div className="list-main"><b>Offline-first</b><small>Perubahan lokal tetap tersedia tanpa jaringan.</small></div></div></section></div>}

      {tab === "billing" && <div className="stack"><section className="panel panel-pad"><div className="panel-head"><div><div className="panel-title">{account.effective_mode === "FREE_MODE" ? "Paket mynote" : "Paket mynote Pro"}</div><div className="panel-subtitle">{account.effective_mode === "FREE_MODE" ? "Semua fitur tersedia dalam Mode Gratis." : "Harga per bulan; pilih sendiri lama berlangganan."}</div></div>{activeSubscription && account.effective_mode !== "FREE_MODE" && <span className="status-pill"><i />Aktif hingga {dateLabel(account.subscription!.ends_at)}</span>}</div>{account.effective_mode === "FREE_MODE" ? <div className="notice" style={{ marginTop: 14 }}>Mode Gratis aktif. Harga Pro tersimpan, tetapi checkout berbayar dinonaktifkan.</div> : <div className="payment-method"><label htmlFor="subscription-months">Durasi langganan</label><select id="subscription-months" className="admin-filter" value={subscriptionMonths} onChange={(event) => setSubscriptionMonths(Number(event.target.value))}>{Array.from({ length: 36 }, (_, index) => index + 1).map((month) => <option key={month} value={month}>{month} {month === 1 ? "bulan" : "bulan"}</option>)}</select><label htmlFor="plan-payment-method">Metode pembayaran TriPay</label><select id="plan-payment-method" className="admin-filter" value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}><option value="QRIS">QRIS</option><option value="BRIVA">Virtual account BRI</option><option value="BCAVA">Virtual account BCA</option><option value="DANA">DANA</option><option value="OVO">OVO</option></select></div>}<div className="theme-grid" style={{ marginTop: 17 }}>{account.plans.map((plan) => <article className="price-card" key={plan.id}><div className="price-name">{plan.name}</div><div className="price-value">{account.effective_mode === "FREE_MODE" ? "Gratis" : rupiah(plan.amount)}{account.effective_mode !== "FREE_MODE" && <small>/ bulan</small>}</div><p>{account.effective_mode === "FREE_MODE" ? "Akses gratis aktif." : <>{subscriptionMonths} bulan · Total <strong className="tabular-nums">{rupiah(plan.amount * subscriptionMonths)}</strong></>}</p><ul><li><span>✓</span> Cloud sync terenkripsi</li><li><span>✓</span> Perangkat tak terbatas</li><li><span>✓</span> Tema Pro</li></ul>{account.effective_mode === "FREE_MODE" ? <span className="status-pill"><i />Aktif gratis</span> : <button className="button button-primary" disabled={busy === `plan-${plan.id}`} onClick={() => void buyPlan(plan)}>{busy === `plan-${plan.id}` ? "Membuka TriPay…" : "Lanjutkan ke TriPay"} <span>↗</span></button>}</article>)}</div></section>
        <section className="panel panel-pad"><div className="panel-head"><div><div className="panel-title">Riwayat transaksi</div><div className="panel-subtitle">Pembayaran melalui QRIS, virtual account, atau e-wallet.</div></div></div>{account.transactions.length ? <div className="table-wrap"><table className="transaction-table"><thead><tr><th>REFERENCE</th><th>TANGGAL</th><th>METODE</th><th>JUMLAH</th><th>STATUS</th></tr></thead><tbody>{account.transactions.map((transaction) => <tr key={transaction.reference}><td className="tabular-nums">{transaction.reference}</td><td>{dateLabel(transaction.created_at)}</td><td>{transaction.payment_method}</td><td>{rupiah(transaction.amount)}</td><td><TransactionStatus status={transaction.status} /></td></tr>)}</tbody></table></div> : <div className="empty-state"><strong>Belum ada transaksi</strong><span>Transaksi TriPay akan tercatat di sini setelah checkout.</span></div>}</section>
      </div>}

      {tab === "profile" && <div className="dashboard-grid"><section className="panel panel-pad"><div className="panel-title">Informasi profil</div><div className="field"><label>Nama</label><input readOnly value={account.user.name} /></div><div className="field"><label>Email</label><input readOnly value={account.user.email} /></div><div className="field"><label>Peran</label><input readOnly value={account.user.role === "ADMIN" ? "Administrator" : "Pengguna"} /></div><div className="notice">Untuk mengubah kata sandi, gunakan tautan reset satu kali yang dikirim ke email akun. <Link className="quiet-link" href="/forgot-password">Reset kata sandi →</Link></div></section><section className="panel panel-pad"><div className="panel-title">Status langganan</div><div className="metric-value" style={{ marginTop: 17 }}>{account.effective_mode === "FREE_MODE" ? "Mode Gratis" : account.subscription?.plan_name ?? "Paket Free"}</div><div className="panel-subtitle" style={{ marginTop: 8 }}>{account.effective_mode === "FREE_MODE" ? "Fitur tersedia tanpa pembayaran." : activeSubscription ? `Aktif hingga ${dateLabel(account.subscription!.ends_at)}` : "Belum memiliki langganan aktif."}</div><button className="button button-outline" style={{ marginTop: 17 }} onClick={() => setTab("billing")}>Kelola paket</button></section></div>}

      {tab === "affiliate" && <div className="stack">
        {affiliateLoading ? <div className="skeleton" style={{ height: 190 }} /> : !affiliateInfo?.affiliate || affiliateInfo.affiliate.status === "REJECTED" ? <section className="panel panel-pad"><div className="panel-title">{affiliateInfo?.affiliate?.status === "REJECTED" ? "Pengajuan belum disetujui" : "Gabung program affiliate"}</div><div className="panel-subtitle" style={{ lineHeight: 1.8 }}>Bagikan link unik mynote. Setelah pengguna baru mendaftar melalui link dan membayar langganan, komisi {affiliateInfo?.commission_percent ?? 10}% akan dicatat ke saldo affiliate. Pencairan minimum {rupiah(affiliateInfo?.minimum_payout ?? 50000)}.</div><button className="button button-primary" style={{ marginTop: 16 }} disabled={busy === "affiliate-apply"} onClick={() => void applyForAffiliate()}>{busy === "affiliate-apply" ? "Mengirim…" : affiliateInfo?.affiliate?.status === "REJECTED" ? "Ajukan kembali" : "Ajukan menjadi affiliate"}</button></section> : affiliateInfo.affiliate.status === "PENDING" ? <section className="panel panel-pad"><div className="panel-head"><div><div className="panel-title">Pengajuan sedang ditinjau</div><div className="panel-subtitle">Link affiliate akan tersedia setelah admin menyetujui akunmu.</div></div><span className="status-badge status-pending">MENUNGGU</span></div></section> : <>
          <section className="panel panel-pad"><div className="panel-head"><div><div className="panel-title">Link affiliate kamu</div><div className="panel-subtitle">Komisi {affiliateInfo.commission_percent}% dari setiap pembayaran langganan yang berhasil melalui link ini.</div></div><span className="status-pill"><i />AKTIF</span></div><div className="affiliate-link-row"><input aria-label="Link affiliate" readOnly value={affiliateInfo.referral_url ?? ""} /><button className="button button-outline" onClick={() => void copyAffiliateLink()}>Salin link</button></div><div className="metric-row" style={{ marginTop: 16 }}><div className="metric-card"><div className="metric-label">Total komisi</div><div className="metric-value tabular-nums">{rupiah(affiliateInfo.total_earned)}</div></div><div className="metric-card"><div className="metric-label">Saldo tersedia</div><div className="metric-value tabular-nums">{rupiah(affiliateInfo.balance)}</div></div><div className="metric-card"><div className="metric-label">Pembayaran berhasil</div><div className="metric-value">{affiliateInfo.successful_payments}</div></div></div></section>
          <section className="panel panel-pad"><div className="panel-title">Ajukan pencairan</div><div className="panel-subtitle">Minimum {rupiah(affiliateInfo.minimum_payout)}. Admin memproses transfer secara manual.</div><form className="admin-form affiliate-payout-form" onSubmit={(event) => void requestAffiliatePayout(event)}><div className="field"><label htmlFor="payout-amount">Jumlah pencairan (IDR)</label><input id="payout-amount" name="amount" type="number" min={affiliateInfo.minimum_payout} max={affiliateInfo.balance} step={1} placeholder={String(affiliateInfo.minimum_payout)} required disabled={affiliateInfo.balance < affiliateInfo.minimum_payout} /></div><div className="field"><label htmlFor="payout-bank">Bank / e-wallet</label><input id="payout-bank" name="bank_name" minLength={2} maxLength={80} placeholder="Contoh: BCA" required disabled={affiliateInfo.balance < affiliateInfo.minimum_payout} /></div><div className="field"><label htmlFor="payout-account">Nomor rekening / akun</label><input id="payout-account" name="account_number" minLength={5} maxLength={40} autoComplete="off" required disabled={affiliateInfo.balance < affiliateInfo.minimum_payout} /></div><div className="field"><label htmlFor="payout-holder">Nama pemilik rekening</label><input id="payout-holder" name="account_holder" minLength={2} maxLength={100} required disabled={affiliateInfo.balance < affiliateInfo.minimum_payout} /></div><button className="button button-primary" disabled={busy === "affiliate-payout" || affiliateInfo.balance < affiliateInfo.minimum_payout}>{busy === "affiliate-payout" ? "Mengirim…" : "Kirim permintaan"}</button></form>{affiliateInfo.balance < affiliateInfo.minimum_payout && <div className="notice" style={{ marginTop: 12 }}>Saldo belum mencapai batas minimum untuk pencairan.</div>}</section>
          <section className="panel panel-pad"><div className="panel-title">Komisi dari langganan</div>{affiliateInfo.commission_history.length ? <div className="table-wrap"><table className="transaction-table"><thead><tr><th>TRANSAKSI</th><th>TANGGAL</th><th>NILAI PEMBAYARAN</th><th>KOMISI</th></tr></thead><tbody>{affiliateInfo.commission_history.map((item) => <tr key={item.transaction_reference}><td className="tabular-nums">{item.transaction_reference}</td><td>{dateLabel(item.created_at)}</td><td>{rupiah(item.order_amount)}</td><td>{rupiah(item.amount)} ({item.rate}%)</td></tr>)}</tbody></table></div> : <div className="empty-state"><strong>Belum ada komisi</strong><span>Komisi akan muncul setelah referral menyelesaikan pembayaran langganan.</span></div>}</section>
          <section className="panel panel-pad"><div className="panel-title">Riwayat pencairan</div>{affiliateInfo.payouts.length ? <div className="table-wrap"><table className="transaction-table"><thead><tr><th>TANGGAL</th><th>JUMLAH</th><th>TUJUAN</th><th>STATUS</th></tr></thead><tbody>{affiliateInfo.payouts.map((payout) => <tr key={payout.id}><td>{dateLabel(payout.created_at)}</td><td>{rupiah(payout.amount)}</td><td>{payout.bank_name} · {payout.account_number}</td><td><span className={`status-badge status-${payout.status.toLowerCase()}`}>{payout.status === "PAID" ? "DIBAYAR" : payout.status === "PENDING" ? "MENUNGGU" : "DITOLAK"}</span></td></tr>)}</tbody></table></div> : <div className="empty-state"><span>Belum ada permintaan pencairan.</span></div>}</section>
        </>}
      </div>}
    </main>
  </div>;
}
