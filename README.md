# Ruang Imajinasi

Ruang komunitas untuk berbagi cerita, pemikiran, dan ilustrasi, lalu saling menanggapi lewat komentar.

## Fitur

- Daftar dan masuk dengan Supabase Auth.
- Ubah nama profil, alamat email, dan kata sandi melalui pengaturan akun.
- Buat, edit, dan hapus post milik sendiri; beri komentar, balas komentar, dan beri suka pada post atau komentar.
- Terima notifikasi langsung saat post atau komentar mendapat suka, komentar baru, atau balasan.
- Urutkan post populer dari total suka post, komentar, dan suka komentar.
- Unggah foto PNG, JPG, atau WebP; gambar di kanvas dengan pensil, garis, panah, kotak, oval, segitiga, dan bentuk isi; tambahkan teks, pilih, pindahkan, ubah ukuran, hapus objek, serta gunakan undo/redo. Hasil ilustrasi disimpan sebagai PNG di Supabase Storage.
- Simpan draf cerita otomatis dan lanjutkan nanti; draf dan ilustrasi kanvas disimpan di browser untuk akun yang sedang masuk, sementara foto yang dipilih perlu ditambahkan lagi.
- Tandai cerita tersimpan, buat beberapa koleksi, dan buka daftar cerita tersimpan; bookmark dan koleksi disimpan di browser untuk akun yang sedang masuk.
- Cari post dan filter berdasarkan kategori.
- Pasang Ruang Imajinasi di perangkat dari browser yang mendukung; shell halaman bisa dibuka kembali saat offline, sedangkan data Supabase memerlukan koneksi internet.

## Menjalankan lokal

```powershell
python -m http.server 5173
```

Buka `http://localhost:5173`.

## Menyiapkan Supabase

1. Jalankan [`supabase/schema.sql`](supabase/schema.sql) di SQL Editor proyek.
2. Aktifkan provider Email di Authentication.
3. Periksa URL dan publishable key di [`supabase-config.js`](supabase-config.js).
4. Baca [panduan Supabase](supabase/README.md) untuk detail autentikasi dan penyimpanan ilustrasi.

Kunci publishable digunakan di browser. Jangan pernah menambahkan `service_role` atau secret key ke repositori.

