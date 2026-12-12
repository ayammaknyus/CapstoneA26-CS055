# ============================================================
# AI INSIGHT PENJUALAN v3 - PesanKu A26-CS055
# v2: harga menu ikut dikirim, penanda "tersibuk tapi selisihnya tipis",
#     menu yang tidak laku sama sekali ikut terhitung, saran wajib berdasar angka.
# v3: rata-rata PER HARI dihitung program (untuk saran stok harian),
#     saran stok yang memakai total sebulan ditolak, menebak penyebab ditolak.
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

import pandas as pd

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

# ---------- PENGATURAN (cuma bagian ini yang perlu diubah) ----------
DATA_PATH = "Dataset A26-CS055.csv"   # wajib punya sheet orders, order_items, menus
NAMA_WARUNG = "Warung Nasi Ayam Mak Nyus"   # diabaikan saat mengecek nama menu
MODEL = "gemini-3.6-flash"          # pastikan sama dengan nama model di Google AI Studio
VERSI_PROMPT = "v3"
BATAS_DATA_SEDIKIT = 30             # di bawah ini, AI wajib bilang data masih sedikit
BATAS_SELISIH_JELAS = 0.10        # tersibuk harus unggul >10% dari urutan kedua, kalau tidak = "merata"
JUMLAH_ULANG = 3                    # khusus uji()
FILE_HASIL = "hasil_uji_insight.csv"

PROMPT = """Kamu asisten bisnis untuk pemilik {nama_warung}.
Di bawah ini fakta penjualan yang SUDAH DIHITUNG program. Anggap semuanya benar.

Tulis insight dalam JSON dengan format:
{{"ringkasan": "1-2 kalimat", "saran": ["saran 1", "saran 2", "saran 3"]}}

Aturan:
- Hanya boleh memakai angka yang ada di fakta. Jangan menghitung, membulatkan, atau membuat persentase sendiri.
- Tulis rupiah lengkap dengan titik, contoh Rp13.200.000. Tulis jam seperti 12:00.
- Hanya sebut menu yang ada di "daftar_menu". Jangan mengarang menu atau paket baru.
- Setiap saran WAJIB menyebut minimal satu angka dari fakta sebagai dasarnya, dan harus bisa langsung dilakukan pemilik.
- Kalau menyarankan stok atau persiapan, sebut bahan yang spesifik dan pakai angka "per_hari",
  BUKAN total periode. Contoh benar: "siapkan sekitar 17 porsi dada per hari".
- Jangan menebak penyebab sesuatu yang tidak ada di data (misalnya penyebab pembatalan).
  Sarankan pemilik untuk mencari tahu penyebabnya.
- Kalau membahas menu yang kurang laku, perhatikan juga harganya dibanding menu lain.
- Jika "hari_tersibuk_jelas" bernilai false, JANGAN sebut satu hari sebagai tersibuk; katakan penjualan merata antar hari.
  Aturan yang sama berlaku untuk "jam_tersibuk_jelas".
- Jika "data_sedikit" bernilai true, katakan di ringkasan bahwa data masih sedikit sehingga pola belum pasti.
- Balas HANYA dengan JSON, tanpa kalimat lain.

Fakta:
{fakta}
"""


# ---------- 1. PROGRAM: hitung semua fakta ----------
def hitung_fakta() -> dict:
    orders = pd.read_excel(DATA_PATH, sheet_name="orders")
    items = pd.read_excel(DATA_PATH, sheet_name="order_items")
    menus = pd.read_excel(DATA_PATH, sheet_name="menus")

    # Tanggal & jam WIB. Kalau kolom WIB tidak ada, ubah dari UTC (+7 jam).
    if "tanggal_wib" not in orders or "jam_wib" not in orders:
        wib = pd.to_datetime(orders["created_at (UTC)"]) + pd.Timedelta(hours=7)
        orders["tanggal_wib"], orders["jam_wib"] = wib.dt.normalize(), wib.dt.hour
    orders["tanggal_wib"] = pd.to_datetime(orders["tanggal_wib"])

    batal = orders[orders["status"] == "Dibatalkan"]
    valid = orders[orders["status"] != "Dibatalkan"]
    items = items[items["order_id"].isin(valid["id"])]

    # Semua menu ikut dihitung, termasuk yang belum pernah terjual (porsi 0).
    per_menu = (items.groupby("menu_name")
                .agg(porsi=("qty", "sum"), pendapatan=("subtotal", "sum"))
                .reindex(menus["name"], fill_value=0).rename_axis("menu_name").reset_index())
    per_menu["harga"] = per_menu["menu_name"].map(dict(zip(menus["name"], menus["price"])))
    per_menu = per_menu.sort_values("porsi", ascending=False, kind="stable").reset_index(drop=True)
    jam = valid["jam_wib"].value_counts()
    hari = valid["hari"].value_counts() if "hari" in valid else pd.Series(dtype=int)

    akhir = valid["tanggal_wib"].max()
    tren = (valid[valid["tanggal_wib"] > akhir - pd.Timedelta(days=7)]
            .groupby("tanggal_wib").agg(transaksi=("id", "count"), pendapatan=("total_amount", "sum")))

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
    return {
        "periode": f"{valid['tanggal_wib'].min():%Y-%m-%d} s.d. {akhir:%Y-%m-%d}",
        "jumlah_hari_buka": hari_buka,
        "jumlah_transaksi": n_trx,
        "transaksi_per_hari": per_hari(n_trx),
        "total_pendapatan": int(valid["total_amount"].sum()),
        "rata_rata_per_transaksi": int(round(valid["total_amount"].sum() / n_trx)) if n_trx else 0,
        "pendapatan_per_hari": per_hari(valid["total_amount"].sum()),
        "pesanan_aktif": int(valid["status"].isin(["Menunggu", "Diproses"]).sum()),
        "pesanan_dibatalkan": int(len(batal)),
        "data_sedikit": n_trx < BATAS_DATA_SEDIKIT,
        "daftar_menu": menus["name"].tolist(),
        "menu_terlaris": per_menu.iloc[0]["menu_name"] if len(per_menu) else None,
        "menu_paling_sedikit": per_menu.iloc[-1]["menu_name"] if len(per_menu) else None,
        "penjualan_per_menu": [{"menu": r.menu_name, "harga": int(r.harga), "porsi": int(r.porsi),
                                "porsi_per_hari": per_hari(r.porsi), "pendapatan": int(r.pendapatan)}
                               for r in per_menu.itertuples()],
        "jam_tersibuk": f"{int(jam.index[0]):02d}:00" if len(jam) else None,
        "jam_tersibuk_jelas": jelas(jam),
        "transaksi_jam_tersibuk_per_hari": per_hari(jam.iloc[0]) if len(jam) else 0,
        "transaksi_per_jam": [{"jam": f"{int(k):02d}:00", "transaksi": int(v)} for k, v in jam.sort_index().items()],
        "hari_tersibuk": hari.index[0] if len(hari) else None,
        "hari_tersibuk_jelas": jelas(hari),
        "transaksi_per_nama_hari": [{"hari": k, "transaksi": int(v)} for k, v in hari.items()],
        "tren_7_hari_terakhir": [{"tanggal": f"{t:%Y-%m-%d}", "transaksi": int(r.transaksi),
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
    elif isinstance(fakta, str):
        sah |= {float(x) for x in re.findall(r"\d+", fakta)}
    elif isinstance(fakta, dict):
        for v in fakta.values():
            sah |= angka_sah(v)
    elif isinstance(fakta, list):
        for v in fakta:
            sah |= angka_sah(v)
    return sah


HARI = ["senin", "selasa", "rabu", "kamis", "jumat", "sabtu", "minggu"]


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

    asing = sorted({a for a in angka_dari_teks(semua_teks) if a not in sah})
    if asing:
        masalah.append(f"Angka tidak ada di data: {[int(a) if a.is_integer() else a for a in asing]}")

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
            # Jam harus berdiri sendiri, supaya "Rp13.200.000" tidak terbaca sebagai jam 00:00.
            jam = re.findall(r"(?<![\d.,])(\d{1,2})[:.]00(?!\d|[.,]\d)", k)
            if hari_disebut and not fakta["hari_tersibuk_jelas"]:
                masalah.append(f"Menyebut hari tersibuk padahal penjualan merata: '{k.strip()}'")
            elif hari_disebut and fakta["hari_tersibuk"] and fakta["hari_tersibuk"].lower() not in hari_disebut:
                masalah.append(f"Salah sebut hari tersibuk: '{k.strip()}'")
            if jam and not fakta["jam_tersibuk_jelas"]:
                masalah.append(f"Menyebut jam tersibuk padahal penjualan merata: '{k.strip()}'")
            elif jam and fakta["jam_tersibuk"] and f"{int(jam[0]):02d}:00" != fakta["jam_tersibuk"]:
                masalah.append(f"Salah sebut jam tersibuk: '{k.strip()}'")

    # Nama warung & jenis nasi (misalnya "nasi daun-jeruk") bukan nama menu, jadi diabaikan.
    teks_menu = semua_teks.lower().replace(NAMA_WARUNG.lower(), " ")
    kenal = " ".join([m.lower() for m in fakta["daftar_menu"]] +
                     [str(n["pilihan"]).lower() for n in fakta["jenis_nasi"]])
    for kata in re.findall(r"\bnasi (?:ayam )?(\w+)", teks_menu):
        if kata not in kenal:
            masalah.append(f"Menu tidak dikenal: 'Nasi ... {kata}'")

    if fakta["data_sedikit"] and not re.search(r"sedikit|terbatas|belum (pasti|cukup)", ringkasan.lower()):
        masalah.append("Data masih sedikit tapi AI tidak menyebutkannya")
    # Saran stok tidak boleh memakai total periode (misalnya 498 porsi sebulan).
    total_porsi, harian = set(), set()
    for kelompok in ("bagian_ayam", "jenis_nasi", "sambal"):
        for x in fakta[kelompok]:
            total_porsi.add(float(x["porsi"])); harian.add(float(x["porsi_per_hari"]))
    for x in fakta["penjualan_per_menu"]:
        total_porsi.add(float(x["porsi"])); harian.add(float(x["porsi_per_hari"]))
    total_porsi -= harian
    for s in saran:
        if not angka_dari_teks(s):
            masalah.append(f"Saran tanpa dasar angka: '{s}'")
        if re.search(r"siapkan|persiapkan|stok|sediakan", s.lower()) and \
                any(a in total_porsi for a in angka_dari_teks(s)):
            masalah.append(f"Saran stok memakai total periode, bukan per hari: '{s}'")
        # Menebak penyebab pembatalan tanpa data (heuristik sederhana).
        rendah = s.lower()
        if re.search(r"batal", rendah) and re.search(r"karena|akibat|disebabkan|dapur|pelayanan|lambat", rendah) \
                and not re.search(r"cari tahu|penyebab|telusuri|selidiki|cek|periksa|tanyakan", rendah):
            masalah.append(f"Menebak penyebab yang tidak ada di data: '{s}'")
    if not 1 <= len(saran) <= 3:
        masalah.append(f"Jumlah saran harus 1-3, dapat {len(saran)}")
    return insight, masalah


# ---------- 4. CADANGAN: insight buatan program kalau AI ngawur ----------
def rupiah(n: int) -> str:
    return f"Rp{n:,}".replace(",", ".")


def insight_cadangan(f: dict) -> dict:
    ringkasan = (f"Periode {f['periode']}: {f['jumlah_transaksi']} transaksi dengan total "
                 f"{rupiah(f['total_pendapatan'])}. Menu terlaris {f['menu_terlaris']}.")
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
    if f["pesanan_dibatalkan"]:
        saran.append(f"Cari tahu penyebab {f['pesanan_dibatalkan']} pesanan dibatalkan.")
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

    # (a) Pengecek diuji dulu dengan jawaban yang SENGAJA salah. Semua harus ketahuan.
    print("=" * 60 + "\nA. UJI PENGECEK (jawaban jebakan harus ditolak)\n" + "=" * 60)
    salah_menu = [m for m in fakta["daftar_menu"] if m != fakta["menu_terlaris"]][0]
    jebakan = {
        "Menu terlaris salah": f"{salah_menu} adalah menu terlaris.",
        "Angka karangan": "Pendapatan naik 37% dibanding bulan lalu.",
        "Jam karangan": "Siapkan stok sebelum jam makan siang 11.30-13.30.",
        "Menu tidak ada": "Coba jual Nasi Ayam Geprek sebagai menu baru.",
        "Jam tersibuk salah": f"Total {rupiah(fakta['total_pendapatan'])}, jam tersibuk "
                              f"{[j['jam'] for j in fakta['transaksi_per_jam'] if j['jam'] != fakta['jam_tersibuk']][0]}.",
        "Saran tanpa angka": None,
        "Stok pakai total sebulan": "STOK",
        "Menebak penyebab batal": "SEBAB",
    }
    if not fakta["hari_tersibuk_jelas"]:
        jebakan["Hari tersibuk padahal merata"] = f"Hari {fakta['hari_tersibuk']} adalah hari paling ramai."
    pengecek_ok = True
    for nama, teks in jebakan.items():
        ok = f"Ada {fakta['jumlah_transaksi']} transaksi."
        if teks is None:   # ringkasan benar, tapi sarannya umum tanpa dasar angka
            isi = {"ringkasan": ok, "saran": ["Tingkatkan pelayanan."]}
        elif teks == "STOK" and fakta["bagian_ayam"]:   # diambil dari jawaban AI v2 yang asli
            a = fakta["bagian_ayam"][0]
            isi = {"ringkasan": ok, "saran": [f"Persiapkan stok {a['pilihan']} sebanyak {a['porsi']} porsi."]}
        elif teks == "SEBAB":                           # diambil dari jawaban AI v2 yang asli
            isi = {"ringkasan": ok, "saran": [f"Perbaiki alur pelayanan di dapur untuk menekan "
                                              f"{fakta['pesanan_dibatalkan']} pesanan dibatalkan."]}
        else:
            isi = {"ringkasan": teks, "saran": [f"Ada {fakta['jumlah_transaksi']} transaksi."]}
        _, m = cek_insight(json.dumps(isi), fakta)
        ketahuan = bool(m)
        pengecek_ok &= ketahuan
        print(f"  [{'KETAHUAN' if ketahuan else 'LOLOS?!'}] {nama}")
    benar = {
        "Insight cadangan": insight_cadangan(fakta),
        "Rupiah & jam di satu kalimat": {
            "ringkasan": f"{NAMA_WARUNG} mencatat total {rupiah(fakta['total_pendapatan'])} "
                         f"dan jam tersibuk pada {fakta['jam_tersibuk']}." if fakta["jam_tersibuk_jelas"]
                         else f"Total {rupiah(fakta['total_pendapatan'])}.",
            "saran": [f"Ada {fakta['pesanan_dibatalkan']} pesanan dibatalkan, cari penyebabnya."]},
        "Menyebut nama warung & jenis nasi": {
            "ringkasan": f"{NAMA_WARUNG} mencatat {fakta['jumlah_transaksi']} transaksi.",
            "saran": [f"Stok nasi {fakta['jenis_nasi'][0]['pilihan']} untuk {fakta['jumlah_transaksi']} transaksi."
                      if fakta["jenis_nasi"] else f"Ada {fakta['jumlah_transaksi']} transaksi."]},
    }
    for nama, isi in benar.items():
        _, m = cek_insight(json.dumps(isi), fakta)
        pengecek_ok &= not m
        print(f"  [{'DITERIMA' if not m else 'DITOLAK?!'}] Jawaban benar: {nama} {m or ''}")
    if not pengecek_ok:
        print("\nPengecek belum bisa dipercaya. Perbaiki cek_insight() dulu sebelum menguji AI.")
        return

    # (b) AI dijalankan berkali-kali.
    print("\n" + "=" * 60 + f"\nB. UJI AI ({JUMLAH_ULANG} kali)\n" + "=" * 60)
    prompt = PROMPT.format(nama_warung=NAMA_WARUNG, fakta=json.dumps(fakta, ensure_ascii=False, indent=2))
    lolos, baris_csv = 0, []
    for i in range(1, JUMLAH_ULANG + 1):
        insight, masalah = cek_insight(panggil_ai(prompt), fakta)
        lolos += not masalah
        print(f"\nPercobaan {i}: {'LOLOS' if not masalah else 'DITOLAK'}")
        if insight:
            print("  " + str(insight.get("ringkasan", "")))
            for s in insight.get("saran", []):
                print(f"   - {s}")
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