import { Router, Response } from "express";
import { db } from "../db/schema";
import { authMiddleware, AuthRequest, logAuditAction } from "../middleware/auth";
import { emitRealtimeEvent } from "../socket";
import { saveEventMinistries } from "../utils/eventMinistries";

const router = Router();

export const PLAN_TYPES = ["event", "ministry"] as const;
export const PLAN_STATUSES = ["planning", "published", "in_progress", "completed", "archived"] as const;
export const TASK_STATUSES = ["todo", "in_progress", "done"] as const;
export const NEED_STATUSES = ["needed", "acquired", "ready"] as const;
const PUBLISHED_VISIBLE_STATUSES = new Set(["published", "in_progress", "completed"]);
const FULL_ACCESS_ROLES = new Set(["Admin", "IT Admin", "Pastor"]);

export interface PlanActor {
  id: number;
  role_name: string;
  ministry_ids: number[];
}

export interface PlanScopeRecord {
  ministry_id: number | null;
  created_by: number | null;
  status: string;
}

function isValidDateString(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function parseOptionalInt(value: unknown): number | null | "invalid" {
  if (value === undefined || value === null || value === "") return null;
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : "invalid";
}

export function canManagePlan(actor: PlanActor, plan: PlanScopeRecord): boolean {
  if (FULL_ACCESS_ROLES.has(actor.role_name)) return true;
  if (actor.role_name !== "Coordinator") return false;
  if (plan.ministry_id !== null) return actor.ministry_ids.includes(plan.ministry_id);
  return plan.created_by === actor.id;
}

export function canViewPlan(actor: PlanActor, plan: PlanScopeRecord, hasAssignedTask: boolean): boolean {
  if (FULL_ACCESS_ROLES.has(actor.role_name)) return true;
  if (actor.role_name === "Coordinator") {
    return plan.ministry_id === null || actor.ministry_ids.includes(plan.ministry_id) || plan.created_by === actor.id;
  }
  if (actor.role_name === "Volunteer") {
    if (!PUBLISHED_VISIBLE_STATUSES.has(plan.status)) return false;
    return hasAssignedTask || (plan.ministry_id !== null && actor.ministry_ids.includes(plan.ministry_id));
  }
  return false;
}

export function canVolunteerUpdateTask(
  actor: PlanActor,
  plan: { status: string },
  task: { assignee_user_id: number | null; assignee_user_ids?: number[] },
  body: Record<string, unknown>
): boolean {
  if (actor.role_name !== "Volunteer") return false;
  if (!PUBLISHED_VISIBLE_STATUSES.has(plan.status)) return false;
  const isAssigned =
    task.assignee_user_id === actor.id ||
    (Array.isArray(task.assignee_user_ids) && task.assignee_user_ids.includes(actor.id));
  if (!isAssigned) return false;
  const keys = Object.keys(body || {});
  if (keys.length !== 1 || keys[0] !== "status") return false;
  return typeof body.status === "string" && (TASK_STATUSES as readonly string[]).includes(body.status);
}

function parseOptionalString(value: unknown, maxLen: number): string | undefined {
  if (value === undefined) return undefined;
  if (value === null) return "";
  return String(value).trim().slice(0, maxLen);
}

export function validatePlanInput(body: Record<string, unknown>, partial = false) {
  const title = body.title !== undefined ? String(body.title).trim() : undefined;
  if (!partial && (!title || title.length > 200)) {
    return { error: "Plan title is required (max 200 characters)." };
  }
  if (partial && title !== undefined && (!title || title.length > 200)) {
    return { error: "Plan title cannot be empty (max 200 characters)." };
  }

  const planType = body.plan_type !== undefined ? String(body.plan_type) : undefined;
  if (!partial && (!planType || !(PLAN_TYPES as readonly string[]).includes(planType))) {
    return { error: "Choose plan_type 'event' or 'ministry'." };
  }
  if (partial && planType !== undefined && !(PLAN_TYPES as readonly string[]).includes(planType)) {
    return { error: "Choose plan_type 'event' or 'ministry'." };
  }

  const status = body.status !== undefined ? String(body.status) : undefined;
  if (status !== undefined && !(PLAN_STATUSES as readonly string[]).includes(status)) {
    return { error: "Invalid plan status." };
  }

  const ministryId = body.ministry_id !== undefined ? parseOptionalInt(body.ministry_id) : undefined;
  if (ministryId === "invalid") return { error: "Invalid ministry_id." };

  const eventId = body.event_id !== undefined ? parseOptionalInt(body.event_id) : undefined;
  if (eventId === "invalid") return { error: "Invalid event_id." };

  let targetDate: string | null | undefined = undefined;
  if (body.target_date !== undefined) {
    if (body.target_date === null || body.target_date === "") targetDate = null;
    else if (isValidDateString(body.target_date)) targetDate = body.target_date;
    else return { error: "Invalid target_date (expected YYYY-MM-DD)." };
  }

  const description = parseOptionalString(body.description, 4000);
  const location = parseOptionalString(body.location, 255);

  return {
    error: null,
    data: {
      title,
      description,
      plan_type: planType as (typeof PLAN_TYPES)[number] | undefined,
      status: status as (typeof PLAN_STATUSES)[number] | undefined,
      ministry_id: ministryId,
      event_id: eventId,
      target_date: targetDate,
      location,
    },
  };
}

export function validateTaskInput(body: Record<string, unknown>, partial = false) {
  const title = body.title !== undefined ? String(body.title).trim() : undefined;
  if (!partial && (!title || title.length > 255)) {
    return { error: "Task title is required (max 255 characters)." };
  }
  if (partial && title !== undefined && (!title || title.length > 255)) {
    return { error: "Task title cannot be empty (max 255 characters)." };
  }

  const status = body.status !== undefined ? String(body.status) : undefined;
  if (status !== undefined && !(TASK_STATUSES as readonly string[]).includes(status)) {
    return { error: "Invalid task status." };
  }

  let dueDate: string | null | undefined = undefined;
  if (body.due_date !== undefined) {
    if (body.due_date === null || body.due_date === "") dueDate = null;
    else if (isValidDateString(body.due_date)) dueDate = body.due_date;
    else return { error: "Invalid due_date (expected YYYY-MM-DD)." };
  }

  const assigneeUserId = body.assignee_user_id !== undefined ? parseOptionalInt(body.assignee_user_id) : undefined;
  if (assigneeUserId === "invalid") return { error: "Invalid assignee_user_id." };

  let assigneeUserIds: number[] | undefined = undefined;
  if (body.assignee_user_ids !== undefined) {
    if (!Array.isArray(body.assignee_user_ids)) {
      return { error: "assignee_user_ids must be an array of user IDs." };
    }
    const parsedIds: number[] = [];
    for (const raw of body.assignee_user_ids) {
      const id = Number(raw);
      if (!Number.isInteger(id) || id <= 0) return { error: "Invalid user ID in assignee_user_ids." };
      if (!parsedIds.includes(id)) parsedIds.push(id);
    }
    assigneeUserIds = parsedIds;
  }

  const assigneeMemberId = body.assignee_member_id !== undefined ? parseOptionalInt(body.assignee_member_id) : undefined;
  if (assigneeMemberId === "invalid") return { error: "Invalid assignee_member_id." };

  const assigneeName = parseOptionalString(body.assignee_name, 160);
  const notes = parseOptionalString(body.notes, 2000);

  return {
    error: null,
    data: {
      title,
      notes,
      assignee_user_id: assigneeUserIds !== undefined ? (assigneeUserIds[0] ?? null) : assigneeUserId,
      assignee_user_ids: assigneeUserIds,
      assignee_member_id: assigneeMemberId,
      assignee_name: assigneeName,
      due_date: dueDate,
      status: status as (typeof TASK_STATUSES)[number] | undefined,
    },
  };
}

export function validateNeedInput(body: Record<string, unknown>, partial = false) {
  const itemName = body.item_name !== undefined ? String(body.item_name).trim() : undefined;
  if (!partial && (!itemName || itemName.length > 200)) {
    return { error: "Item name is required (max 200 characters)." };
  }
  if (partial && itemName !== undefined && (!itemName || itemName.length > 200)) {
    return { error: "Item name cannot be empty (max 200 characters)." };
  }

  const status = body.status !== undefined ? String(body.status) : undefined;
  if (status !== undefined && !(NEED_STATUSES as readonly string[]).includes(status)) {
    return { error: "Invalid need status." };
  }

  const quantity = parseOptionalString(body.quantity, 60);
  const assignedTo = parseOptionalString(body.assigned_to, 160);
  const notes = parseOptionalString(body.notes, 2000);

  return {
    error: null,
    data: {
      item_name: itemName,
      quantity,
      status: status as (typeof NEED_STATUSES)[number] | undefined,
      assigned_to: assignedTo,
      notes,
    },
  };
}

export function validatePublishInput(body: Record<string, unknown>) {
  const publishToCalendar = body.publish_to_calendar === true;
  if (!publishToCalendar) {
    return { error: null, publishToCalendar: false, startTime: null, endTime: null, location: null };
  }
  if (typeof body.start_time !== "string" || !body.start_time.trim() || Number.isNaN(Date.parse(body.start_time))) {
    return { error: "A valid start_time is required to publish to the Church Calendar." };
  }
  let endTime: string | null = null;
  if (body.end_time !== undefined && body.end_time !== null && body.end_time !== "") {
    if (typeof body.end_time !== "string" || Number.isNaN(Date.parse(body.end_time))) {
      return { error: "Invalid end_time." };
    }
    endTime = body.end_time;
  }
  const location = typeof body.location === "string" ? body.location.trim().slice(0, 255) : null;
  return { error: null, publishToCalendar: true, startTime: body.start_time, endTime, location };
}

function parseId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function isAllowedRole(role: string): boolean {
  return FULL_ACCESS_ROLES.has(role) || role === "Coordinator" || role === "Volunteer";
}

function planSelectSql() {
  return `
    SELECT
      p.id, p.title, p.description, p.plan_type, p.status,
      p.ministry_id, p.event_id,
      to_char(p.target_date, 'YYYY-MM-DD') AS target_date,
      p.location, p.published_at, p.published_by, p.created_by, p.created_at, p.updated_at,
      m.name AS ministry_name, m.color AS ministry_color,
      e.title AS event_title, e.start_time AS event_start_time,
      u_creator.name AS creator_name,
      u_pub.name AS publisher_name,
      (SELECT COUNT(*)::int FROM plan_tasks t WHERE t.plan_id = p.id) AS tasks_total,
      (SELECT COUNT(*)::int FROM plan_tasks t WHERE t.plan_id = p.id AND t.status = 'done') AS tasks_done,
      (SELECT COUNT(*)::int FROM plan_needs n WHERE n.plan_id = p.id) AS needs_total,
      (SELECT COUNT(*)::int FROM plan_needs n WHERE n.plan_id = p.id AND n.status = 'ready') AS needs_ready
    FROM ministry_plans p
    LEFT JOIN ministries m ON m.id = p.ministry_id
    LEFT JOIN events e ON e.id = p.event_id
    LEFT JOIN users u_creator ON u_creator.id = p.created_by
    LEFT JOIN users u_pub ON u_pub.id = p.published_by
  `;
}

function taskSelectSql(): string {
  return `
    SELECT t.id, t.plan_id, t.title, t.notes, t.assignee_user_id, t.assignee_member_id, t.assignee_name,
           COALESCE(
             (SELECT ARRAY_AGG(pta.user_id ORDER BY u2.name ASC, pta.user_id ASC)
              FROM plan_task_assignees pta
              JOIN users u2 ON u2.id = pta.user_id
              WHERE pta.task_id = t.id),
             CASE WHEN t.assignee_user_id IS NOT NULL THEN ARRAY[t.assignee_user_id] ELSE ARRAY[]::int[] END
           ) AS assignee_user_ids,
           COALESCE(
             NULLIF(
               CONCAT_WS(', ',
                 (SELECT STRING_AGG(u2.name, ', ' ORDER BY u2.name ASC)
                  FROM plan_task_assignees pta
                  JOIN users u2 ON u2.id = pta.user_id
                  WHERE pta.task_id = t.id),
                 NULLIF(t.assignee_name, '')
               ),
               ''
             ),
             u.name,
             TRIM(CONCAT(mem.first_name, ' ', mem.last_name)),
             ''
           ) AS assignee_display,
           to_char(t.due_date, 'YYYY-MM-DD') AS due_date, t.status, t.sort_order, t.created_at, t.updated_at
    FROM plan_tasks t
    LEFT JOIN users u ON u.id = t.assignee_user_id
    LEFT JOIN members mem ON mem.id = t.assignee_member_id
  `;
}

router.use(authMiddleware);

router.get("/", async (req: AuthRequest, res: Response) => {
  const actor = req.user!;
  if (!isAllowedRole(actor.role_name)) {
    return res.status(403).json({ error: "You do not have access to Plans & Tasks." });
  }

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (actor.role_name === "Coordinator") {
    params.push(actor.ministry_ids, actor.id);
    conditions.push(`(p.ministry_id IS NULL OR p.ministry_id = ANY($${params.length - 1}::int[]) OR p.created_by = $${params.length})`);
  } else if (actor.role_name === "Volunteer") {
    params.push(actor.ministry_ids, actor.id);
    conditions.push(`p.status IN ('published', 'in_progress', 'completed') AND (p.ministry_id = ANY($${params.length - 1}::int[]) OR EXISTS (SELECT 1 FROM plan_tasks t WHERE t.plan_id = p.id AND (t.assignee_user_id = $${params.length} OR EXISTS (SELECT 1 FROM plan_task_assignees pta WHERE pta.task_id = t.id AND pta.user_id = $${params.length}))))`);
  }

  if (typeof req.query.status === "string" && req.query.status) {
    if (!(PLAN_STATUSES as readonly string[]).includes(req.query.status)) {
      return res.status(400).json({ error: "Invalid status filter." });
    }
    params.push(req.query.status);
    conditions.push(`p.status = $${params.length}`);
  }
  if (typeof req.query.plan_type === "string" && req.query.plan_type) {
    if (!(PLAN_TYPES as readonly string[]).includes(req.query.plan_type)) {
      return res.status(400).json({ error: "Invalid plan_type filter." });
    }
    params.push(req.query.plan_type);
    conditions.push(`p.plan_type = $${params.length}`);
  }
  if (typeof req.query.ministry_id === "string" && req.query.ministry_id) {
    if (req.query.ministry_id === "church_wide") {
      conditions.push("p.ministry_id IS NULL");
    } else {
      const mId = parseId(req.query.ministry_id);
      if (!mId) return res.status(400).json({ error: "Invalid ministry_id filter." });
      params.push(mId);
      conditions.push(`p.ministry_id = $${params.length}`);
    }
  }
  if (typeof req.query.event_id === "string" && req.query.event_id) {
    const eId = parseId(req.query.event_id);
    if (!eId) return res.status(400).json({ error: "Invalid event_id filter." });
    params.push(eId);
    conditions.push(`p.event_id = $${params.length}`);
  }
  if (typeof req.query.search === "string" && req.query.search.trim()) {
    params.push(`%${req.query.search.trim().slice(0, 120)}%`);
    conditions.push(`(p.title ILIKE $${params.length} OR p.description ILIKE $${params.length} OR p.location ILIKE $${params.length})`);
  }

  const where = conditions.length ? ` WHERE ${conditions.join(" AND ")}` : "";
  try {
    const items = await db.all(
      `${planSelectSql()}${where} ORDER BY CASE WHEN p.status = 'archived' THEN 2 WHEN p.status = 'completed' THEN 1 ELSE 0 END, p.target_date ASC NULLS LAST, p.updated_at DESC`,
      params
    );
    return res.json({ items });
  } catch (err: any) {
    return res.status(500).json({ error: "Unable to load plans." });
  }
});

router.get("/volunteers", async (req: AuthRequest, res: Response) => {
  const actor = req.user!;
  if (!FULL_ACCESS_ROLES.has(actor.role_name) && actor.role_name !== "Coordinator") {
    return res.status(403).json({ error: "Only Admins, Pastors, and Coordinators can list ministry volunteers." });
  }

  const rawMinistry = req.query.ministry_id;
  let ministryId: number | null = null;
  if (rawMinistry !== undefined && rawMinistry !== "" && rawMinistry !== "null") {
    const parsed = typeof rawMinistry === "string" ? parseId(rawMinistry) : null;
    if (!parsed) return res.status(400).json({ error: "Invalid ministry_id." });
    ministryId = parsed;
  }

  if (actor.role_name === "Coordinator" && ministryId !== null && !actor.ministry_ids.includes(ministryId)) {
    return res.status(403).json({ error: "Coordinators can only search volunteers in their assigned ministries." });
  }

  const conditions: string[] = ["r.name = 'Volunteer'"];
  const params: unknown[] = [];

  if (ministryId !== null) {
    params.push(ministryId);
    conditions.push(`EXISTS (SELECT 1 FROM user_ministries um WHERE um.user_id = u.id AND um.ministry_id = $${params.length})`);
  } else if (actor.role_name === "Coordinator") {
    params.push(actor.ministry_ids);
    conditions.push(`EXISTS (SELECT 1 FROM user_ministries um WHERE um.user_id = u.id AND um.ministry_id = ANY($${params.length}::int[]))`);
  }

  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
  if (search) {
    params.push(`%${search}%`);
    conditions.push(`(u.name ILIKE $${params.length} OR COALESCE(u.username, '') ILIKE $${params.length} OR COALESCE(u.email, '') ILIKE $${params.length})`);
  }

  try {
    const items = await db.all(
      `SELECT
         u.id, u.name, u.username, u.email,
         (SELECT STRING_AGG(m.name, ', ' ORDER BY m.name)
          FROM user_ministries um
          JOIN ministries m ON m.id = um.ministry_id
          WHERE um.user_id = u.id) AS ministry_names
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY u.name ASC, u.id ASC
       LIMIT 100`,
      params
    );
    return res.json({ items });
  } catch {
    return res.status(500).json({ error: "Unable to load ministry volunteers." });
  }
});

router.get("/upcoming-tasks", async (req: AuthRequest, res: Response) => {
  const actor = req.user!;
  if (!isAllowedRole(actor.role_name)) {
    return res.status(403).json({ error: "You do not have access to Plans & Tasks." });
  }

  const conditions: string[] = [
    "t.status <> 'done'",
    "p.status NOT IN ('completed', 'archived')",
  ];
  const params: unknown[] = [];

  if (actor.role_name === "Coordinator") {
    params.push(actor.ministry_ids, actor.id);
    conditions.push(`(p.ministry_id IS NULL OR p.ministry_id = ANY($${params.length - 1}::int[]) OR p.created_by = $${params.length})`);
  } else if (actor.role_name === "Volunteer") {
    params.push(actor.ministry_ids, actor.id);
    conditions.push(`p.status IN ('published', 'in_progress') AND (t.assignee_user_id = $${params.length} OR EXISTS (SELECT 1 FROM plan_task_assignees pta WHERE pta.task_id = t.id AND pta.user_id = $${params.length}) OR p.ministry_id = ANY($${params.length - 1}::int[]))`);
  }

  try {
    const rawItems = await db.all<any>(
      `SELECT
         t.id, t.plan_id, t.title, t.notes, t.assignee_user_id, t.assignee_member_id,
         COALESCE(
           (SELECT ARRAY_AGG(pta.user_id ORDER BY u2.name ASC, pta.user_id ASC)
            FROM plan_task_assignees pta
            JOIN users u2 ON u2.id = pta.user_id
            WHERE pta.task_id = t.id),
           CASE WHEN t.assignee_user_id IS NOT NULL THEN ARRAY[t.assignee_user_id] ELSE ARRAY[]::int[] END
         ) AS assignee_user_ids,
         COALESCE(
           NULLIF(
             CONCAT_WS(', ',
               (SELECT STRING_AGG(u2.name, ', ' ORDER BY u2.name ASC)
                FROM plan_task_assignees pta
                JOIN users u2 ON u2.id = pta.user_id
                WHERE pta.task_id = t.id),
               NULLIF(t.assignee_name, '')
             ),
             ''
           ),
           u.name,
           TRIM(CONCAT(mem.first_name, ' ', mem.last_name)),
           'Unassigned'
         ) AS assignee_display,
         to_char(t.due_date, 'YYYY-MM-DD') AS due_date,
         t.status,
         p.title AS plan_title, p.plan_type, p.status AS plan_status,
         p.ministry_id AS plan_ministry_id, p.created_by AS plan_created_by,
         m.name AS ministry_name
       FROM plan_tasks t
       JOIN ministry_plans p ON p.id = t.plan_id
       LEFT JOIN ministries m ON m.id = p.ministry_id
       LEFT JOIN users u ON u.id = t.assignee_user_id
       LEFT JOIN members mem ON mem.id = t.assignee_member_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY t.due_date ASC NULLS LAST, t.id ASC
       LIMIT 15`,
      params
    );
    const items = rawItems.map(({ plan_ministry_id, plan_created_by, ...row }) => ({
      ...row,
      can_manage: canManagePlan(actor, {
        ministry_id: plan_ministry_id,
        created_by: plan_created_by,
        status: row.plan_status,
      }),
    }));
    return res.json({ items });
  } catch {
    return res.status(500).json({ error: "Unable to load upcoming tasks." });
  }
});

router.get("/:id", async (req: AuthRequest, res: Response) => {
  const actor = req.user!;
  if (!isAllowedRole(actor.role_name)) {
    return res.status(403).json({ error: "You do not have access to Plans & Tasks." });
  }
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid plan ID." });

  try {
    const plan = await db.get(`${planSelectSql()} WHERE p.id = $1`, [id]);
    if (!plan) return res.status(404).json({ error: "Plan not found." });

    const assignedRow = await db.get<{ exists: boolean }>(
      `SELECT EXISTS(
         SELECT 1 FROM plan_tasks t
         WHERE t.plan_id = $1
           AND (t.assignee_user_id = $2 OR EXISTS (SELECT 1 FROM plan_task_assignees pta WHERE pta.task_id = t.id AND pta.user_id = $2))
       ) AS exists`,
      [id, actor.id]
    );
    if (!canViewPlan(actor, plan, Boolean(assignedRow?.exists))) {
      return res.status(403).json({ error: "You do not have permission to view this plan." });
    }

    const [tasks, needs] = await Promise.all([
      db.all(
        `${taskSelectSql()}
         WHERE t.plan_id = $1
         ORDER BY CASE t.status WHEN 'in_progress' THEN 0 WHEN 'todo' THEN 1 ELSE 2 END, t.due_date ASC NULLS LAST, t.id ASC`,
        [id]
      ),
      db.all(
        `SELECT id, plan_id, item_name, quantity, status, assigned_to, notes, created_at, updated_at
         FROM plan_needs
         WHERE plan_id = $1
         ORDER BY CASE status WHEN 'needed' THEN 0 WHEN 'acquired' THEN 1 ELSE 2 END, id ASC`,
        [id]
      ),
    ]);

    return res.json({ ...plan, can_manage: canManagePlan(actor, plan), tasks, needs });
  } catch {
    return res.status(500).json({ error: "Unable to load plan details." });
  }
});

router.post("/", async (req: AuthRequest, res: Response) => {
  const actor = req.user!;
  if (!FULL_ACCESS_ROLES.has(actor.role_name) && actor.role_name !== "Coordinator") {
    return res.status(403).json({ error: "Only Admins, Pastors, and Coordinators can create plans." });
  }

  const parsed = validatePlanInput(req.body || {});
  if (parsed.error || !parsed.data) return res.status(400).json({ error: parsed.error });
  const { title, description, plan_type, ministry_id, event_id, target_date, location } = parsed.data;

  if (actor.role_name === "Coordinator") {
    if (ministry_id === null || ministry_id === undefined || !actor.ministry_ids.includes(ministry_id)) {
      return res.status(403).json({ error: "Coordinators can only create plans for their assigned ministries." });
    }
  }

  try {
    const created = await db.get<{ id: number }>(
      `INSERT INTO ministry_plans (title, description, plan_type, status, ministry_id, event_id, target_date, location, created_by)
       VALUES ($1, $2, $3, 'planning', $4, $5, $6, $7, $8)
       RETURNING id`,
      [title, description || "", plan_type, ministry_id ?? null, event_id ?? null, target_date ?? null, location || "", actor.id]
    );
    await logAuditAction(actor.id, "CREATE_PLAN", "ministry_plans", created!.id, `Created ${plan_type} plan: ${title}`);
    emitRealtimeEvent("plans:changed", { id: created!.id });
    const full = await db.get(`${planSelectSql()} WHERE p.id = $1`, [created!.id]);
    return res.status(201).json(full);
  } catch (err: any) {
    if (err?.code === "23505") {
      return res.status(409).json({ error: "This event already has a linked plan." });
    }
    return res.status(500).json({ error: "Unable to create plan." });
  }
});

router.patch("/:id", async (req: AuthRequest, res: Response) => {
  const actor = req.user!;
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid plan ID." });

  const parsed = validatePlanInput(req.body || {}, true);
  if (parsed.error || !parsed.data) return res.status(400).json({ error: parsed.error });

  try {
    const existing = await db.get<PlanScopeRecord & { id: number; title: string }>(
      "SELECT id, title, ministry_id, created_by, status FROM ministry_plans WHERE id = $1",
      [id]
    );
    if (!existing) return res.status(404).json({ error: "Plan not found." });
    if (!canManagePlan(actor, existing)) {
      return res.status(403).json({ error: "You do not have permission to edit this plan." });
    }
    if (
      actor.role_name === "Coordinator" &&
      parsed.data.ministry_id !== undefined &&
      (parsed.data.ministry_id === null || !actor.ministry_ids.includes(parsed.data.ministry_id))
    ) {
      return res.status(403).json({ error: "Coordinators can only assign plans to their own ministries." });
    }

    const updates: string[] = [];
    const params: unknown[] = [];
    const addField = (col: string, val: unknown) => {
      if (val !== undefined) {
        params.push(val);
        updates.push(`${col} = $${params.length}`);
      }
    };
    addField("title", parsed.data.title);
    addField("description", parsed.data.description);
    addField("plan_type", parsed.data.plan_type);
    addField("status", parsed.data.status);
    addField("ministry_id", parsed.data.ministry_id);
    addField("event_id", parsed.data.event_id);
    addField("target_date", parsed.data.target_date);
    addField("location", parsed.data.location);

    if (!updates.length) return res.status(400).json({ error: "No changes provided." });
    params.push(id);
    await db.run(`UPDATE ministry_plans SET ${updates.join(", ")}, updated_at = CURRENT_TIMESTAMP WHERE id = $${params.length}`, params);
    await logAuditAction(actor.id, "UPDATE_PLAN", "ministry_plans", id, `Updated plan ${parsed.data.title || existing.title}`);
    emitRealtimeEvent("plans:changed", { id });
    const full = await db.get(`${planSelectSql()} WHERE p.id = $1`, [id]);
    return res.json(full);
  } catch (err: any) {
    if (err?.code === "23505") {
      return res.status(409).json({ error: "That event already has a linked plan." });
    }
    return res.status(500).json({ error: "Unable to update plan." });
  }
});

router.post("/:id/publish", async (req: AuthRequest, res: Response) => {
  const actor = req.user!;
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid plan ID." });

  const pub = validatePublishInput(req.body || {});
  if (pub.error) return res.status(400).json({ error: pub.error });

  try {
    let createdEventId: number | null = null;
    let planTitle = "";
    const txResult = await db.transaction(async (client) => {
      const lockedRes = await client.query<
        PlanScopeRecord & { id: number; title: string; description: string; plan_type: string; event_id: number | null; location: string }
      >(
        "SELECT id, title, description, plan_type, status, ministry_id, event_id, location, created_by FROM ministry_plans WHERE id = $1 FOR UPDATE",
        [id]
      );
      const locked = lockedRes.rows[0];
      if (!locked) return { status: 404 as const, error: "Plan not found." };
      if (!canManagePlan(actor, locked)) {
        return { status: 403 as const, error: "You do not have permission to publish this plan." };
      }
      if (locked.status === "archived") {
        return { status: 400 as const, error: "Archived plans cannot be published." };
      }
      if (pub.publishToCalendar && locked.plan_type !== "event") {
        return { status: 400 as const, error: "Only Event plans can be added to the Church Calendar." };
      }
      if (pub.publishToCalendar && locked.event_id) {
        return { status: 409 as const, error: "This plan is already linked to a Calendar event." };
      }

      planTitle = locked.title;
      createdEventId = locked.event_id;
      if (pub.publishToCalendar) {
        const eventLocation = pub.location ?? locked.location ?? "";
        const ev = await client.query<{ id: number }>(
          `INSERT INTO events (title, description, start_time, end_time, location, ministry_id, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id`,
          [locked.title, locked.description || "", pub.startTime, pub.endTime, eventLocation, locked.ministry_id, actor.id]
        );
        createdEventId = ev.rows[0].id;
        if (locked.ministry_id) {
          await saveEventMinistries(client, createdEventId, [locked.ministry_id]);
        }
      }
      await client.query(
        `UPDATE ministry_plans
         SET status = CASE WHEN status = 'planning' THEN 'published' ELSE status END,
             event_id = COALESCE($1, event_id),
             location = COALESCE(NULLIF($2, ''), location),
             published_at = COALESCE(published_at, CURRENT_TIMESTAMP),
             published_by = COALESCE(published_by, $3),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $4`,
        [createdEventId, pub.location || "", actor.id, id]
      );
      return { status: 200 as const, error: null };
    });

    if (txResult.status !== 200) {
      return res.status(txResult.status).json({ error: txResult.error });
    }

    await logAuditAction(
      actor.id,
      "PUBLISH_PLAN",
      "ministry_plans",
      id,
      pub.publishToCalendar
        ? `Published plan "${planTitle}" and created Calendar event #${createdEventId}`
        : `Published plan "${planTitle}"`
    );
    emitRealtimeEvent("plans:changed", { id });
    if (pub.publishToCalendar) emitRealtimeEvent("events:changed", { id: createdEventId });

    const full = await db.get(`${planSelectSql()} WHERE p.id = $1`, [id]);
    return res.json(full);
  } catch (err: any) {
    if (err?.code === "23505") {
      return res.status(409).json({ error: "This plan is already linked to a Calendar event." });
    }
    return res.status(500).json({ error: "Unable to publish plan." });
  }
});

router.delete("/:id", async (req: AuthRequest, res: Response) => {
  const actor = req.user!;
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid plan ID." });

  try {
    const existing = await db.get<PlanScopeRecord & { id: number; title: string }>(
      "SELECT id, title, ministry_id, created_by, status FROM ministry_plans WHERE id = $1",
      [id]
    );
    if (!existing) return res.status(404).json({ error: "Plan not found." });
    if (!canManagePlan(actor, existing)) {
      return res.status(403).json({ error: "You do not have permission to delete this plan." });
    }

    // Deletes only the plan (cascading its tasks & needs); never deletes any linked Calendar event.
    await db.run("DELETE FROM ministry_plans WHERE id = $1", [id]);
    await logAuditAction(actor.id, "DELETE_PLAN", "ministry_plans", id, `Deleted plan: ${existing.title}`);
    emitRealtimeEvent("plans:changed", { id });
    return res.json({ message: "Plan deleted." });
  } catch {
    return res.status(500).json({ error: "Unable to delete plan." });
  }
});

// --- Plan Tasks ---

router.post("/:id/tasks", async (req: AuthRequest, res: Response) => {
  const actor = req.user!;
  const planId = parseId(req.params.id);
  if (!planId) return res.status(400).json({ error: "Invalid plan ID." });

  const parsed = validateTaskInput(req.body || {});
  if (parsed.error || !parsed.data) return res.status(400).json({ error: parsed.error });

  try {
    const plan = await db.get<PlanScopeRecord>("SELECT ministry_id, created_by, status FROM ministry_plans WHERE id = $1", [planId]);
    if (!plan) return res.status(404).json({ error: "Plan not found." });
    if (!canManagePlan(actor, plan)) {
      return res.status(403).json({ error: "You do not have permission to add tasks to this plan." });
    }

    const resolvedUserIds: number[] =
      parsed.data.assignee_user_ids !== undefined
        ? parsed.data.assignee_user_ids
        : parsed.data.assignee_user_id
        ? [parsed.data.assignee_user_id]
        : [];

    const createdId = await db.transaction(async (client) => {
      const inserted = await client.query<{ id: number }>(
        `INSERT INTO plan_tasks (plan_id, title, notes, assignee_user_id, assignee_member_id, assignee_name, due_date, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [
          planId,
          parsed.data.title,
          parsed.data.notes || "",
          resolvedUserIds[0] ?? null,
          parsed.data.assignee_member_id ?? null,
          parsed.data.assignee_name || "",
          parsed.data.due_date ?? null,
          parsed.data.status || "todo",
        ]
      );
      const newTaskId = inserted.rows[0].id;
      for (const uid of resolvedUserIds) {
        await client.query(
          "INSERT INTO plan_task_assignees (task_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
          [newTaskId, uid]
        );
      }
      await client.query("UPDATE ministry_plans SET updated_at = CURRENT_TIMESTAMP WHERE id = $1", [planId]);
      return newTaskId;
    });

    emitRealtimeEvent("plans:changed", { id: planId });
    const row = await db.get(`${taskSelectSql()} WHERE t.id = $1`, [createdId]);
    return res.status(201).json(row);
  } catch {
    return res.status(500).json({ error: "Unable to create task." });
  }
});

router.patch("/:id/tasks/:taskId", async (req: AuthRequest, res: Response) => {
  const actor = req.user!;
  const planId = parseId(req.params.id);
  const taskId = parseId(req.params.taskId);
  if (!planId || !taskId) return res.status(400).json({ error: "Invalid plan or task ID." });

  const parsed = validateTaskInput(req.body || {}, true);
  if (parsed.error || !parsed.data) return res.status(400).json({ error: parsed.error });

  try {
    const plan = await db.get<PlanScopeRecord>("SELECT ministry_id, created_by, status FROM ministry_plans WHERE id = $1", [planId]);
    if (!plan) return res.status(404).json({ error: "Plan not found." });
    const task = await db.get<{ id: number; assignee_user_id: number | null; assignee_user_ids: number[] }>(
      `SELECT t.id, t.assignee_user_id,
              COALESCE((SELECT ARRAY_AGG(user_id) FROM plan_task_assignees WHERE task_id = t.id), ARRAY[]::int[]) AS assignee_user_ids
       FROM plan_tasks t
       WHERE t.id = $1 AND t.plan_id = $2`,
      [taskId, planId]
    );
    if (!task) return res.status(404).json({ error: "Task not found." });

    const manager = canManagePlan(actor, plan);
    const volunteerAllowed = canVolunteerUpdateTask(actor, plan, task, req.body || {});
    if (!manager && !volunteerAllowed) {
      return res.status(403).json({ error: "You do not have permission to update this task." });
    }

    const updates: string[] = [];
    const params: unknown[] = [];
    const addField = (col: string, val: unknown) => {
      if (val !== undefined) {
        params.push(val);
        updates.push(`${col} = $${params.length}`);
      }
    };
    const shouldSyncAssignees =
      manager && (parsed.data.assignee_user_ids !== undefined || parsed.data.assignee_user_id !== undefined);
    const nextAssigneeIds: number[] =
      parsed.data.assignee_user_ids !== undefined
        ? parsed.data.assignee_user_ids
        : parsed.data.assignee_user_id
        ? [parsed.data.assignee_user_id]
        : [];

    if (manager) {
      addField("title", parsed.data.title);
      addField("notes", parsed.data.notes);
      if (shouldSyncAssignees) addField("assignee_user_id", nextAssigneeIds[0] ?? null);
      addField("assignee_member_id", parsed.data.assignee_member_id);
      addField("assignee_name", parsed.data.assignee_name);
      addField("due_date", parsed.data.due_date);
    }
    addField("status", parsed.data.status);

    if (!updates.length && !shouldSyncAssignees) return res.status(400).json({ error: "No changes provided." });
    await db.transaction(async (client) => {
      if (updates.length) {
        const updateParams = [...params, taskId, planId];
        await client.query(
          `UPDATE plan_tasks SET ${updates.join(", ")}, updated_at = CURRENT_TIMESTAMP WHERE id = $${updateParams.length - 1} AND plan_id = $${updateParams.length}`,
          updateParams
        );
      }
      if (shouldSyncAssignees) {
        await client.query("DELETE FROM plan_task_assignees WHERE task_id = $1", [taskId]);
        for (const uid of nextAssigneeIds) {
          await client.query(
            "INSERT INTO plan_task_assignees (task_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
            [taskId, uid]
          );
        }
      }
      await client.query("UPDATE ministry_plans SET updated_at = CURRENT_TIMESTAMP WHERE id = $1", [planId]);
    });

    emitRealtimeEvent("plans:changed", { id: planId });
    const row = await db.get(`${taskSelectSql()} WHERE t.id = $1`, [taskId]);
    return res.json(row);
  } catch {
    return res.status(500).json({ error: "Unable to update task." });
  }
});

router.delete("/:id/tasks/:taskId", async (req: AuthRequest, res: Response) => {
  const actor = req.user!;
  const planId = parseId(req.params.id);
  const taskId = parseId(req.params.taskId);
  if (!planId || !taskId) return res.status(400).json({ error: "Invalid plan or task ID." });

  try {
    const plan = await db.get<PlanScopeRecord>("SELECT ministry_id, created_by, status FROM ministry_plans WHERE id = $1", [planId]);
    if (!plan) return res.status(404).json({ error: "Plan not found." });
    if (!canManagePlan(actor, plan)) {
      return res.status(403).json({ error: "You do not have permission to remove tasks from this plan." });
    }
    const result = await db.run("DELETE FROM plan_tasks WHERE id = $1 AND plan_id = $2", [taskId, planId]);
    if (!result.changes) return res.status(404).json({ error: "Task not found." });
    await db.run("UPDATE ministry_plans SET updated_at = CURRENT_TIMESTAMP WHERE id = $1", [planId]);
    emitRealtimeEvent("plans:changed", { id: planId });
    return res.json({ message: "Task removed." });
  } catch {
    return res.status(500).json({ error: "Unable to remove task." });
  }
});

// --- Plan Needs / Supplies ---

router.post("/:id/needs", async (req: AuthRequest, res: Response) => {
  const actor = req.user!;
  const planId = parseId(req.params.id);
  if (!planId) return res.status(400).json({ error: "Invalid plan ID." });

  const parsed = validateNeedInput(req.body || {});
  if (parsed.error || !parsed.data) return res.status(400).json({ error: parsed.error });

  try {
    const plan = await db.get<PlanScopeRecord>("SELECT ministry_id, created_by, status FROM ministry_plans WHERE id = $1", [planId]);
    if (!plan) return res.status(404).json({ error: "Plan not found." });
    if (!canManagePlan(actor, plan)) {
      return res.status(403).json({ error: "You do not have permission to add needs to this plan." });
    }
    const created = await db.get(
      `INSERT INTO plan_needs (plan_id, item_name, quantity, status, assigned_to, notes)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, plan_id, item_name, quantity, status, assigned_to, notes, created_at, updated_at`,
      [planId, parsed.data.item_name, parsed.data.quantity || "1", parsed.data.status || "needed", parsed.data.assigned_to || "", parsed.data.notes || ""]
    );
    await db.run("UPDATE ministry_plans SET updated_at = CURRENT_TIMESTAMP WHERE id = $1", [planId]);
    emitRealtimeEvent("plans:changed", { id: planId });
    return res.status(201).json(created);
  } catch {
    return res.status(500).json({ error: "Unable to add supply need." });
  }
});

router.patch("/:id/needs/:needId", async (req: AuthRequest, res: Response) => {
  const actor = req.user!;
  const planId = parseId(req.params.id);
  const needId = parseId(req.params.needId);
  if (!planId || !needId) return res.status(400).json({ error: "Invalid plan or need ID." });

  const parsed = validateNeedInput(req.body || {}, true);
  if (parsed.error || !parsed.data) return res.status(400).json({ error: parsed.error });

  try {
    const plan = await db.get<PlanScopeRecord>("SELECT ministry_id, created_by, status FROM ministry_plans WHERE id = $1", [planId]);
    if (!plan) return res.status(404).json({ error: "Plan not found." });
    if (!canManagePlan(actor, plan)) {
      return res.status(403).json({ error: "You do not have permission to update needs on this plan." });
    }

    const updates: string[] = [];
    const params: unknown[] = [];
    const addField = (col: string, val: unknown) => {
      if (val !== undefined) {
        params.push(val);
        updates.push(`${col} = $${params.length}`);
      }
    };
    addField("item_name", parsed.data.item_name);
    addField("quantity", parsed.data.quantity);
    addField("status", parsed.data.status);
    addField("assigned_to", parsed.data.assigned_to);
    addField("notes", parsed.data.notes);
    if (!updates.length) return res.status(400).json({ error: "No changes provided." });
    params.push(needId, planId);
    const updated = await db.get(
      `UPDATE plan_needs SET ${updates.join(", ")}, updated_at = CURRENT_TIMESTAMP WHERE id = $${params.length - 1} AND plan_id = $${params.length}
       RETURNING id, plan_id, item_name, quantity, status, assigned_to, notes, created_at, updated_at`,
      params
    );
    if (!updated) return res.status(404).json({ error: "Supply item not found." });
    await db.run("UPDATE ministry_plans SET updated_at = CURRENT_TIMESTAMP WHERE id = $1", [planId]);
    emitRealtimeEvent("plans:changed", { id: planId });
    return res.json(updated);
  } catch {
    return res.status(500).json({ error: "Unable to update supply item." });
  }
});

router.delete("/:id/needs/:needId", async (req: AuthRequest, res: Response) => {
  const actor = req.user!;
  const planId = parseId(req.params.id);
  const needId = parseId(req.params.needId);
  if (!planId || !needId) return res.status(400).json({ error: "Invalid plan or need ID." });

  try {
    const plan = await db.get<PlanScopeRecord>("SELECT ministry_id, created_by, status FROM ministry_plans WHERE id = $1", [planId]);
    if (!plan) return res.status(404).json({ error: "Plan not found." });
    if (!canManagePlan(actor, plan)) {
      return res.status(403).json({ error: "You do not have permission to remove needs from this plan." });
    }
    const result = await db.run("DELETE FROM plan_needs WHERE id = $1 AND plan_id = $2", [needId, planId]);
    if (!result.changes) return res.status(404).json({ error: "Supply item not found." });
    await db.run("UPDATE ministry_plans SET updated_at = CURRENT_TIMESTAMP WHERE id = $1", [planId]);
    emitRealtimeEvent("plans:changed", { id: planId });
    return res.json({ message: "Supply item removed." });
  } catch {
    return res.status(500).json({ error: "Unable to remove supply item." });
  }
});

export default router;
