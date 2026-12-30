# Harga langganan dan program affiliate

## Tarif langganan bulanan

- Admin mengatur tarif Pro per bulan melalui **Admin → Paket langganan**. Paket selalu berdurasi satu bulan pada katalog; admin tidak menetapkan paket tahunan atau multi-bulan.
- Pelanggan memilih sendiri durasi 1–36 bulan di **Dashboard → Langganan & tagihan**. Total checkout adalah `tarif_bulanan × jumlah_bulan`.
- Checkout mengirim `months` bersama produk langganan. Server menghitung total dari tarif yang tersimpan di database, menyimpan jumlah bulan dan total pada transaksi, lalu membuat masa langganan tersebut hanya saat callback TriPay berstatus `PAID`.
- Harga checkout yang sedang berjalan tidak berubah jika admin mengubah tarif atau komisi setelah transaksi dibuat.

## Affiliate

1. Pengguna masuk, membuka tab **Affiliate**, lalu mengajukan keikutsertaan. Admin menyetujui atau menolak aplikasi di **Admin → Affiliate & pencairan**.
2. Setelah disetujui, affiliate mendapatkan link berbentuk `/register?ref=<kode>`. Kode referral terikat ke akun pengguna saat pendaftaran.
3. Checkout langganan dari akun referral menyimpan affiliate, persentase komisi, dan nominal komisi sebagai snapshot pada transaksi. Hanya callback TriPay `PAID` yang membuat komisi tersedia; pembayaran tema tidak termasuk.
4. Komisi dihitung dengan pembulatan ke bawah: `floor(total_pembayaran × persentase / 100)`. Tarif awal adalah 10%; admin dapat mengatur persentase 0–50% dan ambang pencairan minimal di **Admin → Pengaturan sistem**.
5. Affiliate dapat mengajukan pencairan ke rekening atau e-wallet dari tab Affiliate. Permintaan pending mengunci saldo yang diminta. Admin menandai pembayaran sudah ditransfer atau menolak permintaan; penolakan mengembalikan saldo ke jumlah tersedia. Transfer dibayar manual, bukan melalui TriPay.

Saldo dihitung dari komisi transaksi lunas dikurangi permintaan pencairan berstatus `PENDING` dan `PAID`. Transaksi pending, gagal, atau kedaluwarsa tidak memberi komisi.
