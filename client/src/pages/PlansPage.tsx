import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight, Calendar, CalendarCheck, CheckCircle2, ClipboardList,
  Clock, Package, Plus, RefreshCw, Search, UserRound, X
} from "lucide-react";
import { api } from "../api";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useSocketEvent } from "../socket";
import { useDebouncedValue } from "../hooks/useListPagination";
import type { EventItem, MinistryPlan, PlanStatus, PlanType, UpcomingPlanTask, User } from "../types";
import { PageHeader } from "../components/common/PageHeader";
import { FilterPanel } from "../components/common/FilterPanel";
import { Button } from "../components/common/Button";
import { ModalPanel } from "../components/common/ModalPanel";
import { ViewportOverlay } from "../components/common/ViewportOverlay";
import { AttendanceTableSkeleton } from "../components/common/SkeletonLoader";
import { PlanWorkspace } from "../features/plans/PlanWorkspace";
import { LocationSearchPicker } from "../features/plans/LocationSearchPicker";
import "./plans.css";

const STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "All plans" },
  { value: "planning", label: "Planning" },
  { value: "published", label: "Published" },
  { value: "in_progress", label: "In Progress" },
  { value: "completed", label: "Completed" },
];

const STATUS_LABELS: Record<PlanStatus, string> = {
  planning: "Planning",
  published: "Published",
  in_progress: "In Progress",
  completed: "Completed",
  archived: "Archived",
};

function formatDate(date?: string | null): string {
  if (!date) return "TBD";
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime())) return date;
  return parsed.toLocaleDateString("en-PH", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
}

export const PlansPage: React.FC = () => {
  const { user, ministries, allowedMinistries, isRestricted } = useAuth();
  const { showToast } = useToast();

  const canCreate = ["Admin", "IT Admin", "Pastor", "Coordinator"].includes(user?.role_name || "");
  const availableMinistries = isRestricted ? allowedMinistries : ministries;

  const [plans, setPlans] = useState<MinistryPlan[]>([]);
  const [upcomingTasks, setUpcomingTasks] = useState<UpcomingPlanTask[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Filters
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [ministryFilter, setMinistryFilter] = useState("");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim(), 250);

  // Active drawer & create modal
  const [selectedPlanId, setSelectedPlanId] = useState<number | null>(null);
  const [completingTaskId, setCompletingTaskId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(creating);
  creatingRef.current = creating;
  const createModalRef = useRef<HTMLDivElement>(null);
  const createTriggerRef = useRef<HTMLElement | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newType, setNewType] = useState<PlanType>("event");
  const [newMinistryId, setNewMinistryId] = useState<string>(
    isRestricted && allowedMinistries.length > 0 ? String(allowedMinistries[0].id) : ""
  );
  const [newEventId, setNewEventId] = useState("");
  const [newTargetDate, setNewTargetDate] = useState("");
  const [newLocation, setNewLocation] = useState("");
  const [newDescription, setNewDescription] = useState("");

  useEffect(() => {
    if (isRestricted && !newMinistryId && allowedMinistries.length > 0) {
      setNewMinistryId(String(allowedMinistries[0].id));
    }
  }, [isRestricted, newMinistryId, allowedMinistries]);

  useEffect(() => {
    if (!createOpen) return;
    if (document.activeElement instanceof HTMLElement) {
      createTriggerRef.current = document.activeElement;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    createModalRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !creatingRef.current) setCreateOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
      if (createTriggerRef.current?.isConnected) createTriggerRef.current.focus({ preventScroll: true });
    };
  }, [createOpen]);

  const handleCloseDrawer = useCallback(() => setSelectedPlanId(null), []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [plansRes, upcomingRes] = await Promise.all([
        api.getPlans({
          status: statusFilter,
          plan_type: typeFilter,
          ministry_id: ministryFilter,
          search: debouncedSearch,
        }),
        api.getUpcomingPlanTasks(),
      ]);
      setPlans(plansRes.items || []);
      setUpcomingTasks(upcomingRes.items || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load plans & tasks.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, typeFilter, ministryFilter, debouncedSearch]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!canCreate) return;
    api.getUsers().then((res: any) => setUsers(Array.isArray(res) ? res : res?.items || [])).catch(() => {});
    api.getEvents({ upcoming: true }).then((res: any) => setEvents(Array.isArray(res) ? res : res?.items || [])).catch(() => {});
  }, [canCreate]);

  useSocketEvent("plans:changed", () => {
    void loadData();
  });

  const handleQuickCompleteTask = async (task: UpcomingPlanTask) => {
    if (completingTaskId === task.id) return;
    setCompletingTaskId(task.id);
    try {
      await api.updatePlanTask(task.plan_id, task.id, { status: "done" });
      showToast(`Marked "${task.title}" as done.`, "success");
      void loadData();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Unable to update task.", "error");
    } finally {
      setCompletingTaskId(null);
    }
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || creating) return;
    setCreating(true);
    try {
      const created = await api.createPlan({
        title: newTitle.trim(),
        plan_type: newType,
        ministry_id: newMinistryId ? Number(newMinistryId) : null,
        event_id: newType === "event" && newEventId ? Number(newEventId) : null,
        target_date: newTargetDate || null,
        location: newLocation.trim(),
        description: newDescription.trim(),
      });
      setCreateOpen(false);
      setNewTitle("");
      setNewDescription("");
      setNewTargetDate("");
      setNewLocation("");
      setNewEventId("");
      showToast("Plan created in Planning stage.", "success");
      await loadData();
      setSelectedPlanId(created.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to create plan.", "error");
    } finally {
      setCreating(false);
    }
  };

  const hasFilters = Boolean(statusFilter || typeFilter || ministryFilter || search.trim());
  const clearFilters = () => {
    setStatusFilter("");
    setTypeFilter("");
    setMinistryFilter("");
    setSearch("");
  };

  if (selectedPlanId !== null) {
    return (
      <section className="plans-page text-charcoal">
        <PlanWorkspace
          planId={selectedPlanId}
          users={users}
          onBack={handleCloseDrawer}
          onChanged={loadData}
          onDeleted={handleCloseDrawer}
        />
      </section>
    );
  }

  return (
    <section className="plans-page space-y-5 text-charcoal">
      <PageHeader
        icon={<ClipboardList />}
        title="Plans & Tasks"
        description="Coordinate upcoming event preparations, ministry initiatives, volunteer tasks, and needed supplies."
        meta={
          <span className="inline-flex items-center gap-1.5 text-xs text-muted">
            <Clock size={13} />
            {user?.role_name === "Volunteer" ? "Showing published ministry plans & your tasks" : "Planning to Publish workflow"}
          </span>
        }
        actions={
          <div className="flex items-center gap-2">
            <Button disabled={loading} onClick={() => void loadData()}>
              <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
              Refresh
            </Button>
            {canCreate && (
              <Button variant="primary" onClick={() => setCreateOpen(true)}>
                <Plus size={15} />
                New plan
              </Button>
            )}
          </div>
        }
      />

      {/* Upcoming Tasks Strip */}
      {upcomingTasks.length > 0 && (
        <section className="plan-upcoming-strip" aria-label="Upcoming volunteer tasks">
          <div className="plan-upcoming-header">
            <div className="flex items-center gap-2">
              <Clock size={15} className="text-indigo" aria-hidden="true" />
              <h2 className="text-xs font-semibold uppercase tracking-wider">
                Upcoming tasks ({upcomingTasks.length})
              </h2>
            </div>
            <span className="text-xs text-muted">Click any task to open its plan workspace</span>
          </div>
          <div className="divide-y divide-[var(--ui-border)]">
            {upcomingTasks.slice(0, 5).map((task) => {
              const isAssignedVolunteer =
                user?.role_name === "Volunteer" &&
                (task.assignee_user_id === user.id || Boolean(task.assignee_user_ids?.includes(user.id)));
              const canQuickDone = Boolean(task.can_manage) || isAssignedVolunteer;
              const isCompleting = completingTaskId === task.id;
              return (
                <div
                  key={task.id}
                  onClick={() => setSelectedPlanId(task.plan_id)}
                  className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[var(--ui-subtle)] transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{task.title}</span>
                      <span className="text-xs text-muted">· {task.plan_title}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted mt-0.5">
                      <span className="inline-flex items-center gap-1">
                        <UserRound size={12} />
                        {task.assignee_display}
                      </span>
                      {task.due_date && (
                        <span className="inline-flex items-center gap-1">
                          <Calendar size={12} />
                          Due {formatDate(task.due_date)}
                        </span>
                      )}
                      {task.ministry_name && <span>{task.ministry_name}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {canQuickDone && (
                      <Button
                        size="sm"
                        pending={isCompleting}
                        disabled={isCompleting}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleQuickCompleteTask(task);
                        }}
                      >
                        <CheckCircle2 size={13} />
                        Mark done
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Single-Box Filter Bar */}
      <FilterPanel
        title="Plan filters"
        summary={[
          statusFilter ? STATUS_LABELS[statusFilter as PlanStatus] : "All statuses",
          typeFilter ? (typeFilter === "event" ? "Event Plans" : "Ministry Plans") : "All types",
        ].join(" · ")}
        aria-label="Plan filters"
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter plans by status">
            {STATUS_OPTIONS.filter((opt) => user?.role_name !== "Volunteer" || opt.value !== "planning").map((opt) => (
              <button
                key={opt.value || "all"}
                type="button"
                aria-pressed={statusFilter === opt.value}
                onClick={() => setStatusFilter(opt.value)}
                className={`plan-filter-pill ${statusFilter === opt.value ? "is-active" : ""}`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-[1fr_160px_180px_auto] items-center">
            <div className="relative">
              <Search
                size={14}
                aria-hidden="true"
                className="text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                type="text"
                aria-label="Search plans"
                placeholder="Search plan title, description, or location..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="ui-input !pl-9 !pr-8"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-charcoal p-0.5 cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <select
              aria-label="Filter by plan type"
              className="ui-input"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
            >
              <option value="">All types</option>
              <option value="event">Event Plans</option>
              <option value="ministry">Ministry Plans</option>
            </select>

            <select
              aria-label="Filter by ministry"
              className="ui-input"
              value={ministryFilter}
              onChange={(e) => setMinistryFilter(e.target.value)}
            >
              <option value="">All ministries</option>
              <option value="church_wide">Church-wide</option>
              {ministries.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {m.name}
                </option>
              ))}
            </select>

            {hasFilters && (
              <Button size="sm" onClick={clearFilters}>
                <X size={14} />
                Clear
              </Button>
            )}
          </div>
        </div>
      </FilterPanel>

      {/* Plans List */}
      {error ? (
        <div role="alert" className="plan-panel p-5">
          <p className="text-rose-600 text-sm">{error}</p>
          <Button className="mt-3" onClick={() => void loadData()}>
            Retry
          </Button>
        </div>
      ) : loading ? (
        <AttendanceTableSkeleton columns={6} showAvatar={false} showDirectoryHeader={false} />
      ) : (
        <section className="plan-panel overflow-hidden" aria-label="Ministry and event plans">
          <div className="px-5 py-3.5 border-b border-[var(--ui-border)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ClipboardList size={16} className="text-indigo" aria-hidden="true" />
              <h2 className="text-sm font-semibold">Plans ({plans.length})</h2>
            </div>
            <span className="text-xs text-muted">Select a plan to manage tasks, supplies, or publish</span>
          </div>

          {plans.length === 0 ? (
            <div className="text-center py-12 px-5 space-y-3">
              <h3 className="font-semibold text-sm">No plans match these filters.</h3>
              <p className="text-xs text-muted">
                {hasFilters
                  ? "Try clearing your filters or search term."
                  : "Create an Event Plan or Ministry Plan to start coordinating volunteer tasks and supplies."}
              </p>
              <div className="flex justify-center gap-2">
                {hasFilters && <Button onClick={clearFilters}>Clear filters</Button>}
                {canCreate && (
                  <Button variant="primary" onClick={() => setCreateOpen(true)}>
                    <Plus size={14} />
                    Create first plan
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="plan-table w-full text-sm text-left min-w-[760px]">
                <thead>
                  <tr>
                    <th>Plan</th>
                    <th>Ministry</th>
                    <th>Target Date</th>
                    <th>Progress</th>
                    <th>Status</th>
                    <th className="text-right">Workspace</th>
                  </tr>
                </thead>
                <tbody>
                  {plans.map((p) => {
                    const taskPct = p.tasks_total ? Math.round((p.tasks_done / p.tasks_total) * 100) : 0;
                    return (
                      <tr
                        key={p.id}
                        onClick={() => setSelectedPlanId(p.id)}
                        className={selectedPlanId === p.id ? "is-selected" : ""}
                      >
                        <td>
                          <div className="space-y-1 max-w-xs">
                            <p className="font-semibold break-words">{p.title}</p>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="plan-type-pill">
                                {p.plan_type === "event" ? "Event Plan" : "Ministry Plan"}
                              </span>
                              {p.event_id && (
                                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium">
                                  <CalendarCheck size={12} />
                                  On Calendar
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="text-xs">{p.ministry_name || "Church-wide"}</td>
                        <td className="text-xs whitespace-nowrap">{formatDate(p.target_date)}</td>
                        <td>
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 text-xs text-muted">
                              <span>Tasks {p.tasks_done}/{p.tasks_total}</span>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1">
                                <Package size={11} />
                                {p.needs_ready}/{p.needs_total}
                              </span>
                            </div>
                            <div className="plan-progress-track">
                              <div
                                className={`plan-progress-fill ${p.tasks_total > 0 && p.tasks_done === p.tasks_total ? "is-complete" : ""}`}
                                style={{ width: `${taskPct}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className={`plan-badge plan-badge--${p.status}`}>
                            {STATUS_LABELS[p.status]}
                          </span>
                        </td>
                        <td className="text-right">
                          <Button
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedPlanId(p.id);
                            }}
                          >
                            Open
                            <ArrowUpRight size={13} />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Create Plan Modal */}
      {createOpen && (
        <ViewportOverlay
          className="z-[100] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !creating) setCreateOpen(false);
          }}
        >
          <ModalPanel
            ref={createModalRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Create new plan"
            className="w-full max-w-lg rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-surface)] p-6 space-y-4 shadow-2xl outline-none"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">Create new plan</h2>
                <p className="text-xs text-muted mt-0.5">
                  Starts in Planning stage. Publish when ready for volunteers or the Church Calendar.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                className="ui-button ui-button--secondary ui-button--icon"
                onClick={() => !creating && setCreateOpen(false)}
              >
                <X size={17} />
              </button>
            </div>

            <form onSubmit={handleCreatePlan} className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                {(["event", "ministry"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={newType === t}
                    onClick={() => setNewType(t)}
                    className={`p-3 rounded-xl border text-left text-xs transition-all cursor-pointer ${
                      newType === t
                        ? "plan-type-btn--active font-semibold"
                        : "border-[var(--ui-border)] hover:bg-[var(--ui-subtle)]"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold">
                      {t === "event" ? <Calendar size={14} /> : <ClipboardList size={14} />}
                      {t === "event" ? "Event Plan" : "Ministry Plan"}
                    </div>
                    <p className="text-[11px] text-muted mt-1 font-normal">
                      {t === "event"
                        ? "Can be linked or published to Church Calendar"
                        : "Standalone ministry project (no calendar event)"}
                    </p>
                  </button>
                ))}
              </div>

              <label className="block ui-field">
                Plan title *
                <input
                  type="text"
                  required
                  maxLength={200}
                  placeholder={newType === "event" ? "e.g. Youth Fellowship Night 2026" : "e.g. Kinder Teaching Materials Prep"}
                  className="ui-input mt-1"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                />
              </label>

              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block ui-field">
                  Ministry scope
                  <select
                    className="ui-input mt-1"
                    value={newMinistryId}
                    onChange={(e) => setNewMinistryId(e.target.value)}
                  >
                    {!isRestricted && <option value="">Church-wide</option>}
                    {availableMinistries.map((m) => (
                      <option key={m.id} value={String(m.id)}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block ui-field">
                  Target date
                  <input
                    type="date"
                    className="ui-input mt-1"
                    value={newTargetDate}
                    onChange={(e) => setNewTargetDate(e.target.value)}
                  />
                </label>
              </div>

              {newType === "event" && events.length > 0 && (
                <label className="block ui-field">
                  Link to existing Calendar event (optional)
                  <select
                    className="ui-input mt-1"
                    value={newEventId}
                    onChange={(e) => setNewEventId(e.target.value)}
                  >
                    <option value="">Not linked yet (publish to Calendar later)</option>
                    {events.map((ev) => (
                      <option key={ev.id} value={String(ev.id)}>
                        {ev.title} ({ev.start_time.slice(0, 10)})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="block ui-field">
                <span>Location (optional)</span>
                <LocationSearchPicker
                  className="mt-1"
                  value={newLocation}
                  onChange={setNewLocation}
                />
              </div>

              <label className="block ui-field">
                Notes / goals (optional)
                <textarea
                  rows={3}
                  maxLength={4000}
                  placeholder="Briefly outline what this plan covers..."
                  className="ui-input mt-1"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" disabled={creating} onClick={() => setCreateOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" pending={creating} disabled={!newTitle.trim()}>
                  <Plus size={14} />
                  Create plan
                </Button>
              </div>
            </form>
          </ModalPanel>
        </ViewportOverlay>
      )}
    </section>
  );
};
