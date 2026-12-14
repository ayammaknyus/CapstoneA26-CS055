import hashlib
import json
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import requests
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import Normalizer

DEFAULT_VECTOR_DB_PATH = Path(__file__).resolve().parent / "data" / "vector_store.db"


class LocalDenseEmbedder:
    """Penghasil embedding vektor padat (L2-normalized float32) berbasis TF-IDF + SVD."""

    def __init__(self, target_dim: int = 32):
        self.target_dim = target_dim
        self.vectorizer: TfidfVectorizer | None = None
        self.svd: TruncatedSVD | None = None
        self.normalizer = Normalizer(copy=False)
        self.model_name = "local-tfidf-svd-32d"

    def fit_transform(self, texts: list[str]) -> np.ndarray:
        if not texts:
            return np.zeros((0, 1), dtype=np.float32)

        self.vectorizer = TfidfVectorizer(
            lowercase=True,
            ngram_range=(1, 2),
            sublinear_tf=True,
            token_pattern=r"(?u)\b[a-z0-9]{2,}\b",
        )
        tfidf = self.vectorizer.fit_transform(texts)
        n_docs, n_features = tfidf.shape

        if n_features >= 3 and n_docs >= 2:
            n_components = min(self.target_dim, n_features - 1, n_docs)
            if n_components >= 2:
                self.svd = TruncatedSVD(n_components=n_components, random_state=42)
                dense = self.svd.fit_transform(tfidf)
                dense = self.normalizer.fit_transform(dense)
                self.model_name = f"local-tfidf-svd-{n_components}d"
                return dense.astype(np.float32)

        self.svd = None
        dense = tfidf.toarray()
        norms = np.linalg.norm(dense, axis=1, keepdims=True)
        norms[norms == 0] = 1.0
        dense = dense / norms
        self.model_name = f"local-tfidf-{dense.shape[1]}d"
        return dense.astype(np.float32)

    def transform_query(self, query: str) -> np.ndarray:
        if self.vectorizer is None:
            return np.zeros((1,), dtype=np.float32)
        tfidf = self.vectorizer.transform([query])
        if self.svd is not None:
            dense = self.svd.transform(tfidf)
            dense = self.normalizer.transform(dense)
        else:
            dense = tfidf.toarray()
            norm = np.linalg.norm(dense)
            if norm > 0:
                dense = dense / norm
        return dense[0].astype(np.float32)


def _fetch_gemini_embedding(text: str, api_key: str) -> np.ndarray | None:
    model = os.getenv("GEMINI_EMBEDDING_MODEL", "text-embedding-004").strip()
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:embedContent?key={api_key}"
    try:
        resp = requests.post(
            url,
            json={"model": f"models/{model}", "content": {"parts": [{"text": text}]}},
            timeout=10,
        )
        if not resp.ok:
            return None
        values = resp.json().get("embedding", {}).get("values")
        if not values:
            return None
        vec = np.asarray(values, dtype=np.float32)
        norm = np.linalg.norm(vec)
        return (vec / norm) if norm > 0 else vec
    except Exception:
        return None


class SQLiteVectorStore:
    """Vector database persisten berbasis SQLite dengan pemisahan namespace dan cosine similarity."""

    def __init__(self, db_path: str | Path | None = None):
        resolved = Path(db_path or os.getenv("VECTOR_DB_PATH") or DEFAULT_VECTOR_DB_PATH)
        resolved.parent.mkdir(parents=True, exist_ok=True)
        self.db_path = resolved
        self._embedders: dict[str, LocalDenseEmbedder] = {}
        self._corpus_hashes: dict[str, str] = {}
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        return sqlite3.connect(str(self.db_path))

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS vector_documents (
                    namespace TEXT NOT NULL,
                    doc_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    content TEXT NOT NULL,
                    metadata_json TEXT NOT NULL,
                    embedding_blob BLOB NOT NULL,
                    embedding_dim INTEGER NOT NULL,
                    embedding_model TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (namespace, doc_id)
                )
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_vector_docs_ns ON vector_documents(namespace)"
            )
            conn.commit()

    def sync_namespace(self, namespace: str, documents: list[dict[str, Any]]) -> str:
        """Menghitung embedding dan menyinkronkan dokumen pada namespace tertentu ke SQLite Vector DB."""
        corpus_payload = [
            {"id": d["id"], "title": d["title"], "content": d["content"], "metadata": d.get("metadata", {})}
            for d in documents
        ]
        corpus_hash = hashlib.sha256(
            json.dumps(corpus_payload, sort_keys=True, ensure_ascii=False).encode("utf-8")
        ).hexdigest()

        if self._corpus_hashes.get(namespace) == corpus_hash and namespace in self._embedders:
            return self._embedders[namespace].model_name

        texts = [f"{doc['title']}. {doc['content']}" for doc in documents]
        embedder = LocalDenseEmbedder()
        vectors = embedder.fit_transform(texts)
        model_name = embedder.model_name

        use_gemini = os.getenv("EMBEDDING_PROVIDER", "local").lower() == "gemini"
        api_key = os.getenv("GEMINI_API_KEY", "").strip()
        if use_gemini and api_key and texts:
            gemini_vecs = [_fetch_gemini_embedding(text, api_key) for text in texts]
            if all(vec is not None for vec in gemini_vecs):
                vectors = np.vstack(gemini_vecs).astype(np.float32)
                model_name = os.getenv("GEMINI_EMBEDDING_MODEL", "text-embedding-004")

        now_iso = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            conn.execute("DELETE FROM vector_documents WHERE namespace = ?", (namespace,))
            for idx, doc in enumerate(documents):
                vec = vectors[idx] if idx < len(vectors) else np.zeros((1,), dtype=np.float32)
                conn.execute(
                    """
                    INSERT INTO vector_documents (
                        namespace, doc_id, title, content, metadata_json,
                        embedding_blob, embedding_dim, embedding_model, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        namespace,
                        str(doc["id"]),
                        str(doc["title"]),
                        str(doc["content"]),
                        json.dumps(doc.get("metadata", {}), ensure_ascii=False),
                        vec.tobytes(),
                        int(vec.shape[0]),
                        model_name,
                        now_iso,
                    ),
                )
            conn.commit()

        self._embedders[namespace] = embedder
        self._corpus_hashes[namespace] = corpus_hash
        return model_name

    def query(
        self,
        namespace: str,
        query_text: str,
        top_k: int = 4,
        min_score: float = 0.05,
    ) -> dict[str, Any]:
        """Melakukan vector similarity search (cosine similarity) pada SQLite Vector DB."""
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT doc_id, title, content, metadata_json, embedding_blob, embedding_dim, embedding_model
                FROM vector_documents
                WHERE namespace = ?
                """,
                (namespace,),
            ).fetchall()

        if not rows:
            return {"results": [], "embeddingModel": "none", "vectorDb": "sqlite-vector-store", "namespace": namespace}

        embedding_model = rows[0][6]
        query_vec: np.ndarray | None = None
        if embedding_model.startswith("text-embedding") and os.getenv("GEMINI_API_KEY", "").strip():
            query_vec = _fetch_gemini_embedding(query_text, os.getenv("GEMINI_API_KEY", "").strip())

        if query_vec is None:
            embedder = self._embedders.get(namespace)
            if embedder is None:
                # Reconstruct embedder from stored corpus texts if loaded cold from disk.
                embedder = LocalDenseEmbedder()
                embedder.fit_transform([f"{r[1]}. {r[2]}" for r in rows])
                self._embedders[namespace] = embedder
            query_vec = embedder.transform_query(query_text)

        scored: list[dict[str, Any]] = []
        for doc_id, title, content, meta_json, blob, dim, model in rows:
            doc_vec = np.frombuffer(blob, dtype=np.float32)
            if doc_vec.shape[0] != query_vec.shape[0]:
                continue
            denom = float(np.linalg.norm(doc_vec) * np.linalg.norm(query_vec))
            cosine = float(np.dot(doc_vec, query_vec) / denom) if denom > 0 else 0.0
            if cosine >= min_score:
                scored.append({
                    "id": doc_id,
                    "title": title,
                    "content": content,
                    "metadata": json.loads(meta_json),
                    "score": round(cosine, 4),
                    "embeddingDim": int(dim),
                    "embeddingModel": model,
                })

        scored.sort(key=lambda item: item["score"], reverse=True)
        return {
            "results": scored[:top_k],
            "embeddingModel": embedding_model,
            "vectorDb": "sqlite-vector-store",
            "namespace": namespace,
        }
