import json
import os
import re
from typing import Any

import requests

from intent_classifier import INTENT_ROUTER
from preprocessing import (
    CHICKEN_PART_FIELDS,
    LOW_STOCK_THRESHOLD,
    build_customer_documents,
    build_owner_documents,
    find_matching_menus,
    format_rupiah,
    has_explicit_spice_info,
    is_chicken_menu,
    is_owner_sensitive_question,
    is_spiciness_question,
    normalize_text,
)
from rag_vector_store import SQLiteVectorStore

DEFAULT_GEMINI_MODEL = "gemini-2.0-flash"

GUESSING_SPICE_RE = re.compile(
    r"\b(memang pedas|cukup pedas|sangat pedas|tergolong pedas|tidak terlalu pedas|rasanya pedas)\b",
    re.IGNORECASE,
)


def _clean_json(text: str) -> str:
    return re.sub(r"^```(?:json)?|```$", "", str(text or "").strip(), flags=re.IGNORECASE).strip()


def call_gemini_json(prompt: str, fallback: dict[str, Any], temperature: float = 0.2) -> dict[str, Any]:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return {**fallback, "source": "rules", "sourceDetail": "GEMINI_API_KEY belum dikonfigurasi."}

    model = os.getenv("GEMINI_MODEL", DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    try:
        resp = requests.post(
            url,
            json={
                "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                "generationConfig": {"responseMimeType": "application/json", "temperature": temperature},
            },
            timeout=20,
        )
        body = resp.json() if resp.content else {}
        if not resp.ok:
            msg = body.get("error", {}).get("message") or f"Gemini gagal dengan status {resp.status_code}."
            raise RuntimeError(msg)
        parts = body.get("candidates", [{}])[0].get("content", {}).get("parts", [])
        raw_text = "".join(part.get("text", "") for part in parts).strip()
        parsed = json.loads(_clean_json(raw_text))
        if not isinstance(parsed, dict):
            raise ValueError("Respons Gemini bukan JSON object.")
        return {**parsed, "source": "gemini"}
    except Exception as exc:
        return {**fallback, "source": "rules", "sourceDetail": f"Gemini tidak digunakan: {exc}"}


def _build_spiciness_answer(question: str, menus: list[dict[str, Any]]) -> tuple[str, list[str]]:
    matched = find_matching_menus(question, menus)
    targets = matched or menus
    recorded = [m for m in targets if has_explicit_spice_info(m)]
    unrecorded = [m for m in targets if not has_explicit_spice_info(m)]

    if recorded and not unrecorded:
        details = "; ".join(
            f"{m['name']} ({m.get('spiceLevel') or m.get('description')})" for m in recorded
        )
        return (
            f"Berdasarkan data menu yang tercatat: {details}.",
            [m["name"] for m in recorded],
        )

    if recorded and unrecorded:
        rec_text = "; ".join(f"{m['name']} ({m.get('spiceLevel') or m.get('description')})" for m in recorded)
        unrec_names = ", ".join(m["name"] for m in unrecorded)
        return (
            f"Info kepedasan yang tercatat: {rec_text}. "
            f"Untuk {unrec_names}, tingkat kepedasan belum tercatat jelas di data menu sehingga saya tidak menebaknya. "
            "Silakan tanyakan langsung kepada penjual atau tulis preferensi pedas di catatan pesanan.",
            [m["name"] for m in targets],
        )

    target_label = ", ".join(m["name"] for m in matched) if matched else "menu warung"
    return (
        f"Tingkat kepedasan untuk {target_label} belum tercatat jelas pada data menu. "
        "Saya tidak dapat menebak tingkat kepedasannya; silakan tanyakan langsung kepada penjual atau cantumkan permintaan level pedas di kolom catatan saat memesan.",
        [m["name"] for m in matched] or ["Kebijakan Informasi Kepedasan"],
    )


def _compose_customer_direct_answer(
    question: str,
    menus: list[dict[str, Any]],
    matches: list[dict[str, Any]],
) -> tuple[str, list[str]]:
    """Menjawab langsung tepat pada poin yang ditanyakan pembeli berdasarkan data menu."""
    lowered = question.lower()
    matched_menus = find_matching_menus(question, menus)
    available_menus = [m for m in menus if bool(m.get("available", True))]

    asks_price = any(k in lowered for k in ["harga", "berapa", "biaya", "tarif", "mahal", "murah"])
    asks_avail = any(k in lowered for k in ["tersedia", "ready", "ada", "habis", "kosong", "hari ini", "daftar menu", "menu apa"])
    asks_desc = any(k in lowered for k in ["deskripsi", "apa itu", "isian", "isi", "penjelasan", "detail", "terdiri", "pakai apa", "bahan"])
    asks_parts_or_rice = any(k in lowered for k in ["bagian ayam", "potongan", "dada", "paha", "sayap", "jenis nasi", "daun jeruk", "opsi"])
    asks_cheapest = any(k in lowered for k in ["termurah", "paling murah"])
    asks_priciest = any(k in lowered for k in ["termahal", "paling mahal"])

    if asks_cheapest and available_menus:
        min_price = min(int(m.get("price") or 0) for m in available_menus)
        cheapest = [m for m in available_menus if int(m.get("price") or 0) == min_price]
        names = ", ".join(m["name"] for m in cheapest)
        return f"Menu tersedia dengan harga paling terjangkau saat ini: {names} ({format_rupiah(min_price)}).", [m["name"] for m in cheapest]

    if asks_priciest and available_menus:
        max_price = max(int(m.get("price") or 0) for m in available_menus)
        priciest = [m for m in available_menus if int(m.get("price") or 0) == max_price]
        names = ", ".join(m["name"] for m in priciest)
        return f"Menu tersedia dengan harga tertinggi saat ini: {names} ({format_rupiah(max_price)}).", [m["name"] for m in priciest]

    if matched_menus:
        lines: list[str] = []
        for m in matched_menus:
            status = "tersedia hari ini" if m.get("available", True) else "sedang tidak tersedia"
            price_str = format_rupiah(m.get("price"))
            desc = normalize_text(m.get("description") or "Tidak ada deskripsi tambahan.", 300)
            if asks_price and not asks_desc and not asks_avail:
                lines.append(f"Harga {m['name']} adalah {price_str} ({status}).")
            elif asks_avail and not asks_price and not asks_desc:
                lines.append(f"{m['name']} saat ini {status} (harga {price_str}).")
            elif asks_desc and not asks_price:
                lines.append(f"{m['name']} ({status}, {price_str}): {desc}.")
            else:
                lines.append(f"{m['name']} ({status}) — harga {price_str}. Deskripsi: {desc}.")
        return " ".join(lines).replace(" — ", ", "), [m["name"] for m in matched_menus]

    if asks_parts_or_rice:
        return (
            "Untuk menu ayam tersedia pilihan potongan: dada, paha atas, paha bawah, dan sayap (sesuai ketersediaan stok). "
            "Tersedia juga opsi nasi putih atau nasi daun jeruk, nasi dicetak/tidak dicetak, serta timun.",
            ["Opsi Kustomisasi Menu"],
        )

    if asks_price and not asks_avail:
        if not menus:
            return "Data harga menu belum tersedia saat ini.", []
        price_list = "; ".join(
            f"{m['name']}: {format_rupiah(m.get('price'))} ({'tersedia' if m.get('available', True) else 'tidak tersedia'})"
            for m in menus
        )
        return f"Berikut daftar harga menu kami: {price_list}.", [m["name"] for m in menus]

    if asks_avail:
        if not available_menus:
            return "Saat ini belum ada menu yang berstatus tersedia hari ini.", ["Daftar Menu Tersedia Hari Ini"]
        avail_list = ", ".join(f"{m['name']} ({format_rupiah(m.get('price'))})" for m in available_menus)
        return f"Menu yang tersedia hari ini: {avail_list}.", ["Daftar Menu Tersedia Hari Ini"]

    if matches:
        return " ".join(m["content"] for m in matches[:2]), [m["title"] for m in matches[:2]]

    return (
        "Maaf, saya belum menemukan informasi yang dimaksud pada data menu warung. Silakan tanyakan langsung kepada penjual.",
        [],
    )


def answer_customer_question(
    question: str,
    menus: list[dict[str, Any]],
    vector_store: SQLiteVectorStore,
) -> dict[str, Any]:
    """Chatbot khusus pembeli: menjawab langsung pertanyaan pembeli terisolasi dari data pemilik."""
    text = normalize_text(question, 1000)
    if not text:
        raise ValueError("Pertanyaan wajib diisi.")

    # 1. Batas akses keras: pembeli tidak boleh mengakses omzet, laba, modal, HPP, atau stok internal penjual.
    if is_owner_sensitive_question(text):
        return {
            "answer": (
                "Maaf, informasi omzet, estimasi laba, biaya operasional, dan rincian stok internal hanya tersedia "
                "untuk pemilik warung di dashboard penjual. Di halaman ini Anda dapat menanyakan daftar menu yang tersedia, "
                "harga, deskripsi menu, cara pemesanan, atau pelacakan pesanan."
            ),
            "sources": ["Batas Akses Pembeli"],
            "source": "rules",
            "classification": {
                "intent": "di_luar_konteks",
                "confidence": 1.0,
                "routedFlow": "access-boundary-guard",
            },
            "retrieval": {
                "method": "access-boundary-guard",
                "vectorDb": "sqlite-vector-store",
                "namespace": "customer",
                "matches": [],
            },
        }

    # 2. Klasifikasi intent 4 kelas + routing alur berbeda
    classification = INTENT_ROUTER.predict(text)
    intent = classification["intent"]

    if intent == "di_luar_konteks":
        return {
            "answer": (
                "Maaf, pertanyaan tersebut berada di luar topik layanan Warung Nasi Ayam Mak Nyus. "
                "Saya hanya dapat membantu pertanyaan seputar menu yang tersedia hari ini, harga, deskripsi, "
                "cara pemesanan, dan pelacakan pesanan."
            ),
            "sources": [],
            "source": "rules",
            "classification": classification,
            "retrieval": {
                "method": "intent-guard-no-retrieval",
                "vectorDb": "sqlite-vector-store",
                "namespace": "customer",
                "matches": [],
            },
        }

    if intent == "keluhan":
        return {
            "answer": (
                "Mohon maaf atas kendala yang Anda alami. Silakan periksa status pesanan Anda terlebih dahulu melalui fitur "
                "Lacak Pesanan menggunakan kode pesanan (format PK-XXXX), atau hubungi langsung penjual warung dengan "
                "menyertakan kode pesanan dan detail kendala agar segera ditindaklanjuti."
            ),
            "sources": ["Alur Penanganan Keluhan"],
            "source": "rules",
            "classification": classification,
            "retrieval": {
                "method": "complaint-escalation-flow",
                "vectorDb": "sqlite-vector-store",
                "namespace": "customer",
                "matches": [],
            },
        }

    # 3. Sinkronkan katalog menu publik + FAQ ke namespace 'customer' SQLite Vector DB
    docs = build_customer_documents(menus)
    embedding_model = vector_store.sync_namespace("customer", docs)
    search_res = vector_store.query("customer", text, top_k=5, min_score=0.04)
    matches = search_res["results"]

    if intent == "pemesanan":
        lowered = text.lower()
        asks_track = any(k in lowered for k in ["lacak", "cek status", "kode", "pk-", "sampai mana"])
        asks_copy_paste = any(k in lowered for k in ["salin", "tempel", "copas", "teks"])
        order_docs = [d for d in docs if d["id"] in {"faq:pemesanan", "faq:pelacakan"}]
        if asks_track and not any(k in lowered for k in ["cara pesan", "beli", "order"]):
            direct_order_ans = (
                "Untuk melacak pesanan, buka tombol Lacak Pesanan di bagian atas halaman lalu masukkan kode pesanan "
                "berformat PK-XXXX yang muncul setelah pesanan dibuat. Status akan menampilkan Menunggu, Diproses, Selesai, atau Dibatalkan."
            )
            sources = ["Panduan Pelacakan Pesanan"]
        elif asks_copy_paste:
            direct_order_ans = (
                "Anda dapat menempelkan daftar pesanan ke kolom 'Pesan dengan teks WhatsApp (salin-tempel manual)' "
                "pada panel pesanan, lalu klik 'Isi Pesanan Otomatis' dan periksa kembali keranjang sebelum menekan Kirim Pesanan."
            )
            sources = ["Panduan Pemesanan"]
        else:
            direct_order_ans = (
                "Cara memesan: pilih menu yang tersedia pada daftar menu, atur pilihan bagian ayam/nasi bila tersedia, "
                "isi Nama Pemesan dan catatan opsional, lalu tekan Kirim Pesanan. Setelah berhasil, Anda akan menerima kode "
                "PK-XXXX untuk melacak status pesanan."
            )
            sources = [d["title"] for d in order_docs]

        context = [{"title": d["title"], "content": d["content"]} for d in order_docs]
        fallback = {"answer": direct_order_ans, "sources": sources}
        prompt = (
            "Kamu asisten pemesanan Warung Nasi Ayam Mak Nyus. Jawab langsung dan ringkas tepat pada pertanyaan pembeli "
            "berdasarkan KONTEKS. Jangan menyebut omzet/laba/stok internal.\n"
            'Balas JSON: {"answer":"...","sources":["..."]}\n'
            f"KONTEKS: {json.dumps(context, ensure_ascii=False)}\nPERTANYAAN: {text}"
        )
        generated = call_gemini_json(prompt, fallback)
        return {
            "answer": normalize_text(generated.get("answer") or fallback["answer"], 1500),
            "sources": fallback["sources"],
            "source": generated.get("source", "rules"),
            "sourceDetail": generated.get("sourceDetail"),
            "classification": classification,
            "retrieval": {
                "method": "vector-embedding-cosine",
                "vectorDb": "sqlite-vector-store",
                "namespace": "customer",
                "embeddingModel": embedding_model,
                "matches": [{"title": d["title"], "score": 1.0} for d in order_docs],
            },
        }

    # 4. Intent 'produk' -> Vector RAG atas menu warung
    if is_spiciness_question(text):
        spice_answer, spice_sources = _build_spiciness_answer(text, menus)
        return {
            "answer": spice_answer,
            "sources": spice_sources,
            "source": "rules",
            "classification": classification,
            "retrieval": {
                "method": "vector-embedding-cosine",
                "vectorDb": "sqlite-vector-store",
                "namespace": "customer",
                "embeddingModel": embedding_model,
                "matches": [{"title": m["title"], "score": m["score"]} for m in matches],
            },
        }

    direct_answer, direct_sources = _compose_customer_direct_answer(text, menus, matches)
    matched_menus = find_matching_menus(text, menus)
    if matched_menus:
        matched_ids = {f"menu:{m.get('id')}" for m in matched_menus}
        focused_docs = [d for d in docs if d["id"] in matched_ids]
        context = [{"title": d["title"], "content": d["content"]} for d in focused_docs]
    else:
        context = [{"title": m["title"], "content": m["content"]} for m in matches] or [
            {"title": d["title"], "content": d["content"]} for d in docs if d["id"] == "faq:menu-hari-ini"
        ]

    fallback = {"answer": direct_answer, "sources": direct_sources or [c["title"] for c in context]}
    prompt = (
        "Kamu asisten pembeli Warung Nasi Ayam Mak Nyus. "
        "Jawab LANGSUNG dan SPESIFIK hanya apa yang ditanyakan pembeli berdasarkan KONTEKS berikut (jangan membuang semua daftar menu jika pembeli hanya bertanya satu menu/harga). "
        "Jangan mengarang menu, harga, atau tingkat kepedasan. "
        "Jika tingkat kepedasan tidak tercatat jelas di KONTEKS, jangan menebak dan arahkan pembeli bertanya kepada penjual. "
        "Jangan pernah menampilkan data omzet, laba, atau stok internal penjual.\n"
        'Balas JSON: {"answer":"...","sources":["judul sumber"]}\n'
        f"KONTEKS: {json.dumps(context, ensure_ascii=False)}\nPERTANYAAN: {text}"
    )
    generated = call_gemini_json(prompt, fallback) if context else {**fallback, "source": "rules"}
    answer_text = normalize_text(generated.get("answer") or fallback["answer"], 1500)
    if GUESSING_SPICE_RE.search(answer_text) and not any(has_explicit_spice_info(m) for m in menus):
        answer_text = fallback["answer"]
        generated["source"] = "rules"

    return {
        "answer": answer_text,
        "sources": fallback["sources"],
        "source": generated.get("source", "rules"),
        "sourceDetail": generated.get("sourceDetail"),
        "classification": classification,
        "retrieval": {
            "method": "vector-embedding-cosine",
            "vectorDb": "sqlite-vector-store",
            "namespace": "customer",
            "embeddingModel": embedding_model,
            "matches": [{"title": m["title"], "score": m.get("score")} for m in matches],
        },
    }


def _compose_owner_direct_answer(question: str, owner_context: dict[str, Any]) -> str:
    """Menjawab langsung tepat pada pertanyaan operasional pemilik dengan batas HPP & stok menipis."""
    lowered = question.lower()
    threshold = int(owner_context.get("lowStockThreshold") or LOW_STOCK_THRESHOLD)
    today_date = str(owner_context.get("todayDate") or "")
    today_revenue = int(owner_context.get("todayRevenue") or 0)
    today_orders = int(owner_context.get("todayOrders") or 0)
    daily_overhead = int(owner_context.get("dailyOperatingCost") or 0)
    monthly_overhead = int(owner_context.get("monthlyOperatingCost") or 0)
    est_profit_today = int(
        owner_context.get("todayEstimatedProfitBeforeCogs")
        if owner_context.get("todayEstimatedProfitBeforeCogs") is not None
        else (today_revenue - daily_overhead)
    )
    hpp_recorded = bool(owner_context.get("hppRecorded", False))
    low_stock_items = owner_context.get("lowStockItems") or []
    menus = owner_context.get("menus") or []
    recent_days = owner_context.get("recentDays") or []
    top_menus = owner_context.get("topMenus") or []
    active_orders = int(owner_context.get("activeOrders") or 0)

    asks_revenue = any(w in lowered for w in ["omzet", "omset", "penjualan", "pendapatan"])
    asks_profit = any(w in lowered for w in ["laba", "untung", "profit", "rugi", "hpp", "biaya operasional"])
    asks_stock = any(w in lowered for w in ["stok", "menipis", "habis", "dada", "paha", "sayap", "persediaan", "bahan"])
    asks_top_menu = any(w in lowered for w in ["terlaris", "paling laku", "paling laris", "favorit"])
    asks_active = any(w in lowered for w in ["aktif", "menunggu", "diproses", "antrian"])
    asks_trend = any(w in lowered for w in ["7 hari", "seminggu", "minggu", "tren", "kemarin", "tertinggi", "teramai"])

    sections: list[str] = []

    if asks_revenue and not asks_profit:
        sections.append(
            f"Omzet hari ini ({today_date} WIB): {format_rupiah(today_revenue)} dari {today_orders} pesanan valid."
        )

    if asks_profit:
        profit_note = (
            "Angka ini sudah memperhitungkan HPP."
            if hpp_recorded
            else "HPP per menu belum tercatat, sehingga ini adalah estimasi sebelum HPP, bukan laba bersih."
        )
        sections.append(
            f"Estimasi laba hari ini sebelum HPP ({today_date} WIB): {format_rupiah(est_profit_today)} "
            f"(omzet hari ini {format_rupiah(today_revenue)} dari {today_orders} pesanan valid dikurangi alokasi biaya operasional "
            f"{format_rupiah(daily_overhead)}/hari dari biaya bulanan {format_rupiah(monthly_overhead)}). {profit_note}"
        )

    if asks_stock:
        requested_parts = [
            (field, label)
            for field, label in CHICKEN_PART_FIELDS
            if label in lowered
        ]
        if requested_parts and menus:
            part_lines = []
            for m in menus:
                if is_chicken_menu(m):
                    details = ", ".join(
                        f"{label}: {int(m.get(field) or 0)}"
                        for field, label in requested_parts
                    )
                    part_lines.append(f"- {m.get('name')}: {details}")
            sections.append(
                f"Rincian stok bagian yang ditanyakan (batas menipis <= {threshold} porsi/potongan):\n"
                + ("\n".join(part_lines) if part_lines else "Belum ada data menu ayam.")
            )
        else:
            low_stock_lines = (
                "\n".join(
                    f"- {item['menuName']} ({item['part']}): sisa {item['stock']} ({item['status']})"
                    for item in low_stock_items
                )
                if low_stock_items
                else f"Tidak ada menu atau bagian ayam yang menipis (batas menipis <= {threshold} porsi/potongan)."
            )
            sections.append(
                f"Stok menu/bagian ayam menipis (batas <= {threshold} porsi/potongan):\n{low_stock_lines}"
            )

    if asks_active:
        sections.append(f"Saat ini terdapat {active_orders} pesanan aktif (status Menunggu atau Diproses).")

    if asks_top_menu:
        if top_menus:
            top_lines = ", ".join(
                f"{m.get('name')} ({m.get('qty')} porsi, {format_rupiah(m.get('revenue'))})"
                for m in top_menus[:3]
            )
            sections.append(f"Menu terlaris saat ini: {top_lines}.")
        else:
            sections.append("Belum ada data menu terlaris.")

    if asks_trend:
        if recent_days:
            if "tertinggi" in lowered or "teramai" in lowered:
                best = max(recent_days, key=lambda d: int(d.get("revenue") or 0))
                sections.append(
                    f"Dalam 7 hari terakhir, omzet tertinggi terjadi pada {best.get('date')} sebesar {format_rupiah(best.get('revenue'))} "
                    f"({best.get('orders', 0)} pesanan; estimasi sebelum HPP {format_rupiah(best.get('estimatedProfitBeforeCogs'))})."
                )
            else:
                recent_lines = "\n".join(
                    f"- {d['date']}: omzet {format_rupiah(d.get('revenue'))}; estimasi sebelum HPP {format_rupiah(d.get('estimatedProfitBeforeCogs'))} ({d.get('orders', 0)} pesanan)"
                    for d in recent_days[:7]
                )
                sections.append(f"Ringkasan 7 hari terakhir (estimasi sebelum HPP, bukan laba bersih):\n{recent_lines}")
        else:
            sections.append("Belum ada transaksi 7 hari terakhir.")

    if sections:
        return "\n\n".join(sections)

    # Jika pertanyaan berada di luar konteks data operasional pemilik
    operational_signals = [
        "hari ini", "warung", "toko", "penjualan", "transaksi", "keuangan", "laporan", "ringkasan", "operasional", "menu", "pesanan"
    ]
    if not any(sig in lowered for sig in operational_signals):
        return (
            "Maaf, asisten analitik pemilik hanya menjawab pertanyaan operasional Warung Nasi Ayam Mak Nyus "
            "seperti omzet hari ini, estimasi laba sebelum HPP, stok menipis, pesanan aktif, menu terlaris, dan tren 7 hari terakhir."
        )

    # Pertanyaan ringkasan umum operasional
    low_stock_summary = (
        f"{len(low_stock_items)} item/bagian ayam menipis atau habis (batas <= {threshold})"
        if low_stock_items
        else f"semua stok aman (> {threshold})"
    )
    return (
        f"Ringkasan Operasional Hari Ini ({today_date} WIB):\n"
        f"- Omzet hari ini: {format_rupiah(today_revenue)} ({today_orders} pesanan valid)\n"
        f"- Estimasi laba hari ini sebelum HPP: {format_rupiah(est_profit_today)} (bukan laba bersih karena HPP per menu belum tercatat)\n"
        f"- Pesanan aktif: {active_orders}\n"
        f"- Status stok (batas menipis <= {threshold}): {low_stock_summary}"
    )


def answer_owner_question(
    question: str,
    owner_context: dict[str, Any],
    vector_store: SQLiteVectorStore,
) -> dict[str, Any]:
    """Chatbot operasional khusus pemilik di dashboard penjual (menjawab langsung apa yang ditanyakan pemilik)."""
    text = normalize_text(question, 1000)
    if not text:
        raise ValueError("Pertanyaan wajib diisi.")

    threshold = int(owner_context.get("lowStockThreshold") or LOW_STOCK_THRESHOLD)
    today_date = str(owner_context.get("todayDate") or "")
    today_revenue = int(owner_context.get("todayRevenue") or 0)
    today_orders = int(owner_context.get("todayOrders") or 0)
    daily_overhead = int(owner_context.get("dailyOperatingCost") or 0)
    est_profit_today = int(
        owner_context.get("todayEstimatedProfitBeforeCogs")
        if owner_context.get("todayEstimatedProfitBeforeCogs") is not None
        else (today_revenue - daily_overhead)
    )
    hpp_recorded = bool(owner_context.get("hppRecorded", False))
    low_stock_items = owner_context.get("lowStockItems") or []

    docs = build_owner_documents(owner_context)
    embedding_model = vector_store.sync_namespace("owner", docs)
    search_res = vector_store.query("owner", text, top_k=4, min_score=0.01)
    matches = search_res["results"] or [{"title": d["title"], "content": d["content"], "score": 0.5} for d in docs]

    direct_answer = _compose_owner_direct_answer(text, owner_context)
    context = [{"title": m["title"], "content": m["content"]} for m in matches]
    fallback = {"answer": direct_answer, "sources": [item["title"] for item in context]}

    prompt = (
        "Kamu asisten operasional khusus pemilik Warung Nasi Ayam Mak Nyus. "
        "Jawab LANGSUNG dan SPESIFIK hanya apa yang ditanyakan pemilik berdasarkan KONTEKS berikut. "
        "Jika pertanyaan berada di luar data warung (misalnya cuaca/berita/umum), tolak dengan sopan. "
        "WAJIB: Jika menyebut laba/keuntungan dan HPP belum tercatat, tegaskan angka tersebut sebagai 'estimasi sebelum HPP' dan JANGAN klaim sebagai 'laba bersih'. "
        f"WAJIB: Jika membahas stok menipis, sebutkan batas stok menipis (<= {threshold} porsi/potongan). "
        "Jangan mengarang angka.\n"
        'Balas JSON: {"answer":"...","sources":["..."]}\n'
        f"KONTEKS: {json.dumps(context, ensure_ascii=False)}\nPERTANYAAN: {text}"
    )
    generated = call_gemini_json(prompt, fallback)
    raw_answer = str(generated.get("answer") or fallback["answer"]).strip()
    answer_text = re.sub(r"[ \t]+", " ", raw_answer)[:2000]

    if not hpp_recorded and ("laba bersih" in answer_text.lower() and "bukan laba bersih" not in answer_text.lower() and "sebelum hpp" not in answer_text.lower()):
        answer_text = fallback["answer"]
        generated["source"] = "rules"

    return {
        "answer": answer_text,
        "sources": fallback["sources"],
        "source": generated.get("source", "rules"),
        "sourceDetail": generated.get("sourceDetail"),
        "lowStockThreshold": threshold,
        "lowStockItems": low_stock_items,
        "todaySummary": {
            "date": today_date,
            "revenue": today_revenue,
            "orders": today_orders,
            "dailyOperatingCost": daily_overhead,
            "estimatedProfitBeforeCogs": est_profit_today,
            "hppRecorded": hpp_recorded,
        },
        "retrieval": {
            "method": "vector-embedding-cosine",
            "vectorDb": "sqlite-vector-store",
            "namespace": "owner",
            "embeddingModel": embedding_model,
            "matches": [{"title": m["title"], "score": m.get("score")} for m in matches],
        },
    }
