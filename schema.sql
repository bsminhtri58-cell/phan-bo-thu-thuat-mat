-- Mỗi tài liệu (cấu hình, ca, giờ bận, chấm công, phòng khám) là một dòng.
-- d = NULL nghĩa là đã xoá (giữ lại để các máy khác biết mà xoá theo).
CREATE TABLE IF NOT EXISTS docs (
  p   TEXT PRIMARY KEY,
  par TEXT NOT NULL,
  d   TEXT,
  t   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS docs_par ON docs(par);
CREATE INDEX IF NOT EXISTS docs_t ON docs(t);
