import os
import sys
from pathlib import Path
from typing import Any

from flask import Flask, Response, jsonify, request

ROOT_DIR = Path(__file__).resolve().parents[1]
MODELS_DIR = ROOT_DIR / "data-science" / "models"
if str(MODELS_DIR) not in sys.path:
    sys.path.insert(0, str(MODELS_DIR))


def _load_env_defaults() -> None:
    if os.getenv("SKIP_DOTENV_LOAD") == "1":
        return
    for env_path in (Path(__file__).resolve().parent / ".env", ROOT_DIR / "backend" / ".env"):
        if not env_path.is_file():
            continue
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key in {"GEMINI_API_KEY", "GEMINI_MODEL", "LOW_STOCK_THRESHOLD", "EMBEDDING_PROVIDER", "AI_SERVICE_PORT", "VECTOR_DB_PATH"}:
                os.environ.setdefault(key, value)


_load_env_defaults()

from chatbot_service import answer_customer_question, answer_owner_question, call_gemini_json
from intent_classifier import INTENT_ROUTER
from preprocessing import LOW_STOCK_THRESHOLD, extract_low_stock_items, format_rupiah, normalize_text
from rag_vector_store import SQLiteVectorStore

app = Flask(__name__)
vector_store = SQLiteVectorStore()


def build_openapi_spec() -> dict[str, Any]:
    return {
        "openapi": "3.0.3",
        "info": {
            "title": "PesanKu AI Serving API (Flask)",
            "version": "1.0.0",
            "description": (
                "REST API berbasis Flask untuk serving model AI PesanKu: klasifikasi intent 4 kelas dengan routing, "
                "Vector RAG (SQLite Vector DB + embedding cosine similarity) terpisah untuk pembeli dan pemilik, "
                "model prakiraan penjualan Ridge Regression, dan layanan GenAI insight."
            ),
        },
        "servers": [{"url": "/"}],
        "paths": {
            "/health": {
                "get": {
                    "tags": ["System"],
                    "summary": "Status layanan Flask AI Serving",
                    "responses": {"200": {"description": "Layanan AI aktif"}},
                }
            },
            "/api/ai/intent": {
                "post": {
                    "tags": ["Intent Router"],
                    "summary": "Klasifikasi intent 4 kelas dan target routing alur",
                    "requestBody": {
                        "required": True,
                        "content": {
                            "application/json": {
                                "schema": {
                                    "type": "object",
                                    "required": ["text"],
                                    "properties": {"text": {"type": "string", "example": "Berapa harga nasi ayam goreng kremes?"}},
                                }
                            }
                        },
                    },
                    "responses": {"200": {"description": "Hasil klasifikasi, confidence, routedFlow, dan laporan evaluasi"}},
                }
            },
            "/api/ai/intent/evaluate": {
                "get": {
                    "tags": ["Intent Router"],
                    "summary": "Laporan evaluasi classifier 4 kelas termasuk uji >= 10 pertanyaan di luar konteks",
                    "responses": {"200": {"description": "Metrik akurasi, F1, confusion matrix, dan outOfContextReport"}},
                }
            },
            "/api/ai/rag/customer": {
                "post": {
                    "tags": ["RAG Chatbot"],
                    "summary": "Chatbot pembeli berbasis Vector RAG dan routing intent",
                    "requestBody": {
                        "required": True,
                        "content": {
                            "application/json": {
                                "schema": {
                                    "type": "object",
                                    "required": ["question"],
                                    "properties": {
                                        "question": {"type": "string", "example": "Apakah nasi ayam bakar kalasan pedas?"},
                                        "menus": {"type": "array", "items": {"type": "object"}},
                                    },
                                }
                            }
                        },
                    },
                    "responses": {"200": {"description": "Jawaban pembeli tergrounding data menu + metadata retrieval vector DB"}},
                }
            },
            "/api/ai/rag/owner": {
                "post": {
                    "tags": ["RAG Chatbot"],
                    "summary": "Chatbot operasional pemilik (omzet hari ini, estimasi laba sebelum HPP, stok menipis)",
                    "requestBody": {
                        "required": True,
                        "content": {
                            "application/json": {
                                "schema": {
                                    "type": "object",
                                    "required": ["question"],
                                    "properties": {
                                        "question": {"type": "string", "example": "Berapa omzet dan estimasi laba hari ini serta stok yang menipis?"},
                                        "ownerContext": {"type": "object"},
                                    },
                                }
                            }
                        },
                    },
                    "responses": {"200": {"description": "Jawaban operasional pemilik + metadata retrieval vector DB"}},
                }
            },
            "/api/ai/forecast": {
                "post": {
                    "tags": ["Forecast"],
                    "summary": "Menjalankan model Ridge Regression vs Naive Lag-7 untuk prakiraan penjualan 7 hari",
                    "requestBody": {
                        "required": False,
                        "content": {
                            "application/json": {
                                "schema": {
                                    "type": "object",
                                    "properties": {"horizon": {"type": "integer", "default": 7}},
                                }
                            }
                        },
                    },
                    "responses": {"200": {"description": "Metrik evaluasi model dan prakiraan harian"}},
                }
            },
            "/api/ai/genai/insight": {
                "post": {
                    "tags": ["GenAI"],
                    "summary": "Menghasilkan ringkasan dan rekomendasi penjualan berbasis fakta terhitung",
                    "requestBody": {
                        "required": True,
                        "content": {
                            "application/json": {
                                "schema": {
                                    "type": "object",
                                    "properties": {
                                        "period": {"type": "object"},
                                        "metrics": {"type": "object"},
                                        "topMenus": {"type": "array", "items": {"type": "object"}},
                                    },
                                }
                            }
                        },
                    },
                    "responses": {"200": {"description": "Ringkasan dan rekomendasi tervalidasi"}},
                }
            },
        },
    }


@app.get("/health")
def health():
    return jsonify({
        "status": "ok",
        "service": "PesanKu Flask AI Serving API",
        "vectorDb": "sqlite-vector-store",
        "lowStockThreshold": LOW_STOCK_THRESHOLD,
        "intentModel": "sklearn-tfidf-logreg-4class",
    })


@app.get("/openapi.json")
def openapi_json():
    return jsonify(build_openapi_spec())


@app.get("/docs")
def swagger_docs():
    html = """<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>PesanKu Flask AI Serving API Docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.ui = SwaggerUIBundle({ url: '/openapi.json', dom_id: '#swagger-ui' });
  </script>
</body>
</html>"""
    return Response(html, mimetype="text/html")


@app.post("/api/ai/intent")
def classify_intent_endpoint():
    payload = request.get_json(silent=True) or {}
    text = normalize_text(payload.get("text"))
    if not text:
        return jsonify({"message": "Teks untuk klasifikasi intent wajib diisi."}), 400
    classification = INTENT_ROUTER.predict(text)
    evaluation = INTENT_ROUTER.evaluate()
    return jsonify({
        "text": text,
        "classification": classification,
        "evaluation": evaluation,
        "model": evaluation["model"],
    })


@app.get("/api/ai/intent/evaluate")
def evaluate_intent_endpoint():
    return jsonify(INTENT_ROUTER.evaluate())


@app.post("/api/ai/rag/customer")
def customer_rag_endpoint():
    payload = request.get_json(silent=True) or {}
    question = normalize_text(payload.get("question"))
    if not question:
        return jsonify({"message": "Pertanyaan wajib diisi."}), 400
    menus = payload.get("menus")
    if not isinstance(menus, list):
        menus = []
    return jsonify(answer_customer_question(question, menus, vector_store))


@app.post("/api/ai/rag/owner")
def owner_rag_endpoint():
    payload = request.get_json(silent=True) or {}
    question = normalize_text(payload.get("question"))
    if not question:
        return jsonify({"message": "Pertanyaan wajib diisi."}), 400
    owner_context = payload.get("ownerContext") or {}
    if "lowStockItems" not in owner_context and isinstance(owner_context.get("menus"), list):
        threshold = int(owner_context.get("lowStockThreshold") or LOW_STOCK_THRESHOLD)
        owner_context["lowStockItems"] = extract_low_stock_items(owner_context["menus"], threshold)
    return jsonify(answer_owner_question(question, owner_context, vector_store))


@app.post("/api/ai/forecast")
def forecast_endpoint():
    try:
        from sales_forecast import evaluate_and_forecast, load_data
    except ImportError as exc:
        return jsonify({
            "message": f"Modul forecast membutuhkan pandas/scikit-learn ({exc}). Jalankan dengan /opt/anaconda3/bin/python atau install pandas."
        }), 503
    payload = request.get_json(silent=True) or {}
    horizon = max(1, min(int(payload.get("horizon") or 7), 30))
    tx_path = ROOT_DIR / "data-science" / "data" / "transaksi_flat.csv"
    menu_path = ROOT_DIR / "data-science" / "data" / "Dataset A26-CS055.csv"
    daily, menu_rows = load_data(str(tx_path), str(menu_path))
    result = evaluate_and_forecast(daily, horizon=horizon)
    result["topMenus"] = menu_rows[:5]
    result["disclaimer"] = "Perkiraan berbasis data historis; bukan kepastian penjualan."
    return jsonify(result)


@app.post("/api/ai/genai/insight")
def genai_insight_endpoint():
    payload = request.get_json(silent=True) or {}
    period = payload.get("period") or {}
    metrics = payload.get("metrics") or {}
    top_menus = payload.get("topMenus") or []
    total_tx = int(metrics.get("totalTransactions") or 0)

    if total_tx == 0:
        return jsonify({
            "summary": "Belum ada transaksi dalam 7 hari terakhir.",
            "recommendations": ["Belum ada transaksi dalam 7 hari terakhir. Insight akan muncul setelah pesanan mulai tercatat."],
            "source": "rules",
            "sourceDetail": "Belum ada transaksi dalam 7 hari terakhir.",
        })

    fallback_recs = []
    if top_menus:
        top = top_menus[0]
        fallback_recs.append(
            f"{top.get('name')} mencatat penjualan tertinggi sebesar {format_rupiah(top.get('revenue'))} dari {top.get('qty')} porsi."
        )
    fallback = {
        "summary": (
            f"Pada periode {period.get('startDate', '')} s.d. {period.get('endDate', '')} tercatat "
            f"{metrics.get('validTransactions', 0)} transaksi valid dengan total penjualan {format_rupiah(metrics.get('netRevenue', 0))}."
        ),
        "recommendations": fallback_recs or ["Pertahankan ketersediaan menu unggulan dan pantau transaksi harian."],
    }
    prompt = (
        "Rangkai AI Insight untuk pemilik warung dari fakta berikut. "
        "Angka yang tercantum adalah omzet (bukan laba bersih). Angka, nama menu, dan status hanya boleh berasal dari fakta ini.\n"
        'Balas JSON: {"summary":"ringkasan 1-2 kalimat","recommendations":["rekomendasi maksimal 3"]}\n'
        f"Fakta: {payload}"
    )
    return jsonify(call_gemini_json(prompt, fallback))


if __name__ == "__main__":
    port = int(os.getenv("PORT", os.getenv("AI_SERVICE_PORT", "5001")))
    app.run(host="0.0.0.0", port=port)
