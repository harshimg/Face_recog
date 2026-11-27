# DESIGN.md — Multi-Face Recognition System

## 1. Design Philosophy
A precision computer-vision workstation inspired by **Vercel Geist**: high-contrast monochrome surfaces, `1px` hairline structural borders, zero drop-shadow clutter, and strict typographic hierarchy. Visual noise is eliminated so live video feeds, bounding boxes, and confidence telemetry remain the primary focal point.

### Core Principles
- **Clarity Over Decoration:** No gradients, blurs, or elevation shadows. Depth is communicated strictly through surface contrast (`#000000` / `#0A0A0A` / `#111111`) and `1px` hairline borders.
- **Telemetry-First Typography:** Every metric (FPS, inference latency in `ms`, confidence `%`, face count, timestamps) uses `tabular-nums` in monospace so numbers never jitter during real-time updates.
- **Semantic Restraint:** The UI is 95% monochrome. Color is reserved exclusively for recognition states (Recognized, Unknown, Processing/Live, Warning).

---

## 2. Color System & Design Tokens

### Dark Mode (Default Workstation Theme)
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--bg-canvas` | `#000000` | Root application background |
| `--bg-surface` | `#0A0A0A` | Sidebars, panels, table headers, cards |
| `--bg-elevated` | `#111111` | Hover states, active tabs, input backgrounds |
| `--border-hairline` | `#222222` | Primary `1px` structural dividers & card borders |
| `--border-strong` | `#333333` | Focused inputs, active control outlines |
| `--text-primary` | `#EDEDED` | Headings, primary labels, active nav items |
| `--text-secondary` | `#888888` | Metadata, axis labels, secondary descriptions |
| `--text-muted` | `#555555` | Disabled states, placeholders |
| `--accent-primary` | `#FFFFFF` | Primary CTA buttons (`#FFFFFF` bg, `#000000` text) |

### Semantic Status Accents (Canvas & Badges Only)
| State | Stroke / Text | Subtle Fill (12% Alpha) | Meaning |
| :--- | :--- | :--- | :--- |
| **Recognized** | `#10B981` (Emerald) | `rgba(16, 185, 129, 0.12)` | Cosine similarity >= threshold |
| **Unknown** | `#F43F5E` (Rose) | `rgba(244, 63, 94, 0.12)` | Face detected, similarity < threshold |
| **Processing / Live** | `#3B82F6` (Blue) | `rgba(59, 130, 246, 0.12)` | Active WebSocket stream / enrollment |
| **Warning / Stale** | `#F59E0B` (Amber) | `rgba(245, 158, 11, 0.12)` | Low FPS, high latency, or camera warning |

---

## 3. Typography & Numerical Discipline

- **UI Font:** `Geist Sans`, `Inter`, `-apple-system`, `sans-serif`
- **Mono / Telemetry Font:** `Geist Mono`, `JetBrains Mono`, `monospace`

### Type Scale
| Role | Size | Weight | Tracking | Font |
| :--- | :--- | :--- | :--- | :--- |
| Page Title | `18px` | `600` | `-0.02em` | Sans |
| Section Header | `13px` | `500` | `0.02em` (uppercase) | Mono |
| Body / Control | `13px` | `400` | `0em` | Sans |
| Telemetry / Badge | `12px` | `500` | `0.01em` | Mono (`tabular-nums`) |
| Micro Label | `11px` | `500` | `0.04em` | Mono (`tabular-nums`) |

```css
.tabular-metric {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}
```

---

## 4. Layout & Navigation Architecture

### Global Shell (`100vh` locked workstation layout)
1. **Top Header (`48px` height, `1px` bottom border):**
   - **Left:** App identifier (`VISION // MULTI-FACE`) + Engine status dot (`WS: CONNECTED` / `OFFLINE`).
   - **Center:** Segmented view switcher (`Studio`, `Registry`, `Logs`) with `1px` active border.
   - **Right:** Global **Similarity Threshold** readout (`THR: 0.45`) + live model indicator.

### View 1: Live Recognition Studio (`/`)
Split into a **2-column asymmetric grid** (`1fr` Viewport + `340px` Inspector Sidebar, separated by a `1px` vertical hairline):
- **Main Viewport:**
  - **Top Toolbar (`40px`):** Input Mode toggle (`Live Webcam` | `Image / Video Upload`), Start/Stop Stream button, Capture & Quick-Snapshot actions.
  - **Canvas Stage:** Centered media stage (`#050505`) with `<video>`/`<img>` layered directly beneath a synchronized `<canvas>` overlay.
  - **Bottom Telemetry Strip (`34px`):** `FPS` | `LATENCY (ms)` | `FACES` | `RECOGNIZED` | `UNKNOWN`.
- **Right Inspector Sidebar (`340px`):**
  - **Threshold Control:** Live range slider (`0.20` – `0.85`, step `0.01`) with numeric readout and preset ticks (`Strict 0.60`, `Balanced 0.45`, `Loose 0.30`).
  - **Active Detections Feed:** Live list of faces currently in frame (thumbnail crop, matched name or `Unknown`, confidence `%`, cosine similarity).
  - **Quick Enroll Action:** Clicking `Enroll` on any `Unknown` face card opens an inline name input to enroll that cropped face directly into the Registry.

### View 2: Identity Registry (`/registry`)
- **Top Action Bar:** Search input (`Filter by name or metadata...`), total identity count (`N IDENTITIES · M EMBEDDINGS`), and `+ Enroll Identity` primary button.
- **Enroll Modal / Drawer:**
  - Tabs: `Upload Photo(s)` | `Capture from Camera`.
  - Auto-detects face in preview, shows crop bounding box, rejects multi-face or zero-face enrollment images with clear inline error.
  - Fields: `Full Name` (required), `Role / Tag` (optional metadata).
  - Supports adding additional face samples (embeddings) to an existing identity or creating a new identity.
- **Identity Grid:** Responsive CSS Grid (`repeat(auto-fill, minmax(280px, 1fr))`), `1px` hairline border cells:
  - Crisp `56x56px` face thumbnail.
  - Name, metadata tag, embedding count badge (`3 EMBEDDINGS`), created date, and `Delete` action with confirmation.

### View 3: Recognition Logs (`/logs`)
- **Filter Bar:** Status filter (`All` | `Recognized` | `Unknown`), name search, `Clear Logs` (optional), and `Export CSV` button.
- **Data Table:** Full-width, `1px` horizontal row dividers, sticky `36px` mono header:
  - Columns: `Snapshot` (`36x36px` crop) | `Timestamp` (ISO/local mono) | `Identity` (`Name` or `Unknown` pill) | `Confidence` (`84.2%` + `4px` micro bar) | `Source` (`WEBCAM` / `IMAGE` / `VIDEO`) | `Threshold` (`0.45`).

---

## 5. HTML5 Canvas Overlay Specification

All bounding boxes are drawn on a crisp, DPI-scaled `<canvas>` (`devicePixelRatio` aware) aligned to the exact rendered media bounds (`object-contain` math):

- **Box Geometry:** `1.5px` stroke width. Corner-accent brackets (`12px` length) with a `1px` full perimeter at `35%` opacity for a clean tactical look without obscuring facial features.
- **Color Coding:**
  - Recognized: `#10B981`
  - Unknown: `#F43F5E`
- **Label Tag (Top-Left of Bounding Box):**
  - Solid `#000000` background (`88%` opacity) with `1px` border matching the semantic stroke color.
  - Text (`11px` Mono, `#EDEDED`): `ALEX CHEN · 92.4%` or `UNKNOWN · 31.0%`.
  - Positioned `4px` above the top edge (flips inside top-left if `y < 24px` so it never clips off-canvas).

---

## 6. System Architecture & API Contract

### Stack
- **Frontend:** Next.js (App Router, TypeScript), Tailwind CSS, Lucide React (`1.5px` stroke weight), HTML5 Canvas 2D.
- **Backend:** Python FastAPI + `uvicorn`, `insightface` (`buffalo_l` SCRFD + ArcFace 512-d embeddings), `opencv-python-headless`, `numpy`.
- **Database:** SQLite (`aiosqlite`) storing `identities`, `embeddings` (512-d float32 L2-normalized vectors), and `recognition_logs` + local thumbnail/snapshot storage.

### Endpoints
- `GET /api/health` — Engine status, active model info, identity count.
- `WS /ws/recognize` — Accepts binary/base64 frames + config (`{ threshold: 0.45, log_events: true, source: "webcam" }`); returns `{ fps, latency_ms, width, height, faces: [{ bbox, name, confidence, similarity, is_recognized, identity_id, crop_base64 }] }`.
- `POST /api/recognize/image` — Single image inference (`multipart/form-data`: `image`, `threshold`, `source`, `log_events`).
- `POST /api/recognize/quick-enroll` — Enroll directly from a captured crop or frame.
- `GET /api/identities` — List all enrolled identities with sample thumbnail URL and embedding count.
- `POST /api/identities` — Enroll new face (`multipart/form-data`: `name`, `metadata`, `image`, optional `identity_id`).
- `DELETE /api/identities/{id}` — Remove identity and associated embeddings.
- `GET /api/logs` — Paginated recognition events (`?status=&search=&limit=&offset=`).
- `GET /api/logs/export` — Streams `text/csv` of filtered recognition logs.
- `GET /api/media/{folder}/{filename}` — Serves saved face thumbnails & snapshot crops.

---

## 7. Interaction & Edge-Case States
- **Camera Permission Denied / No Camera:** Monochrome empty state inside the viewport with clear instructions and a 1-click fallback to `Image / Video Upload`.
- **No Face Detected:** Viewport remains clean; Inspector displays `NO FACES IN FRAME` in muted mono.
- **Zero-Shadow Rule:** Never use `box-shadow` or `drop-shadow`. Use `border: 1px solid var(--border-hairline)` and `#111111` surface shifts for all modals, drawers, and dropdowns.
