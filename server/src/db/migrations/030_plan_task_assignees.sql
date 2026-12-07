-- 030_plan_task_assignees.sql
-- Supports assigning multiple Volunteer user accounts to a single plan task.

CREATE TABLE IF NOT EXISTS plan_task_assignees (
  task_id INTEGER NOT NULL REFERENCES plan_tasks(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_plan_task_assignees_user_id ON plan_task_assignees(user_id);

-- Backfill existing single-assignee tasks into the join table
INSERT INTO plan_task_assignees (task_id, user_id)
SELECT id, assignee_user_id
FROM plan_tasks
WHERE assignee_user_id IS NOT NULL
ON CONFLICT DO NOTHING;
