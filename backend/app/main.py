import csv
import io
import json
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse

from .config import (
    DEFAULT_THRESHOLD,
    INSIGHTFACE_MODEL,
    LOG_COOLDOWN_SECONDS,
    SNAPSHOTS_DIR,
    THUMBNAILS_DIR,
)
from .db import Database
from .ml_engine import (
    FaceRecognitionEngine,
    decode_image_bytes,
    encode_jpeg_base64,
    encode_jpeg_bytes,
)
from .schemas import (
    FaceDetection,
    HealthResponse,
    IdentityOut,
    LogsPageOut,
    RecognitionLogOut,
    RecognitionResponse,
)

db = Database()
engine = FaceRecognitionEngine(model_name=INSIGHTFACE_MODEL)


def media_url(folder: str, filename: Optional[str]) -> Optional[str]:
    if not filename:
        return None
    return f"/api/media/{folder}/{filename}"


def save_image_file(directory: Path, jpg_bytes: bytes, prefix: str = "face") -> str:
    filename = f"{prefix}_{uuid.uuid4().hex[:12]}.jpg"
    target = directory / filename
    target.write_bytes(jpg_bytes)
    return filename


def delete_media_file(filename: str) -> None:
    for directory in (THUMBNAILS_DIR, SNAPSHOTS_DIR):
        p = directory / filename
        if p.exists() and p.is_file():
            p.unlink(missing_ok=True)


async def refresh_index() -> None:
    entries = await db.load_embedding_index()
    engine.update_index(entries)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await db.connect()
    await refresh_index()
    try:
        engine.load_model()
    except Exception as exc:
        print(f"[WARN] Could not preload InsightFace model on startup: {exc}")
    yield
    await db.close()


app = FastAPI(
    title="Multi-Face Recognition API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health", response_model=HealthResponse)
async def health():
    id_cnt, emb_cnt = await db.counts()
    return HealthResponse(
        status="ok" if engine.is_ready else "degraded",
        model_name=engine.model_name,
        model_ready=engine.is_ready,
        detector_backend="insightface-scrfd-arcface",
        identity_count=id_cnt,
        embedding_count=emb_cnt,
    )


@app.get("/api/media/{folder}/{filename}")
async def get_media(folder: str, filename: str):
    if folder not in ("thumbnails", "snapshots"):
        raise HTTPException(status_code=404, detail="Invalid media folder")
    if "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Invalid filename")
    base = THUMBNAILS_DIR if folder == "thumbnails" else SNAPSHOTS_DIR
    path = base / filename
    if not path.exists() or not path.is_file():
        raise HTTPException(status_code=404, detail="Media file not found")
    return FileResponse(path, media_type="image/jpeg")


async def process_frame(
    img_bgr,
    threshold: float,
    source: str,
    log_events: bool,
    include_crops: bool = True,
    cooldown_map: Optional[dict[str, float]] = None,
) -> RecognitionResponse:
    if not engine.is_ready:
        engine.load_model()

    h, w = img_bgr.shape[:2]
    detected, latency_ms = engine.detect_and_embed(img_bgr)
    faces_out: list[FaceDetection] = []
    now_ts = time.monotonic()

    for face in detected:
        match = engine.match_embedding(face.embedding, threshold)
        crop_b64 = encode_jpeg_base64(face.crop_bgr) if include_crops else None

        if log_events:
            cooldown_key = match["identity_id"] or f"unknown:{face.bbox[0]//80}_{face.bbox[1]//80}"
            should_log = True
            if cooldown_map is not None:
                last_t = cooldown_map.get(cooldown_key, 0.0)
                if now_ts - last_t < LOG_COOLDOWN_SECONDS:
                    should_log = False
                else:
                    cooldown_map[cooldown_key] = now_ts

            if should_log:
                snap_bytes = encode_jpeg_bytes(face.crop_bgr, quality=80)
                snap_name = save_image_file(SNAPSHOTS_DIR, snap_bytes, prefix="snap") if snap_bytes else None
                await db.insert_log(
                    identity_id=match["identity_id"],
                    name=match["name"],
                    confidence=match["confidence"],
                    similarity=match["similarity"],
                    is_recognized=match["is_recognized"],
                    threshold=threshold,
                    source=source,
                    snapshot_path=snap_name,
                )

        faces_out.append(
            FaceDetection(
                bbox=face.bbox,
                det_score=round(face.det_score, 4),
                identity_id=match["identity_id"],
                name=match["name"],
                metadata=match["metadata"],
                similarity=match["similarity"],
                confidence=match["confidence"],
                is_recognized=match["is_recognized"],
                crop_base64=crop_b64,
            )
        )

    fps = round(1000.0 / max(latency_ms, 1.0), 1)
    return RecognitionResponse(
        width=w,
        height=h,
        latency_ms=round(latency_ms, 1),
        fps=fps,
        faces=faces_out,
    )


@app.post("/api/recognize/image", response_model=RecognitionResponse)
async def recognize_image(
    image: UploadFile = File(...),
    threshold: float = Form(DEFAULT_THRESHOLD),
    source: str = Form("image"),
    log_events: bool = Form(True),
):
    raw = await image.read()
    img_bgr = decode_image_bytes(raw)
    if img_bgr is None:
        raise HTTPException(status_code=400, detail="Could not decode uploaded image")

    threshold = max(0.1, min(0.95, float(threshold)))
    return await process_frame(
        img_bgr=img_bgr,
        threshold=threshold,
        source=source,
        log_events=log_events,
        include_crops=True,
    )


@app.websocket("/ws/recognize")
async def ws_recognize(websocket: WebSocket):
    await websocket.accept()
    threshold = DEFAULT_THRESHOLD
    log_events = True
    source = "webcam"
    cooldown_map: dict[str, float] = {}
    last_frame_ts = time.perf_counter()

    try:
        while True:
            message = await websocket.receive()
            if message.get("type") == "websocket.disconnect":
                break

            if "text" in message and message["text"] is not None:
                try:
                    cfg = json.loads(message["text"])
                    if "threshold" in cfg:
                        threshold = max(0.1, min(0.95, float(cfg["threshold"])))
                    if "log_events" in cfg:
                        log_events = bool(cfg["log_events"])
                    if "source" in cfg:
                        source = str(cfg["source"])[:24]
                except Exception:
                    pass
                continue

            raw_bytes = message.get("bytes")
            if not raw_bytes:
                continue

            img_bgr = decode_image_bytes(raw_bytes)
            if img_bgr is None:
                await websocket.send_json({"error": "Invalid JPEG frame"})
                continue

            result = await process_frame(
                img_bgr=img_bgr,
                threshold=threshold,
                source=source,
                log_events=log_events,
                include_crops=True,
                cooldown_map=cooldown_map,
            )

            now = time.perf_counter()
            stream_dt = max(now - last_frame_ts, 1e-3)
            last_frame_ts = now
            payload = result.model_dump()
            payload["stream_fps"] = round(1.0 / stream_dt, 1)
            await websocket.send_json(payload)
    except WebSocketDisconnect:
        pass


@app.get("/api/identities", response_model=list[IdentityOut])
async def list_identities(search: str = Query("", max_length=120)):
    rows = await db.list_identities(search=search)
    return [
        IdentityOut(
            id=r["id"],
            name=r["name"],
            metadata=r["metadata"],
            thumbnail_url=media_url("thumbnails", r["thumbnail_path"]),
            embedding_count=r["embedding_count"],
            created_at=r["created_at"],
        )
        for r in rows
    ]


@app.post("/api/identities", response_model=IdentityOut, status_code=201)
async def enroll_identity(
    name: str = Form(...),
    metadata: str = Form(""),
    identity_id: Optional[str] = Form(None),
    image: UploadFile = File(...),
):
    clean_name = name.strip()
    if not clean_name and not identity_id:
        raise HTTPException(status_code=400, detail="Identity name is required")

    raw = await image.read()
    img_bgr = decode_image_bytes(raw)
    if img_bgr is None:
        raise HTTPException(status_code=400, detail="Could not decode uploaded image")

    if not engine.is_ready:
        engine.load_model()

    faces, _ = engine.detect_and_embed(img_bgr)
    if len(faces) == 0:
        raise HTTPException(
            status_code=422,
            detail="No face detected in the image. Please provide a clear front-facing photo.",
        )
    if len(faces) > 1:
        raise HTTPException(
            status_code=422,
            detail=f"Detected {len(faces)} faces in enrollment image. Please upload an image with exactly 1 face.",
        )

    face = faces[0]
    thumb_bytes = encode_jpeg_bytes(face.crop_bgr, quality=90)
    thumb_name = save_image_file(THUMBNAILS_DIR, thumb_bytes, prefix="id")

    if identity_id:
        existing = await db.get_identity(identity_id)
        if not existing:
            delete_media_file(thumb_name)
            raise HTTPException(status_code=404, detail="Target identity not found")
        await db.add_embedding(identity_id=identity_id, vector=face.embedding, sample_path=thumb_name)
        target_id = identity_id
    else:
        target_id = await db.create_identity(
            name=clean_name,
            metadata=metadata,
            thumbnail_path=thumb_name,
            vector=face.embedding,
        )

    await refresh_index()
    row = await db.get_identity(target_id)
    assert row is not None
    return IdentityOut(
        id=row["id"],
        name=row["name"],
        metadata=row["metadata"],
        thumbnail_url=media_url("thumbnails", row["thumbnail_path"]),
        embedding_count=row["embedding_count"],
        created_at=row["created_at"],
    )


@app.delete("/api/identities/{identity_id}")
async def remove_identity(identity_id: str):
    deleted = await db.delete_identity(identity_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Identity not found")

    for fname in deleted.get("files_to_delete", []):
        delete_media_file(fname)

    await refresh_index()
    return {"deleted": True, "id": identity_id}


@app.get("/api/logs", response_model=LogsPageOut)
async def get_logs(
    status: str = Query("all", pattern="^(all|recognized|unknown)$"),
    search: str = Query("", max_length=120),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    rows, total = await db.list_logs(status=status, search=search, limit=limit, offset=offset)
    items = [
        RecognitionLogOut(
            id=r["id"],
            identity_id=r["identity_id"],
            name=r["name"],
            confidence=r["confidence"],
            similarity=r["similarity"],
            is_recognized=bool(r["is_recognized"]),
            threshold=r["threshold"],
            source=r["source"],
            snapshot_url=media_url("snapshots", r["snapshot_path"]),
            created_at=r["created_at"],
        )
        for r in rows
    ]
    return LogsPageOut(items=items, total=total)


@app.delete("/api/logs")
async def delete_all_logs():
    paths = await db.clear_logs()
    for p in paths:
        delete_media_file(p)
    return {"cleared": True}


@app.get("/api/logs/export")
async def export_logs_csv(
    status: str = Query("all", pattern="^(all|recognized|unknown)$"),
    search: str = Query("", max_length=120),
):
    rows, _ = await db.list_logs(status=status, search=search, limit=5000, offset=0)

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["id", "timestamp", "identity_name", "identity_id", "status", "confidence_pct", "similarity", "threshold", "source"])
    for r in rows:
        writer.writerow(
            [
                r["id"],
                r["created_at"],
                r["name"],
                r["identity_id"] or "",
                "recognized" if r["is_recognized"] else "unknown",
                f"{r['confidence']:.2f}",
                f"{r['similarity']:.4f}",
                f"{r['threshold']:.2f}",
                r["source"],
            ]
        )

    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="recognition_logs.csv"'},
    )
