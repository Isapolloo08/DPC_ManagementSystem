# Ministry & Event Plans Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the **Plans & Tasks** feature for Admins, Pastors, Coordinators, and LAN Volunteers to plan both Event Plans (with Coordinator Publish-to-Calendar) and Ministry-only Plans, manage volunteer tasks and needed supplies, and share prep checklists via Copy-for-GC or Print.

**Architecture:** Three PostgreSQL tables (`ministry_plans`, `plan_tasks`, `plan_needs`) in migration `029_ministry_event_plans.sql` behind an Express router (`/api/plans`) with role + ministry RBAC, transactional Publish-to-Calendar, audit logging, and `plans:changed` Socket.IO broadcasts. On the frontend, a dedicated `PlansPage` with an Upcoming Tasks strip, 1-click status filters, and a slide-over `PlanDrawer` (matching the Planned Visits drawer craft), plus a linked `Planning & tasks` tab inside `EventWorkspacePage`.

**Tech Stack:** Node.js, Express, TypeScript, PostgreSQL (`pg`), Socket.IO, React 18, Tailwind CSS, `design-tokens.css`, Lucide React, Node `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-07-ministry-event-plans-design.md`

## Global Constraints

- **Offline / LAN-first:** Zero external API dependencies; must work offline on LAN.
- **Ministry Scope:** Single ministry (`ministry_id`) or Church-wide (`ministry_id IS NULL`) per plan.
- **Event ↔ Plan Link:** Strictly 1-to-1 via partial unique index `UNIQUE (event_id) WHERE event_id IS NOT NULL`.
- **Post-Publish Independence:** Editing or deleting a plan never mutates or deletes its linked Calendar `events` row.
- **RBAC:**
  - `Admin`, `IT Admin`, `Pastor`: Full access across all ministries.
  - `Coordinator`: Create/edit/publish/delete in assigned `allowedMinistries` (and plans they created); read-only on other Church-wide plans.
  - `Volunteer`: Read-only on published (`published`, `in_progress`, `completed`) plans in their assigned ministries or where they have an assigned task; may `PATCH` only `status` on tasks where `assignee_user_id === req.user.id`.
  - `Member` / `Leader`: No `Plans & Tasks` navigation access in v1.
- **Frontend Craft:** Use `design-tokens.css` variables (full light & dark mode), zero card-in-card nesting, no decorative AI sparkles/gradients, accessible landmarks, `:focus-visible` rings, and focus-managed slide-over drawer with body scroll lock.

## Review Focus

1. **Coordinator cross-ministry isolation:** A Coordinator for Youth must receive `403` when attempting to create, edit, publish, delete, or add tasks/needs to a Kinder-scoped plan.
2. **Volunteer mutation boundary:** A Volunteer must receive `403` if attempting to edit a task's title/assignee, update a task assigned to another user, or edit needs/plan metadata—while succeeding (`200`) when toggling `status` on their own assigned task.
3. **Duplicate Event link (`409`):** Linking a second plan to an already-linked `event_id` (or publishing an already-linked plan to Calendar a second time) must return `409 Conflict`, never a raw `500` Postgres constraint error.
4. **Publish-to-Calendar atomicity & validation:** Publishing an Event Plan with `publish_to_calendar: true` without valid `start_time` must return `400` without flipping the plan to `published`; when valid, it inserts into `events` + `event_ministries` and updates `ministry_plans` in one transaction.
5. **Independent delete safety:** `DELETE /api/plans/:id` on a published plan linked to a Calendar event must delete only the plan (and cascade its tasks/needs) while leaving the `events` row untouched.

---

## File Structure

- **Create:** `server/src/db/migrations/029_ministry_event_plans.sql` — Idempotent DDL for `ministry_plans`, `plan_tasks`, `plan_needs`, and indexes.
- **Modify:** `server/src/db/schema.ts` — Load and execute `029_ministry_event_plans.sql` inside `initSchema()`.
- **Create:** `server/src/routes/plans.ts` — Express router for `/api/plans` (RBAC helpers, CRUD, upcoming tasks, transactional publish-to-calendar, tasks & needs endpoints, audit logs, Socket.IO events).
- **Modify:** `server/src/index.ts` — Mount `plansRouter` at `/api/plans`.
- **Create:** `server/src/routes/plans.test.ts` — Validation, RBAC boundary, and publish-to-calendar tests.
- **Modify:** `client/src/types.ts` — Add `MinistryPlan`, `PlanTask`, `PlanNeed`, `PlanDetail`, `UpcomingPlanTask` interfaces.
- **Modify:** `client/src/api.ts` — Add `api.getPlans`, `api.getUpcomingPlanTasks`, `api.getPlan`, `api.createPlan`, `api.updatePlan`, `api.publishPlan`, `api.deletePlan`, `api.createPlanTask`, `api.updatePlanTask`, `api.deletePlanTask`, `api.createPlanNeed`, `api.updatePlanNeed`, `api.deletePlanNeed`.
- **Modify:** `client/src/services/operationActivity.ts` — Add `"plans": "Loading plans & tasks…"` and publish label.
- **Create:** `client/src/features/plans/planShare.ts` — Pure helpers to format a plan into clean plain text (Copy for Messenger/GC) and printable HTML prep sheet.
- **Create:** `client/src/features/plans/PlanDrawer.tsx` — Focus-managed slide-over workspace drawer (Overview, Publish-to-Calendar modal/panel, Volunteer Tasks CRUD, Needs & Supplies CRUD, Copy/Print actions).
- **Create:** `client/src/pages/plans.css` — Token-based light/dark styles for `PlansPage`, Upcoming Tasks strip, status/type pills, and `PlanDrawer`.
- **Create:** `client/src/pages/PlansPage.tsx` — Dedicated Plans & Tasks page (PageHeader, Upcoming Tasks strip, single-box filter toolbar with 1-click status pills, Plans list, New Plan modal, and `PlanDrawer`).
- **Modify:** `client/src/pages/EventWorkspacePage.tsx` — Add 3rd tab `Planning & tasks` showing the event's linked plan (or 1-click "Create plan for this event").
- **Modify:** `client/src/components/layout/Sidebar.tsx`, `client/src/components/layout/Navbar.tsx`, `client/src/App.tsx` — Register `"plans"` nav tab for Admin, IT Admin, Pastor, Coordinator, and Volunteer.

---

### Task 1: Database Migration (`029_ministry_event_plans.sql`) & Schema Wiring

**Files:**
- Create: `server/src/db/migrations/029_ministry_event_plans.sql`
- Modify: `server/src/db/schema.ts:965-975`

**Interfaces:**
- Produces: PostgreSQL tables `ministry_plans`, `plan_tasks`, `plan_needs` with partial unique index `idx_ministry_plans_event_id_unique`.

- [ ] **Step 1: Create `server/src/db/migrations/029_ministry_event_plans.sql`**
  Define `ministry_plans`, `plan_tasks`, and `plan_needs` with exact columns, `CHECK` constraints (`plan_type IN ('event','ministry')`, `ministry_plans.status IN ('planning','published','in_progress','completed','archived')`, `plan_tasks.status IN ('todo','in_progress','done')`, `plan_needs.status IN ('needed','acquired','ready')`), `ON DELETE CASCADE` from tasks/needs to `ministry_plans`, `ON DELETE SET NULL` on `event_id`/`ministry_id`/`user_id`/`member_id`, and all indexes including `CREATE UNIQUE INDEX IF NOT EXISTS idx_ministry_plans_event_id_unique ON ministry_plans(event_id) WHERE event_id IS NOT NULL`.
- [ ] **Step 2: Wire migration `029` in `server/src/db/schema.ts`**
  Load `getMigrationFilePath('029_ministry_event_plans.sql')` right after `028_event_attendance_ministry_sessions.sql` in `initSchema()` and execute via `db.exec(...)`.
- [ ] **Step 3: Verify server TypeScript build copies migration**
  Run: `npm run build:server`
  Expected: Exit code `0`, and `server/dist/db/migrations/029_ministry_event_plans.sql` exists.

---

### Task 2: Plans & Tasks Express API (`/api/plans`) + Tests

**Files:**
- Create: `server/src/routes/plans.ts`
- Modify: `server/src/index.ts`
- Create: `server/src/routes/plans.test.ts`

**Interfaces:**
- Consumes: `db` (`server/src/db/schema.ts`), `authMiddleware`, `AuthRequest`, `logAuditAction` (`server/src/middleware/auth.ts`), `emitRealtimeEvent` (`server/src/socket.ts`), `saveEventMinistries` (`server/src/utils/eventMinistries.ts`).
- Produces: `plansRouter` mounted at `/api/plans` exposing:
  - `GET /api/plans`
  - `GET /api/plans/upcoming-tasks`
  - `GET /api/plans/:id`
  - `POST /api/plans`
  - `PATCH /api/plans/:id`
  - `POST /api/plans/:id/publish`
  - `DELETE /api/plans/:id`
  - `POST /api/plans/:id/tasks`, `PATCH /api/plans/:id/tasks/:taskId`, `DELETE /api/plans/:id/tasks/:taskId`
  - `POST /api/plans/:id/needs`, `PATCH /api/plans/:id/needs/:needId`, `DELETE /api/plans/:id/needs/:needId`
  - Pure exported validators: `validatePlanInput`, `validateTaskInput`, `validateNeedInput`, `canManagePlan`, `canViewPlan`, `canVolunteerUpdateTask`.

- [ ] **Step 1: Write failing unit tests in `server/src/routes/plans.test.ts`**
  Cover all 5 Review Focus cases + validators:
  - `validatePlanInput` rejects invalid `plan_type`, empty `title`, invalid `target_date`.
  - `canManagePlan` allows Admin/IT Admin/Pastor everywhere, allows Coordinator only for assigned `ministry_ids` (or plans they created), denies Coordinator on unassigned ministry, denies Volunteer.
  - `canViewPlan` allows Volunteer only on published plans (`published`, `in_progress`, `completed`) in their assigned ministry or with an assigned task; denies Volunteer on `planning` drafts.
  - `canVolunteerUpdateTask` allows Volunteer only when `task.assignee_user_id === user.id` and only for `status` field changes.
  - Publish-to-calendar validation rejects missing/invalid `start_time` when `publish_to_calendar: true`.
- [ ] **Step 2: Run tests to confirm failure**
  Run: `npm --prefix server run build && node --test server/dist/routes/plans.test.js`
  Expected: FAIL (module `./plans` not found).
- [ ] **Step 3: Implement `server/src/routes/plans.ts` and mount in `server/src/index.ts`**
  - Implement exported pure validators & RBAC helpers.
  - Implement all endpoints with parameterized SQL, `23505` unique violation mapped to `409 Conflict` for duplicate `event_id`, atomic `db.transaction` in `POST /api/plans/:id/publish` (creating `events` + `event_ministries` when `publish_to_calendar: true` and emitting `events:changed` + `plans:changed`), and `logAuditAction` on mutations.
  - Mount `app.use("/api/plans", plansRouter);` in `server/src/index.ts`.
- [ ] **Step 4: Run server build & tests**
  Run: `npm --prefix server run build && node --test server/dist/routes/plans.test.js`
  Expected: Exit code `0`, all tests pass.

---

### Task 3: Client Types, API Methods & Activity Labels

**Files:**
- Modify: `client/src/types.ts`
- Modify: `client/src/api.ts`
- Modify: `client/src/services/operationActivity.ts`

**Interfaces:**
- Consumes: `/api/plans` REST contract from Task 2.
- Produces: Types `PlanType`, `PlanStatus`, `PlanTaskStatus`, `PlanNeedStatus`, `MinistryPlan`, `PlanTask`, `PlanNeed`, `PlanDetail`, `UpcomingPlanTask`, and `api.*Plan*` methods.

- [ ] **Step 1: Add plan interfaces to `client/src/types.ts`**
- [ ] **Step 2: Add plan API methods to `client/src/api.ts`**
- [ ] **Step 3: Add `"plans"` read label and `/plans/.../publish` write label to `client/src/services/operationActivity.ts`**
- [ ] **Step 4: Verify client TypeScript compiles**
  Run: `.\client\node_modules\.bin\tsc.cmd -p client\tsconfig.json --noEmit`
  Expected: Exit code `0`.

---

### Task 4: Frontend `PlansPage`, `PlanDrawer`, Share/Print Helpers & CSS

**Files:**
- Create: `client/src/features/plans/planShare.ts`
- Create: `client/src/features/plans/PlanDrawer.tsx`
- Create: `client/src/pages/plans.css`
- Create: `client/src/pages/PlansPage.tsx`

**Interfaces:**
- Consumes: `api.*Plan*`, `MinistryPlan`, `PlanDetail`, `UpcomingPlanTask`, `PageHeader`, `FilterPanel`, `Button`, `ViewportOverlay`, `useAuth`, `useToast`, `useSocketEvent`.
- Produces: `PlansPage`, `PlanDrawer`, `formatPlanForChat(plan: PlanDetail): string`, `printPlanSheet(plan: PlanDetail): void`.

- [ ] **Step 1: Create `client/src/features/plans/planShare.ts`**
  - `formatPlanForChat(plan)` produces a clean, readable plain-text checklist (Plan title, Date/Location, Volunteer Tasks with `[x]`/`[ ]`, Needs & Supplies with status) ready for 1-click clipboard copy to Messenger/GC.
  - `printPlanSheet(plan)` opens a clean printable HTML window with church navy header, tasks table, and needs checklist (safe HTML escaping, no `<img>` or external assets).
- [ ] **Step 2: Create `client/src/pages/plans.css`**
  - Clean token-based light/dark styles (`--ui-surface`, `--ui-border`, `--ui-subtle`, `--navy`, `--gold`) matching `plannedVisits.css`: no card-in-card nesting, crisp 1-click status pills with `:focus-visible`, subtle progress bars, and focus-managed slide-over drawer.
- [ ] **Step 3: Create `client/src/features/plans/PlanDrawer.tsx`**
  - Slide-over right-side drawer (`ViewportOverlay`, `tabIndex={-1}`, Escape/backdrop close, body scroll lock, focus restore).
  - Header with Plan Type badge (`Event Plan` / `Ministry Plan`), Status pill, Ministry badge, **Publish** button (opens inline Publish confirmation panel with `Publish & Add to Church Calendar` vs `Publish Plan Only` for unlinked Event Plans), **Copy for GC**, and **Print**.
  - **Volunteer Tasks** section: inline quick-add (title, assignee picker from church users/members or custom volunteer name, due date), 1-click status cycle (`To Do` → `In Progress` → `Done`), delete. Volunteers see status toggle enabled only on their own assigned tasks.
  - **Needs & Supplies** section: inline quick-add (item, qty, assigned_to, notes), 1-click status cycle (`Needed` → `Acquired` → `Ready`), delete.
- [ ] **Step 4: Create `client/src/pages/PlansPage.tsx`**
  - `PageHeader` with `+ New Plan` primary CTA and `Refresh`.
  - Compact **Upcoming Tasks** strip showing the next upcoming incomplete tasks across plans (clickable to jump straight into the owning plan drawer, or 1-click check off for Volunteers).
  - Single-box `FilterPanel` with 1-click status pills (`All`, `Planning`, `Published`, `In Progress`, `Completed`), type filter (`All / Event / Ministry`), ministry dropdown, search input, and conditional `Clear filters`.
  - Clean Plans ledger with task/need progress bars (`Tasks 2/5 · Needs 1/3`), target date, ministry tag, linked Calendar badge, and clickable rows opening `PlanDrawer`.
  - Create/Edit Plan modal (`ModalPanel`) with Title, Type (`Event Plan` / `Ministry Plan`), Ministry (single or Church-wide), Target Date, Location, Description, and optional Link to Existing Event picker.
  - Real-time `useSocketEvent('plans:changed', ...)` auto-refresh.

---

### Task 5: Navigation, `EventWorkspacePage` Tab Integration & Full Verification

**Files:**
- Modify: `client/src/components/layout/Sidebar.tsx`
- Modify: `client/src/components/layout/Navbar.tsx`
- Modify: `client/src/App.tsx`
- Modify: `client/src/pages/EventWorkspacePage.tsx`

**Interfaces:**
- Consumes: `PlansPage`, `PlanDrawer`, `api.getPlans({ event_id })`, `api.createPlan`.

- [ ] **Step 1: Register `"plans"` in `Sidebar.tsx`, `Navbar.tsx`, and `App.tsx`**
  - Add `"plans"` to `NavTab`, `NAVIGATION_ORDER` (right next to `events` / `sundaycycle`), and nav lists for Admin, IT Admin, Pastor, Coordinator, and Volunteer (`ClipboardList` icon, label `"Plans & Tasks"`).
  - Add `"plans"` title/subtitle in `Navbar.tsx` and route case + `isTabAllowedForRole` in `App.tsx`.
- [ ] **Step 2: Add `Planning & tasks` 3rd tab in `EventWorkspacePage.tsx`**
  - Add 3rd tab button `Planning & tasks`.
  - Fetch `api.getPlans({ event_id: event.id })`: if a linked plan exists, show its inline Tasks & Needs summary + **Open Full Plan Workspace** button (opens `PlanDrawer`); if none exists and user can manage, show a clean empty state with a 1-click **Create plan for this event** button.
- [ ] **Step 3: Full Build & Test Verification (`verification-before-completion`)**
  - Run: `npm run build`
  - Run: `node --test server/dist/routes/plans.test.js server/dist/routes/plannedVisits.test.js server/dist/services/emailDelivery.test.js`
  - Expected: Exit code `0`, 0 TypeScript/Vite errors, all tests pass.
