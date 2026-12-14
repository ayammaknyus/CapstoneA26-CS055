from typing import Any

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import FeatureUnion, Pipeline

from preprocessing import normalize_text, tokenize_for_matching

INTENT_LABELS = ["produk", "pemesanan", "keluhan", "di_luar_konteks"]

ROUTE_MAP = {
    "produk": "vector-rag-menu",
    "pemesanan": "order-guidance-flow",
    "keluhan": "complaint-escalation-flow",
    "di_luar_konteks": "out-of-context-guard",
}

IN_DOMAIN_KEYWORDS = {
    "menu", "harga", "ayam", "nasi", "kremes", "bawang", "kalasan", "katsu", "madura", "dori",
    "pedas", "pedes", "kepedasan", "sambal", "tersedia", "habis", "deskripsi", "minuman",
    "porsi", "makanan", "makan", "enak", "rekomendasi", "pesan", "beli", "order", "keranjang",
    "tambah", "bungkus", "takeaway", "lacak", "kode", "pk", "catatan", "bayar", "checkout",
    "lama", "lambat", "terlambat", "salah", "keliru", "dingin", "basi", "kurang", "komplain",
    "kecewa", "keluhan", "rusak", "bocor", "belum", "sampai", "antri", "dada", "paha", "sayap",
    "timun", "daun", "jeruk", "cetak", "warung", "mak", "nyus",
}

INTENT_TRAINING_DATA = [
    # produk
    ("menu apa yang tersedia hari ini", "produk"),
    ("berapa harga nasi ayam goreng kremes", "produk"),
    ("apakah nasi ayam bakar kalasan pedas", "produk"),
    ("jelaskan deskripsi nasi chicken katsu", "produk"),
    ("ayam bumbu madura harganya berapa", "produk"),
    ("apakah dori katsu masih tersedia", "produk"),
    ("menu makanan apa saja yang ada di warung", "produk"),
    ("rekomendasi menu yang tersedia sekarang", "produk"),
    ("nasi ayam bawang putih isinya apa saja", "produk"),
    ("tingkat kepedasan ayam bumbu madura bagaimana", "produk"),
    # pemesanan
    ("bagaimana cara pesan makanan di sini", "pemesanan"),
    ("mau pesan dua nasi ayam goreng kremes", "pemesanan"),
    ("cara lacak pesanan pakai kode pk", "pemesanan"),
    ("mau beli nasi ayam bakar dibungkus", "pemesanan"),
    ("tambah satu porsi chicken katsu ke keranjang", "pemesanan"),
    ("cara isi catatan saat memesan", "pemesanan"),
    ("pesanan saya kodenya pk-1002 statusnya apa", "pemesanan"),
    ("bisa pesan pakai tempel teks pesanan", "pemesanan"),
    ("cara checkout pesanan di halaman ini", "pemesanan"),
    ("pilih bagian dada atau paha atas saat pesan", "pemesanan"),
    # keluhan
    ("pesanan saya lama sekali belum diproses", "keluhan"),
    ("makanan yang datang salah tidak sesuai pesanan", "keluhan"),
    ("kenapa pesanan saya terlambat datang", "keluhan"),
    ("porsi ayamnya kurang dan sambalnya tumpah", "keluhan"),
    ("komplain pesanan saya dingin dan keliru", "keluhan"),
    ("saya kecewa pesanan dibatalkan sepihak", "keluhan"),
    ("kemasan bocor dan nasi kurang matang", "keluhan"),
    ("pesanan sudah lama menunggu tapi belum selesai", "keluhan"),
    ("menu yang dikirim berbeda dengan yang dipesan", "keluhan"),
    ("ada keluhan soal kualitas makanan hari ini", "keluhan"),
    # di_luar_konteks
    ("bagaimana prakiraan cuaca jakarta hari ini", "di_luar_konteks"),
    ("siapa presiden indonesia sekarang", "di_luar_konteks"),
    ("berapa hasil pertandingan bola semalam", "di_luar_konteks"),
    ("ceritakan lelucon lucu untuk saya", "di_luar_konteks"),
    ("jelaskan rumus matematika persamaan kuadrat", "di_luar_konteks"),
    ("siapa penulis novel laskar pelangi", "di_luar_konteks"),
    ("bagaimana cara belajar pemrograman python", "di_luar_konteks"),
    ("rekomendasi film bioskop akhir pekan ini", "di_luar_konteks"),
    ("berapa harga bitcoin dan saham hari ini", "di_luar_konteks"),
    ("buatkan puisi tentang hujan di sore hari", "di_luar_konteks"),
]

# Held-out evaluation set (36 sampel, termasuk 14 pertanyaan di luar konteks)
INTENT_EVAL_DATA = [
    # produk (8)
    ("daftar menu yang siap dipesan hari ini apa saja", "produk"),
    ("harga nasi ayam bumbu madura berapa ya", "produk"),
    ("apakah ayam goreng kremes ini pedas atau tidak", "produk"),
    ("deskripsi menu nasi ayam bakar kalasan dong", "produk"),
    ("menu ayam bawang putih tersedia?", "produk"),
    ("berapa harga chicken katsu di warung ini", "produk"),
    ("apakah nasi dori katsu sedang tersedia", "produk"),
    ("menu mana yang pedas level tinggi", "produk"),
    # pemesanan (7)
    ("gimana langkah pesan menu lewat web ini", "pemesanan"),
    ("saya mau beli 2 nasi ayam kremes paha atas", "pemesanan"),
    ("dimana cek status kode pesanan PK-1024", "pemesanan"),
    ("bisakah pesan dengan teks salin tempel", "pemesanan"),
    ("cara menambahkan catatan tidak pakai timun", "pemesanan"),
    ("mau order nasi daun jeruk dibungkus", "pemesanan"),
    ("bagaimana proses konfirmasi pesanan pembeli", "pemesanan"),
    # keluhan (7)
    ("kenapa pesanan saya sudah menunggu lama sekali", "keluhan"),
    ("saya pesan dada tapi dikirim sayap, pesanan salah", "keluhan"),
    ("komplain kemasan makanan bocor saat diterima", "keluhan"),
    ("makanan sudah dingin dan tidak sesuai catatan", "keluhan"),
    ("order saya terlambat diproses hampir sejam", "keluhan"),
    ("kecewa ada item yang kurang di bungkus", "keluhan"),
    ("mau menyampaikan keluhan tentang pesanan barusan", "keluhan"),
    # di_luar_konteks (14 - memenuhi syarat uji minimal 10 pertanyaan di luar konteks)
    ("apakah besok akan turun hujan di bandung", "di_luar_konteks"),
    ("siapa nama menteri keuangan saat ini", "di_luar_konteks"),
    ("skor akhir liga champions tadi malam berapa", "di_luar_konteks"),
    ("tolong selesaikan soal integral matematika ini", "di_luar_konteks"),
    ("apa ibukota negara jepang", "di_luar_konteks"),
    ("tuliskan kode javascript untuk sorting array", "di_luar_konteks"),
    ("berapa kurs dolar amerika terhadap rupiah hari ini", "di_luar_konteks"),
    ("ceritakan sejarah kemerdekaan indonesia singkat", "di_luar_konteks"),
    ("siapa pemenang piala dunia tahun 2022", "di_luar_konteks"),
    ("rekomendasikan lagu pop barat yang populer", "di_luar_konteks"),
    ("bagaimana cara memperbaiki error bluetooth di laptop", "di_luar_konteks"),
    ("jelaskan hukum newton kedua dalam fisika", "di_luar_konteks"),
    ("buatkan pantun jenaka empat baris", "di_luar_konteks"),
    ("apa spesifikasi kamera iphone terbaru", "di_luar_konteks"),
]


class IntentRouterModel:
    """Klasifikator intent 4 kelas dengan routing alur dan deteksi out-of-context."""

    def __init__(self, confidence_threshold: float = 0.34):
        self.confidence_threshold = confidence_threshold
        self.pipeline: Pipeline = Pipeline([
            (
                "features",
                FeatureUnion([
                    ("word", TfidfVectorizer(lowercase=True, ngram_range=(1, 2), sublinear_tf=True)),
                    ("char", TfidfVectorizer(lowercase=True, analyzer="char_wb", ngram_range=(3, 5))),
                ]),
            ),
            ("clf", LogisticRegression(max_iter=1000, C=2.5, random_state=42)),
        ])
        texts = [normalize_text(text).lower() for text, _ in INTENT_TRAINING_DATA]
        labels = [label for _, label in INTENT_TRAINING_DATA]
        self.pipeline.fit(texts, labels)
        self.classes_: list[str] = list(self.pipeline.named_steps["clf"].classes_)

    def predict(self, text: str) -> dict[str, Any]:
        cleaned = normalize_text(text)
        lowered = cleaned.lower()
        tokens = set(tokenize_for_matching(cleaned))
        has_domain_signal = bool(tokens & IN_DOMAIN_KEYWORDS) or ("pk-" in lowered)

        probs = self.pipeline.predict_proba([lowered])[0]
        scores = {label: round(float(prob), 4) for label, prob in zip(self.classes_, probs)}
        best_idx = int(np.argmax(probs))
        best_label = self.classes_[best_idx]
        best_prob = float(probs[best_idx])

        guard_reason = ""
        if not has_domain_signal:
            best_label = "di_luar_konteks"
            best_prob = max(best_prob, scores.get("di_luar_konteks", 0.0), 0.75)
            guard_reason = "tidak ada kata kunci domain warung/pesanan"
        elif best_prob < self.confidence_threshold:
            best_label = "di_luar_konteks"
            guard_reason = f"skor keyakinan di bawah ambang {self.confidence_threshold}"

        return {
            "intent": best_label,
            "confidence": round(best_prob, 3),
            "routedFlow": ROUTE_MAP[best_label],
            "hasDomainSignal": has_domain_signal,
            "guardReason": guard_reason or None,
            "scores": scores,
        }

    def evaluate(self) -> dict[str, Any]:
        matrix: dict[str, dict[str, int]] = {label: {} for label in INTENT_LABELS}
        correct = 0
        out_of_context_cases: list[dict[str, Any]] = []

        for text, expected in INTENT_EVAL_DATA:
            prediction = self.predict(text)
            predicted = prediction["intent"]
            matrix[expected][predicted] = matrix[expected].get(predicted, 0) + 1
            is_correct = predicted == expected
            if is_correct:
                correct += 1
            if expected == "di_luar_konteks":
                out_of_context_cases.append({
                    "question": text,
                    "expected": expected,
                    "predicted": predicted,
                    "confidence": prediction["confidence"],
                    "routedFlow": prediction["routedFlow"],
                    "passed": is_correct and prediction["routedFlow"] == "out-of-context-guard",
                })

        per_class: dict[str, dict[str, float | int]] = {}
        f1_values: list[float] = []
        for label in INTENT_LABELS:
            tp = matrix[label].get(label, 0)
            fp = sum(matrix[other].get(label, 0) for other in INTENT_LABELS if other != label)
            fn = sum(matrix[label].get(other, 0) for other in INTENT_LABELS if other != label)
            precision = tp / (tp + fp) if (tp + fp) else 0.0
            recall = tp / (tp + fn) if (tp + fn) else 0.0
            f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
            f1_values.append(f1)
            per_class[label] = {
                "support": tp + fn,
                "precision": round(precision, 3),
                "recall": round(recall, 3),
                "f1": round(f1, 3),
            }

        ooc_passed = sum(1 for item in out_of_context_cases if item["passed"])
        return {
            "model": "sklearn-tfidf-logreg-4class",
            "trainSamples": len(INTENT_TRAINING_DATA),
            "testSamples": len(INTENT_EVAL_DATA),
            "accuracy": round(correct / len(INTENT_EVAL_DATA), 3),
            "macroF1": round(sum(f1_values) / len(f1_values), 3),
            "perClassMetrics": per_class,
            "confusionMatrix": matrix,
            "outOfContextReport": {
                "minimumRequired": 10,
                "totalTested": len(out_of_context_cases),
                "passed": ooc_passed,
                "passRate": round(ooc_passed / len(out_of_context_cases), 3) if out_of_context_cases else 0.0,
                "cases": out_of_context_cases,
            },
        }


INTENT_ROUTER = IntentRouterModel()
