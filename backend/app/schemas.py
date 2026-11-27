from typing import Optional
from pydantic import BaseModel, Field


class FaceDetection(BaseModel):
    bbox: list[int] = Field(..., description="[x1, y1, x2, y2] in image pixel coordinates")
    det_score: float
    identity_id: Optional[str] = None
    name: str
    metadata: str = ""
    similarity: float
    confidence: float
    is_recognized: bool
    crop_base64: Optional[str] = None


class RecognitionResponse(BaseModel):
    width: int
    height: int
    latency_ms: float
    fps: float
    faces: list[FaceDetection]


class IdentityOut(BaseModel):
    id: str
    name: str
    metadata: str
    thumbnail_url: Optional[str] = None
    embedding_count: int
    created_at: str


class RecognitionLogOut(BaseModel):
    id: str
    identity_id: Optional[str] = None
    name: str
    confidence: float
    similarity: float
    is_recognized: bool
    threshold: float
    source: str
    snapshot_url: Optional[str] = None
    created_at: str


class LogsPageOut(BaseModel):
    items: list[RecognitionLogOut]
    total: int


class HealthResponse(BaseModel):
    status: str
    model_name: str
    model_ready: bool
    detector_backend: str
    identity_count: int
    embedding_count: int
