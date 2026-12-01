# FILE VIEWER REMOTE PRO – FULL VERSION
Cloudflare Pages + Cloudflare Worker + R2 + D1.

## Fitur
- Satu akun akses bersama untuk HP dan komputer.
- Login/logout dengan cookie HttpOnly.
- Daftar file/folder, pencarian, upload, download, preview browser, buat folder, hapus.
- Penyimpanan file di Cloudflare R2; metadata di D1.
- Antarmuka responsif untuk desktop dan ponsel.

## Arsitektur
- `public/`: frontend statis, deploy ke Cloudflare Pages.
- `worker/`: API Worker.
- R2 bucket: menyimpan isi file.
- D1 database: menyimpan metadata file dan folder.

## 1. Buat resource Cloudflare
1. Buat R2 bucket, misalnya `file-viewer-remote-pro`.
2. Buat D1 database, misalnya `file-viewer-db`.
3. Jalankan SQL di `worker/schema.sql` pada D1.

## 2. Konfigurasi Worker
Edit `worker/wrangler.toml`:
- Ganti `database_id` dengan ID D1 milik Anda.
- Ganti nama bucket jika berbeda.

Dari folder `worker`:
```bash
npm install
npx wrangler secret put ACCESS_PASSWORD
npx wrangler secret put SESSION_SECRET
npx wrangler deploy
```
Gunakan password akses yang kuat untuk `ACCESS_PASSWORD`.
`SESSION_SECRET` minimal 32 karakter acak. Jangan masukkan rahasia ke frontend atau GitHub.

## 3. Deploy frontend
1. Deploy folder `public/` ke Cloudflare Pages.
2. Di Pages > Settings > Environment variables, buat `API_BASE_URL` tidak diperlukan.
3. Buka `public/config.js` dan isi `API_BASE` dengan URL Worker, contoh:
   `https://file-viewer-api.nama-akun.workers.dev`
4. Deploy ulang Pages.

## 4. Penggunaan
- Buka URL Pages di komputer atau HP.
- Login dengan password bersama yang sudah disetel pada `ACCESS_PASSWORD`.
- Semua perangkat yang memakai password sama melihat penyimpanan R2 yang sama.

## Keamanan dan batasan
- Jangan publikasikan Worker secrets.
- Gunakan HTTPS (Cloudflare menyediakan HTTPS).
- Endpoint upload dibatasi 100 MB per file secara default; ubah `MAX_UPLOAD_BYTES` pada Worker jika diperlukan dan sesuaikan batas akun Cloudflare.
- File disimpan privat di R2; download/preview melewati API yang memeriksa sesi.
- Ini adalah baseline produksi yang perlu diuji pada akun Cloudflare Anda sebelum dipakai untuk data penting. Aktifkan proteksi akun Cloudflare dan backup bucket secara berkala.

## Struktur
```text
public/
  index.html
  styles.css
  app.js
  config.js
worker/
  index.js
  schema.sql
  package.json
  wrangler.toml
```
