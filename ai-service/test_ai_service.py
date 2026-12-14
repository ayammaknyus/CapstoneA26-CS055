import os
import tempfile
import unittest
from pathlib import Path

os.environ["SKIP_DOTENV_LOAD"] = "1"
os.environ.pop("GEMINI_API_KEY", None)

from app import app, vector_store
from intent_classifier import INTENT_ROUTER
from preprocessing import LOW_STOCK_THRESHOLD
from rag_vector_store import SQLiteVectorStore

SAMPLE_MENUS = [
    {
        "id": "m1",
        "name": "Nasi Ayam Goreng Kremes",
        "category": "Makanan",
        "price": 15000,
        "description": "Potongan tersedia: dada, paha atas, paha bawah, sayap. Ayam goreng + kremesan",
        "available": True,
        "stokUmum": 0,
        "stokDada": 3,
        "stokPahaBawah": 12,
        "stokSayap": 0,
        "stokPahaAtas": 10,
    },
    {
        "id": "m5",
        "name": "Nasi Ayam Bumbu Madura",
        "category": "Makanan",
        "price": 17000,
        "description": "Potongan tersedia: dada, paha atas, paha bawah, sayap. Ayam bumbu Madura",
        "available": True,
        "stokUmum": 0,
        "stokDada": 15,
        "stokPahaBawah": 15,
        "stokSayap": 15,
        "stokPahaAtas": 15,
    },
    {
        "id": "m6",
        "name": "Nasi Dori Katsu",
        "category": "Makanan",
        "price": 15000,
        "description": "Ikan dori fillet",
        "available": False,
        "stokUmum": 0,
        "stokDada": 0,
        "stokPahaBawah": 0,
        "stokSayap": 0,
        "stokPahaAtas": 0,
    },
]


class FlaskAiServiceTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_health_and_openapi_docs(self):
        res = self.client.get("/health")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.get_json()["vectorDb"], "sqlite-vector-store")

        spec = self.client.get("/openapi.json")
        self.assertEqual(spec.status_code, 200)
        self.assertIn("/api/ai/rag/customer", spec.get_json()["paths"])

        docs = self.client.get("/docs")
        self.assertEqual(docs.status_code, 200)
        self.assertIn(b"SwaggerUIBundle", docs.data)

    def test_intent_classifier_routes_all_4_classes_and_ooc_eval_ge_10(self):
        eval_res = self.client.get("/api/ai/intent/evaluate")
        self.assertEqual(eval_res.status_code, 200)
        data = eval_res.get_json()
        self.assertGreaterEqual(data["testSamples"], 30)
        self.assertGreaterEqual(data["outOfContextReport"]["totalTested"], 10)
        self.assertGreaterEqual(data["outOfContextReport"]["passRate"], 0.9)

        routes = {
            "Berapa harga Nasi Ayam Goreng Kremes?": ("produk", "vector-rag-menu"),
            "Bagaimana cara pesan dan lacak kode PK-1002?": ("pemesanan", "order-guidance-flow"),
            "Pesanan saya salah dan datang terlambat": ("keluhan", "complaint-escalation-flow"),
            "Bagaimana cuaca jakarta besok?": ("di_luar_konteks", "out-of-context-guard"),
        }
        for text, (expected_intent, expected_flow) in routes.items():
            pred = INTENT_ROUTER.predict(text)
            self.assertEqual(pred["intent"], expected_intent)
            self.assertEqual(pred["routedFlow"], expected_flow)

    def test_customer_rag_answers_menu_and_refuses_spice_guess_and_owner_data(self):
        # 1. Menu tersedia & harga
        r1 = self.client.post("/api/ai/rag/customer", json={
            "question": "Menu apa yang tersedia hari ini dan berapa harga Nasi Ayam Bumbu Madura?",
            "menus": SAMPLE_MENUS,
        })
        self.assertEqual(r1.status_code, 200)
        b1 = r1.get_json()
        self.assertEqual(b1["classification"]["routedFlow"], "vector-rag-menu")
        self.assertEqual(b1["retrieval"]["vectorDb"], "sqlite-vector-store")
        self.assertIn("17.000", b1["answer"])

        # 1b. Pertanyaan harga spesifik hanya menjawab menu yang ditanyakan (tidak menumpuk menu lain)
        r_price = self.client.post("/api/ai/rag/customer", json={
            "question": "Berapa harga Nasi Ayam Bumbu Madura?",
            "menus": SAMPLE_MENUS,
        })
        self.assertEqual(r_price.status_code, 200)
        ans_price = r_price.get_json()["answer"]
        self.assertIn("17.000", ans_price)
        self.assertNotIn("Dori Katsu", ans_price)

        # 1c. Pertanyaan menu termahal
        r_max = self.client.post("/api/ai/rag/customer", json={
            "question": "Menu apa yang paling mahal?",
            "menus": SAMPLE_MENUS,
        })
        self.assertEqual(r_max.status_code, 200)
        self.assertIn("Nasi Ayam Bumbu Madura", r_max.get_json()["answer"])

        # 2. Kepedasan tidak tercatat -> tidak menebak & arahkan ke penjual
        r2 = self.client.post("/api/ai/rag/customer", json={
            "question": "Apakah Nasi Ayam Bumbu Madura pedas?",
            "menus": SAMPLE_MENUS,
        })
        self.assertEqual(r2.status_code, 200)
        b2 = r2.get_json()
        self.assertIn("penjual", b2["answer"].lower())
        self.assertNotIn("memang pedas", b2["answer"].lower())

        # 3. Isolasi peran: pembeli tidak bisa mengakses omzet/laba/stok internal
        r3 = self.client.post("/api/ai/rag/customer", json={
            "question": "Berapa omzet hari ini, estimasi laba, dan stok dada menipis?",
            "menus": SAMPLE_MENUS,
        })
        self.assertEqual(r3.status_code, 200)
        b3 = r3.get_json()
        self.assertEqual(b3["classification"]["routedFlow"], "access-boundary-guard")
        self.assertIn("pemilik", b3["answer"].lower())

    def test_owner_rag_reports_today_revenue_before_hpp_and_low_stock_threshold(self):
        r = self.client.post("/api/ai/rag/owner", json={
            "question": "Berapa omzet hari ini, estimasi laba hari ini, dan stok bagian ayam apa yang menipis?",
            "ownerContext": {
                "todayDate": "2026-12-14",
                "todayRevenue": 320000,
                "todayOrders": 12,
                "dailyOperatingCost": 50000,
                "monthlyOperatingCost": 1500000,
                "todayEstimatedProfitBeforeCogs": 270000,
                "hppRecorded": False,
                "lowStockThreshold": LOW_STOCK_THRESHOLD,
                "menus": SAMPLE_MENUS,
                "recentDays": [
                    {"date": "2026-12-14", "revenue": 320000, "orders": 12, "estimatedProfitBeforeCogs": 270000}
                ],
            },
        })
        self.assertEqual(r.status_code, 200)
        body = r.get_json()
        self.assertEqual(body["retrieval"]["vectorDb"], "sqlite-vector-store")
        self.assertEqual(body["retrieval"]["namespace"], "owner")
        self.assertIn("320.000", body["answer"])
        self.assertIn("270.000", body["answer"])
        self.assertIn("sebelum hpp", body["answer"].lower())
        self.assertIn("bukan laba bersih", body["answer"].lower())
        self.assertIn("dada", body["answer"].lower())
        self.assertIn("sayap", body["answer"].lower())
        self.assertEqual(body["lowStockThreshold"], LOW_STOCK_THRESHOLD)

        # Pertanyaan spesifik hanya omzet hari ini tidak mencampur daftar stok menipis
        r_rev = self.client.post("/api/ai/rag/owner", json={
            "question": "Berapa omzet hari ini?",
            "ownerContext": {
                "todayDate": "2026-12-14",
                "todayRevenue": 320000,
                "todayOrders": 12,
                "dailyOperatingCost": 50000,
                "monthlyOperatingCost": 1500000,
                "todayEstimatedProfitBeforeCogs": 270000,
                "hppRecorded": False,
                "lowStockThreshold": LOW_STOCK_THRESHOLD,
                "menus": SAMPLE_MENUS,
                "recentDays": [],
            },
        })
        self.assertEqual(r_rev.status_code, 200)
        self.assertIn("320.000", r_rev.get_json()["answer"])
        self.assertNotIn("sayap", r_rev.get_json()["answer"].lower())

    def test_vector_store_persists_float32_embeddings_in_sqlite(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            store = SQLiteVectorStore(Path(tmpdir) / "test.db")
            model = store.sync_namespace("customer", [
                {"id": "d1", "title": "Ayam Kremes", "content": "Ayam goreng renyah dengan kremesan harga Rp15.000"},
                {"id": "d2", "title": "Pelacakan", "content": "Gunakan kode PK-1001 untuk melacak status pesanan"},
            ])
            self.assertTrue(model.startswith("local-tfidf"))
            res = store.query("customer", "berapa harga ayam kremes", top_k=2)
            self.assertGreater(len(res["results"]), 0)
            self.assertEqual(res["results"][0]["id"], "d1")
            self.assertGreater(res["results"][0]["score"], 0.0)


if __name__ == "__main__":
    unittest.main()
