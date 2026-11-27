import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
_default_data_dir = (
    Path("/tmp/face_app_data")
    if os.getenv("VERCEL")
    else BASE_DIR / "data"
)
DATA_DIR = Path(os.getenv("FACE_APP_DATA_DIR", str(_default_data_dir)))
DB_PATH = DATA_DIR / "face_recognition.db"
THUMBNAILS_DIR = DATA_DIR / "thumbnails"
SNAPSHOTS_DIR = DATA_DIR / "snapshots"
INSIGHTFACE_ROOT = Path(os.getenv("INSIGHTFACE_ROOT", str(BASE_DIR / "data" / "insightface")))

DEFAULT_THRESHOLD = float(os.getenv("DEFAULT_THRESHOLD", "0.45"))
INSIGHTFACE_MODEL = os.getenv("INSIGHTFACE_MODEL", "buffalo_l")
LOG_COOLDOWN_SECONDS = float(os.getenv("LOG_COOLDOWN_SECONDS", "3.0"))
MAX_DET_SIZE = int(os.getenv("MAX_DET_SIZE", "640"))

DATA_DIR.mkdir(parents=True, exist_ok=True)
THUMBNAILS_DIR.mkdir(parents=True, exist_ok=True)
SNAPSHOTS_DIR.mkdir(parents=True, exist_ok=True)
INSIGHTFACE_ROOT.mkdir(parents=True, exist_ok=True)
