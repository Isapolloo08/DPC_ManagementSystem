# Ministry & Event Plans — Design Specification

**Date:** 2026-12-07  
**Status:** Ready for User Approval (builder check complete)  
**Project Size:** Project (full-stack feature: PostgreSQL migration, Express API, Socket.IO real-time updates, React page + `EventWorkspacePage` integration)

---

## 1. Intent & Why

Church Admins and Ministry Coordinators need a structured way to plan upcoming church events **and** non-event ministry initiatives (such as teaching material prep, room setup, or ministry projects) inside the LAN-first DPC Management System. Today, `Events & Celebrations` tracks scheduled events, invitations, and actual attendance, but has no place to track **pre-event planning**, **volunteer task assignments**, **needed supplies**, or **upcoming preparation deadlines**—and no way to track ministry-only plans that are not calendar events.

Because DPC ChMS runs primarily as a LAN desktop application (not every volunteer sits at a desktop), the primary operators are **Admins and Coordinators**, while **Volunteers** who do log in over LAN can see and update their assigned tasks, and Coordinators can share checklists via **1-click Copy (for Messenger/group chat)** or **Print Prep Sheet**.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Support both **Event Plans** (linked to a Calendar event or promoted to one on publish) and **Ministry Plans** (standalone ministry initiatives with no calendar event).
- Provide a clear **Planning → Publish** lifecycle where Coordinators and Admins prepare tasks and needs in `Planning` status and explicitly **Publish** when ready.
- Track **Volunteer Tasks** (what needs to be done, who is assigned, due date, status) and **Needs / Supplies** (item, quantity, status, notes) inside each plan.
- Surface an **Upcoming Tasks** view across plans so Coordinators/Admins immediately see what is due soon.
- Integrate with `EventWorkspacePage` via a 3rd tab (`Planning & tasks`) for event-linked plans.
- Make plans shareable with off-desktop volunteers via **Copy for Group Chat** and **Print Prep Sheet**.

### Non-Goals
- No formal multi-level approval workflow (no Leader → Coordinator → Pastor approval queue).
- No financial accounting / expense ledger or reimbursement tracking.
- No drag-and-drop Kanban board in v1 (fast 1-click status transitions instead).
- No external mobile app or online public volunteer portal (stays 100% LAN/local-first).

### Anti-Goals
- Do **not** force Ministry-only plans to create fake rows in the `events` table.
- Do **not** clutter `EventsPage.tsx` with planning tables; keep planning in its own clean workspace and linked tab.
- Do **not** allow Coordinators to view or edit plans belonging to ministries outside their assigned RBAC scopes.

---

## 3. Constraints

- **Stack:** React 18 + TypeScript + Tailwind CSS (existing design tokens/light & dark mode), Node.js + Express + TypeScript, PostgreSQL (`pg.Pool`), Socket.IO real-time events.
- **Database Migrations:** Must follow the existing numbered SQL migration pattern in `server/src/db/migrations/` (idempotent `CREATE TABLE IF NOT EXISTS` + wired into `server/src/db/schema.ts` `initSchema()`).
- **RBAC & Scoping:**
  - **Admin / IT Admin / Pastor:** Full access across all ministries.
  - **Coordinator:** Full create/edit/publish/delete access scoped to their assigned `allowedMinistries` (and can view Church-wide plans; *builder call:* Coordinators manage plans in their assigned ministries and view Church-wide plans read-only unless they created them).
  - **Volunteer:** Read-only access to **published** (`published`, `in_progress`, `completed`) plans in their assigned ministries (plus any published plan where they have an assigned task), viewing all tasks and needs for team context, and permitted to update `status` (`todo` → `in_progress` → `done`) **only** on tasks where `assignee_user_id === req.user.id`.
  - **Member / Leader:** No sidebar access to `Plans & Tasks` in v1 (Leaders and Members can still be picked as task assignees from the existing `members` / `users` directory).
- **Ministry Scope (Decided):** Each plan belongs to a **single ministry** (`ministry_id`) or is **Church-wide** (`ministry_id IS NULL`). When publishing an Event Plan to Calendar, if `ministry_id` is set, it populates `events.ministry_id` and `event_ministries` with that ministry.
- **Offline / LAN-first:** Zero external API dependencies; must work completely offline on LAN.

---

## 4. Approaches Considered

| Approach | Summary | Trade-offs |
|---|---|---|
| **Approach A (Selected):** Dedicated **Plans & Tasks** page + Publish to Calendar + linked tab in `EventWorkspacePage` | New sidebar tab with Upcoming Tasks overview + Plans list (supporting both Ministry Plans and Event Plans), plus a 3rd `Planning & tasks` tab inside `EventWorkspacePage`. | Best fit for both Ministry-only and Event plans; keeps `EventsPage` uncluttered; gives a single cross-plan Upcoming Tasks view. Adds 1 sidebar item and 3 Postgres tables. |
| **Approach B:** Tab-only inside `Events & Celebrations` | Add a 3rd tab to `EventWorkspacePage` and a "Draft Event" flag. | Fewer screens, but forces fake calendar events for Ministry-only plans and lacks a cross-plan Upcoming Tasks view. |
| **Approach C:** Full Kanban + Multi-step Approval Workflow | Drag-and-drop columns, Leader proposal → Coordinator review → Pastor approval, budget ledger. | Over-engineered for day-to-day church coordination; slows down Coordinator publishing. |

**Decision:** Approach A was chosen by the user because it handles both Ministry-only plans and Event plans naturally while keeping Coordinator publishing simple.

---

## 5. Data Model & Schema

Three new PostgreSQL tables (idempotent migration `029_ministry_event_plans.sql`, following existing `028_event_attendance_ministry_sessions.sql`):

### `ministry_plans`
- `id SERIAL PRIMARY KEY`
- `title VARCHAR(200) NOT NULL`
- `description TEXT DEFAULT ''`
- `plan_type VARCHAR(20) NOT NULL CHECK (plan_type IN ('event', 'ministry'))`
- `status VARCHAR(20) NOT NULL DEFAULT 'planning' CHECK (status IN ('planning', 'published', 'in_progress', 'completed', 'archived'))`
- `ministry_id INTEGER REFERENCES ministries(id) ON DELETE SET NULL` (NULL = Church-wide; single ministry per plan)
- `event_id INTEGER REFERENCES events(id) ON DELETE SET NULL` (nullable; **1-to-1** via partial unique index `UNIQUE (event_id) WHERE event_id IS NOT NULL` — *builder call*)
- `target_date DATE` (optional target date for Ministry plans or draft Event plans before publishing)
- `location VARCHAR(255) DEFAULT ''`
- `published_at TIMESTAMPTZ`
- `published_by INTEGER REFERENCES users(id) ON DELETE SET NULL`
- `created_by INTEGER REFERENCES users(id) ON DELETE SET NULL`
- `created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP`
- `updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP`

### `plan_tasks`
- `id SERIAL PRIMARY KEY`
- `plan_id INTEGER NOT NULL REFERENCES ministry_plans(id) ON DELETE CASCADE`
- `title VARCHAR(255) NOT NULL`
- `notes TEXT DEFAULT ''`
- `assignee_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL` (optional app user for LAN Volunteer login)
- `assignee_member_id INTEGER REFERENCES members(id) ON DELETE SET NULL` (optional church member)
- `assignee_name VARCHAR(160) DEFAULT ''` (fallback/display name for any volunteer)
- `due_date DATE`
- `status VARCHAR(20) NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done'))`
- `sort_order INTEGER NOT NULL DEFAULT 0`
- `created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP`
- `updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP`

### `plan_needs`
- `id SERIAL PRIMARY KEY`
- `plan_id INTEGER NOT NULL REFERENCES ministry_plans(id) ON DELETE CASCADE`
- `item_name VARCHAR(200) NOT NULL`
- `quantity VARCHAR(60) DEFAULT '1'`
- `status VARCHAR(20) NOT NULL DEFAULT 'needed' CHECK (status IN ('needed', 'acquired', 'ready'))`
- `assigned_to VARCHAR(160) DEFAULT ''`
- `notes TEXT DEFAULT ''`
- `created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP`
- `updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP`

Indexes: `idx_ministry_plans_status`, `idx_ministry_plans_ministry_id`, partial unique `idx_ministry_plans_event_id_unique ON ministry_plans(event_id) WHERE event_id IS NOT NULL`, `idx_plan_tasks_plan_id`, `idx_plan_tasks_due_date`, `idx_plan_tasks_assignee_user_id`, `idx_plan_needs_plan_id`.

---

## 6. Lifecycle & Publish Workflow

1. **Create Plan (`planning`):** Admin or Coordinator creates a plan choosing **Event Plan** or **Ministry Plan**, ministry scope, target date, and optional existing event link.
2. **Prepare Tasks & Needs:** Add volunteer tasks (with assignee + due date) and needed supplies/items (`Needed` → `Acquired` → `Ready`).
3. **Publish (Coordinator / Admin):**
   - **Ministry Plan:** Clicking **Publish** transitions `status` from `planning` → `published`, records `published_at` and `published_by`, and logs an audit entry.
   - **Event Plan (not yet linked to an event):** Clicking **Publish** offers two clear choices in a confirmation modal:
     1. **Publish & Add to Church Calendar** (prompts for start/end time & location if not set, creates a real row in `events` + `event_ministries` inside a transaction, links `event_id`, and emits `events:changed` + `plans:changed`).
     2. **Publish Plan Only** (marks the plan `published` without creating a calendar event yet; can still be linked/published to Calendar later).
   - **Event Plan (already linked to an event):** Transitions `planning` → `published`.
4. **Track & Complete:** Tasks progress `To Do` → `In Progress` → `Done`; needs progress `Needed` → `Acquired` → `Ready`; plan progresses `Published` → `In Progress` → `Completed` (or `Archived`).
5. **Post-Publish Independence (*builder call*):** Once linked to or published as a Calendar event, subsequent edits to `ministry_plans` update only the plan (leaving the `events` record decoupled to avoid accidental calendar changes), and `DELETE /api/plans/:id` deletes only the plan—**never** deleting the linked Calendar event.

---

## 7. API & Real-Time Surface

Router mounted at `/api/plans` (authenticated via `authMiddleware`):
- `GET /api/plans` — Paginated/filtered list (`status`, `plan_type`, `ministry_id`, `event_id`, `search`) with task & need progress counts (`tasks_total`, `tasks_done`, `needs_total`, `needs_ready`).
- `GET /api/plans/upcoming-tasks` — Upcoming incomplete tasks across visible plans ordered by `due_date ASC NULLS LAST` (for the top Upcoming Tasks strip / Volunteer view).
- `GET /api/plans/:id` — Full plan detail with `tasks[]` and `needs[]`.
- `POST /api/plans` — Create plan (Admin/Pastor/Coordinator).
- `PATCH /api/plans/:id` — Update plan details or status (Admin/Pastor/Coordinator).
- `POST /api/plans/:id/publish` — Publish plan (optionally creating & linking a Calendar `events` row atomically when `publish_to_calendar: true`).
- `DELETE /api/plans/:id` — Delete plan (Admin/Pastor/Coordinator within scope).
- `POST /api/plans/:id/tasks`, `PATCH /api/plans/:id/tasks/:taskId`, `DELETE /api/plans/:id/tasks/:taskId` — Task CRUD (Volunteers may `PATCH` `status` only on tasks where `assignee_user_id === req.user.id`).
- `POST /api/plans/:id/needs`, `PATCH /api/plans/:id/needs/:needId`, `DELETE /api/plans/:id/needs/:needId` — Needs CRUD (Admin/Pastor/Coordinator).

Socket.IO event: `plans:changed` (plus `events:changed` when publishing to Calendar). All mutating endpoints write to `audit_logs`.

---

## 8. UI Layout & Text Sketch

### A. `Plans & Tasks` Page (`client/src/pages/PlansPage.tsx`)
```text
+-------------------------------------------------------------------------+
| [PageHeader] Plans & Tasks                          [+ New Plan] [Refr] |
+-------------------------------------------------------------------------+
| UPCOMING TASKS (Next 7–14 days across active plans)                     |
|  [ ] Sound system check · Youth Night · Assigned: Mark · Due Dec 12     |
|  [ ] Print handouts     · Kinder Prep · Assigned: Ana  · Due Dec 13     |
+-------------------------------------------------------------------------+
| Filters: [All] [Planning] [Published] [In Progress] [Completed]         |
|          [Type: All / Event / Ministry] [Ministry] [Search...]          |
+-------------------------------------------------------------------------+
| PLANS LIST (Cards / Table)                                              |
|  Youth Fellowship Night    [Event Plan] [Planning]   Tasks 2/5 Needs 1/3|
|  Kinder Room Materials     [Ministry]   [Published]  Tasks 3/4 Needs 4/4|
+-------------------------------------------------------------------------+
```
Clicking any plan opens a **Slide-over Plan Workspace Drawer** (matching the Planned Visits drawer pattern) with:
- Plan header (title, type badge, status pill, ministry, target date, **Publish** button when in `Planning`, **Copy for GC** & **Print** buttons)
- **Tasks tab/section:** Inline quick-add task (title, assignee picker from members/users or free text, due date), 1-click status cycle (`To Do` → `In Progress` → `Done`), delete.
- **Needs & Supplies tab/section:** Inline quick-add need (item, qty, assigned_to, notes), 1-click status cycle (`Needed` → `Acquired` → `Ready`), delete.

### B. `EventWorkspacePage` Integration
- Add a 3rd tab button **`Planning & tasks`** next to `Invitations & responses` and `Attendance & check-in`.
- If the event has a linked plan, render its Tasks & Needs panel directly; if not, offer a 1-click **`Create plan for this event`** button that creates an `event` plan pre-linked to `event.id`.

---

## 9. Left to the Builder

- Exact Tailwind utility classes and CSS tokens matching existing light/dark theme (`design-tokens.css`).
- Exact print stylesheet formatting for the Prep Sheet (`window.print()` or print window).
- Exact unit/integration test file structure in `server/src/routes/plans.test.ts`.
