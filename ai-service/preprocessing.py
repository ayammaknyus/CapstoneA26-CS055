import os
import re
from typing import Any

LOW_STOCK_THRESHOLD = max(1, int(os.getenv("LOW_STOCK_THRESHOLD", "5")))

CHICKEN_PART_FIELDS = [
    ("stokDada", "dada"),
    ("stokPahaAtas", "paha atas"),
    ("stokPahaBawah", "paha bawah"),
    ("stokSayap", "sayap"),
]

SPICY_QUESTION_RE = re.compile(
    r"\b(pedas|pedes|kepedasan|level\s*pedas|cabe|cabai|spicy|hot)\b",
    re.IGNORECASE,
)

EXPLICIT_SPICE_VALUE_RE = re.compile(
    r"\b(tidak\s+pedas|gak\s+pedas|nggak\s+pedas|non\s+pedas|sedang\s+pedas|"
    r"sangat\s+pedas|extra\s+pedas|ekstra\s+pedas|pedas\s+level\s*\d+|"
    r"level\s*\d+|pedas\s+manis|pedas\s+gurih|rasa\s+pedas)\b",
    re.IGNORECASE,
)

OWNER_ONLY_SENSITIVE_RE = re.compile(
    r"\b(omzet|omset|laba|profit|keuntungan|rugi|margin|hpp|modal\s+awal|"
    r"biaya\s+operasional|balik\s+modal|penjualan\s+hari\s+ini|pendapatan\s+hari\s+ini|"
    r"stok\s+menipis|stok\s+dada|stok\s+paha|stok\s+sayap|sisa\s+stok\s+potongan)\b",
    re.IGNORECASE,
)


def normalize_text(text: Any, max_len: int = 1000) -> str:
    """Membersihkan spasi berlebih, karakter kontrol, dan membatasi panjang input."""
    cleaned = re.sub(r"[\x00-\x1f\x7f]+", " ", str(text or ""))
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:max_len]


def tokenize_for_matching(text: Any) -> list[str]:
    """Tokenisasi alfabetik/angka minimal 2 karakter untuk analisis AI."""
    lowered = normalize_text(text).lower()
    return re.findall(r"[a-z0-9]+", lowered)


def format_rupiah(amount: Any) -> str:
    try:
        value = int(round(float(amount or 0)))
    except (TypeError, ValueError):
        value = 0
    return f"Rp{value:,}".replace(",", ".")


def is_chicken_menu(menu: dict[str, Any]) -> bool:
    category = str(menu.get("category") or "")
    name = str(menu.get("name") or "")
    return category == "Paket" or (category == "Makanan" and bool(re.search(r"ayam|chicken", name, re.IGNORECASE)))


def has_explicit_spice_info(menu: dict[str, Any]) -> bool:
    """Memeriksa apakah data menu mencatat tingkat kepedasan secara eksplisit."""
    if menu.get("spiceLevel") or menu.get("isSpicy") is not None:
        return True
    combined = f"{menu.get('name', '')} {menu.get('description', '')}"
    return bool(EXPLICIT_SPICE_VALUE_RE.search(combined))


def is_spiciness_question(question: str) -> bool:
    return bool(SPICY_QUESTION_RE.search(normalize_text(question)))


def is_owner_sensitive_question(question: str) -> bool:
    return bool(OWNER_ONLY_SENSITIVE_RE.search(normalize_text(question)))


MENU_ALIASES: dict[str, list[str]] = {
    "nasi ayam goreng kremes": ["kremes", "keremes", "goreng kremes", "ayam kremes"],
    "nasi ayam goreng bawang putih": ["bawang putih", "bawangputih", "goreng bawang"],
    "nasi ayam bakar kalasan": ["kalasan", "ayam bakar", "bakar kalasan"],
    "nasi chicken katsu": ["chicken katsu", "ayam katsu", "katsu ayam"],
    "nasi ayam bumbu madura": ["madura", "bumbu madura", "ayam madura"],
    "nasi dori katsu": ["dori", "dori katsu", "ikan dori"],
}


def find_matching_menus(question: str, menus: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Mencocokkan menu spesifik yang disebut dalam pertanyaan pembeli."""
    lowered = normalize_text(question).lower()
    matched: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for menu in menus:
        name = str(menu.get("name") or "")
        name_low = name.lower()
        key = str(menu.get("id") or name_low)
        aliases = MENU_ALIASES.get(name_low, [])
        if name_low and (name_low in lowered or any(alias in lowered for alias in aliases)):
            if key not in seen_ids:
                seen_ids.add(key)
                matched.append(menu)

    if matched:
        return matched

    stop = {"menu", "nasi", "ayam", "harga", "berapa", "apakah", "yang", "tersedia", "pedas", "deskripsi", "hari"}
    q_tokens = {tok for tok in tokenize_for_matching(lowered) if len(tok) >= 4 and tok not in stop}
    for menu in menus:
        name = str(menu.get("name") or "")
        key = str(menu.get("id") or name.lower())
        menu_tokens = {tok for tok in tokenize_for_matching(name) if len(tok) >= 4 and tok not in stop}
        if q_tokens & menu_tokens and key not in seen_ids:
            seen_ids.add(key)
            matched.append(menu)
    return matched


def build_customer_documents(menus: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Menyusun dokumen katalog menu publik (tanpa data omzet/laba/stok internal) untuk RAG pembeli."""
    docs: list[dict[str, Any]] = []
    available_names: list[str] = []

    for idx, menu in enumerate(menus):
        name = normalize_text(menu.get("name"), 120)
        if not name:
            continue
        category = normalize_text(menu.get("category") or "Makanan", 60)
        price = int(menu.get("price") or 0)
        available = bool(menu.get("available", True))
        description = normalize_text(menu.get("description") or "Tidak ada deskripsi tambahan.", 300)
        spice_recorded = has_explicit_spice_info(menu)
        spice_note = (
            f"Tingkat kepedasan tercatat: {menu.get('spiceLevel')}."
            if menu.get("spiceLevel")
            else ("Informasi kepedasan tercantum di deskripsi." if spice_recorded else "Tingkat kepedasan tidak tercatat pada data menu.")
        )
        if available:
            available_names.append(f"{name} ({format_rupiah(price)})")

        docs.append({
            "id": f"menu:{menu.get('id') or idx}",
            "title": name,
            "content": (
                f"Menu: {name}. Kategori: {category}. Harga: {format_rupiah(price)}. "
                f"Status hari ini: {'tersedia' if available else 'sedang tidak tersedia'}. "
                f"Deskripsi: {description}. {spice_note}"
            ),
            "metadata": {
                "docType": "menu",
                "menuId": str(menu.get("id") or idx),
                "name": name,
                "category": category,
                "price": price,
                "available": available,
                "description": description,
                "spiceRecorded": spice_recorded,
            },
        })

    docs.append({
        "id": "faq:menu-hari-ini",
        "title": "Daftar Menu Tersedia Hari Ini",
        "content": (
            f"Menu yang tersedia hari ini: {', '.join(available_names)}."
            if available_names
            else "Saat ini belum ada menu yang berstatus tersedia."
        ),
        "metadata": {"docType": "faq", "topic": "availability"},
    })
    docs.append({
        "id": "faq:pemesanan",
        "title": "Panduan Pemesanan",
        "content": (
            "Pembeli dapat memilih menu yang tersedia pada daftar menu, menentukan bagian ayam atau jenis nasi bila ada, "
            "mengisi nama pemesan dan catatan opsional, lalu mengirim pesanan. Tersedia juga kolom tempel teks pesanan "
            "(alur salin-tempel manual) untuk mengisi keranjang otomatis sebelum dikonfirmasi."
        ),
        "metadata": {"docType": "faq", "topic": "ordering"},
    })
    docs.append({
        "id": "faq:pelacakan",
        "title": "Panduan Pelacakan Pesanan",
        "content": (
            "Setelah pesanan dibuat, pembeli mendapatkan kode pesanan berformat PK-XXXX untuk melacak status pesanan "
            "(Menunggu, Diproses, Selesai, atau Dibatalkan) melalui fitur Lacak Pesanan."
        ),
        "metadata": {"docType": "faq", "topic": "tracking"},
    })
    docs.append({
        "id": "faq:kepedasan",
        "title": "Kebijakan Informasi Kepedasan",
        "content": (
            "Informasi tingkat kepedasan hanya dijawab jika tercatat jelas di data menu. "
            "Jika tingkat kepedasan tidak tercatat, pembeli diarahkan bertanya langsung kepada penjual."
        ),
        "metadata": {"docType": "faq", "topic": "spiciness"},
    })
    return docs


def extract_low_stock_items(
    menus: list[dict[str, Any]],
    threshold: int = LOW_STOCK_THRESHOLD,
) -> list[dict[str, Any]]:
    """Mengidentifikasi menu atau bagian ayam dengan stok <= batas menipis."""
    alerts: list[dict[str, Any]] = []
    for menu in menus:
        name = normalize_text(menu.get("name"), 120)
        if not name:
            continue
        available = bool(menu.get("available", True))
        if is_chicken_menu(menu):
            for field, label in CHICKEN_PART_FIELDS:
                stock = int(menu.get(field) if menu.get(field) is not None else 0)
                if stock <= threshold:
                    alerts.append({
                        "menuName": name,
                        "part": label,
                        "stock": stock,
                        "status": "habis" if stock == 0 else "menipis",
                        "available": available,
                    })
        elif str(menu.get("category") or "") == "Makanan":
            stock = int(menu.get("stokUmum") if menu.get("stokUmum") is not None else 0)
            if stock <= threshold:
                alerts.append({
                    "menuName": name,
                    "part": "stok umum",
                    "stock": stock,
                    "status": "habis" if stock == 0 else "menipis",
                    "available": available,
                })
    return alerts


def build_owner_documents(owner_context: dict[str, Any]) -> list[dict[str, Any]]:
    """Menyusun dokumen operasional pemilik untuk Vector DB namespace 'owner'."""
    threshold = int(owner_context.get("lowStockThreshold") or LOW_STOCK_THRESHOLD)
    today_date = str(owner_context.get("todayDate") or "")
    today_revenue = int(owner_context.get("todayRevenue") or 0)
    today_orders = int(owner_context.get("todayOrders") or 0)
    daily_overhead = int(owner_context.get("dailyOperatingCost") or 0)
    monthly_overhead = int(owner_context.get("monthlyOperatingCost") or 0)
    hpp_recorded = bool(owner_context.get("hppRecorded", False))
    est_profit_today = int(
        owner_context.get("todayEstimatedProfitBeforeCogs")
        if owner_context.get("todayEstimatedProfitBeforeCogs") is not None
        else (today_revenue - daily_overhead)
    )
    low_stock_items = owner_context.get("lowStockItems") or []
    recent_days = owner_context.get("recentDays") or []
    top_menus = owner_context.get("topMenus") or []
    active_orders = int(owner_context.get("activeOrders") or 0)

    low_stock_text = (
        "; ".join(
            f"{item['menuName']} ({item['part']}: sisa {item['stock']}, status {item['status']})"
            for item in low_stock_items
        )
        if low_stock_items
        else f"Tidak ada stok menu maupun bagian ayam yang berada pada batas menipis (<= {threshold} porsi/potongan)."
    )

    recent_text = (
        " | ".join(
            f"{d.get('date')}: omzet {format_rupiah(d.get('revenue'))}, "
            f"estimasi sebelum HPP {format_rupiah(d.get('estimatedProfitBeforeCogs'))} ({d.get('orders', 0)} pesanan)"
            for d in recent_days
        )
        if recent_days
        else "Belum ada transaksi 7 hari terakhir."
    )

    top_menu_text = (
        ", ".join(f"{m.get('name')} ({m.get('qty')} porsi, {format_rupiah(m.get('revenue'))})" for m in top_menus[:5])
        if top_menus
        else "Belum ada data penjualan menu."
    )

    profit_label = (
        "estimasi laba bersih setelah HPP"
        if hpp_recorded
        else "estimasi sebelum HPP (bukan laba bersih, karena HPP/biaya bahan per menu belum tercatat)"
    )

    return [
        {
            "id": "owner:operasional-hari-ini",
            "title": "Omzet dan Estimasi Laba Hari Ini",
            "content": (
                f"Tanggal WIB {today_date}: omzet hari ini {format_rupiah(today_revenue)} dari {today_orders} pesanan valid "
                f"(pesanan aktif Menunggu/Diproses saat ini: {active_orders}). "
                f"Alokasi biaya operasional harian: {format_rupiah(daily_overhead)} (dari biaya bulanan {format_rupiah(monthly_overhead)} dibagi 30). "
                f"Estimasi hari ini adalah {format_rupiah(est_profit_today)}, yang merupakan {profit_label}."
            ),
            "metadata": {"docType": "owner_today"},
        },
        {
            "id": "owner:stok-menipis",
            "title": "Stok Menu dan Bagian Ayam Menipis",
            "content": (
                f"Batas stok menipis ditetapkan <= {threshold} porsi/potongan. "
                f"Daftar stok menipis/habis saat ini: {low_stock_text}"
            ),
            "metadata": {"docType": "owner_stock", "lowStockThreshold": threshold},
        },
        {
            "id": "owner:ringkasan-7-hari",
            "title": "Ringkasan Omzet 7 Hari Terakhir & Menu Terlaris",
            "content": f"Ringkasan 7 hari terakhir (angka merupakan estimasi sebelum HPP): {recent_text}. Menu terlaris: {top_menu_text}.",
            "metadata": {"docType": "owner_history"},
        },
        {
            "id": "owner:batas-laba-hpp",
            "title": "Ketentuan Estimasi Laba Sebelum HPP",
            "content": (
                "HPP atau biaya bahan per menu belum tercatat pada database. "
                "Oleh karena itu, angka omzet dikurangi alokasi biaya operasional harian hanya disebut sebagai "
                "estimasi sebelum HPP, dan tidak boleh diklaim sebagai laba bersih."
            ),
            "metadata": {"docType": "owner_policy"},
        },
    ]
