-- Normalized SpaceX mission facts, separate from submitted observations.
CREATE TABLE mission_archive (
 flight INTEGER PRIMARY KEY,
 revision INTEGER NOT NULL,
 saved_at INTEGER NOT NULL,
 finalized INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL
);
