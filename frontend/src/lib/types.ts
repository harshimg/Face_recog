export interface FaceDetection {
  bbox: [number, number, number, number];
  det_score: number;
  identity_id: string | null;
  name: string;
  metadata: string;
  similarity: number;
  confidence: number;
  is_recognized: boolean;
  crop_base64?: string | null;
}

export interface RecognitionResponse {
  width: number;
  height: number;
  latency_ms: number;
  fps: number;
  stream_fps?: number;
  faces: FaceDetection[];
}

export interface IdentityOut {
  id: string;
  name: string;
  metadata: string;
  thumbnail_url: string | null;
  embedding_count: number;
  created_at: string;
}

export interface RecognitionLogOut {
  id: string;
  identity_id: string | null;
  name: string;
  confidence: number;
  similarity: number;
  is_recognized: boolean;
  threshold: number;
  source: string;
  snapshot_url: string | null;
  created_at: string;
}

export interface LogsPageOut {
  items: RecognitionLogOut[];
  total: number;
}

export interface HealthResponse {
  status: string;
  model_name: string;
  model_ready: boolean;
  detector_backend: string;
  identity_count: number;
  embedding_count: number;
}
