-- 031_church_milestones.sql
-- Church Milestones (Our Story) for the public DPC Landing Page and Admin management.

CREATE TABLE IF NOT EXISTS church_milestones (
  id SERIAL PRIMARY KEY,
  year INTEGER NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  photo_url TEXT NULL,
  photo_alt TEXT NULL,
  photo_caption TEXT NULL,
  is_present BOOLEAN NOT NULL DEFAULT FALSE,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_church_milestones_order
  ON church_milestones (is_present ASC, sort_order ASC, year ASC, id ASC);

-- Seed initial milestones only if table is empty
INSERT INTO church_milestones (year, title, description, is_present, is_published, sort_order)
SELECT v.year, v.title, v.description, v.is_present, v.is_published, v.sort_order
FROM (
  VALUES
    (
      2007,
      'Daet Presbyterian Church begins',
      'Founded in Daet, Camarines Norte as a Reformed and Presbyterian fellowship dedicated to faithful worship, discipleship, and community care.',
      FALSE,
      TRUE,
      10
    ),
    (
      NULL::INTEGER,
      'One church family',
      'Growing together across seven age-based ministries, weekly Bible study groups, and shared fellowship in Christ.',
      TRUE,
      TRUE,
      20
    )
) AS v(year, title, description, is_present, is_published, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM church_milestones LIMIT 1);
