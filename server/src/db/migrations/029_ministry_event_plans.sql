-- Ministry & Event Plans: supports both Event Plans (optional 1-to-1 Calendar link)
-- and standalone Ministry Plans, plus volunteer tasks and needed supplies.

CREATE TABLE IF NOT EXISTS ministry_plans (
  id SERIAL PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  plan_type VARCHAR(20) NOT NULL CHECK (plan_type IN ('event', 'ministry')),
  status VARCHAR(20) NOT NULL DEFAULT 'planning' CHECK (status IN ('planning', 'published', 'in_progress', 'completed', 'archived')),
  ministry_id INTEGER REFERENCES ministries(id) ON DELETE SET NULL,
  event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
  target_date DATE,
  location VARCHAR(255) NOT NULL DEFAULT '',
  published_at TIMESTAMPTZ,
  published_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS plan_tasks (
  id SERIAL PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES ministry_plans(id) ON DELETE CASCADE,
  title VARCHAR(255) NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  assignee_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  assignee_member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  assignee_name VARCHAR(160) NOT NULL DEFAULT '',
  due_date DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS plan_needs (
  id SERIAL PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES ministry_plans(id) ON DELETE CASCADE,
  item_name VARCHAR(200) NOT NULL,
  quantity VARCHAR(60) NOT NULL DEFAULT '1',
  status VARCHAR(20) NOT NULL DEFAULT 'needed' CHECK (status IN ('needed', 'acquired', 'ready')),
  assigned_to VARCHAR(160) NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_ministry_plans_status ON ministry_plans(status);
CREATE INDEX IF NOT EXISTS idx_ministry_plans_ministry_id ON ministry_plans(ministry_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ministry_plans_event_id_unique ON ministry_plans(event_id) WHERE event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_plan_tasks_plan_id ON plan_tasks(plan_id);
CREATE INDEX IF NOT EXISTS idx_plan_tasks_due_date ON plan_tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_plan_tasks_assignee_user_id ON plan_tasks(assignee_user_id);
CREATE INDEX IF NOT EXISTS idx_plan_needs_plan_id ON plan_needs(plan_id);
