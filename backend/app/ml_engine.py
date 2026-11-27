import base64
import threading
import time
from dataclasses import dataclass
from typing import Optional

import cv2
import numpy as np

from .config import INSIGHTFACE_MODEL, INSIGHTFACE_ROOT, MAX_DET_SIZE


@dataclass
class DetectedFace:
    bbox: list[int]
    det_score: float
    embedding: np.ndarray
    crop_bgr: np.ndarray


def decode_image_bytes(raw: bytes) -> Optional[np.ndarray]:
    arr = np.frombuffer(raw, dtype=np.uint8)
    if arr.size == 0:
        return None
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    return img


def encode_jpeg_base64(img_bgr: np.ndarray, quality: int = 80) -> str:
    ok, buf = cv2.imencode(".jpg", img_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        return ""
    b64 = base64.b64encode(buf.tobytes()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


def encode_jpeg_bytes(img_bgr: np.ndarray, quality: int = 85) -> bytes:
    ok, buf = cv2.imencode(".jpg", img_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        return b""
    return buf.tobytes()


def crop_face(img_bgr: np.ndarray, bbox: list[int], pad_ratio: float = 0.15, size: int = 160) -> np.ndarray:
    h, w = img_bgr.shape[:2]
    x1, y1, x2, y2 = bbox
    bw = max(1, x2 - x1)
    bh = max(1, y2 - y1)
    px = int(bw * pad_ratio)
    py = int(bh * pad_ratio)
    cx1 = max(0, x1 - px)
    cy1 = max(0, y1 - py)
    cx2 = min(w, x2 + px)
    cy2 = min(h, y2 + py)
    crop = img_bgr[cy1:cy2, cx1:cx2]
    if crop.size == 0:
        return np.zeros((size, size, 3), dtype=np.uint8)
    return cv2.resize(crop, (size, size), interpolation=cv2.INTER_AREA)


class FaceRecognitionEngine:
    """Thread-safe InsightFace (SCRFD + ArcFace 512-d) engine with vectorized cosine matching."""

    def __init__(self, model_name: str = INSIGHTFACE_MODEL, det_size: int = MAX_DET_SIZE):
        self.model_name = model_name
        self.det_size = (det_size, det_size)
        self._app = None
        self._ready = False
        self._error: Optional[str] = None
        self._infer_lock = threading.Lock()
        self._index_lock = threading.Lock()

        self._identity_ids: list[str] = []
        self._names: list[str] = []
        self._metadata: list[str] = []
        self._matrix: Optional[np.ndarray] = None  # shape (N, 512), float32 L2-normalized

    @property
    def is_ready(self) -> bool:
        return self._ready

    @property
    def error(self) -> Optional[str]:
        return self._error

    def load_model(self) -> None:
        if self._ready:
            return
        try:
            from insightface.app import FaceAnalysis

            app = FaceAnalysis(
                name=self.model_name,
                root=str(INSIGHTFACE_ROOT),
                allowed_modules=["detection", "recognition"],
                providers=["CPUExecutionProvider"],
            )
            app.prepare(ctx_id=-1, det_size=self.det_size, det_thresh=0.45)
            self._app = app
            self._ready = True
            self._error = None
        except Exception as exc:
            self._ready = False
            self._error = str(exc)
            raise

    def update_index(self, entries: list[dict]) -> None:
        with self._index_lock:
            if not entries:
                self._identity_ids = []
                self._names = []
                self._metadata = []
                self._matrix = None
                return

            vecs = []
            ids = []
            names = []
            metas = []
            for item in entries:
                vec = np.asarray(item["vector"], dtype=np.float32).reshape(-1)
                norm = np.linalg.norm(vec)
                if norm > 0:
                    vec = vec / norm
                vecs.append(vec)
                ids.append(item["identity_id"])
                names.append(item["name"])
                metas.append(item.get("metadata", ""))

            self._identity_ids = ids
            self._names = names
            self._metadata = metas
            self._matrix = np.vstack(vecs).astype(np.float32)

    def detect_and_embed(self, img_bgr: np.ndarray) -> tuple[list[DetectedFace], float]:
        if not self._ready or self._app is None:
            raise RuntimeError(self._error or "Face recognition model is not loaded")

        t0 = time.perf_counter()
        with self._infer_lock:
            raw_faces = self._app.get(img_bgr)
        latency_ms = (time.perf_counter() - t0) * 1000.0

        h, w = img_bgr.shape[:2]
        results: list[DetectedFace] = []
        for f in raw_faces:
            box = np.asarray(f.bbox, dtype=np.int32).tolist()
            x1 = max(0, min(w - 1, box[0]))
            y1 = max(0, min(h - 1, box[1]))
            x2 = max(x1 + 1, min(w, box[2]))
            y2 = max(y1 + 1, min(h, box[3]))
            emb = np.asarray(f.normed_embedding, dtype=np.float32).reshape(-1)
            norm = np.linalg.norm(emb)
            if norm > 0:
                emb = emb / norm
            crop = crop_face(img_bgr, [x1, y1, x2, y2])
            results.append(
                DetectedFace(
                    bbox=[x1, y1, x2, y2],
                    det_score=float(getattr(f, "det_score", 0.0)),
                    embedding=emb,
                    crop_bgr=crop,
                )
            )

        # Sort left-to-right for deterministic ordering
        results.sort(key=lambda d: (d.bbox[0], d.bbox[1]))
        return results, latency_ms

    def match_embedding(self, embedding: np.ndarray, threshold: float) -> dict:
        with self._index_lock:
            if self._matrix is None or self._matrix.shape[0] == 0:
                return {
                    "identity_id": None,
                    "name": "Unknown",
                    "metadata": "",
                    "similarity": 0.0,
                    "confidence": 0.0,
                    "is_recognized": False,
                }

            sims = self._matrix @ embedding  # cosine similarity in [-1, 1]
            best_idx = int(np.argmax(sims))
            best_sim = float(sims[best_idx])
            clamped_sim = max(0.0, min(1.0, best_sim))
            confidence = round(clamped_sim * 100.0, 1)

            if best_sim >= threshold:
                return {
                    "identity_id": self._identity_ids[best_idx],
                    "name": self._names[best_idx],
                    "metadata": self._metadata[best_idx],
                    "similarity": round(best_sim, 4),
                    "confidence": confidence,
                    "is_recognized": True,
                }

            return {
                "identity_id": None,
                "name": "Unknown",
                "metadata": "",
                "similarity": round(best_sim, 4),
                "confidence": confidence,
                "is_recognized": False,
            }
