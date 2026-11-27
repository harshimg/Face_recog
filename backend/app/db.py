import io
import uuid
from datetime import datetime, timezone
from typing import Optional

import aiosqlite
import numpy as np

from .config import DB_PATH


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def serialize_vector(vec: np.ndarray) -> bytes:
    arr = np.asarray(vec, dtype=np.float32).reshape(-1)
    norm = np.linalg.norm(arr)
    if norm > 0:
        arr = arr / norm
    buf = io.BytesIO()
    np.save(buf, arr, allow_pickle=False)
    return buf.getvalue()


def deserialize_vector(blob: bytes) -> np.ndarray:
    buf = io.BytesIO(blob)
    arr = np.load(buf, allow_pickle=False)
    return np.asarray(arr, dtype=np.float32).reshape(-1)


class Database:
    def __init__(self, db_path=DB_PATH):
        self.db_path = db_path
        self._conn: Optional[aiosqlite.Connection] = None

    async def connect(self) -> None:
        self._conn = await aiosqlite.connect(self.db_path)
        self._conn.row_factory = aiosqlite.Row
        await self._conn.execute("PRAGMA journal_mode=WAL;")
        await self._conn.execute("PRAGMA foreign_keys=ON;")
        await self._create_tables()

    async def close(self) -> None:
        if self._conn is not None:
            await self._conn.close()
            self._conn = None

    @property
    def conn(self) -> aiosqlite.Connection:
        if self._conn is None:
            raise RuntimeError("Database is not connected")
        return self._conn

    async def _create_tables(self) -> None:
        await self.conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS identities (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                metadata TEXT NOT NULL DEFAULT '',
                thumbnail_path TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS embeddings (
                id TEXT PRIMARY KEY,
                identity_id TEXT NOT NULL,
                vector BLOB NOT NULL,
                sample_path TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (identity_id) REFERENCES identities(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS recognition_logs (
                id TEXT PRIMARY KEY,
                identity_id TEXT,
                name TEXT NOT NULL,
                confidence REAL NOT NULL,
                similarity REAL NOT NULL,
                is_recognized INTEGER NOT NULL,
                threshold REAL NOT NULL,
                source TEXT NOT NULL,
                snapshot_path TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (identity_id) REFERENCES identities(id) ON DELETE SET NULL
            );

            CREATE INDEX IF NOT EXISTS idx_embeddings_identity ON embeddings(identity_id);
            CREATE INDEX IF NOT EXISTS idx_logs_created_at ON recognition_logs(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_logs_recognized ON recognition_logs(is_recognized);
            """
        )
        await self.conn.commit()

    async def create_identity(
        self,
        name: str,
        metadata: str,
        thumbnail_path: Optional[str],
        vector: np.ndarray,
    ) -> str:
        identity_id = str(uuid.uuid4())
        emb_id = str(uuid.uuid4())
        now = utc_now_iso()
        vec_blob = serialize_vector(vector)

        await self.conn.execute(
            """
            INSERT INTO identities (id, name, metadata, thumbnail_path, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (identity_id, name.strip(), metadata.strip(), thumbnail_path, now),
        )
        await self.conn.execute(
            """
            INSERT INTO embeddings (id, identity_id, vector, sample_path, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (emb_id, identity_id, vec_blob, thumbnail_path, now),
        )
        await self.conn.commit()
        return identity_id

    async def add_embedding(
        self,
        identity_id: str,
        vector: np.ndarray,
        sample_path: Optional[str] = None,
    ) -> str:
        emb_id = str(uuid.uuid4())
        now = utc_now_iso()
        vec_blob = serialize_vector(vector)
        await self.conn.execute(
            """
            INSERT INTO embeddings (id, identity_id, vector, sample_path, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (emb_id, identity_id, vec_blob, sample_path, now),
        )
        await self.conn.commit()
        return emb_id

    async def get_identity(self, identity_id: str) -> Optional[dict]:
        cursor = await self.conn.execute(
            """
            SELECT i.id, i.name, i.metadata, i.thumbnail_path, i.created_at,
                   COUNT(e.id) AS embedding_count
            FROM identities i
            LEFT JOIN embeddings e ON e.identity_id = i.id
            WHERE i.id = ?
            GROUP BY i.id
            """,
            (identity_id,),
        )
        row = await cursor.fetchone()
        return dict(row) if row else None

    async def list_identities(self, search: str = "") -> list[dict]:
        query = """
            SELECT i.id, i.name, i.metadata, i.thumbnail_path, i.created_at,
                   COUNT(e.id) AS embedding_count
            FROM identities i
            LEFT JOIN embeddings e ON e.identity_id = i.id
        """
        params: list[str] = []
        if search.strip():
            like = f"%{search.strip()}%"
            query += " WHERE i.name LIKE ? OR i.metadata LIKE ?"
            params.extend([like, like])
        query += " GROUP BY i.id ORDER BY i.created_at DESC"
        cursor = await self.conn.execute(query, params)
        rows = await cursor.fetchall()
        return [dict(r) for r in rows]

    async def delete_identity(self, identity_id: str) -> Optional[dict]:
        existing = await self.get_identity(identity_id)
        if not existing:
            return None
        cursor = await self.conn.execute(
            "SELECT sample_path FROM embeddings WHERE identity_id = ?",
            (identity_id,),
        )
        sample_rows = await cursor.fetchall()
        sample_paths = [r["sample_path"] for r in sample_rows if r["sample_path"]]
        if existing.get("thumbnail_path"):
            sample_paths.append(existing["thumbnail_path"])

        await self.conn.execute("DELETE FROM identities WHERE id = ?", (identity_id,))
        await self.conn.commit()
        existing["files_to_delete"] = list(set(sample_paths))
        return existing

    async def load_embedding_index(self) -> list[dict]:
        cursor = await self.conn.execute(
            """
            SELECT e.identity_id, i.name, i.metadata, e.vector
            FROM embeddings e
            JOIN identities i ON i.id = e.identity_id
            """
        )
        rows = await cursor.fetchall()
        items = []
        for row in rows:
            items.append(
                {
                    "identity_id": row["identity_id"],
                    "name": row["name"],
                    "metadata": row["metadata"],
                    "vector": deserialize_vector(row["vector"]),
                }
            )
        return items

    async def insert_log(
        self,
        identity_id: Optional[str],
        name: str,
        confidence: float,
        similarity: float,
        is_recognized: bool,
        threshold: float,
        source: str,
        snapshot_path: Optional[str],
    ) -> str:
        log_id = str(uuid.uuid4())
        now = utc_now_iso()
        await self.conn.execute(
            """
            INSERT INTO recognition_logs
            (id, identity_id, name, confidence, similarity, is_recognized, threshold, source, snapshot_path, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                log_id,
                identity_id,
                name,
                round(float(confidence), 2),
                round(float(similarity), 4),
                1 if is_recognized else 0,
                round(float(threshold), 2),
                source,
                snapshot_path,
                now,
            ),
        )
        await self.conn.commit()
        return log_id

    async def list_logs(
        self,
        status: str = "all",
        search: str = "",
        limit: int = 100,
        offset: int = 0,
    ) -> tuple[list[dict], int]:
        where_clauses = []
        params: list = []

        if status == "recognized":
            where_clauses.append("is_recognized = 1")
        elif status == "unknown":
            where_clauses.append("is_recognized = 0")

        if search.strip():
            where_clauses.append("name LIKE ?")
            params.append(f"%{search.strip()}%")

        where_sql = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""

        count_cursor = await self.conn.execute(
            f"SELECT COUNT(*) AS cnt FROM recognition_logs {where_sql}",
            params,
        )
        count_row = await count_cursor.fetchone()
        total = int(count_row["cnt"]) if count_row else 0

        cursor = await self.conn.execute(
            f"""
            SELECT id, identity_id, name, confidence, similarity, is_recognized,
                   threshold, source, snapshot_path, created_at
            FROM recognition_logs
            {where_sql}
            ORDER BY created_at DESC
            LIMIT ? OFFSET ?
            """,
            [*params, limit, offset],
        )
        rows = await cursor.fetchall()
        return [dict(r) for r in rows], total

    async def clear_logs(self) -> list[str]:
        cursor = await self.conn.execute(
            "SELECT snapshot_path FROM recognition_logs WHERE snapshot_path IS NOT NULL"
        )
        rows = await cursor.fetchall()
        paths = [r["snapshot_path"] for r in rows if r["snapshot_path"]]
        await self.conn.execute("DELETE FROM recognition_logs")
        await self.conn.commit()
        return paths

    async def counts(self) -> tuple[int, int]:
        id_cur = await self.conn.execute("SELECT COUNT(*) AS cnt FROM identities")
        emb_cur = await self.conn.execute("SELECT COUNT(*) AS cnt FROM embeddings")
        id_cnt = int((await id_cur.fetchone())["cnt"])
        emb_cnt = int((await emb_cur.fetchone())["cnt"])
        return id_cnt, emb_cnt
