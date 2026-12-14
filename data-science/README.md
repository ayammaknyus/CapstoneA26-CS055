
# PesanKu - Data Science Documentation

## 1. Overview

Folder Data Science merupakan bagian dari pengembangan aplikasi PesanKu untuk Warung Nasi Ayam Mak Nyus.

Bagian ini bertujuan mengolah data transaksi menjadi informasi analitik yang dapat membantu pemilik UMKM memahami kondisi penjualan dan pola pesanan.

## 2. Data Source

Dataset yang digunakan:
- transaksi_flat.xlsx
- Dataset A26-CS055.xlsx

Pengolahan dan analisis dilakukan menggunakan Python, Pandas, NumPy, Matplotlib, dan Seaborn.

## 3. Dashboard Data Outputs

Hasil analisis disimpan dalam folder `outputs/` dengan format CSV.

| File | Fungsi |
|---|---|
| dashboard_kpi.csv | Menyimpan indikator utama bisnis |
| dashboard_status.csv | Menyimpan ringkasan status pesanan |
| dashboard_performa_menu.csv | Menampilkan performa setiap menu |
| dashboard_tren_harian.csv | Menampilkan tren penjualan harian |
| dashboard_tren_jam.csv | Menampilkan tren pesanan berdasarkan jam |
| sales_forecast.json | Perbandingan model, metrik evaluasi, dan prakiraan pendapatan 7 hari |
| sales_forecast.csv | Prakiraan pendapatan harian 7 hari ke depan |

## 4. Dashboard Components

### A. Key Performance Indicators

Sumber: dashboard_kpi.csv

Informasi:
- Total Pesanan
- Total Penjualan Dibayar
- Total Item Terjual
- Average Order Value
- Pesanan Dibatalkan

### B. Status Pesanan

Sumber: dashboard_status.csv

Informasi:
- Menunggu
- Diproses
- Selesai
- Dibatalkan

Tujuan:
Membantu pemilik memantau distribusi status pesanan.

### C. Tren Penjualan Harian

Sumber: dashboard_tren_harian.csv

Informasi:
- Total penjualan per tanggal
- Jumlah pesanan per tanggal
- Total item per tanggal

Tujuan:
Memantau perkembangan penjualan harian.

### D. Tren Pesanan Berdasarkan Jam

Sumber: dashboard_tren_jam.csv

Informasi:
- Jumlah pesanan per jam
- Total penjualan per jam

Tujuan:
Mengidentifikasi jam operasional tersibuk.

### E. Performa Menu

Sumber: dashboard_performa_menu.csv

Informasi:
- Nama menu
- Kategori menu
- Total item terjual
- Total penjualan
- Jumlah pesanan

Tujuan:
Mengidentifikasi menu yang paling diminati dan memberikan kontribusi penjualan terbesar.

## 5. Business Questions

Dashboard analitik dirancang untuk menjawab pertanyaan bisnis berikut:

1. Berapa total penjualan yang diperoleh?
2. Berapa jumlah pesanan yang masuk?
3. Berapa banyak pesanan yang dibatalkan?
4. Kapan warung paling ramai?
5. Bagaimana perkembangan penjualan harian?
6. Menu apa yang paling banyak dipesan?
7. Menu apa yang menghasilkan penjualan terbesar?

## 6. Business Benefits

Hasil analisis diharapkan membantu UMKM dalam:

- Memantau performa penjualan.
- Mengidentifikasi jam operasional tersibuk.
- Menentukan prioritas penyediaan menu.
- Memahami pola transaksi pelanggan.
- Mendukung pengambilan keputusan berbasis data.

## 7. Important Notes

File CSV pada folder outputs merupakan hasil analisis snapshot dari dataset transaksi untuk dashboard Streamlit dan artefak Data Science.

Tab **Dashboard Analitik > Analitik Data Science** di aplikasi React mengambil analitik dari database PesanKu melalui backend, bukan dari snapshot output. Backend mengimpor `data/transaksi_flat.csv` secara idempoten saat startup dan menyajikan data historis bersama transaksi operasional; perubahan transaksi operasional ikut terlihat di analitik tersebut. Konflik kode pesanan dengan transaksi operasional menghentikan sinkronisasi agar transaksi live tidak tertimpa.

Untuk dashboard operasional, seperti jumlah pesanan yang sedang menunggu atau diproses, aplikasi perlu mengambil data terbaru dari database PesanKu melalui backend API.

## 8. Technology Stack

- Streamlit
- Python
- Pandas
- NumPy
- Matplotlib
- Seaborn
- Jupyter Notebook
- CSV

## 9. Menjalankan Dashboard Streamlit

Pastikan MySQL dan backend PesanKu sudah berjalan. Dashboard Streamlit memakai CSV di `outputs/` untuk analitik snapshot dan backend API untuk metrik operasional terbaru. Tab Data Science pada dashboard React menggunakan endpoint backend `/api/reports/data-science`.

```bash
cd data-science/dashboard
python3 -m pip install -r requirements.txt
streamlit run app.py
```

Buka URL lokal yang ditampilkan Streamlit, biasanya `http://localhost:8501`, lalu masuk menggunakan akun admin PesanKu. Secara default dashboard mengakses backend di `http://localhost:3000/api`. Untuk alamat lain, atur variabel lingkungan `PESANKU_API_BASE_URL`, misalnya `http://localhost:3000/api`.

Dashboard Streamlit berjalan sebagai aplikasi terpisah dari frontend React. Kedua aplikasi menggunakan backend PesanKu yang sama.
