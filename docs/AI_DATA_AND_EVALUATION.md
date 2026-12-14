# Dokumentasi Data, Preprocessing, RAG, Evaluasi GenAI, dan Cakupan AI PesanKu

Dokumen ini melengkapi dokumentasi teknis layanan AI pada aplikasi **PesanKu: Warung Nasi Ayam Mak Nyus**.

---

## 1. Sumber Data dan Izin Penggunaan

| Sumber Data | Jenis & Isi | Asal & Izin Penggunaan | Batasan Privasi & Keamanan |
|---|---|---|---|
| `data-science/data/Dataset A26-CS055.csv` | Katalog 6 menu, kategori, harga, deskripsi, dan stok awal potongan ayam (`m1`–`m6`). | Dataset internal proyek Capstone A26-CS055 untuk Warung Nasi Ayam Mak Nyus, digunakan atas persetujuan tim proyek dan pemilik usaha untuk pengembangan dan evaluasi akademik. | Hanya berisi informasi katalog produk, tanpa data pribadi. |
| `data-science/data/transaksi_flat.csv` | 608 pesanan historis dan 784 baris item transaksi (tanggal, jam WIB, menu, qty, subtotal, opsi, catatan). | Log transaksi operasional warung pada proyek Capstone A26-CS055 yang diimpor secara idempoten ke MySQL (`source = 'data-science'`). | Tidak memuat NIK, nomor telepon, alamat rumah, atau data kartu/rekening. Nama pelanggan tidak dikirim ke pihak eksternal untuk pelatihan model. |
| Database MySQL (`menus`, `orders`, `order_items`, `finance_settings`) | Data menu live, stok harian per bagian ayam, pesanan live, dan pengaturan modal/biaya operasional. | Data operasional internal aplikasi PesanKu. | **Minimasi data**: kredensial akun (`users`), token JWT, dan detail finansial pemilik tidak pernah diekspos ke chatbot pembeli atau ke endpoint publik. |

---

## 2. Pipeline Preprocessing untuk AI

1. **Pembersihan & Normalisasi Teks (`ai-service/preprocessing.py`)**:
   - Menghapus karakter kontrol (`\x00-\x1f`), merapikan spasi ganda, membatasi panjang teks (`1000` karakter untuk chat, `5000` karakter untuk draft pesanan).
   - Tokenisasi alfabetik/numerik untuk klasifikasi intent dan penyusunan korpus RAG.
2. **Preprocessing Data Transaksi & Keuangan**:
   - Menyaring pesanan yang sah (`status <> 'Dibatalkan'`) untuk seluruh perhitungan omzet, estimasi laba, dan fitur deret waktu forecast.
   - Menyelaraskan zona waktu ke **WIB (`Asia/Jakarta`, UTC+7)** agar agregasi "hari ini" dan tren per jam konsisten.
   - Mengisi nilai kosong deskripsi/catatan secara aman dan mengonversi harga berformat string (`Rp15.000`) menjadi integer.
3. **Deteksi Kepedasan & Isolasi Data**:
   - Memeriksa apakah atribut `spiceLevel`, `isSpicy`, atau deskripsi menu mencantumkan informasi kepedasan secara eksplisit. Jika tidak tercatat jelas, chatbot dilarang menebak dan diarahkan menyarankan pembeli bertanya ke penjual.
   - Mendefinisikan batas stok menipis (`LOW_STOCK_THRESHOLD`, default **`5`** porsi/potongan) untuk menandai bagian ayam (`dada`, `paha atas`, `paha bawah`, `sayap`) atau `stokUmum` pada kategori `Makanan`.
4. **Chunking Dokumen & Vector Embedding (`ai-service/rag_vector_store.py`)**:
   - Memisahkan korpus ke dua *namespace* fisik yang terisolasi pada SQLite Vector Database: `customer` (menu publik + FAQ) dan `owner` (omzet hari ini, estimasi laba sebelum HPP, stok menipis, ringkasan 7 hari).
   - Membentuk vektor embedding L2-normalized `float32` menggunakan `TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True)` + `TruncatedSVD` (atau opsional Gemini `text-embedding-004` bila `EMBEDDING_PROVIDER=gemini` diaktifkan) dan menyimpannya ke `ai-service/data/vector_store.db`.

---

## 3. Arsitektur Serving Model AI (Flask REST API)

Layanan serving AI dibangun menggunakan **Python Flask** pada [ai-service/app.py](file:///Users/hilmannafiin/Documents/AE_CAPSTONE/ai-service/app.py) (port default `5001`) dan dihubungkan dengan backend Express melalui `AI_SERVICE_URL=http://127.0.0.1:5001`:

| Endpoint Flask | Fungsi Serving Model |
|---|---|
| `GET /health` | Status layanan Flask, status SQLite Vector DB, dan threshold stok menipis |
| `GET /openapi.json` & `GET /docs` | Spesifikasi OpenAPI dan Swagger UI untuk Flask AI API |
| `POST /api/ai/intent` | Prediksi intent 4 kelas + `routedFlow` + metrik evaluasi |
| `GET /api/ai/intent/evaluate` | Laporan evaluasi lengkap termasuk uji `>= 10` pertanyaan di luar konteks |
| `POST /api/ai/rag/customer` | Chatbot pembeli berbasis Vector DB (`namespace: customer`) + routing intent + guardrail kepedasan & isolasi |
| `POST /api/ai/rag/owner` | Chatbot operasional pemilik berbasis Vector DB (`namespace: owner`) |
| `POST /api/ai/forecast` | Menjalankan model prakiraan penjualan Ridge Regression vs Naive Lag-7 |
| `POST /api/ai/genai/insight` | Menyusun ringkasan dan rekomendasi insight penjualan berbasis fakta terhitung |

Backend Express juga menyediakan Swagger UI interaktif lengkap untuk seluruh endpoint aplikasi pada `GET /api/docs` dan `GET /api/openapi.json`.

---

## 4. Pemisahan Peran Chatbot (Pembeli vs Pemilik)

### A. Chatbot Pembeli (`POST /api/orders/chat` -> `POST /api/ai/rag/customer`)
- **Topik yang dijawab**: menu tersedia hari ini, harga, deskripsi menu, cara pemesanan, dan pelacakan kode `PK-XXXX`.
- **Aturan kepedasan**: apabila tingkat kepedasan menu tidak tercatat jelas pada data menu, chatbot **tidak menebak** dan mengarahkan pembeli bertanya langsung kepada penjual.
- **Batas isolasi**: pertanyaan mengenai omzet, laba, biaya operasional, modal, HPP, atau rincian stok potongan ayam internal ditolak oleh `access-boundary-guard` dan tidak pernah ditampilkan kepada pembeli.

### B. Chatbot Pemilik (`POST /api/reports/ai/chat` -> `POST /api/ai/rag/owner`, wajib JWT)
- **Topik yang dijawab**: omzet hari ini (WIB), estimasi laba hari ini, ringkasan 7 hari, serta daftar stok menu/bagian ayam yang menipis.
- **Aturan HPP**: karena HPP per menu belum tercatat pada database, angka keuntungan selalu disebut sebagai **estimasi sebelum HPP (omzet dikurangi alokasi biaya operasional harian)** dan **bukan laba bersih**.
- **Batas stok menipis**: ditetapkan `<= 5` porsi/potongan (`LOW_STOCK_THRESHOLD=5`), mencakup status `menipis` (`1..5`) dan `habis` (`0`).

---

## 5. Classifier 4 Kelas, Routing Alur, dan Uji Pertanyaan Di Luar Konteks

Model klasifikasi (`ai-service/intent_classifier.py`) menggunakan `TfidfVectorizer` (word 1–2 gram + char_wb 3–5 gram) dan `LogisticRegression` dengan guard domain/ambang keyakinan, lalu mengarahkan setiap kelas ke alur penanganan yang berbeda:

| Kelas Intent | Target Routing (`routedFlow`) | Perilaku Alur |
|---|---|---|
| `produk` | `vector-rag-menu` | Retrieval cosine similarity pada Vector DB `namespace: customer` + guardrail kepedasan |
| `pemesanan` | `order-guidance-flow` | Retrieval FAQ pemesanan/pelacakan & panduan pengisian pesanan/kode `PK-XXXX` |
| `keluhan` | `complaint-escalation-flow` | Respon empatik tanpa mengarang status + arahan cek kode `PK-XXXX` dan hubungi penjual |
| `di_luar_konteks` | `out-of-context-guard` | Penolakan sopan tanpa memanggil GenAI dan tanpa retrieval katalog |

### Hasil Evaluasi Classifier (`data-science/outputs/intent_evaluation.json`)
- **Dataset uji held-out**: `36` contoh uji di luar data latih (`31` contoh latih).
- **Akurasi keseluruhan**: **`0.972`** (`97.2%`), **Macro F1**: **`0.972`**.
- **Laporan uji pertanyaan di luar konteks (`outOfContextReport`)**: **`14` pertanyaan di luar konteks** (melebihi syarat minimum 10 pertanyaan: cuaca, menteri, skor bola, integral matematika, ibukota Jepang, kode JavaScript, kurs dolar, sejarah, piala dunia, lagu, error bluetooth, hukum Newton, pantun, spesifikasi iPhone) — **`14 / 14` lolos (`100%` diarahkan ke `out-of-context-guard`)**.

Untuk menjalankan ulang evaluasi:
```bash
cd ai-service
/opt/anaconda3/bin/python evaluate_genai.py
```

---

## 6. Evaluasi Khusus Model / Konfigurasi GenAI

Evaluasi GenAI dilakukan secara **terpisah** dari evaluasi model forecast (`MAE`/`RMSE`/`MAPE`). Skrip `ai-service/evaluate_genai.py` menguji 7 skenario kepatuhan utama (ketersediaan menu, ketepatan harga, guardrail kepedasan, isolasi data pembeli vs pemilik, penolakan di luar konteks, label estimasi sebelum HPP pada laba pemilik, serta pelaporan stok menipis beserta threshold) dan menyimpan hasilnya ke `data-science/outputs/genai_evaluation.json`:

| Konfigurasi | Deskripsi | Kepatuhan (`complianceRate`) | Rata-rata Latensi |
|---|---|---|---|
| `baseline_unconstrained_prompt` | Prompt tanpa grounding DB, tanpa batas peran, tanpa guardrail kepedasan/HPP | `0.0` (`0/7` skenario lolos) | - |
| `vector_rag_with_guardrails` | SQLite Vector DB (float32 cosine) + Intent Router 4 kelas + Factual & Role Guardrails (`temperature=0.2`) | **`1.0` (`7/7` skenario lolos)** | `~2.4 ms` (mode rules/deterministik lokal) |

---

## 7. Integrasi WhatsApp Gateway (Fonnte) & Status Cakupan

- **Integrasi WhatsApp via Fonnte (`https://api.fonnte.com/send`)**: **Sudah terintegrasi** pada [whatsapp.service.js](file:///Users/hilmannafiin/Documents/AE_CAPSTONE/backend/src/services/whatsapp.service.js):
  - Pengiriman otomatis konfirmasi pesanan baru (`PK-XXXX`) dan pembaruan status pesanan ketika pembeli mengisi `No. WhatsApp (opsional)` saat checkout (serta notifikasi otomatis ke `WHATSAPP_OWNER_PHONE` bila diisi).
  - Endpoint `POST /api/orders/whatsapp-send` (pemilik) untuk mengirim pesan via Fonnte.
  - Endpoint webhook `POST /api/webhooks/whatsapp` (dan `/api/orders/whatsapp-webhook`) untuk menerima pesan masuk dari webhook Fonnte (`sender` / `pengirim` + `message` / `pesan`), menghasilkan jawaban via chatbot pembeli, dan membalas otomatis melalui Fonnte.
  - Konfigurasi pada `backend/.env`: `WHATSAPP_API_URL=https://api.fonnte.com/send`, **`WHATSAPP_API_KEY`** (token device dari dashboard Fonnte), dan **`WHATSAPP_OWNER_PHONE`** (opsional).
- **Catatan alur manual & webhook**: Alur salin-tempel teks pesanan (`/api/orders/ai-draft`) tetap tersedia. Untuk balasan otomatis chat masuk dari WhatsApp lewat Fonnte, arahkan URL Webhook di dashboard device Fonnte ke URL publik HTTPS backend `/api/webhooks/whatsapp`.
