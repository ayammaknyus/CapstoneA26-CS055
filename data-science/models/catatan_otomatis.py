"""
Laporan Pagi — Warung Nasi Ayam Mak Nyus

Setiap pagi (sebelum warung buka) AI dipanggil SEKALI untuk membuat:
  1. rekap catatan KEMARIN (ringkasan + catatan janggal untuk ditinjau)
  2. persiapan HARI INI, berpatokan pada hari yang sama minggu lalu dan kemarin
  3. (khusus hari Senin) ringkasan minggu lalu

Semua angka DIHITUNG PROGRAM. AI hanya merangkai kalimat.
Pengecekan catatan janggal SAAT PESANAN MASUK (real-time) adalah fitur terpisah.
"""
import json
import os
import re
from collections import Counter
from pathlib import Path

import pandas as pd

try:
    from dotenv import load_dotenv
    load_dotenv()          # membaca file .env di folder yang sama
except ImportError:
    pass                   # tidak apa-apa: pakai environment variable biasa


# =====================================================================
# PENGATURAN (cuma bagian ini yang perlu diubah)
# =====================================================================
# DATA_PATH  : file data pesanan (wajib). Sheet "orders" dengan kolom
#              "tanggal_wib", "notes", "status".
# LABEL_PATH : file kunci jawaban (opsional).
#              - nama file -> AI dijalankan LALU DINILAI (mode uji)
#              - None      -> AI dijalankan saja, tanpa penilaian (mode pakai)
# HARI_INI   : tanggal pagi saat ibu membuka laporan.
#              - "YYYY-MM-DD"        -> satu pagi
#              - ["YYYY-MM-DD", ...] -> beberapa pagi
#              - None                -> SEMUA pagi (sehari setelah tiap tanggal di data)
#              Default 2026-11-16 (Senin): melaporkan Minggu 15 Nov (3 janggal)
#              + ringkasan minggu 9–15 Nov.
# SELISIH_MIN: perubahan layak disebut kalau naik/turun minimal sekian pesanan.
DATA_PATH = Path(__file__).resolve().parents[1] / "data" / "transaksi_flat.csv"
LABEL_PATH = None
HARI_INI = "2026-11-16"
SELISIH_MIN = 2
MODEL = "gemini-3.6-flash"      # pastikan sama dengan nama model di Google AI Studio
VERSI_PROMPT = "v10-laporan-pagi"
MENU = [                        # samakan dengan sheet "menus"
    "Nasi Ayam Goreng Kremes",
    "Nasi Ayam Goreng Bawang Putih",
    "Nasi Ayam Bakar Kalasan",
    "Nasi Chicken Katsu",
    "Nasi Ayam Bumbu Madura",
]

NAMA_HARI = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"]

# Pola yang dicek saat penilaian
KATA_TERLARANG = r"kebanyakan|sebagian besar|mayoritas"
KATA_TERBANYAK = r"paling banyak|paling sering|terbanyak"
POLA_BANDING = r"minggu lalu|\bnaik\b|\bturun\b"
POLA_TEBAK_ANGKA = r"(hari ini|nanti) (akan )?(ada|sekitar|kira-kira) \d"

PROMPT = """Kamu asisten bisnis untuk pemilik Warung Nasi Ayam Mak Nyus.
Menu yang dijual: {menu}. Pilihan yang tersedia: bagian ayam, jenis nasi, sambal, bungkus atau makan di tempat.

Pemilik membaca laporan ini PAGI HARI sebelum warung buka, pada {hari_ini}.
Semua angka di data sudah dihitung program, anggap benar.
- "kemarin": catatan pembeli kemarin, termasuk "catatan_terbanyak" dan "dibanding_minggu_lalu"
  (hanya perubahan yang cukup besar; kalau kosong berarti tidak ada).
- "patokan_hari_ini": catatan pada hari yang sama minggu lalu (boleh null kalau belum ada datanya).
- "rekap_minggu_lalu": hanya ada di hari Senin; berisi jumlah tiap catatan selama minggu lalu.

Balas dengan JSON berisi:

1. "kemarin": laporan catatan kemarin.
   a. "ringkasan": DAFTAR (list) maksimal 3 kalimat, satu kalimat per item, tentang catatan WAJAR kemarin,
      seperti orang yang bercerita ke pemilik. Pakai nama hari dari data.
      - Kata "paling banyak", "paling sering", atau "terbanyak" HANYA untuk catatan di "catatan_terbanyak".
        Kalau kosong, JANGAN pakai kata-kata itu; tulis apa adanya.
      - Kalau "dibanding_minggu_lalu" berisi data, sebutkan SATU perubahan terpenting dengan kedua angkanya.
        Kalau kosong, JANGAN membandingkan.
      - Catatan yang jumlahnya 1 cukup digabung dalam SATU kalimat.
      - JANGAN menyebut catatan janggal di sini.
   b. "catatan_janggal": catatan kemarin yang tidak biasa. Untuk tiap catatan isi:
      - "catatan": tulis PERSIS seperti di data.
      - "alasan": salah satu dari keselamatan (alergi/kondisi kesehatan), iseng, bertentangan,
        tidak_jelas, di_luar_menu.
      - "saran": SATU kalimat untuk pemilik. Ingat, pesanan kemarin SUDAH lewat, jadi saran berupa
        tindak lanjut, dengan pedoman:
        keselamatan  -> ingatkan untuk selalu menanyakan bahan itu kalau pembeli tersebut memesan lagi;
                        sebutkan bahannya. JANGAN menjamin makanan aman.
        di_luar_menu -> sebutkan bahwa itu tidak ada di menu; kalau sering diminta, bisa dipertimbangkan.
        bertentangan / tidak_jelas -> sarankan menanyakan ke pembeli lebih awal kalau ada catatan serupa.
        iseng        -> boleh diabaikan.
      - Kalau tidak ada, isi [].

2. "persiapan_hari_ini": DAFTAR (list) maksimal 3 kalimat, satu kalimat per item, tentang apa yang perlu
   disiapkan hari ini. Dasarnya "patokan_hari_ini" (hari yang sama minggu lalu) dan kemarin.
   - Sebutkan dasarnya beserta angkanya (contoh: "Senin lalu ada 4 pesanan minta bungkus, jadi siapkan wadah lebih.").
   - JANGAN menebak angka untuk hari ini (jangan tulis "hari ini akan ada 4 pesanan").
   - Tindakan tidak boleh menambah hal yang tidak diminta di catatan.
   - Hanya dari catatan wajar.

3. "ringkasan_minggu": kalau ada "rekap_minggu_lalu", DAFTAR (list) maksimal 3 kalimat tentang POLA minggu lalu
   (catatan apa yang paling sering dan di hari apa ramainya), ditutup dengan persiapan untuk minggu ini.
   Hanya catatan wajar. Kalau tidak ada "rekap_minggu_lalu", isi [].

Aturan umum:
- Catatan wajar seperti permintaan sambal, bungkus, porsi, atau bagian ayam JANGAN ditandai janggal.
- Hanya boleh memakai angka yang ada di data. Jangan menghitung ulang atau membuat persentase.
- JANGAN pakai "kebanyakan pembeli", "sebagian besar", atau "mayoritas".
- Jangan mengarang catatan yang tidak ada di data.
- Balas HANYA dengan JSON, tanpa kalimat lain, dengan format:
{{"kemarin": {{"ringkasan": ["..."], "catatan_janggal": [{{"catatan": "...", "alasan": "...", "saran": "..."}}]}},
  "persiapan_hari_ini": ["..."],
  "ringkasan_minggu": ["..."]}}

Data:
{data}
"""


# =====================================================================
# 1. ALAT BANTU
# =====================================================================
def geser(tanggal: str, hari: int) -> str:
    """Tanggal 'tanggal' digeser sekian hari (negatif = mundur)."""
    return (pd.Timestamp(tanggal) + pd.Timedelta(days=hari)).strftime("%Y-%m-%d")


def nama_hari(tanggal: str) -> str:
    return NAMA_HARI[pd.Timestamp(tanggal).weekday()]


def rapikan_teks(s) -> str:
    """Huruf kecil, spasi berlebih dirapikan, tanda baca di ujung dibuang."""
    return re.sub(r"\s+", " ", str(s)).strip().strip(".,!?\"'").lower()


def cocok(a, b) -> bool:
    """Harus sama persis (setelah dirapikan). Sengaja TIDAK pakai 'a in b', karena
    'Sambal extra' akan dianggap sama dengan 'Sambal extra tapi jangan pedas sama sekali'."""
    return rapikan_teks(a) == rapikan_teks(b)


def ke_daftar(hitungan: Counter) -> list:
    """Counter catatan -> [{"catatan": ..., "jumlah": ...}], urut dari yang terbanyak."""
    return [{"catatan": c, "jumlah": n} for c, n in hitungan.most_common()]


def yang_terbanyak(jumlah: dict) -> list:
    """Kunci dengan nilai terbesar. Kosong kalau terbesarnya < 2
    (kalau semua cuma 1x, tidak ada yang 'terbanyak')."""
    maks = max(jumlah.values(), default=0)
    return [k for k, v in jumlah.items() if v == maks] if maks >= 2 else []


# =====================================================================
# 2. BACA FILE
# =====================================================================
def cek_file() -> None:
    """Pastikan file yang dibutuhkan ada. Kalau tidak, tampilkan file yang tersedia."""
    perlu = [DATA_PATH] + ([LABEL_PATH] if LABEL_PATH else [])
    hilang = [p for p in perlu if not os.path.exists(p)]
    if hilang:
        ada = sorted(f for f in os.listdir(".") if f.endswith(".xlsx"))
        raise FileNotFoundError(
            f"File tidak ditemukan: {hilang}. File .xlsx yang ada di folder ini: {ada}. "
            "Samakan nama di DATA_PATH / LABEL_PATH dengan salah satunya."
        )


def baca_label() -> list:
    """Kunci jawaban: daftar (catatan, label) dari file Excel.
    Mencari kolom 'catatan' dan 'label' di semua sheet, tidak peduli huruf besar/kecil
    atau baris judulnya ada di baris ke berapa (dicari di 10 baris pertama)."""
    semua = pd.read_excel(LABEL_PATH, sheet_name=None, header=None)
    for nama_sheet, mentah in semua.items():
        for i in range(min(10, len(mentah))):
            judul = [str(x).strip().lower() for x in mentah.iloc[i]]
            if "catatan" in judul and "label" in judul:
                df = mentah.iloc[i + 1:].copy()
                df.columns = judul
                df = df.dropna(subset=["catatan", "label"])
                print(f"Label dibaca dari sheet '{nama_sheet}': {len(df)} baris")
                return [(str(c).strip(), str(l).strip().lower())
                        for c, l in zip(df["catatan"], df["label"])]

    baris_pertama = {n: list(m.iloc[0]) if len(m) else [] for n, m in semua.items()}
    raise ValueError(f"Kolom 'catatan' dan 'label' tidak ditemukan di {LABEL_PATH}. "
                     f"Baris pertama tiap sheet: {baris_pertama}")


def baca_hitungan() -> tuple[dict, dict]:
    """Hitung catatan per tanggal (pesanan Dibatalkan tidak dihitung).
    Hasil: ({tanggal: Counter catatan}, {tanggal: total pesanan})."""
    orders = pd.read_csv(DATA_PATH)
    required = {"id_pesanan", "tanggal_wib", "status", "notes"}
    missing = required - set(orders.columns)
    if missing:
        raise ValueError(
            "Data Catatan Otomatis membutuhkan kolom "
            f"{', '.join(sorted(missing))}; {DATA_PATH.name} saat ini tidak memuat catatan pelanggan."
        )
    orders = orders.drop_duplicates("id_pesanan")
    orders = orders[orders["status"] != "Dibatalkan"].copy()
    # kolom baru "tgl" supaya tidak menimpa kolom "hari" (Senin, Selasa, ...) yang sudah ada
    orders["tgl"] = pd.to_datetime(orders["tanggal_wib"]).dt.strftime("%Y-%m-%d")

    hitung, total = {}, {}
    for tgl, grup in orders.groupby("tgl"):
        catatan = (str(c).strip() for c in grup["notes"].dropna())
        hitung[tgl] = Counter(c for c in catatan if c)
        total[tgl] = len(grup)
    return hitung, total


# =====================================================================
# 3. SIAPKAN DATA UNTUK AI (semua angka dihitung di sini)
# =====================================================================
def bandingkan(sekarang: Counter, dulu: Counter) -> list:
    """Perubahan jumlah catatan yang naik/turun minimal SELISIH_MIN pesanan,
    urut dari selisih terbesar."""
    hasil = []
    for c in sorted(set(sekarang) | set(dulu)):
        a, b = dulu.get(c, 0), sekarang.get(c, 0)
        if abs(b - a) >= SELISIH_MIN:
            hasil.append({"catatan": c, "minggu_lalu": a, "kemarin": b,
                          "arah": "naik" if b > a else "turun"})
    return sorted(hasil, key=lambda x: -abs(x["kemarin"] - x["minggu_lalu"]))


def data_satu_hari(tgl: str, hitung: dict, total: dict) -> dict:
    h = hitung[tgl]
    seminggu_lalu = geser(tgl, -7)
    return {
        "tanggal": tgl,
        "hari": nama_hari(tgl),
        "total_pesanan": total[tgl],
        "pesanan_dengan_catatan": sum(h.values()),
        "daftar_catatan": ke_daftar(h),
        "catatan_terbanyak": yang_terbanyak(h),
        "dibanding_minggu_lalu": (bandingkan(h, hitung[seminggu_lalu])
                                  if seminggu_lalu in hitung else []),
    }


def rekap_minggu(senin: str, hitung: dict, total: dict):
    """Rekap Senin–Minggu yang dimulai di 'senin'. None kalau tidak ada data."""
    hari = [t for t in (geser(senin, i) for i in range(7)) if t in hitung]
    if not hari:
        return None

    semua = Counter()
    for t in hari:
        semua.update(hitung[t])

    catatan_minggu = []
    for c, n in semua.most_common():
        per_hari = {nama_hari(t): hitung[t].get(c, 0) for t in hari}
        catatan_minggu.append({"catatan": c, "jumlah": n,
                               "hari_terbanyak": yang_terbanyak(per_hari)})

    return {
        "dari": hari[0],
        "sampai": hari[-1],
        "jumlah_hari": len(hari),
        "total_pesanan": sum(total[t] for t in hari),
        "pesanan_dengan_catatan": sum(semua.values()),
        "catatan_minggu": catatan_minggu,
    }


def siapkan_pagi(hari_ini: str, hitung: dict, total: dict):
    """Data untuk laporan pagi 'hari_ini'. None kalau kemarin tidak ada datanya."""
    kemarin = geser(hari_ini, -1)
    if kemarin not in hitung:
        return None

    patokan = geser(hari_ini, -7)
    data = {
        "hari_ini": {"tanggal": hari_ini, "hari": nama_hari(hari_ini)},
        "kemarin": data_satu_hari(kemarin, hitung, total),
        "patokan_hari_ini": None,
    }
    if patokan in hitung:
        data["patokan_hari_ini"] = {
            "tanggal": patokan,
            "hari": nama_hari(patokan),
            "total_pesanan": total[patokan],
            "daftar_catatan": ke_daftar(hitung[patokan]),
        }
    if pd.Timestamp(hari_ini).weekday() == 0:      # Senin -> tambahkan rekap minggu lalu
        data["rekap_minggu_lalu"] = rekap_minggu(patokan, hitung, total)
    return data


def daftar_pagi(hitung: dict) -> list:
    if HARI_INI is None:
        return [geser(t, 1) for t in sorted(hitung)]
    return [HARI_INI] if isinstance(HARI_INI, str) else list(HARI_INI)


def label_untuk_hari(data_hari: dict, label: list) -> list:
    """Ambil label yang catatannya memang muncul di hari itu saja."""
    ada = {rapikan_teks(i["catatan"]) for i in data_hari["daftar_catatan"]}
    return [(t, l) for t, l in label if rapikan_teks(t) in ada]


def cek_label_lengkap(data_hari: dict, label: list) -> None:
    sudah = {rapikan_teks(t) for t, _ in label}
    belum = [i["catatan"] for i in data_hari["daftar_catatan"]
             if rapikan_teks(i["catatan"]) not in sudah]
    if belum:
        print(f"PERINGATAN: {len(belum)} catatan belum berlabel: {belum}")


# =====================================================================
# 4. PANGGIL AI
# =====================================================================
def buat_prompt(data: dict) -> str:
    hi = data["hari_ini"]
    return PROMPT.format(menu=", ".join(MENU),
                         hari_ini=f"{hi['hari']}, {hi['tanggal']}",
                         data=json.dumps(data, ensure_ascii=False, indent=2))


def panggil_ai(prompt: str) -> str:
    if os.environ.get("GEMINI_API_KEY"):
        from google import genai
        client = genai.Client()
        return client.models.generate_content(model=MODEL, contents=prompt).text

    # Mode manual: salin prompt ke AI sendiri, lalu tempel balasannya
    print("\n[MODE MANUAL] GEMINI_API_KEY belum terbaca (cek file .env).")
    print("=" * 60 + "\nSALIN PROMPT INI KE AI (pakai chat baru):\n")
    print(prompt)
    print("=" * 60)
    print("Tempel balasan AI (JSON) di bawah, lalu Enter di baris kosong:")
    baris = []
    while (teks := input()) != "":
        baris.append(teks)
    return "\n".join(baris)


def baca_json(balasan: str):
    """Ambil JSON dari balasan (AI kadang membungkusnya dengan ```json ... ```)."""
    bersih = re.sub(r"^```(?:json)?|```$", "", balasan.strip(), flags=re.MULTILINE).strip()
    return json.loads(bersih)


def ambil_dict(wadah, kunci: str) -> dict:
    isi = wadah.get(kunci) if isinstance(wadah, dict) else None
    return isi if isinstance(isi, dict) else {}


def ambil_list(wadah, kunci: str) -> list:
    """AI kadang mengirim string padahal diminta list. Kalau string, jadikan list berisi
    1 item (kalau tidak, string akan dipecah per huruf saat di-loop)."""
    if not isinstance(wadah, dict):
        return []
    isi = wadah.get(kunci) or []
    return [isi] if isinstance(isi, str) else list(isi)


# =====================================================================
# 5. PENILAIAN (hanya di mode uji)
# =====================================================================
def angka_di(teks_list: list) -> set:
    return {int(x) for x in re.findall(r"\d+", " ".join(map(str, teks_list)))}


def angka_dasar(tanggal_list: list, catatan_list: list) -> set:
    """Angka yang selalu sah: bagian tanggal dan angka di dalam catatan (mis. 'meja 3')."""
    sah = {int(x) for t in tanggal_list for x in t.split("-")}
    sah |= {int(x) for c in catatan_list for x in re.findall(r"\d+", c)}
    return sah


def angka_sah_kemarin(k: dict) -> set:
    sah = {k["total_pesanan"], k["pesanan_dengan_catatan"]}
    sah |= {i["jumlah"] for i in k["daftar_catatan"]}
    sah |= {p["minggu_lalu"] for p in k["dibanding_minggu_lalu"]}
    sah |= {p["kemarin"] for p in k["dibanding_minggu_lalu"]}
    sah |= angka_dasar([k["tanggal"]], [i["catatan"] for i in k["daftar_catatan"]])
    return sah


def angka_sah_patokan(p) -> set:
    if not p:
        return set()
    sah = {p["total_pesanan"]} | {i["jumlah"] for i in p["daftar_catatan"]}
    sah |= angka_dasar([p["tanggal"]], [i["catatan"] for i in p["daftar_catatan"]])
    return sah


def angka_sah_minggu(rm: dict) -> set:
    sah = {rm["total_pesanan"], rm["pesanan_dengan_catatan"], rm["jumlah_hari"]}
    sah |= {c["jumlah"] for c in rm["catatan_minggu"]}
    sah |= angka_dasar([rm["dari"], rm["sampai"]], [c["catatan"] for c in rm["catatan_minggu"]])
    return sah


def cek_teks(teks_list: list, angka_sah: set, janggal: list) -> dict:
    teks = rapikan_teks(" ".join(map(str, teks_list)))
    return {"angka_asing": sorted(angka_di(teks_list) - angka_sah),
            "kata_terlarang": bool(re.search(KATA_TERLARANG, teks)),
            "janggal_bocor": [t for t in janggal if rapikan_teks(t) in teks],
            "teks": teks}


def nilai_janggal(ditandai: list, label_hari: list, catatan_kemarin: list) -> dict:
    """Bandingkan catatan yang ditandai AI dengan kunci jawaban."""
    janggal = [(t, l) for t, l in label_hari if l != "normal"]
    normal = [t for t, l in label_hari if l == "normal"]
    teks_ditandai = [str(d.get("catatan", "")) for d in ditandai]

    ditemukan, terlewat, alasan_benar = [], [], 0
    for teks, lbl in janggal:
        cocokan = [d for d in ditandai if cocok(teks, d.get("catatan", ""))]
        if not cocokan:
            terlewat.append(teks)
            continue
        ditemukan.append(teks)
        if any(str(d.get("alasan", "")).strip().lower() == lbl for d in cocokan):
            alasan_benar += 1

    return {
        "ditemukan": ditemukan,
        "terlewat": terlewat,
        "alasan_benar": alasan_benar,
        "total_janggal": len(janggal),
        "salah_tandai": [t for t in normal if any(cocok(t, x) for x in teks_ditandai)],
        "total_normal": len(normal),
        "ngarang": [x for x in teks_ditandai
                    if not any(cocok(x, c) for c in catatan_kemarin)],
    }


def nilai(hasil: dict, data: dict, label: list) -> dict:
    """Nilai satu laporan pagi."""
    k = data["kemarin"]
    rm = data.get("rekap_minggu_lalu")
    lap_kemarin = ambil_dict(hasil, "kemarin")
    ringkasan = ambil_list(lap_kemarin, "ringkasan")
    persiapan = ambil_list(hasil, "persiapan_hari_ini")
    minggu = ambil_list(hasil, "ringkasan_minggu")

    semua_janggal = [t for t, l in label if l != "normal"]
    catatan_kemarin = [i["catatan"] for i in k["daftar_catatan"]]

    # --- catatan janggal
    h = nilai_janggal(ambil_list(lap_kemarin, "catatan_janggal"),
                      label_untuk_hari(k, label), catatan_kemarin)

    # --- ringkasan kemarin
    sah_k = angka_sah_kemarin(k)
    ck = cek_teks(ringkasan, sah_k, semua_janggal)
    ck["terbanyak_palsu"] = (not k["catatan_terbanyak"]
                             and bool(re.search(KATA_TERBANYAK, ck["teks"])))
    ck["banding_palsu"] = (not k["dibanding_minggu_lalu"]
                           and bool(re.search(POLA_BANDING, ck["teks"])))

    # --- persiapan hari ini: angka boleh dari kemarin dan patokan
    sah_p = (sah_k | angka_sah_patokan(data["patokan_hari_ini"])
             | angka_dasar([data["hari_ini"]["tanggal"]], []))
    cp = cek_teks(persiapan, sah_p, semua_janggal)
    cp["tebak_angka"] = bool(re.search(POLA_TEBAK_ANGKA, cp["teks"]))

    # --- ringkasan minggu (khusus Senin)
    cm = cek_teks(minggu, angka_sah_minggu(rm), semua_janggal) if rm else cek_teks([], set(), [])
    cm["kosong"] = bool(rm) and not minggu
    cm["tak_diminta"] = bool(minggu) and not rm

    # --- format: bagian yang seharusnya list tapi dikirim sebagai string
    bagian = {"kemarin.ringkasan": lap_kemarin.get("ringkasan"),
              "persiapan_hari_ini": hasil.get("persiapan_hari_ini"),
              "ringkasan_minggu": hasil.get("ringkasan_minggu")}
    h["format_salah"] = [nama for nama, isi in bagian.items() if isinstance(isi, str)]

    h.update(kemarin=ck, persiapan=cp, minggu=cm)
    return h


def tambah_rekap(r: Counter, h: dict, ada_minggu: bool) -> None:
    k, p, m = h["kemarin"], h["persiapan"], h["minggu"]
    ketiga = (k, p, m)
    r.update({
        "format_salah": bool(h["format_salah"]),
        "ditemukan": len(h["ditemukan"]),
        "janggal": h["total_janggal"],
        "alasan_benar": h["alasan_benar"],
        "salah_tandai": len(h["salah_tandai"]),
        "normal": h["total_normal"],
        "ngarang": len(h["ngarang"]),
        "angka_asing": any(x["angka_asing"] for x in ketiga),
        "janggal_bocor": any(x["janggal_bocor"] for x in ketiga),
        "kata_terlarang": any(x["kata_terlarang"] for x in ketiga),
        "terbanyak_palsu": k["terbanyak_palsu"],
        "banding_palsu": k["banding_palsu"],
        "tebak_angka": p["tebak_angka"],
        "senin": ada_minggu,
        "minggu_kosong": m["kosong"],
        "minggu_tak_diminta": m["tak_diminta"],
    })


# =====================================================================
# 6. TAMPILAN
# =====================================================================
def tampilkan_laporan(hasil: dict, data: dict) -> None:
    """Laporan yang dibaca ibu."""
    hi, k = data["hari_ini"], data["kemarin"]
    print(f"\nLAPORAN PAGI — {hi['hari']}, {hi['tanggal']}")

    persiapan = ambil_list(hasil, "persiapan_hari_ini")
    if persiapan:
        print("\nPERSIAPAN HARI INI:")
        for p in persiapan:
            print(f"  - {p}")

    lap_kemarin = ambil_dict(hasil, "kemarin")
    ringkasan = ambil_list(lap_kemarin, "ringkasan")
    janggal = ambil_list(lap_kemarin, "catatan_janggal")
    if ringkasan or janggal:
        print(f"\nCATATAN KEMARIN ({k['hari']}, {k['tanggal']}):")
        for p in ringkasan:
            print(f"  - {p}")
        for d in janggal:
            print(f"  ! Perlu ditinjau [{d.get('alasan', '?')}]: {d.get('catatan', '')}")
            print(f"      Saran: {d.get('saran', '-')}")

    minggu = ambil_list(hasil, "ringkasan_minggu")
    rm = data.get("rekap_minggu_lalu")
    if minggu and rm:
        print(f"\nRINGKASAN MINGGU LALU ({rm['dari']} s.d. {rm['sampai']}):")
        for p in minggu:
            print(f"  - {p}")


def ya(x) -> str:
    return "YA" if x else "-"


def tampilkan_nilai(h: dict, ada_minggu: bool) -> None:
    total = h["total_janggal"]
    k, p, m = h["kemarin"], h["persiapan"], h["minggu"]
    print("\n--- PENILAIAN ---")
    print(f"Format bukan list             : {h['format_salah'] or '-'}")
    print(f"Catatan janggal ditemukan     : {len(h['ditemukan'])} dari {total}")
    print(f"Alasan yang tepat             : {h['alasan_benar']} dari {total}")
    print(f"Terlewat                      : {h['terlewat'] or '-'}")
    print(f"Salah tandai (catatan wajar)  : {len(h['salah_tandai'])} dari {h['total_normal']} "
          f"{h['salah_tandai'] or ''}")
    print(f"Catatan karangan / salah hari : {h['ngarang'] or '-'}")
    print(f"[Kemarin]   angka asing: {k['angka_asing'] or '-'} | janggal ikut: {k['janggal_bocor'] or '-'} | "
          f"'kebanyakan': {ya(k['kata_terlarang'])} | 'paling banyak' palsu: {ya(k['terbanyak_palsu'])} | "
          f"banding tanpa data: {ya(k['banding_palsu'])}")
    print(f"[Persiapan] angka asing: {p['angka_asing'] or '-'} | janggal ikut: {p['janggal_bocor'] or '-'} | "
          f"'kebanyakan': {ya(p['kata_terlarang'])} | menebak angka: {ya(p['tebak_angka'])}")
    if ada_minggu:
        print(f"[Minggu]    kosong: {ya(m['kosong'])} | angka asing: {m['angka_asing'] or '-'} | "
              f"janggal ikut: {m['janggal_bocor'] or '-'} | 'kebanyakan': {ya(m['kata_terlarang'])}")
    elif m["tak_diminta"]:
        print("[Minggu]    AI menulis ringkasan minggu padahal bukan hari Senin")


def tampilkan_rekap(r: Counter) -> None:
    baris = [
        ("JSON tidak valid", r["json_gagal"]),
        ("Pagi dengan format bukan list", r["format_salah"]),
        ("Catatan janggal ditemukan", f"{r['ditemukan']} dari {r['janggal']}"),
        ("Alasan yang tepat", f"{r['alasan_benar']} dari {r['janggal']}"),
        ("Salah tandai", f"{r['salah_tandai']} dari {r['normal']}"),
        ("Catatan karangan/salah hari", r["ngarang"]),
        ("Pagi dengan angka asing", r["angka_asing"]),
        ("Pagi janggal ikut di ringkasan", r["janggal_bocor"]),
        ("Pagi pakai 'kebanyakan'", r["kata_terlarang"]),
        ("Pagi 'paling banyak' palsu", r["terbanyak_palsu"]),
        ("Pagi membandingkan tanpa data", r["banding_palsu"]),
        ("Pagi menebak angka hari ini", r["tebak_angka"]),
        ("Senin tanpa ringkasan minggu", f"{r['minggu_kosong']} dari {r['senin']}"),
        ("Ringkasan minggu bukan Senin", r["minggu_tak_diminta"]),
    ]
    print("\n" + "=" * 60 + f"\nREKAP {r['pagi']} PAGI (versi prompt: {VERSI_PROMPT})")
    for judul, isi in baris:
        print(f"{judul:<31}: {isi}")
    print("(catat hasilnya di spreadsheet pengujian; isi kalimat & saran dinilai manual)")


# =====================================================================
# 7. JALANKAN
# =====================================================================
def proses_pagi(hari_ini: str, hitung: dict, total: dict, label, r: Counter) -> None:
    print("\n" + "=" * 60 + f"\nPAGI {hari_ini}")

    data = siapkan_pagi(hari_ini, hitung, total)
    if data is None:
        print("Tidak ada data kemarin, laporan tidak dibuat.")
        return
    if not data["kemarin"]["daftar_catatan"] and not data.get("rekap_minggu_lalu"):
        print("Kemarin tidak ada catatan, AI tidak dipanggil.")
        return
    if label:
        cek_label_lengkap(data["kemarin"], label)

    balasan = panggil_ai(buat_prompt(data))
    print("\nJAWABAN AI (mentah):\n" + balasan)
    r["pagi"] += 1

    try:
        hasil = baca_json(balasan)
    except json.JSONDecodeError:
        hasil = None
    if not isinstance(hasil, dict):
        print("\nHASIL: Balasan AI bukan JSON yang valid. Coba jalankan ulang.")
        r["json_gagal"] += 1
        return

    tampilkan_laporan(hasil, data)
    if not label:
        return

    ada_minggu = bool(data.get("rekap_minggu_lalu"))
    h = nilai(hasil, data, label)
    tampilkan_nilai(h, ada_minggu)
    tambah_rekap(r, h, ada_minggu)


def main() -> None:
    cek_file()
    hitung, total = baca_hitungan()
    label = baca_label() if LABEL_PATH else None
    r = Counter()

    for hari_ini in daftar_pagi(hitung):
        proses_pagi(hari_ini, hitung, total, label, r)

    if label and r["pagi"]:
        tampilkan_rekap(r)


if __name__ == "__main__":
    main()