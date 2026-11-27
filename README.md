# VISION // Multi-Face Recognition System

Real-time Multi-Face Detection, Recognition, Identity Enrollment, and Audit Logging workstation built with **Next.js (App Router)**, **FastAPI**, **InsightFace (`buffalo_l` SCRFD + ArcFace 512-d)**, **OpenCV**, and **SQLite**.

## Repository Structure
```text
├── DESIGN.md              # Architecture, visual design tokens, Canvas specs & API contract
├── README.md              # Setup & local run guide
├── backend/
│   ├── app/               # FastAPI server, InsightFace ML engine & SQLite DB layer
│   ├── tests/             # Pytest API & WebSocket tests
│   └── requirements.txt   # Python dependencies
└── frontend/
    ├── src/               # Next.js App Router pages, Canvas overlay & UI components
    └── package.json       # Node dependencies & scripts
```

---

## Prerequisites

- **Git**
- **Node.js** `20+` and **npm**
- **Python** `3.10 – 3.12` *(Python `3.11` recommended for prebuilt `insightface` / `onnxruntime` wheels)*
  - Optional: [`uv`](https://docs.astral.sh/uv/) for fast Python environment & package setup.

---

## First-Time Setup (After Cloning)

```bash
git clone <your-repo-url>
cd "multi face recognization"
```

### 1. Setup the Python ML Backend

#### Option A — Using `uv` (Recommended)
```powershell
# Windows (PowerShell)
uv venv backend\.venv --python 3.11
uv pip install --python backend\.venv\Scripts\python.exe -r backend\requirements.txt
```
```bash
# macOS / Linux
uv venv backend/.venv --python 3.11
uv pip install --python backend/.venv/bin/python -r backend/requirements.txt
```

#### Option B — Using standard `python -m venv`
```powershell
# Windows (PowerShell)
python -m venv backend\.venv
.\backend\.venv\Scripts\pip install -r backend\requirements.txt
```
```bash
# macOS / Linux
python3 -m venv backend/.venv
./backend/.venv/bin/pip install -r backend/requirements.txt
```

> **Note on ML Model Weights:** On the first backend startup, InsightFace automatically downloads the `buffalo_l` model pack (~280 MB) into `backend/data/insightface/models/buffalo_l` (requires internet access on first run only).

### 2. Setup the Next.js Frontend
```bash
cd frontend
npm install
```

---

## Running Locally on `localhost`

You need **two terminals** running simultaneously (one for the Python ML backend on port `8000`, one for the Next.js UI on port `3000`).

### Terminal 1 — Start the FastAPI Backend (`port 8000`)
```powershell
# Windows (PowerShell)
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
```bash
# macOS / Linux
cd backend
./.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
Verify the backend is ready by visiting `http://127.0.0.1:8000/api/health` (`"model_ready": true`).

### Terminal 2 — Start the Next.js Frontend (`port 3000`)

**Development Mode (`npm run dev`):**
```bash
cd frontend
npm run dev
```

**Production Mode (optional, faster UI):**
```bash
cd frontend
npm run build
npm start
```

### Open the App
Visit **`http://localhost:3000`** (or **`http://127.0.0.1:3000`**) in Chrome, Edge, or Firefox.

- Allow **Camera** access when prompted to use **Live Webcam** mode (browsers permit webcam access on `localhost` and `127.0.0.1` without HTTPS).
- Or switch to **Image / Video Upload** to run multi-face recognition on photos and video files.

---

## Configuration (Optional Environment Variables)

### Backend (`backend/`)
| Variable | Default | Description |
| :--- | :--- | :--- |
| `DEFAULT_THRESHOLD` | `0.45` | Default cosine similarity match threshold |
| `INSIGHTFACE_MODEL` | `buffalo_l` | InsightFace model pack name |
| `INSIGHTFACE_ROOT` | `backend/data/insightface` | Directory for downloaded ONNX models |
| `FACE_APP_DATA_DIR` | `backend/data` | SQLite DB, face thumbnails & snapshots folder |
| `LOG_COOLDOWN_SECONDS` | `3.0` | Minimum seconds between repeat log entries per identity |
| `MAX_DET_SIZE` | `640` | SCRFD face detector input size |

### Frontend (`frontend/.env.local`)
By default, the frontend targets port `8000` on the active browser hostname (`localhost:8000` or `127.0.0.1:8000`). Override if hosting separately:
```env
NEXT_PUBLIC_API_URL=http://localhost:8000
NEXT_PUBLIC_WS_URL=ws://localhost:8000
```

---

## Running Tests & Build Checks

### Backend API & WebSocket Tests
```powershell
# Windows
.\backend\.venv\Scripts\python.exe -m pytest backend/tests -v
```
```bash
# macOS / Linux
./backend/.venv/bin/python -m pytest backend/tests -v
```

### Frontend Production Build Check
```bash
cd frontend
npm run build
```
