# Project Brief — Asah 2026

> **Draft untuk ditinjau tim.** Dokumen ini merangkum kondisi repo yang diperiksa pada 15 Desember 2026. Ganti semua `[PERLU DIISI]`, tambahkan tautan bukti yang dapat dibuka asesor, lalu hapus catatan draft ini sebelum ekspor PDF. Jangan menandai pengujian lulus sebelum hasil aktualnya tersedia.

## 1. Identitas Proyek

- **ID Tim:** A26-CS055
- **Nama UMKM:** Warung Nasi Ayam Mak Nyus
- **Produk / Use Case:** PesanKu — Aplikasi Digital untuk Pengelolaan Pesanan dan Penjualan UMKM Kuliner
- **Dokumen Use Case:** [PERLU DIISI: tautan dokumen]
- **Project Plan:** [PERLU DIISI: tautan dokumen]
- **Advisor:** [PERLU DIISI: ID, nama, dan tanggal mentoring]
- **Anggota:**
  - fs009b6y0413 — Danu Widcaksono — AI Full-Stack Developer — Aktif
  - fs274b6x0152 — Almaidah — AI Full-Stack Developer — Aktif
  - ds009b6x0292 — Aurora Zahra — Data Science Specialist — Aktif
  - ds009b6x0609 — Felicia Samantha Bara — Data Science Specialist — Aktif
  - ae009b6y1096 — Muhammad Andika Prasetyo — Next-Gen AI Engineer — Aktif
  - ae009b6x1633 — Saskia Eka Putri — Next-Gen AI Engineer — Aktif

## 2. Ringkasan Hasil Proyek

PesanKu membantu Warung Nasi Ayam Mak Nyus mengelola menu, pesanan, stok, dan laporan penjualan dalam satu aplikasi. Pembeli dapat melihat menu yang tersedia, mengirim pesanan tanpa akun, dan melacak status menggunakan kode pesanan. Pemilik masuk untuk mengelola menu dan stok, memproses pesanan, serta melihat dashboard dan riwayat transaksi.

Tim Full-Stack membangun frontend React/Vite, REST API Express, autentikasi pemilik, dan penyimpanan MySQL. Tim Data Science mengolah transaksi menjadi dashboard analitik dan model prakiraan penjualan. Tim GenAI menambahkan layanan Flask untuk klasifikasi intent, routing percakapan, chatbot dengan retrieval berbasis vector store, dan layanan insight. Pembeli dapat mengirim teks pesanan untuk langsung dibuat menjadi transaksi setelah backend memvalidasi menu dan stok; alur kasir tetap menyediakan draft untuk diperiksa. Kode integrasi WhatsApp Fonnte juga tersedia, tetapi penggunaan aktual perlu dikonfirmasi dengan pemilik serta dibuktikan melalui uji konfigurasi yang sah.

Artefak evaluasi yang tersimpan menunjukkan classifier intent memperoleh akurasi 0,972 dan macro F1 0,972 pada 36 sampel uji; 14 dari 14 contoh di luar konteks diarahkan ke guard yang sesuai. Evaluasi konfigurasi RAG dan guardrail berbasis aturan lulus 7 dari 7 skenario, sementara Gemini tidak dikonfigurasi pada artefak evaluasi tersebut. Forecast Ridge Regression memiliki MAE lebih rendah daripada baseline Naive Lag-7 pada split uji 7 hari. Dampak terhadap waktu pelayanan dan penjualan belum diukur dalam uji operasional UMKM.

## 3. Status Akhir dan Perubahan Proyek

| Fitur / hasil kerja | Target / indikator selesai | Status dan bukti saat ini | Perubahan / kendala |
|---|---|---|---|
| Login pemilik dan hak akses | Pemilik dapat login; endpoint pengelolaan terlindungi. | **Sebagian perlu bukti uji akhir.** Implementasi: `backend/src/routes/auth.routes.js`, `backend/src/middleware/auth.js`; uji: `backend/test/api.integration.test.js`. | Pembeli memesan tanpa login; login pembeli tidak dibuat. Sesuaikan kalimat Project Plan jika menyebut pembeli login. |
| Pengelolaan menu, harga, ketersediaan, dan stok | Pemilik dapat membuat, mengubah, menghapus menu dan stok. | **Implementasi tersedia; hasil uji perlu dilampirkan.** `frontend/src/pages/MenuManagementPage.jsx`, `backend/src/services/menu.service.js`. | Stok ayam dicatat per bagian; stok menu lain memakai stok umum. |
| Pemesanan dan perhitungan transaksi | Pembeli/kasir dapat membuat pesanan; subtotal dan total dihitung backend. | **Implementasi tersedia; hasil uji perlu dilampirkan.** `backend/src/services/order.service.js`, `backend/test/api.integration.test.js`. | Draft teks AI tidak langsung menjadi transaksi; pengguna tetap memeriksa dan mengonfirmasi. |
| Penyimpanan, status, pelacakan, dan riwayat transaksi | Pesanan tersimpan; pemilik memperbarui status; pembeli melacak dengan kode. | **Implementasi tersedia; hasil uji perlu dilampirkan.** `backend/database/schema.sql`, `backend/src/routes/order.routes.js`, `frontend/src/pages/ReportsPage.jsx`. | Tidak ada. |
| Dashboard dan analitik penjualan | Pemilik melihat pendapatan, transaksi, menu, tren, dan laporan. | **Implementasi tersedia.** `backend/src/services/report.service.js`, `data-science/README.md`, `data-science/dashboard/app.py`. | Snapshot Data Science dan data operasional harus dibedakan saat menjelaskan periode. |
| AI Insight dan rekomendasi menu | Ringkasan dan rekomendasi berdasarkan fakta penjualan. | **Implementasi tersedia dengan fallback; uji operasional Gemini perlu bukti.** `backend/src/services/ai.service.js`, `ai-service/app.py`. | Artefak evaluasi GenAI yang tersedia dibuat dengan `geminiConfigured=false`; jangan klaim evaluasi respons Gemini aktual dari artefak tersebut. |
| Pencatatan dari teks pesanan | Teks pelanggan dikenali; pesanan divalidasi lalu langsung disimpan. Kasir dapat memakai draft yang diperiksa sebelum simpan. | **Implementasi tersedia; hasil uji perlu dilampirkan.** `POST /api/orders/ai-create`, `backend/src/services/ai.service.js`, `frontend/src/pages/CustomerOrderPage.jsx`. | Jika nama tidak diisi, pesanan disimpan atas nama “Pelanggan”; pastikan perilaku ini dapat diterima pemilik. |
| Chatbot pelanggan dan asisten pemilik | Pertanyaan diarahkan sesuai peran; data internal hanya untuk pemilik. | **Implementasi dan artefak evaluasi tersedia.** `ai-service/chatbot_service.py`, `ai-service/rag_vector_store.py`, `docs/AI_DATA_AND_EVALUATION.md`. | Evaluasi tersimpan bersifat deterministik/lokal; kinerja pada percakapan nyata belum disimpulkan. |
| Model prakiraan penjualan | Membandingkan model dan menampilkan prakiraan jika data memadai. | **Implementasi dan evaluasi tersedia.** `data-science/models/sales_forecast.py`, `data-science/outputs/sales_forecast.json`. | Data evaluasi berisi 30 hari; hasil bukan kepastian penjualan. |
| WhatsApp | Mengirim ringkasan/notifikasi jika kanal dan izin tersedia. | **Kode Fonnte tersedia; operasional belum dibuktikan pada dokumen ini.** `backend/src/services/whatsapp.service.js`, `backend/test/api.integration.test.js`. | Perlu konfirmasi pemilik, kredensial sah, URL webhook HTTPS, dan bukti uji. Jika belum disetujui/dikonfigurasi, laporkan sebagai belum digunakan. |
| Dokumentasi API dan pengingat harian | API terdokumentasi; pengingat dibuat sesuai jadwal. | **Implementasi tersedia.** Swagger UI `/api/docs`; `backend/src/services/daily-reminder.scheduler.js`. | Scheduler menyimpan hasil ke riwayat AI; tidak mengirim push/email. |
| Deployment publik | Aplikasi dapat dibuka asesor melalui browser tanpa menjalankan kode. | **Belum terpenuhi / belum ada URL deployment pada repo.** | Perlu memilih provider, menyiapkan layanan database/API/AI, lalu menguji akses publik. |

## 4. Checklist Teknis dan Bukti

Status di bawah mengacu pada implementasi yang terlihat di repo. Untuk pengumpulan, ubah lokasi bukti menjadi tautan langsung ke GitHub, aplikasi, atau catatan uji yang aksesnya sudah diperiksa.

### Full-Stack — Main Quest

| Item checklist | Status | Bukti / kekurangan |
|---|---|---|
| Menyelesaikan masalah UMKM yang jelas dan pengguna spesifik | Terpenuhi | `README.md`; bagian Identitas dan Ringkasan di Brief ini. |
| Memiliki minimal dua fitur utama | Terpenuhi | Katalog/menu, pemesanan, kasir, status, laporan; `frontend/src/pages/`. |
| Hasil sesuai aksi/input pengguna | Terpenuhi | Validasi dan alur transaksi di `backend/src/services/order.service.js`. Lampirkan hasil uji aktual. |
| Memberi tanda aksi berhasil/gagal/diproses | Terpenuhi pada implementasi | Komponen status dan pesan di `frontend/src/components/` serta halaman terkait. Lampirkan bukti layar/uji. |
| Mudah digunakan dengan panduan jelas | Sebagian | README menjelaskan setup teknis; panduan penggunaan pemilik yang siap dibagikan perlu ditautkan. |
| Dapat diakses publik melalui browser, termasuk ponsel | Belum terpenuhi | URL publik belum tersedia. Tampilan responsif saja tidak memenuhi syarat deployment. |

### GenAI — Main Quest

| Item checklist | Status | Bukti / kekurangan |
|---|---|---|
| Masalah model dijelaskan di README | Terpenuhi | `docs/AI_DATA_AND_EVALUATION.md`; periksa apakah tautannya dipasang pada README publik. |
| Model AI disesuaikan dengan data tim Data Science | Sebagian | Flask AI menerima konteks menu/transaksi dan mengarahkan pertanyaan; lampirkan kontrak dan uji integrasi aktual. |
| Preprocessing sebelum data digunakan model | Terpenuhi pada implementasi | `ai-service/preprocessing.py`; jelaskan/tautkan tahap preprocessing. |
| Sumber data dicantumkan | Sebagian | `docs/AI_DATA_AND_EVALUATION.md`; lampirkan bukti sumber/izin yang boleh dibagikan dan pastikan sesuai keadaan sebenarnya. |
| Fitur generatif dengan API proprietary | Sebagian | Integrasi Gemini ada; fallback tersedia. Pada artefak evaluasi saat ini `geminiConfigured=false`, jadi hasil Gemini aktual belum dibuktikan. |
| Membandingkan minimal dua model/konfigurasi dengan metrik sama | Terpenuhi untuk konfigurasi RAG/guardrail | `data-science/outputs/genai_evaluation.json`: baseline 0/7, konfigurasi RAG+guardrail 7/7 pada 7 skenario deterministik. Bukan evaluasi Gemini online. |
| REST API FastAPI/Flask untuk serving model yang diakses online backend | Sebagian | Flask tersedia pada `ai-service/app.py`; README menunjukkan port lokal 5001. Akses online/deployment publik belum dibuktikan. |

### Data Science — Main Quest

| Item checklist | Status | Bukti / kekurangan |
|---|---|---|
| Masalah UMKM dan peran data dijelaskan | Terpenuhi | `README.md`, `data-science/README.md`. |
| Pertanyaan bisnis dirumuskan | Terpenuhi | Bagian Business Questions pada `data-science/README.md`. |
| Tahap data wrangling dilakukan | Terpenuhi pada pipeline yang tersedia | `backend/src/services/transaction-import.service.js`, model di `data-science/models/`. Lampirkan bukti hasil validasi. |
| Analisis menjawab pertanyaan dan proses/hasil dijelaskan | Terpenuhi | `data-science/README.md`, `data-science/dashboard/app.py`. |
| Temuan/rekomendasi mudah dipahami dan relevan | Terpenuhi pada fitur dashboard | `frontend/src/components/organisms/DashboardAnalytics.jsx`, laporan Data Science. |
| Hasil dapat digunakan anggota tim lain dan cara pakainya dijelaskan | Terpenuhi | CSV pada `data-science/outputs/`, API `/api/reports/data-science`, petunjuk di README. |
| Memeriksa ketepatan data dan hasil | Sebagian / perlu bukti | Forecast memiliki held-out test dan metrik. Tambahkan bukti pencocokan angka analitik dengan data sumber/perhitungan independen. |

### Side Quest yang terlihat di repo

| Learning path / item | Status | Bukti / catatan |
|---|---|---|
| Full-Stack: frontend/backend decoupled, Vite, Express, CSS framework, persistensi | Terpenuhi | `frontend/`, `backend/`, `backend/database/schema.sql`. |
| Full-Stack: networking calls memakai Axios | Belum terpenuhi | `frontend/src/services/api.js` saat ini menggunakan `fetch`. |
| Full-Stack: validasi schema, penanganan error, desain responsif | Terpenuhi pada implementasi | `backend/src/utils/validation.js`, komponen dan halaman frontend; tetap lampirkan hasil uji. |
| Full-Stack: mockup awal dan kontrak API disepakati | Perlu bukti tim | Tidak dapat dibuktikan dari source code saja. Tautkan Figma/notulen/kontrak bila ada. |
| GenAI: RAG dengan embedding dan vector store | Terpenuhi pada implementasi lokal | `ai-service/rag_vector_store.py`; SQLite vector store, embedding TF-IDF/SVD dengan opsi Gemini embedding. |
| GenAI: classifier 4 intent dipakai untuk routing | Terpenuhi pada implementasi | `ai-service/intent_classifier.py`, `ai-service/chatbot_service.py`; artefak evaluasi tercantum di Bagian 5. |
| GenAI: prompt terstruktur dan guardrail out-of-context | Terpenuhi pada implementasi | `ai-service/chatbot_service.py`, `data-science/outputs/intent_evaluation.json`; 14 contoh uji OOC. |
| GenAI: WhatsApp/Telegram | Sebagian | Kode Fonnte ada; perlu bukti izin, kredensial, webhook publik, dan uji operasional. |
| GenAI: dokumentasi API interaktif | Terpenuhi pada implementasi lokal | Express `/api/docs`; Flask `/docs`. Tautan publik belum tersedia sebelum deploy. |
| Data Science: dashboard interaktif, filter, koneksi data | Terpenuhi pada implementasi | `data-science/dashboard/app.py`, `data-science/dashboard/api_client.py`. |
| Data Science: klasifikasi/forecasting dan evaluasi | Terpenuhi dengan keterbatasan | Classifier intent dan Ridge vs Naive Lag-7; rincian di Bagian 5. |

## 5. Ringkasan Pengujian dan Evaluasi

### Status pengujian aplikasi

Repo memiliki automated test untuk API backend, frontend, validasi, alur order, dan integrasi Fonnte. **Hasil eksekusi test belum dicatat di draft ini.** Sebelum mengumpulkan, jalankan suite yang relevan, salin ringkasan lulus/gagal aktual, dan tautkan log atau catatan uji. Jangan mengganti status ini menjadi “Lulus” hanya berdasarkan keberadaan file test.

| Alur/aspek | Skenario | Hasil aktual / bukti | Kendala / tindak lanjut |
|---|---|---|---|
| Pesanan ujung-ke-ujung | Pembeli pilih menu, kirim pesanan, pemilik ubah status, pembeli lacak kode. | [PERLU DIISI: hasil eksekusi dan tautan bukti] | [PERLU DIISI] |
| Validasi pesanan dan stok | Uji input kosong/tidak valid dan stok tidak cukup; pesanan tidak boleh tersimpan sebagian. | Ada test integrasi di `backend/test/api.integration.test.js`; hasil eksekusi perlu dicatat. | [PERLU DIISI] |
| Chatbot dan batas peran | Uji pertanyaan menu, kepedasan, data pemilik oleh pembeli, laba/HPP pemilik, stok menipis. | Artefak deterministik 7/7 skenario pada `data-science/outputs/genai_evaluation.json`. | Gemini tidak aktif pada artefak tersebut; belum mewakili respons Gemini online. |
| Forecast | Uji urutan waktu train/test dan bandingkan dua model. | Artefak 30 hari, test 7 hari di `data-science/outputs/sales_forecast.json`. | Dataset pendek; belum mencakup promosi, cuaca, libur, atau stok habis. |
| Integrasi WhatsApp | Uji notifikasi keluar, status, webhook masuk dan balasan chatbot. | Test tersedia di `backend/test/api.integration.test.js`; hasil uji provider nyata perlu dicatat terpisah. | Memerlukan token Fonnte dan URL webhook HTTPS; jangan masukkan secret ke dokumen. |

### Evaluasi AI

- **Intent classifier:** `sklearn-tfidf-logreg-4class`, 40 sampel latih dan 36 sampel uji; akurasi **0,972**, macro F1 **0,972**. Kesalahan utama: satu sampel `pemesanan` diprediksi sebagai `di_luar_konteks`. Uji out-of-context: **14/14** diarahkan ke guard. Dataset kalimat masih kecil/sintetis sehingga belum membuktikan kinerja pada percakapan nyata. Bukti: `data-science/outputs/intent_evaluation.json`.
- **GenAI/RAG guardrail:** konfigurasi baseline lulus **0/7**, sedangkan Vector RAG + router intent + guardrail lulus **7/7**; rata-rata latensi deterministik 1,55 ms. `geminiConfigured=false`, jadi angka ini adalah evaluasi alur aturan/retrieval lokal, bukan evaluasi kualitas Gemini. Bukti: `data-science/outputs/genai_evaluation.json` dan `docs/AI_DATA_AND_EVALUATION.md`.
- **Forecast:** split kronologis 16 hari latih dan 7 hari uji dari periode 30 hari. Naive Lag-7: MAE Rp110.143, RMSE Rp138.151, MAPE 25,41%. Ridge Regression: MAE Rp67.652, RMSE Rp80.601, MAPE 15,26%. Ridge dipilih karena MAE lebih rendah pada split tersebut. Keterbatasan: sampel historis pendek dan hanya evaluasi satu split. Bukti: `data-science/outputs/sales_forecast.json`, `data-science/models/sales_forecast.py`.

### Hasil Data Science

Analisis menjawab pertanyaan tentang total penjualan, jumlah dan pembatalan pesanan, waktu ramai, tren harian, serta menu terlaris dan penyumbang pendapatan. Model forecast pada artefak terbaru memilih Ridge Regression berdasarkan MAE pada split uji. Hasil tersebut menunjukkan pipeline dapat membandingkan model pada dataset yang digunakan; hasil itu belum membuktikan peningkatan penjualan atau mewakili performa masa depan. Bukti proses dan pertanyaan bisnis: `data-science/README.md`; artefak: folder `data-science/outputs/`.

**Pemeriksaan angka dashboard terhadap hitung ulang independen:** [PERLU DIISI dengan hasil nyata atau tulis “belum dilakukan”].

## 6. Data yang Digunakan

| Dataset / sumber | Jenis | Fungsi | Izin / keterbatasan |
|---|---|---|---|
| `data-science/data/Dataset A26-CS055.csv` | Dataset internal proyek; konfirmasi kategori primer/dummy dengan tim | Katalog 6 menu, harga, deskripsi, ketersediaan, stok awal; digunakan chatbot/RAG dan analitik | `docs/AI_DATA_AND_EVALUATION.md` menyatakan digunakan dengan persetujuan proyek/pemilik. Lampirkan bukti izin dan pastikan klasifikasi jenis data tepat. |
| `data-science/data/transaksi_flat.csv` | Disebut log transaksi internal di dokumentasi; konfirmasi asal/izin sebelum publikasi | 608 pesanan historis, 784 baris item; analitik, impor MySQL, dan forecast | Periode forecast dalam artefak 2 Nov–1 Des 2026 (30 hari). Pastikan dataset aman dibagikan; jangan sertakan identitas pelanggan atau data usaha sensitif tanpa izin. |
| Database MySQL PesanKu | Data operasional internal | Menu, stok, order, item, dan pengaturan finansial | Data sensitif pemilik tidak boleh muncul pada chatbot pembeli/log publik. HPP per menu belum lengkap untuk menyatakan laba bersih. |

Data dictionary dan penjelasan setiap kolom: [PERLU DIISI: tautan atau bagian dokumentasi].

## 7. Tautan Deliverable dan Petunjuk Akses

| Deliverable | Tautan | Fungsi / petunjuk |
|---|---|---|
| Aplikasi web publik | **[BELUM TERSEDIA: isi setelah deploy]** | Harus bisa dibuka dari browser tanpa menjalankan kode lokal; uji dari jendela privat/perangkat lain. |
| Layanan pendukung Flask AI | **[BELUM TERSEDIA: URL publik jika dideploy]** | Serving classifier, chatbot/RAG, forecast, dan insight. |
| Repositori proyek | https://github.com/saskilabs/AE_CAPSTONE | README, source code, test, data, model, dan dokumen teknis. Pastikan akses asesor tersedia. |
| Panduan penggunaan atau video demo produk | **[PERLU DIISI: pilih salah satu tautan]** | Panduan mulai dari melihat menu/membuat pesanan sampai melacaknya; sertakan alur pemilik. |
| Video pitching (YouTube Unlisted, maks. 10 menit) | **[PERLU DIISI]** | Jelaskan masalah, solusi, demo tindakan nyata, hasil uji, keterbatasan, dan kesimpulan. |
| Slide presentasi | **[PERLU DIISI]** | Atur akses Anyone with the link sebagai Viewer. |

## Daftar yang harus dilengkapi sebelum PDF final

1. Isi tautan Use Case, Project Plan, advisor, deployment, panduan/video demo, pitching, dan slide.
2. Jalankan automated test yang relevan dan catat hasil aktual serta tindak lanjutnya.
3. Pastikan sumber, izin, dan kategori dataset (primer/dummy/sintetis) benar; lampirkan bukti yang aman dibagikan.
4. Samakan dokumentasi jumlah sampel classifier: `docs/AI_DATA_AND_EVALUATION.md` saat ini menyebut 31 sampel latih, sedangkan artefak `intent_evaluation.json` mencatat 40.
5. Lakukan atau laporkan pemeriksaan hitung ulang metrik dashboard terhadap data sumber.
6. Konfirmasi dengan pemilik apakah integrasi Fonnte/WhatsApp boleh digunakan dan uji dengan akun yang berizin. Jika belum, ubah status menjadi belum digunakan.
7. Setelah semua bukti siap, pindahkan ke template resmi, format Inter 12 spasi 1,5, hilangkan instruksi dan placeholder, periksa akses tautan, lalu ekspor PDF dengan nama `[Asah 2026] Project Brief - A26-CS055.pdf`.
