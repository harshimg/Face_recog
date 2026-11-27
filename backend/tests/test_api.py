import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

# Point DB/media to an isolated temp directory for tests
_tmp_dir = tempfile.mkdtemp(prefix="face_app_test_")
os.environ["FACE_APP_DATA_DIR"] = _tmp_dir

from app.main import app, db, engine  # noqa: E402
from app.ml_engine import DetectedFace  # noqa: E402


def make_dummy_jpeg(width: int = 320, height: int = 240, color=(40, 40, 40)) -> bytes:
    img = np.full((height, width, 3), color, dtype=np.uint8)
    ok, buf = cv2.imencode(".jpg", img)
    assert ok
    return buf.tobytes()


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def test_health_endpoint(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    data = res.json()
    assert data["detector_backend"] == "insightface-scrfd-arcface"
    assert "identity_count" in data
    assert "embedding_count" in data


def test_enroll_recognize_and_logs_flow(client, monkeypatch):
    # Mock ML detection with deterministic normalized 512-d embeddings so tests run fast & offline
    vec_alice = np.zeros(512, dtype=np.float32)
    vec_alice[0] = 1.0
    vec_bob = np.zeros(512, dtype=np.float32)
    vec_bob[1] = 1.0

    def fake_load():
        engine._ready = True

    def fake_detect_single(img_bgr):
        crop = np.zeros((160, 160, 3), dtype=np.uint8)
        return [
            DetectedFace(bbox=[40, 40, 140, 160], det_score=0.99, embedding=vec_alice, crop_bgr=crop)
        ], 12.5

    monkeypatch.setattr(engine, "load_model", fake_load)
    monkeypatch.setattr(engine, "detect_and_embed", fake_detect_single)
    engine._ready = True

    jpg = make_dummy_jpeg()

    # 1. Enroll Alice
    enroll_res = client.post(
        "/api/identities",
        data={"name": "Alice Vance", "metadata": "Security Lead"},
        files={"image": ("alice.jpg", jpg, "image/jpeg")},
    )
    assert enroll_res.status_code == 201, enroll_res.text
    alice = enroll_res.json()
    assert alice["name"] == "Alice Vance"
    assert alice["embedding_count"] == 1
    assert alice["thumbnail_url"].startswith("/api/media/thumbnails/")

    # 2. List identities
    list_res = client.get("/api/identities")
    assert list_res.status_code == 200
    assert any(item["id"] == alice["id"] for item in list_res.json())

    # 3. Recognize multi-face frame (1 known Alice + 1 unknown Bob)
    def fake_detect_multi(img_bgr):
        crop = np.zeros((160, 160, 3), dtype=np.uint8)
        return [
            DetectedFace(bbox=[20, 30, 110, 140], det_score=0.98, embedding=vec_alice, crop_bgr=crop),
            DetectedFace(bbox=[160, 35, 250, 145], det_score=0.96, embedding=vec_bob, crop_bgr=crop),
        ], 18.0

    monkeypatch.setattr(engine, "detect_and_embed", fake_detect_multi)

    rec_res = client.post(
        "/api/recognize/image",
        data={"threshold": "0.45", "source": "image", "log_events": "true"},
        files={"image": ("group.jpg", jpg, "image/jpeg")},
    )
    assert rec_res.status_code == 200, rec_res.text
    rec_data = rec_res.json()
    assert len(rec_data["faces"]) == 2
    assert rec_data["faces"][0]["is_recognized"] is True
    assert rec_data["faces"][0]["name"] == "Alice Vance"
    assert rec_data["faces"][1]["is_recognized"] is False
    assert rec_data["faces"][1]["name"] == "Unknown"

    # 4. Logs & CSV export
    logs_res = client.get("/api/logs?status=all")
    assert logs_res.status_code == 200
    logs_data = logs_res.json()
    assert logs_data["total"] >= 2

    csv_res = client.get("/api/logs/export")
    assert csv_res.status_code == 200
    assert "text/csv" in csv_res.headers["content-type"]
    assert "Alice Vance" in csv_res.text
    assert "Unknown" in csv_res.text

    # 5. Delete identity
    del_res = client.delete(f"/api/identities/{alice['id']}")
    assert del_res.status_code == 200
    assert del_res.json()["deleted"] is True


def test_websocket_recognize(client, monkeypatch):
    vec = np.zeros(512, dtype=np.float32)
    vec[0] = 1.0

    def fake_load():
        engine._ready = True

    def fake_detect(img_bgr):
        crop = np.zeros((160, 160, 3), dtype=np.uint8)
        return [
            DetectedFace(bbox=[10, 10, 90, 110], det_score=0.95, embedding=vec, crop_bgr=crop)
        ], 10.0

    monkeypatch.setattr(engine, "load_model", fake_load)
    monkeypatch.setattr(engine, "detect_and_embed", fake_detect)
    engine._ready = True

    jpg = make_dummy_jpeg()
    with client.websocket_connect("/ws/recognize") as ws:
        ws.send_json({"threshold": 0.45, "log_events": False, "source": "webcam"})
        ws.send_bytes(jpg)
        resp = ws.receive_json()
        assert resp["width"] == 320
        assert resp["height"] == 240
        assert len(resp["faces"]) == 1
        assert resp["faces"][0]["name"] == "Unknown"

