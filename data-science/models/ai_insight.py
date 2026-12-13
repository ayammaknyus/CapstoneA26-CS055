# ============================================================
# AI INSIGHT PENJUALAN v7 - PesanKu A26-CS055
# 
# v7: angka uang adalah TOTAL PENJUALAN (omzet), bukan untung -> kata untung/rugi ditolak;
#     saran ubah harga ditolak (tidak ada data modal); jam tidak dihitung sebagai "dasar angka";
#     saran 2-3, tidak dipaksa 3;
#     contoh saran di prompt pakai placeholder supaya tidak disalin AI.
# Prinsip: PROGRAM menghitung semua angka, AI hanya menulis kalimat,
#          lalu PROGRAM mengecek tulisan AI. Kalau ngawur -> pakai insight cadangan.
#
# Jalankan:
#   main()  -> mode pakai: tampilkan insight (AI kalau lolos cek, cadangan kalau tidak)
#   uji()   -> mode uji: buktikan pengecek bekerja + jalankan AI berkali-kali
# Persiapan: pip install pandas openpyxl google-genai
# ============================================================
import csv
import json
import os
import re
from datetime import datetime
from pathlib import Path

import pandas as pd

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

# ---------- PENGATURAN (cuma bagian ini yang perlu diubah) ----------
DATA_DIR = Path(__file__).resolve().parents[1] / "data"
TRANSACTIONS_PATH = DATA_DIR / "transaksi_flat.csv"
MENUS_PATH = DATA_DIR / "Dataset A26-CS055.csv"
NAMA_WARUNG = "Warung Nasi Ayam Mak Nyus"   # diabaikan saat mengecek nama menu
MODEL = "gemini-3.6-flash"          # pastikan sama dengan nama model di Google AI Studio
VERSI_PROMPT = "v7"
PERIODE_HARI = 7                    # insight untuk N hari terakhir di data. None = seluruh data
BATAS_DATA_SEDIKIT = 30             # di bawah ini, AI wajib bilang data masih sedikit
BATAS_SELISIH_JELAS = 0.10          # tersibuk harus unggul >10% dari urutan kedua, kalau tidak = "merata"
MIN_PORSI_BERUBAH = 5               # menu dianggap naik/turun kalau selisih porsinya minimal ini
MIN_PERSEN_BERUBAH = 20             # ...dan minimal sekian persen dari periode lalu
BATAS_BATAL_TINGGI = 10             # pembatalan dibahas hanya kalau >= sekian persen dari semua pesanan
RASIO_SEPI = 0.5                    # jam dianggap sepi kalau transaksinya < 50% rata-rata per jam
MAKS_ANGKA_SARAN_STOK = 3           # saran stok lebih dari ini = deretan angka, ditolak
JUMLAH_ULANG = 3                    # khusus uji()
FILE_HASIL = "hasil_uji_insight.csv"

PROMPT = """Kamu asisten bisnis untuk pemilik {nama_warung}.
Di bawah ini fakta penjualan yang SUDAH DIHITUNG program. Anggap semuanya benar.

Tulis insight dalam JSON dengan format:
{{"ringkasan": "1-3 kalimat", "saran": ["saran 1", "saran 2"]}}

Aturan umum:
- Angka "pendapatan" di fakta adalah TOTAL PENJUALAN (omzet), bukan keuntungan. Di jawaban, tulis
  "total penjualan", jangan "pendapatan". JANGAN menyebut untung, laba, rugi, atau margin:
  data modal tidak ada.
- Hanya boleh memakai angka yang ada di fakta. Jangan menghitung, membulatkan, atau membuat persentase sendiri.
- Tulis rupiah lengkap dengan titik, contoh Rp<angka>. Tulis jam dengan format JJ:00.
- Hanya sebut menu yang ada di "daftar_menu". Jangan mengarang menu atau paket baru.
- Berikan 2-3 saran. Lebih baik 2 saran yang kuat daripada 3 dengan isian.
- Setiap saran WAJIB menyebut minimal satu angka dari fakta (jam tidak dihitung) sebagai dasarnya,
  dan harus berupa tindakan spesifik yang bisa langsung dilakukan pemilik. Jenis saran harus berbeda.
- JANGAN menyarankan menaikkan, menurunkan, atau mengubah harga.
- JANGAN memberi saran umum yang berlaku untuk warung mana pun, JANGAN menyarankan hal yang sudah
  dilakukan aplikasi (mencatat pesanan otomatis, menghitung penjualan), dan JANGAN menulis kalimat
  pengisi seperti "untuk memenuhi kebutuhan operasional".
- Jangan menebak penyebab sesuatu yang tidak ada di data. Boleh menyebut dua fakta berdampingan.
- Satu saran = SATU tindakan. Jangan menggabungkan dua tindakan dengan kata "atau".
- JANGAN menyarankan soal staf, karyawan, atau pegawai: tidak ada datanya.
- Angka transaksi per jam di fakta adalah TOTAL SELAMA PERIODE, bukan per hari. Kalau menyebutnya, tulis
  periodenya ("dalam seminggu" atau "selama periode ini"), atau pakai "transaksi_per_hari".
- Jika "data_sedikit" bernilai false dan "hari_tersibuk_jelas" bernilai false, JANGAN sebut satu hari sebagai
  tersibuk; katakan penjualan merata antar hari. Aturan yang sama berlaku untuk "jam_tersibuk_jelas".
- Jika "data_sedikit" bernilai true, katakan di ringkasan bahwa data masih sedikit sehingga pola belum pasti.
  JANGAN menyimpulkan pola hari atau jam apa pun, dan jangan memaksakan saran stok atau promo.

Ringkasan:
- Kalau "dibanding_periode_lalu.ada" bernilai true, ringkasan WAJIB menyebut perubahan transaksi atau
  total penjualan dengan kedua angkanya (sekarang dan periode lalu).
- Kalau ada "menu_berubah", sebut menu yang paling berpengaruh beserta "selisih_pendapatan"-nya
  dan arahnya (naik atau turun), tanpa menyimpulkan sebabnya.
- Kalau "ada" bernilai false, JANGAN memakai kata naik, turun, meningkat, menurun, atau membandingkan
  dengan periode lain.
- Tulis arah perubahan dengan kata (naik/turun), bukan tanda minus.
- Kalimat tentang pola hari ditulis sebagai kalimat sendiri.

Saran stok / persiapan:
- Pilih SATU kelompok saja (bagian ayam, ATAU jenis nasi, ATAU sambal, ATAU satu menu), maksimal 3 angka.
- Pakai angka "porsi_per_hari", BUKAN total periode, dan kaitkan dengan salah satu jam di "jam_ramai".
  Contoh BENTUK (isi dari fakta): "Siapkan sekitar <porsi_per_hari> porsi <pilihan> untuk satu hari penuh,
  dan pastikan sebagian sudah siap sebelum jam <jam>, jam paling ramai."
- porsi_per_hari adalah kebutuhan SEHARIAN, bukan untuk satu jam. JANGAN menyebut jumlah transaksi
  di saran stok.

Saran menu dan saran jam sepi WAJIB jadi DUA poin terpisah, jangan digabung:
- Poin menu: promo untuk menu yang kurang laku, sebut menunya dan alasan berangkanya. TANPA jam.
- Poin jam sepi: pakai "rentang_sepi_terpanjang". TANPA nama menu dan tanpa kata promo/diskon.
  Contoh BENTUK: "Jam <dari> sampai <sampai> sepi (selama periode ini maksimal <angka> transaksi per jam),
  manfaatkan untuk menyiapkan bahan jam ramai berikutnya."

Pembatalan:
- Bahas pembatalan HANYA kalau "pembatalan_tinggi" bernilai true, dan sarankan pemilik mencari tahu
  penyebabnya (jangan menebak). Kalau false, JANGAN bahas pembatalan sama sekali.

- Balas HANYA dengan JSON, tanpa kalimat lain.

Fakta:
{fakta}
"""


# ---------- 1. PROGRAM: hitung semua fakta ----------
def muat_data():
    rows = pd.read_csv(TRANSACTIONS_PATH)
    menus = pd.read_csv(MENUS_PATH)
    required = {
        "id_pesanan", "tanggal_wib", "jam_wib", "hari", "status",
        "menu_name", "qty", "subtotal", "total_pesanan",
    }
    missing = required - set(rows.columns)
    if missing:
        raise ValueError(f"Kolom transaksi tidak ditemukan: {', '.join(sorted(missing))}")
    if not {"name", "price"}.issubset(menus.columns):
        raise ValueError("CSV menu harus memiliki kolom name dan price.")

    orders = rows.drop_duplicates("id_pesanan").rename(
        columns={"id_pesanan": "id", "total_pesanan": "total_amount"}
    ).copy()
    items = rows.rename(columns={"id_pesanan": "order_id"}).copy()
    orders["total_amount"] = pd.to_numeric(orders["total_amount"], errors="raise")
    orders["jam_wib"] = pd.to_numeric(orders["jam_wib"], errors="raise")
    items["qty"] = pd.to_numeric(items["qty"], errors="raise")
    items["subtotal"] = pd.to_numeric(items["subtotal"], errors="raise")
    menus["price"] = pd.to_numeric(
        menus["price"].astype(str).str.replace(r"[^0-9]", "", regex=True),
        errors="raise",
    )
    orders["tanggal_wib"] = pd.to_datetime(orders["tanggal_wib"])
    return orders, items, menus


def persen_ubah(sekarang, lalu):
    return round((sekarang - lalu) / lalu * 100) if lalu else None


def arah(sekarang, lalu):
    return "naik" if sekarang > lalu else "turun" if sekarang < lalu else "tetap"


def hitung_fakta() -> dict:
    orders, items, menus = muat_data()

    # --- tentukan periode (N hari terakhir) dan periode pembanding (N hari sebelumnya)
    akhir = orders[orders["status"] != "Dibatalkan"]["tanggal_wib"].max()
    if PERIODE_HARI:
        awal = akhir - pd.Timedelta(days=PERIODE_HARI - 1)
        awal_lalu = awal - pd.Timedelta(days=PERIODE_HARI)
        dalam = orders[(orders["tanggal_wib"] >= awal) & (orders["tanggal_wib"] <= akhir)]
        lalu = orders[(orders["tanggal_wib"] >= awal_lalu) & (orders["tanggal_wib"] < awal)]
    else:
        dalam, lalu = orders, orders.iloc[0:0]

    batal = dalam[dalam["status"] == "Dibatalkan"]
    valid = dalam[dalam["status"] != "Dibatalkan"]
    valid_lalu = lalu[lalu["status"] != "Dibatalkan"]
    items_lalu = items[items["order_id"].isin(valid_lalu["id"])]
    items = items[items["order_id"].isin(valid["id"])]

    # Semua menu ikut dihitung, termasuk yang belum pernah terjual (porsi 0).
    per_menu = (items.groupby("menu_name")
                .agg(porsi=("qty", "sum"), pendapatan=("subtotal", "sum"))
                .reindex(menus["name"], fill_value=0).rename_axis("menu_name").reset_index())
    per_menu["harga"] = per_menu["menu_name"].map(dict(zip(menus["name"], menus["price"])))
    per_menu = per_menu.sort_values("porsi", ascending=False, kind="stable").reset_index(drop=True)
    jam = valid["jam_wib"].value_counts()
    hari = valid["hari"].value_counts() if "hari" in valid else pd.Series(dtype=int)

    tren = (valid.groupby("tanggal_wib")
            .agg(transaksi=("id", "count"), pendapatan=("total_amount", "sum")))

    def jelas(hitungan) -> bool:
        """True kalau urutan pertama unggul lebih dari BATAS_SELISIH_JELAS dari urutan kedua."""
        if len(hitungan) < 2:
            return len(hitungan) == 1
        a, b = hitungan.iloc[0], hitungan.iloc[1]
        return bool((a - b) / a > BATAS_SELISIH_JELAS)

    def porsi_pilihan(kolom, per_hari):
        if kolom not in items:
            return []
        n = items.groupby(kolom)["qty"].sum().sort_values(ascending=False)
        return [{"pilihan": k, "porsi": int(v), "porsi_per_hari": per_hari(v),
                 "persen": round(v / n.sum() * 100)} for k, v in n.items()]

    n_trx = int(len(valid))
    hari_buka = max(int(valid["tanggal_wib"].nunique()), 1)
    per_hari = lambda n: int(round(n / hari_buka))
    pend = int(valid["total_amount"].sum())
    rata_trx = int(round(pend / n_trx)) if n_trx else 0

    # --- perbandingan dengan periode sebelumnya (SEMUA dihitung program, termasuk persen)
    n_lalu, pend_lalu = int(len(valid_lalu)), int(valid_lalu["total_amount"].sum())
    banding = {"ada": bool(PERIODE_HARI and n_lalu > 0)}
    if banding["ada"]:
        porsi_lalu = items_lalu.groupby("menu_name")["qty"].sum()
        pend_menu_lalu = items_lalu.groupby("menu_name")["subtotal"].sum()
        berubah = []
        for r in per_menu.itertuples():
            a, b = int(porsi_lalu.get(r.menu_name, 0)), int(r.porsi)
            if abs(b - a) >= MIN_PORSI_BERUBAH and a and abs(b - a) / a * 100 >= MIN_PERSEN_BERUBAH:
                pa, pb = int(pend_menu_lalu.get(r.menu_name, 0)), int(r.pendapatan)
                berubah.append({"menu": r.menu_name, "porsi_periode_lalu": a, "porsi_sekarang": b,
                                "arah": "naik" if b > a else "turun",
                                "pendapatan_periode_lalu": pa, "pendapatan_sekarang": pb,
                                "selisih_pendapatan": pb - pa})
        berubah.sort(key=lambda x: -abs(x["selisih_pendapatan"]))
        banding.update({
            "periode_lalu": f"{valid_lalu['tanggal_wib'].min():%Y-%m-%d} s.d. {valid_lalu['tanggal_wib'].max():%Y-%m-%d}",
            "transaksi_periode_lalu": n_lalu,
            "pendapatan_periode_lalu": pend_lalu,
            "arah_transaksi": arah(n_trx, n_lalu),
            "persen_perubahan_transaksi": persen_ubah(n_trx, n_lalu),
            "arah_pendapatan": arah(pend, pend_lalu),
            "persen_perubahan_pendapatan": persen_ubah(pend, pend_lalu),
            "menu_berubah": berubah[:3],
        })

    # --- jam ramai (3 teratas) dan rentang sepi terpanjang, dihitung program
    jam_ramai = [{"jam": f"{int(k):02d}:00", "transaksi_selama_periode": int(v),
                  "transaksi_per_hari": per_hari(v), "persen_dari_total": round(v / n_trx * 100)}
                 for k, v in jam.head(3).items()] if n_trx else []
    rentang_sepi = None
    if len(jam):
        jam_buka = range(int(jam.index.min()), int(jam.index.max()) + 1)
        rata = n_trx / len(jam_buka)
        runs, cur = [], []
        for h in jam_buka:
            if jam.get(h, 0) < RASIO_SEPI * rata:
                cur.append(h)
            else:
                if cur:
                    runs.append(cur)
                cur = []
        if cur:
            runs.append(cur)
        runs = [r for r in runs if len(r) >= 2]
        if runs:
            r = max(runs, key=len)
            rentang_sepi = {"dari": f"{r[0]:02d}:00", "sampai": f"{r[-1]:02d}:00",
                            "jam": [f"{h:02d}:00" for h in r],
                            "maks_transaksi_per_jam_selama_periode": int(max(jam.get(h, 0) for h in r))}
    semua_pesanan = len(valid) + len(batal)
    persen_batal = round(len(batal) / semua_pesanan * 100) if semua_pesanan else 0

    menu_pend = per_menu.sort_values("pendapatan", ascending=False, kind="stable")
    return {
        "periode": f"{valid['tanggal_wib'].min():%Y-%m-%d} s.d. {valid['tanggal_wib'].max():%Y-%m-%d}",
        "jumlah_hari_buka": hari_buka,
        "jumlah_transaksi": n_trx,
        "transaksi_per_hari": per_hari(n_trx),
        "total_pendapatan": pend,
        "rata_rata_per_transaksi": rata_trx,
        "pendapatan_per_hari": per_hari(pend),
        "pesanan_aktif": int(valid["status"].isin(["Menunggu", "Diproses"]).sum()),
        "pesanan_dibatalkan": int(len(batal)),
        "persen_pesanan_dibatalkan": persen_batal,
        "pembatalan_tinggi": persen_batal >= BATAS_BATAL_TINGGI,
        "data_sedikit": n_trx < BATAS_DATA_SEDIKIT,
        "dibanding_periode_lalu": banding,
        "daftar_menu": menus["name"].tolist(),
        "menu_terlaris": per_menu.iloc[0]["menu_name"] if len(per_menu) else None,
        "menu_paling_sedikit": per_menu.iloc[-1]["menu_name"] if len(per_menu) else None,
        "menu_pendapatan_tertinggi": menu_pend.iloc[0]["menu_name"] if len(menu_pend) else None,
        "penjualan_per_menu": [{"menu": r.menu_name, "harga": int(r.harga), "porsi": int(r.porsi),
                                "porsi_per_hari": per_hari(r.porsi), "pendapatan": int(r.pendapatan)}
                               for r in per_menu.itertuples()],
        "jam_tersibuk": f"{int(jam.index[0]):02d}:00" if len(jam) else None,
        "jam_tersibuk_jelas": jelas(jam) and n_trx >= BATAS_DATA_SEDIKIT,
        "transaksi_jam_tersibuk_per_hari": per_hari(jam.iloc[0]) if len(jam) else 0,
        "jam_ramai": jam_ramai,
        "rentang_sepi_terpanjang": rentang_sepi,
        "transaksi_per_jam_selama_periode": [{"jam": f"{int(k):02d}:00", "transaksi": int(v)} for k, v in jam.sort_index().items()],
        "hari_tersibuk": hari.index[0] if len(hari) else None,
        "hari_tersibuk_jelas": jelas(hari) and n_trx >= BATAS_DATA_SEDIKIT,
        "transaksi_per_nama_hari": [{"hari": k, "transaksi": int(v)} for k, v in hari.items()],
        "tren_harian": [{"tanggal": f"{t:%Y-%m-%d}", "transaksi": int(r.transaksi),
                         "pendapatan": int(r.pendapatan)} for t, r in tren.iterrows()],
        "bagian_ayam": porsi_pilihan("bagian_ayam", per_hari),
        "jenis_nasi": porsi_pilihan("jenis_nasi", per_hari),
        "sambal": porsi_pilihan("sambal", per_hari),
    }


# ---------- 2. AI ----------
def panggil_ai(prompt: str) -> str:
    if os.environ.get("GEMINI_API_KEY"):
        from google import genai
        client = genai.Client()
        return client.models.generate_content(model=MODEL, contents=prompt).text

    print("\n[MODE MANUAL] GEMINI_API_KEY belum terbaca.")
    print("=" * 60 + "\nSALIN PROMPT INI KE AI (pakai chat baru):\n")
    print(prompt)
    print("=" * 60)
    print("Tempel balasan AI (JSON) di bawah, lalu Enter di baris kosong:")
    baris = []
    while True:
        teks = input()
        if teks == "":
            break
        baris.append(teks)
    return "\n".join(baris)


def baca_json(balasan: str):
    bersih = re.sub(r"^```(?:json)?|```$", "", balasan.strip(), flags=re.MULTILINE).strip()
    return json.loads(bersih)


# ---------- 3. PENGECEK: apakah tulisan AI sesuai fakta? ----------
def angka_dari_teks(teks: str) -> list:
    """'Rp13.200.000' -> 13200000, '13,2 juta' -> 13200000, '12:00' -> 12, 0, '11.30' -> 11.3"""
    hasil = []
    for token, satuan in re.findall(r"(\d[\d.,]*\d|\d)\s*(juta|jt|ribu|rb)?", teks.lower()):
        if re.fullmatch(r"\d{1,3}(\.\d{3})+", token):
            nilai = float(token.replace(".", ""))
        else:
            try:
                nilai = float(token.replace(",", "."))
            except ValueError:
                continue
        nilai *= {"juta": 1e6, "jt": 1e6, "ribu": 1e3, "rb": 1e3}.get(satuan, 1)
        hasil.append(nilai)
    return hasil


def angka_sah(fakta) -> set:
    """Semua angka yang muncul di fakta, termasuk yang ada di dalam tanggal dan jam."""
    sah = set()
    if isinstance(fakta, bool):
        return sah
    if isinstance(fakta, (int, float)):
        sah.add(float(fakta))
        sah.add(float(abs(fakta)))      # "turun 12%" boleh ditulis 12 walau di data -12
    elif isinstance(fakta, str):
        sah |= {float(x) for x in re.findall(r"\d+", fakta)}
    elif isinstance(fakta, dict):
        for v in fakta.values():
            sah |= angka_sah(v)
    elif isinstance(fakta, list):
        for v in fakta:
            sah |= angka_sah(v)
    return sah


# Jam berdiri sendiri, supaya "Rp17.000" tidak terbaca sebagai jam.
JAM_POLA = r"(?<![\d.,])(\d{1,2})[:.]00(?!\d|[.,]\d)"
STAF = r"\bstaf\b|karyawan|pegawai|tenaga kerja"
SATU_TINDAKAN = r"\batau\s+(buat|tawarkan|siapkan|evaluasi|tambah|kurangi|ubah|naikkan|turunkan|berikan)"
ARAH_PERUBAHAN = r"turun|naik|menurun|meningkat|berkurang|bertambah|penurunan|kenaikan|peningkatan"
PERIODE_KATA = r"seminggu|sepekan|selama periode|dalam periode|periode ini|selama \d+ hari|dalam \d+ hari"
PENGISI = r"kebutuhan operasional|operasional warung|secara optimal|meningkatkan efisiensi|agar lebih baik"
UNTUNG_RUGI = r"\b(ke)?untungan\b|\buntung\b|\blaba\b|\brugi\b|kerugian|\bprofit\b|\bmargin\b"
UBAH_HARGA = r"(turunkan|menurunkan|naikkan|menaikkan|ubah|mengubah|sesuaikan|menyesuaikan)\s+harga"
HARI = ["senin", "selasa", "rabu", "kamis", "jumat", "sabtu", "minggu"]
SARAN_UMUM = (r"catat(kan)? (setiap hari |semua )?pesanan|tingkatkan (kualitas|pelayanan)|"
              r"perhatikan menu (yang )?(sering|laris)|pantau penjualan|terus (pantau|evaluasi)")
KATA_PERUBAHAN = r"\bnaik\b|\bturun\b|meningkat|menurun|penurunan|kenaikan|peningkatan|dibanding(kan)? (dengan )?(periode|minggu|pekan|bulan)|periode (lalu|sebelumnya)"


def alias_menu(nama: str) -> str:
    """'Nasi Ayam Goreng Kremes' -> 'goreng kremes' (supaya 'Kremes' saja juga dikenali)."""
    return re.sub(r"^nasi (ayam )?", "", nama.lower()).strip()


def menu_disebut(kalimat: str, daftar_menu: list) -> list:
    k = kalimat.lower()
    return [m for m in daftar_menu
            if m.lower() in k or alias_menu(m) in k or alias_menu(m).split()[-1] in k.split()]


def cek_insight(balasan: str, fakta: dict) -> tuple:
    """Kembalikan (insight, daftar_masalah). Daftar kosong = lolos."""
    try:
        insight = baca_json(balasan)
        ringkasan = str(insight["ringkasan"])
        saran = [str(s) for s in insight["saran"]]
    except (json.JSONDecodeError, KeyError, TypeError, AttributeError):
        return None, ["Balasan bukan JSON dengan format yang diminta"]

    masalah = []
    semua_teks = " ".join([ringkasan] + saran)
    kalimat = [k for k in re.split(r"(?<=[.!?])\s+", semua_teks) if k.strip()]
    sah = angka_sah(fakta)
    banding = fakta["dibanding_periode_lalu"]

    asing = sorted({a for a in angka_dari_teks(semua_teks) if a not in sah})
    if asing:
        masalah.append(f"Angka tidak ada di data: {[int(a) if a.is_integer() else a for a in asing]}")

    # v7: data hanya total penjualan, tidak ada modal.
    if re.search(UNTUNG_RUGI, semua_teks.lower()):
        masalah.append("Menyebut untung/rugi padahal data hanya total penjualan")

    for k in kalimat:
        rendah = k.lower()
        disebut = menu_disebut(k, fakta["daftar_menu"])
        if re.search(r"terlaris|paling laris|paling diminati|paling banyak dipesan|favorit", rendah) \
                and disebut and fakta["menu_terlaris"] not in disebut:
            masalah.append(f"Salah sebut menu terlaris: '{k.strip()}'")
        if re.search(r"paling sedikit|kurang laris|paling rendah|paling sepi", rendah) \
                and disebut and fakta["menu_paling_sedikit"] not in disebut:
            masalah.append(f"Salah sebut menu paling sedikit: '{k.strip()}'")
        if re.search(r"tersibuk|paling ramai|puncak", rendah):
            hari_disebut = [h for h in HARI if h in rendah]
            jam = re.findall(JAM_POLA, k)
            if hari_disebut and not fakta["hari_tersibuk_jelas"]:
                masalah.append(f"Menyebut hari tersibuk padahal penjualan merata: '{k.strip()}'")
            elif hari_disebut and fakta["hari_tersibuk"] and fakta["hari_tersibuk"].lower() not in hari_disebut:
                masalah.append(f"Salah sebut hari tersibuk: '{k.strip()}'")
            if jam and not fakta["jam_tersibuk_jelas"]:
                masalah.append(f"Menyebut jam tersibuk padahal penjualan merata: '{k.strip()}'")
            elif jam and fakta["jam_tersibuk"] and f"{int(jam[0]):02d}:00" != fakta["jam_tersibuk"]:
                masalah.append(f"Salah sebut jam tersibuk: '{k.strip()}'")
        if re.search(r"sepi|lengang", rendah):
            jam = re.findall(JAM_POLA, k)
            rentang = (fakta["rentang_sepi_terpanjang"] or {}).get("jam", [])
            if jam and any(f"{int(j):02d}:00" not in rentang for j in jam):
                masalah.append(f"Jam sepi di luar rentang sepi dari program: '{k.strip()}'")

    if not banding["ada"] and re.search(KATA_PERUBAHAN, semua_teks.lower()):
        masalah.append("Membandingkan dengan periode lain padahal tidak ada data pembanding")
    if banding["ada"]:
        if not re.search(KATA_PERUBAHAN, ringkasan.lower()):
            masalah.append("Ada data pembanding tapi ringkasan tidak menyebut perubahannya")

    for s in saran:
        rendah = s.lower()
        if re.search(SARAN_UMUM, rendah):
            masalah.append(f"Saran terlalu umum: '{s}'")
        if re.search(STAF, rendah):
            masalah.append(f"Saran soal staf padahal tidak ada datanya: '{s}'")
        if re.search(SATU_TINDAKAN, rendah):
            masalah.append(f"Satu saran berisi dua tindakan: '{s}'")
        if re.search(UBAH_HARGA, rendah):
            masalah.append(f"Saran ubah harga tanpa data modal: '{s}'")
        if re.search(r"promo|diskon", rendah) and not menu_disebut(s, fakta["daftar_menu"]):
            masalah.append(f"Promo tanpa menyebut menu: '{s}'")
        sepi = fakta["rentang_sepi_terpanjang"]
        if menu_disebut(s, fakta["daftar_menu"]) and ("sepi" in rendah or (sepi and sepi["dari"] in s)):
            masalah.append(f"Menu dan jam sepi digabung dalam satu poin: '{s}'")
        if re.search(PENGISI, rendah):
            masalah.append(f"Kalimat pengisi: '{s}'")
        # saran stok = satu kelompok, maksimal 3 angka, dikaitkan dengan jam ramai
        if re.search(r"siapkan|persiapkan|stok|sediakan", rendah) and "sepi" not in rendah:
            jam_di_saran = re.findall(JAM_POLA, s)
            if "transaksi" in rendah:
                masalah.append(f"Saran stok mencampur porsi harian dengan jumlah transaksi: '{s}'")
            if len(angka_dari_teks(re.sub(JAM_POLA, " ", s))) > MAKS_ANGKA_SARAN_STOK:
                masalah.append(f"Saran stok berupa deretan angka (maks {MAKS_ANGKA_SARAN_STOK}): '{s}'")
            if fakta["jam_tersibuk_jelas"] and fakta["jam_ramai"]:
                ramai = {j["jam"] for j in fakta["jam_ramai"]}
                if not jam_di_saran:
                    masalah.append(f"Saran stok tidak dikaitkan dengan jam ramai: '{s}'")
                elif any(f"{int(j):02d}:00" not in ramai for j in jam_di_saran):
                    masalah.append(f"Saran stok menyebut jam yang bukan jam ramai: '{s}'")

    if re.search(r"-\s?rp", semua_teks.lower()):
        masalah.append("Memakai tanda minus (-Rp...) padahal diminta kata naik/turun")
    for k in re.split(r"(?<=[.!?])\s+", ringkasan):
        if re.search(r"selisih", k.lower()) and not re.search(ARAH_PERUBAHAN, k.lower()):
            masalah.append(f"Kalimat menyebut selisih tanpa arah naik/turun: '{k.strip()}'")
    # angka per jam adalah total selama periode -> kalimatnya harus menyebut periode.
    for teks in [ringkasan] + saran:
        angka_t = set(angka_dari_teks(re.sub(JAM_POLA, " ", teks)))
        pakai_total = any(j["jam"] in teks and float(j["transaksi_selama_periode"]) in angka_t
                          for j in fakta["jam_ramai"])
        r_ = fakta["rentang_sepi_terpanjang"]
        if r_ and r_["dari"] in teks and float(r_["maks_transaksi_per_jam_selama_periode"]) in angka_t:
            pakai_total = True
        if pakai_total and not re.search(PERIODE_KATA, teks.lower()):
            masalah.append(f"Angka total periode ditulis tanpa menyebut periodenya: '{teks}'")
    if not fakta["pembatalan_tinggi"] and re.search(r"batal", semua_teks.lower()):
        masalah.append(f"Membahas pembatalan padahal hanya {fakta['persen_pesanan_dibatalkan']}% pesanan")

    # Nama warung & jenis nasi bukan nama menu, jadi diabaikan.
    teks_menu = semua_teks.lower().replace(NAMA_WARUNG.lower(), " ")
    kenal = " ".join([m.lower() for m in fakta["daftar_menu"]] +
                     [str(n["pilihan"]).lower() for n in fakta["jenis_nasi"]])
    for kata in re.findall(r"\bnasi (?:ayam )?(\w+)", teks_menu):
        if kata not in kenal:
            masalah.append(f"Menu tidak dikenal: 'Nasi ... {kata}'")

    if fakta["data_sedikit"] and not re.search(r"sedikit|terbatas|belum (pasti|cukup)", ringkasan.lower()):
        masalah.append("Data masih sedikit tapi AI tidak menyebutkannya")
    total_porsi, harian = set(), set()
    for kelompok in ("bagian_ayam", "jenis_nasi", "sambal", "penjualan_per_menu"):
        for x in fakta[kelompok]:
            total_porsi.add(float(x["porsi"]))
            harian.add(float(x["porsi_per_hari"]))
    total_porsi -= harian
    for s in saran:
        rendah = s.lower()
        # v7: jam saja bukan dasar angka.
        if not angka_dari_teks(re.sub(JAM_POLA, " ", s)):
            masalah.append(f"Saran tanpa dasar angka: '{s}'")
        if re.search(r"siapkan|persiapkan|stok|sediakan", rendah) and \
                any(a in total_porsi for a in angka_dari_teks(re.sub(JAM_POLA, " ", s))):
            masalah.append(f"Saran stok memakai total periode, bukan per hari: '{s}'")
        if re.search(r"batal", rendah) and re.search(r"karena|akibat|disebabkan|dapur|pelayanan|lambat", rendah) \
                and not re.search(r"cari tahu|penyebab|telusuri|selidiki|cek|periksa|tanyakan", rendah):
            masalah.append(f"Menebak penyebab yang tidak ada di data: '{s}'")
    if not 1 <= len(saran) <= 3:
        masalah.append(f"Jumlah saran harus 1-3, dapat {len(saran)}")
    return insight, masalah


# ---------- 4. CADANGAN: insight buatan program kalau AI ngawur ----------
def rupiah(n: int) -> str:
    return f"Rp{n:,}".replace(",", ".")


def kalimat_banding(f: dict) -> str:
    b = f["dibanding_periode_lalu"]
    if not b["ada"]:
        return ""
    teks = (f" Transaksi {b['arah_transaksi']} dari {b['transaksi_periode_lalu']} "
            f"di periode lalu menjadi {f['jumlah_transaksi']}.")
    return teks


def insight_cadangan(f: dict) -> dict:
    ringkasan = (f"Periode {f['periode']}: {f['jumlah_transaksi']} transaksi dengan total penjualan "
                 f"{rupiah(f['total_pendapatan'])}. Menu terlaris {f['menu_terlaris']}.")
    ringkasan += kalimat_banding(f)
    if f["data_sedikit"]:
        ringkasan += " Data masih sedikit, jadi pola belum pasti."
    saran = []
    ayam = f["bagian_ayam"][0] if f["bagian_ayam"] else None
    if f["jam_tersibuk"] and f["jam_tersibuk_jelas"]:
        bahan = (f"sekitar {ayam['porsi_per_hari']} porsi {ayam['pilihan']} per hari "
                 f"({ayam['persen']}% pilihan pembeli)") if ayam else "bahan"
        waktu = f"hari {f['hari_tersibuk']}" if f["hari_tersibuk_jelas"] else "setiap hari karena penjualan merata"
        saran.append(f"Siapkan {bahan}, terutama menjelang jam {f['jam_tersibuk']}, {waktu}.")
    sedikit = next((m for m in f["penjualan_per_menu"] if m["menu"] == f["menu_paling_sedikit"]), None)
    if sedikit and f["menu_paling_sedikit"] != f["menu_terlaris"]:
        saran.append(f"Evaluasi {sedikit['menu']} yang baru terjual {sedikit['porsi']} porsi "
                     f"dengan harga {rupiah(sedikit['harga'])}.")
    if f["pembatalan_tinggi"]:
        saran.append(f"Cari tahu penyebab {f['pesanan_dibatalkan']} pesanan dibatalkan "
                     f"({f['persen_pesanan_dibatalkan']}% dari semua pesanan).")
    if f["pesanan_aktif"]:
        saran.append(f"Ada {f['pesanan_aktif']} pesanan aktif yang perlu segera diproses.")
    return {"ringkasan": ringkasan, "saran": saran[:3] or ["Belum ada saran, data belum cukup."]}


def buat_insight(fakta: dict) -> dict:
    """Dipakai di aplikasi: AI dulu, cadangan kalau AI gagal atau ngawur."""
    prompt = PROMPT.format(nama_warung=NAMA_WARUNG, fakta=json.dumps(fakta, ensure_ascii=False, indent=2))
    try:
        insight, masalah = cek_insight(panggil_ai(prompt), fakta)
    except Exception as e:                       # API mati, kuota habis, dll.
        insight, masalah = None, [f"AI gagal dipanggil: {e}"]
    if masalah:
        return {"sumber": "cadangan", "masalah_ai": masalah, **insight_cadangan(fakta)}
    return {"sumber": "ai", "masalah_ai": [], **insight}


def tampilkan(hasil: dict) -> None:
    print(f"\nINSIGHT (sumber: {hasil['sumber'].upper()})")
    print(hasil["ringkasan"])
    for s in hasil["saran"]:
        print(f"  - {s}")
    if hasil["masalah_ai"]:
        print("\nJawaban AI ditolak karena:")
        for m in hasil["masalah_ai"]:
            print(f"  ! {m}")


def main():
    tampilkan(buat_insight(hitung_fakta()))


# ---------- 5. UJI: buktikan pengecek bekerja & AI tidak ngawur ----------
def uji():
    fakta = hitung_fakta()
    b = fakta["dibanding_periode_lalu"]
    ada_banding = b["ada"]
    n = fakta["jumlah_transaksi"]
    # kalimat perubahan yang BENAR, ditempel ke semua jawaban uji
    perubahan = kalimat_banding(fakta)
    ramai_jelas = fakta["jam_tersibuk_jelas"] and fakta["jam_ramai"]
    jam_r = fakta["jam_ramai"][0]["jam"] if fakta["jam_ramai"] else "12:00"
    sambung_jam = f" sebelum jam {jam_r}" if ramai_jelas else ""
    ayam = fakta["bagian_ayam"][0] if fakta["bagian_ayam"] else None
    fakta_batal = {**fakta, "pembatalan_tinggi": True}

    def isi(ringkasan=None, saran=None, perubahan_ok=True):
        r = ringkasan if ringkasan is not None else f"Ada {n} transaksi."
        return {"ringkasan": r + (perubahan if perubahan_ok else ""),
                "saran": saran if saran is not None else [f"Ada {n} transaksi."]}

    print("=" * 60 + "\nA. UJI PENGECEK (jawaban jebakan harus ditolak)\n" + "=" * 60)
    salah_menu = [m for m in fakta["daftar_menu"] if m != fakta["menu_terlaris"]][0]
    sepi_menu = fakta["menu_paling_sedikit"]
    jebakan = [
        ("Menu terlaris salah", isi(f"{salah_menu} adalah menu terlaris."), fakta),
        ("Angka karangan", isi("Penjualan naik 37% dibanding bulan lalu."), fakta),
        ("Jam karangan", isi(saran=["Siapkan stok sebelum jam makan siang 11.30-13.30."]), fakta),
        ("Menu tidak ada", isi(saran=["Coba jual Nasi Ayam Geprek sebagai menu baru."]), fakta),
        ("Jam tersibuk salah", isi(f"Total {rupiah(fakta['total_pendapatan'])}, jam tersibuk "
                                   f"{[j['jam'] for j in fakta['transaksi_per_jam_selama_periode'] if j['jam'] != fakta['jam_tersibuk']][0]}."), fakta),
        ("Saran tanpa angka", isi(saran=["Tingkatkan pelayanan."]), fakta),
        ("Saran umum", isi(saran=[f"Catat pesanan setiap hari, ada {n} transaksi."]), fakta),
        ("Menebak penyebab batal", isi(saran=[f"Perbaiki alur pelayanan di dapur untuk menekan "
                                             f"{fakta['pesanan_dibatalkan']} pesanan dibatalkan."]), fakta_batal),
        ("Menyebut untung (v7)", isi(f"Keuntungan warung dari {n} transaksi."), fakta),
        ("Saran ubah harga (v7)", isi(saran=[f"Turunkan harga {sepi_menu}, ada {n} transaksi."]), fakta),
        ("Saran soal staf", isi(saran=[f"Tambah staf pada jam {jam_r}, ada {n} transaksi."]), fakta),
    ]
    porsi_sedikit = [x["porsi"] for x in fakta["penjualan_per_menu"] if x["menu"] == sepi_menu][0]
    jebakan.append(("Dua tindakan dalam satu saran", isi(saran=[
        f"Evaluasi harga {sepi_menu} atau buat promo, baru terjual {porsi_sedikit} porsi."]), fakta))
    if not fakta["pembatalan_tinggi"]:
        jebakan.append(("Pembatalan padahal rendah", isi(saran=[
            f"Cari tahu penyebab {fakta['pesanan_dibatalkan']} pesanan dibatalkan."]), fakta))
    if ramai_jelas:
        jebakan.append(("Jam sepi di luar rentang", isi(saran=[
            f"Tawarkan promo pada jam tersepi {jam_r}, ada {n} transaksi."]), fakta))
    r_ = fakta["rentang_sepi_terpanjang"]
    if r_:
        jebakan += [
            ("Angka total tanpa periode", isi(saran=[
                f"Tawarkan promo {sepi_menu} pada {r_['dari']} sampai {r_['sampai']}, "
                f"karena hanya {r_['maks_transaksi_per_jam_selama_periode']} transaksi per jam."]), fakta),
            ("Promo tanpa menu", isi(saran=[
                f"Buat promo pada {r_['dari']} sampai {r_['sampai']}, selama periode ini maksimal "
                f"{r_['maks_transaksi_per_jam_selama_periode']} transaksi per jam."]), fakta),
            ("Hanya jam sebagai angka (v7)", isi(saran=[
                f"Tawarkan promo {sepi_menu} pada {r_['dari']} sampai {r_['sampai']}."]), fakta),
        ]
    if ada_banding and b["menu_berubah"]:
        m0 = b["menu_berubah"][0]
        jebakan.append(("Selisih tanpa arah", isi(
            f"{m0['menu']} punya selisih penjualan {rupiah(abs(m0['selisih_pendapatan']))}."), fakta))
        jebakan.append(("Tanda minus", isi(
            f"{m0['menu']} {m0['arah']} dengan selisih penjualan -{rupiah(abs(m0['selisih_pendapatan']))}."), fakta))
    if ayam:
        jebakan += [
            ("Stok pakai total periode", isi(saran=[f"Persiapkan stok {ayam['pilihan']} sebanyak {ayam['porsi']} porsi{sambung_jam}."]), fakta),
            ("Kalimat pengisi", isi(saran=[f"Siapkan {ayam['porsi_per_hari']} porsi {ayam['pilihan']} per hari"
                                           f"{sambung_jam} untuk memenuhi kebutuhan operasional."]), fakta),
            ("Deretan angka stok", isi(saran=["Siapkan " + ", ".join(f"{x['porsi_per_hari']} porsi {x['pilihan']}"
                                             for x in (fakta['bagian_ayam'] + fakta['jenis_nasi'] + fakta['sambal'])[:5])
                                             + f" per hari{sambung_jam}."]), fakta),
        ]
        if ramai_jelas:
            jebakan.append(("Stok tanpa jam ramai", isi(saran=[f"Siapkan {ayam['porsi_per_hari']} porsi {ayam['pilihan']} per hari."]), fakta))
    if not ada_banding:
        jebakan.append(("Naik/turun tanpa pembanding", isi(f"Penjualan naik, ada {n} transaksi."), fakta))
    else:
        jebakan.append(("Ringkasan lupa perubahan", isi(perubahan_ok=False), fakta))
    if not fakta["hari_tersibuk_jelas"]:
        jebakan.append(("Hari tersibuk padahal merata", isi(f"Hari {fakta['hari_tersibuk']} adalah hari paling ramai."), fakta))
    pengecek_ok = True
    for nama, jawaban, fk in jebakan:
        _, m = cek_insight(json.dumps(jawaban), fk)
        pengecek_ok &= bool(m)
        print(f"  [{'KETAHUAN' if m else 'LOLOS?!'}] {nama}")

    benar = {
        "Insight cadangan": insight_cadangan(fakta),
        "Rupiah & jam di satu kalimat": isi(
            f"{NAMA_WARUNG} mencatat total {rupiah(fakta['total_pendapatan'])}"
            + (f" dan jam tersibuk pada {fakta['jam_tersibuk']}." if fakta["jam_tersibuk_jelas"] else "."),
            [f"Ada {n} transaksi dalam periode ini."]),
        "Menyebut nama warung & jenis nasi": isi(
            f"{NAMA_WARUNG} mencatat {n} transaksi.",
            [f"Siapkan nasi {fakta['jenis_nasi'][0]['pilihan']} {fakta['jenis_nasi'][0]['porsi_per_hari']} porsi per hari{sambung_jam}."]
            if fakta["jenis_nasi"] else [f"Ada {n} transaksi."]),
    }
    if ada_banding and b["menu_berubah"]:
        m0 = b["menu_berubah"][0]
        benar["Menyebut selisih penjualan menu dari program"] = isi(
            f"{m0['menu']} {m0['arah']} dari {m0['porsi_periode_lalu']} menjadi {m0['porsi_sekarang']} porsi, "
            f"selisih penjualan {rupiah(abs(m0['selisih_pendapatan']))}.",
            [f"Ada {n} transaksi dalam periode ini."])
    if r_:
        benar["Poin jam sepi terpisah"] = isi(saran=[
            f"Jam {r_['dari']} sampai {r_['sampai']} sepi (selama periode ini maksimal "
            f"{r_['maks_transaksi_per_jam_selama_periode']} transaksi per jam), manfaatkan untuk menyiapkan bahan."])
        jebakan_gabung = isi(saran=[
            f"Tawarkan promo {sepi_menu} pada jam sepi {r_['dari']} sampai {r_['sampai']}, baru terjual {porsi_sedikit} porsi."])
        _, m = cek_insight(json.dumps(jebakan_gabung), fakta)
        pengecek_ok &= bool(m)
        print(f"  [{'KETAHUAN' if m else 'LOLOS?!'}] Menu dan jam sepi digabung")
    for nama, jawaban in benar.items():
        _, m = cek_insight(json.dumps(jawaban), fakta)
        pengecek_ok &= not m
        print(f"  [{'DITERIMA' if not m else 'DITOLAK?!'}] Jawaban benar: {nama} {m or ''}")
    if not pengecek_ok:
        print("\nPengecek belum bisa dipercaya. Perbaiki cek_insight() dulu sebelum menguji AI.")
        return

    print("\n" + "=" * 60 + f"\nB. UJI AI ({JUMLAH_ULANG} kali)\n" + "=" * 60)
    prompt = PROMPT.format(nama_warung=NAMA_WARUNG, fakta=json.dumps(fakta, ensure_ascii=False, indent=2))
    lolos, baris_csv = 0, []
    for i in range(1, JUMLAH_ULANG + 1):
        insight, masalah = cek_insight(panggil_ai(prompt), fakta)
        lolos += not masalah
        print(f"\nPercobaan {i}: {'LOLOS' if not masalah else 'DITOLAK'}")
        if insight:
            print("  " + str(insight.get("ringkasan", "")))
            for sr in insight.get("saran", []):
                print(f"   - {sr}")
        for m in masalah:
            print(f"  ! {m}")
        baris_csv.append([datetime.now().strftime("%Y-%m-%d %H:%M"), VERSI_PROMPT, MODEL, i,
                          not masalah, " | ".join(masalah), "", ""])

    print(f"\nLolos pengecekan: {lolos} dari {JUMLAH_ULANG}")
    print("KESIMPULAN:", "AI LAYAK DIPAKAI untuk prompt ini." if lolos == JUMLAH_ULANG
          else "AI BELUM LAYAK. Perbaiki prompt, naikkan VERSI_PROMPT, lalu uji lagi.")
    print("\nNILAI MANUAL (isi kolom skor_saran di CSV, 1-3):")
    print("  1 = saran tidak nyambung dengan data / tidak masuk akal")
    print("  2 = nyambung tapi umum, pemilik sudah tahu")
    print("  3 = nyambung, spesifik, dan bisa langsung dilakukan")

    baru = not os.path.exists(FILE_HASIL)
    with open(FILE_HASIL, "a", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        if baru:
            w.writerow(["waktu", "versi_prompt", "model", "percobaan", "lolos_cek",
                        "masalah", "skor_saran (1-3, isi manual)", "komentar"])
        w.writerows(baris_csv)
    print(f"Hasil disimpan ke {FILE_HASIL}")


if __name__ == "__main__":
    main()