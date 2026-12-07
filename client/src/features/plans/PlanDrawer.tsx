import React, { useEffect, useRef, useState } from "react";
import {
  Calendar, CalendarCheck, CheckCircle2, ClipboardList, Copy, MapPin,
  Package, Plus, Printer, Send, Trash2, UserRound, X
} from "lucide-react";
import { api } from "../../api";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import type { PlanDetail, PlanNeedStatus, PlanStatus, PlanTaskStatus, User } from "../../types";
import { Button } from "../../components/common/Button";
import { ViewportOverlay } from "../../components/common/ViewportOverlay";
import { ListSkeleton } from "../../components/common/SkeletonLoader";
import { formatPlanForChat, printPlanSheet } from "./planShare";

interface PlanDrawerProps {
  planId: number | null;
  users: User[];
  onClose: () => void;
  onChanged: () => void;
}

const NEXT_TASK_STATUS: Record<PlanTaskStatus, PlanTaskStatus> = {
  todo: "in_progress",
  in_progress: "done",
  done: "todo",
};

const NEXT_NEED_STATUS: Record<PlanNeedStatus, PlanNeedStatus> = {
  needed: "acquired",
  acquired: "ready",
  ready: "needed",
};

const STATUS_LABELS: Record<PlanStatus, string> = {
  planning: "Planning",
  published: "Published",
  in_progress: "In Progress",
  completed: "Completed",
  archived: "Archived",
};

function formatDate(date?: string | null): string {
  if (!date) return "No target date";
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime())) return date;
  return parsed.toLocaleDateString("en-PH", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
}

export const PlanDrawer: React.FC<PlanDrawerProps> = ({ planId, users, onClose, onChanged }) => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [plan, setPlan] = useState<PlanDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [activeSection, setActiveSection] = useState<"tasks" | "needs">("tasks");
  const [busy, setBusy] = useState(false);

  // Publish panel state
  const [publishPanelOpen, setPublishPanelOpen] = useState(false);
  const [publishToCalendar, setPublishToCalendar] = useState(true);
  const [pubStart, setPubStart] = useState("");
  const [pubEnd, setPubEnd] = useState("");
  const [pubLocation, setPubLocation] = useState("");

  // Quick-add task state
  const [taskTitle, setTaskTitle] = useState("");
  const [taskAssigneeUserId, setTaskAssigneeUserId] = useState("");
  const [taskAssigneeName, setTaskAssigneeName] = useState("");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [taskNotes, setTaskNotes] = useState("");

  // Quick-add need state
  const [needName, setNeedName] = useState("");
  const [needQty, setNeedQty] = useState("1");
  const [needAssignedTo, setNeedAssignedTo] = useState("");
  const [needNotes, setNeedNotes] = useState("");

  const drawerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const busyRef = useRef(busy);
  const onCloseRef = useRef(onClose);
  busyRef.current = busy;
  onCloseRef.current = onClose;

  const loadPlan = async (id: number) => {
    setLoading(true);
    setError("");
    try {
      const detail = await api.getPlan(id);
      setPlan(detail);
      setPubLocation(detail.location || "");
      if (detail.target_date) {
        setPubStart(`${detail.target_date}T09:00`);
        setPubEnd(`${detail.target_date}T12:00`);
      } else {
        setPubStart("");
        setPubEnd("");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load plan.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setPublishPanelOpen(false);
    setActiveSection("tasks");
    setPubStart("");
    setPubEnd("");
    setPubLocation("");
    setTaskTitle("");
    setTaskAssigneeUserId("");
    setTaskAssigneeName("");
    setTaskDueDate("");
    setTaskNotes("");
    setNeedName("");
    setNeedQty("1");
    setNeedAssignedTo("");
    setNeedNotes("");
    if (!planId) {
      setPlan(null);
      return;
    }
    if (document.activeElement instanceof HTMLElement) {
      triggerRef.current = document.activeElement;
    }
    void loadPlan(planId);
  }, [planId]);

  useEffect(() => {
    if (!planId) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    drawerRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyRef.current) onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
      if (triggerRef.current?.isConnected) triggerRef.current.focus({ preventScroll: true });
    };
  }, [planId]);

  if (!planId) return null;

  const canManage = Boolean(plan?.can_manage);

  const handleCopyForChat = async () => {
    if (!plan) return;
    try {
      await navigator.clipboard.writeText(formatPlanForChat(plan));
      showToast("Plan checklist copied for Messenger / group chat.", "success");
    } catch {
      showToast("Could not access clipboard.", "error");
    }
  };

  const handlePrint = () => {
    if (!plan) return;
    if (!printPlanSheet(plan)) {
      showToast("Allow pop-ups to open the printable prep sheet.", "warning");
    }
  };

  const handleStatusChange = async (nextStatus: PlanStatus) => {
    if (!plan || !canManage || busy) return;
    setBusy(true);
    try {
      await api.updatePlan(plan.id, { status: nextStatus });
      await loadPlan(plan.id);
      onChanged();
      showToast(`Plan status updated to ${STATUS_LABELS[nextStatus]}.`, "success");
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Failed to update status.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plan || !canManage || busy) return;
    const shouldCreateEvent = plan.plan_type === "event" && !plan.event_id && publishToCalendar;
    if (shouldCreateEvent && !pubStart) {
      showToast("Choose a start date & time to publish to the Church Calendar.", "warning");
      return;
    }
    setBusy(true);
    try {
      await api.publishPlan(plan.id, {
        publish_to_calendar: shouldCreateEvent,
        ...(shouldCreateEvent
          ? {
              start_time: new Date(pubStart).toISOString(),
              end_time: pubEnd ? new Date(pubEnd).toISOString() : null,
              location: pubLocation.trim(),
            }
          : {}),
      });
      setPublishPanelOpen(false);
      await loadPlan(plan.id);
      onChanged();
      showToast(
        shouldCreateEvent
          ? "Plan published and added to the Church Calendar!"
          : "Plan published!",
        "success"
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to publish plan.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePlan = async () => {
    if (!plan || !canManage || busy) return;
    const ok = window.confirm(
      plan.event_id
        ? `Delete plan "${plan.title}"? Its tasks and supply list will be removed. The linked Calendar event will NOT be deleted.`
        : `Delete plan "${plan.title}" and all its tasks and needs?`
    );
    if (!ok) return;
    setBusy(true);
    try {
      await api.deletePlan(plan.id);
      onChanged();
      onClose();
      showToast("Plan deleted.", "success");
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Unable to delete plan.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plan || !canManage || !taskTitle.trim() || busy) return;
    setBusy(true);
    try {
      const selectedUser = users.find((u) => String(u.id) === taskAssigneeUserId);
      await api.createPlanTask(plan.id, {
        title: taskTitle.trim(),
        assignee_user_id: selectedUser ? selectedUser.id : null,
        assignee_name: taskAssigneeName.trim() || selectedUser?.name || "",
        due_date: taskDueDate || null,
        notes: taskNotes.trim(),
      });
      setTaskTitle("");
      setTaskAssigneeUserId("");
      setTaskAssigneeName("");
      setTaskDueDate("");
      setTaskNotes("");
      await loadPlan(plan.id);
      onChanged();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to add task.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleCycleTaskStatus = async (taskId: number, current: PlanTaskStatus) => {
    if (!plan || busy) return;
    setBusy(true);
    try {
      await api.updatePlanTask(plan.id, taskId, { status: NEXT_TASK_STATUS[current] });
      await loadPlan(plan.id);
      onChanged();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to update task.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTask = async (taskId: number) => {
    if (!plan || !canManage || busy) return;
    setBusy(true);
    try {
      await api.deletePlanTask(plan.id, taskId);
      await loadPlan(plan.id);
      onChanged();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to remove task.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleAddNeed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plan || !canManage || !needName.trim() || busy) return;
    setBusy(true);
    try {
      await api.createPlanNeed(plan.id, {
        item_name: needName.trim(),
        quantity: needQty.trim() || "1",
        assigned_to: needAssignedTo.trim(),
        notes: needNotes.trim(),
      });
      setNeedName("");
      setNeedQty("1");
      setNeedAssignedTo("");
      setNeedNotes("");
      await loadPlan(plan.id);
      onChanged();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to add supply need.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleCycleNeedStatus = async (needId: number, current: PlanNeedStatus) => {
    if (!plan || !canManage || busy) return;
    setBusy(true);
    try {
      await api.updatePlanNeed(plan.id, needId, { status: NEXT_NEED_STATUS[current] });
      await loadPlan(plan.id);
      onChanged();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to update supply item.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteNeed = async (needId: number) => {
    if (!plan || !canManage || busy) return;
    setBusy(true);
    try {
      await api.deletePlanNeed(plan.id, needId);
      await loadPlan(plan.id);
      onChanged();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to remove supply item.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ViewportOverlay
      className="z-[90] bg-slate-950/45 backdrop-blur-[2px] flex justify-end"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <section
        ref={drawerRef}
        tabIndex={-1}
        aria-label="Plan workspace"
        className="plan-drawer w-full max-w-2xl h-full overflow-y-auto p-6 space-y-6 focus:outline-none"
      >
        {loading && !plan ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">Loading plan…</p>
              <button
                type="button"
                aria-label="Close plan workspace"
                className="ui-button ui-button--secondary ui-button--icon"
                onClick={onClose}
              >
                <X size={17} />
              </button>
            </div>
            <ListSkeleton count={4} label="Loading plan details..." />
          </div>
        ) : error && !plan ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Plan workspace</h2>
              <button
                type="button"
                aria-label="Close plan workspace"
                className="ui-button ui-button--secondary ui-button--icon"
                onClick={onClose}
              >
                <X size={17} />
              </button>
            </div>
            <p role="alert" className="text-rose-600 text-sm">{error}</p>
          </div>
        ) : plan ? (
          <>
            {/* Drawer Header */}
            <div className="flex items-start justify-between gap-4 border-b border-[var(--ui-border)] pb-5">
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="plan-type-pill">
                    {plan.plan_type === "event" ? <Calendar size={12} /> : <ClipboardList size={12} />}
                    {plan.plan_type === "event" ? "Event Plan" : "Ministry Plan"}
                  </span>
                  <span className={`plan-badge plan-badge--${plan.status}`}>
                    {STATUS_LABELS[plan.status]}
                  </span>
                  <span className="text-xs text-muted">
                    {plan.ministry_name ? `${plan.ministry_name} Ministry` : "Church-wide"}
                  </span>
                </div>
                <h2 className="text-xl font-semibold break-words">{plan.title}</h2>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar size={13} />
                    {formatDate(plan.target_date)}
                  </span>
                  {plan.location && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin size={13} />
                      {plan.location}
                    </span>
                  )}
                  {plan.event_id && (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                      <CalendarCheck size={13} />
                      Linked to Calendar Event
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                aria-label="Close plan workspace"
                className="ui-button ui-button--secondary ui-button--icon shrink-0"
                onClick={onClose}
              >
                <X size={17} />
              </button>
            </div>

            {plan.description && (
              <p className="text-sm text-muted whitespace-pre-wrap">{plan.description}</p>
            )}

            {/* Action Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {canManage && plan.status === "planning" && (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busy}
                    onClick={() => {
                      setPublishToCalendar(plan.plan_type === "event" && !plan.event_id);
                      setPublishPanelOpen((v) => !v);
                    }}
                  >
                    <Send size={14} />
                    Publish plan
                  </Button>
                )}
                {canManage && plan.status !== "planning" && (
                  <select
                    aria-label="Change plan status"
                    className="ui-input !py-1.5 !text-xs !w-auto"
                    value={plan.status}
                    disabled={busy}
                    onChange={(e) => void handleStatusChange(e.target.value as PlanStatus)}
                  >
                    {(Object.keys(STATUS_LABELS) as PlanStatus[]).map((s) => (
                      <option key={s} value={s}>
                        Status: {STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                )}
                <Button size="sm" onClick={() => void handleCopyForChat()}>
                  <Copy size={14} />
                  Copy for GC
                </Button>
                <Button size="sm" onClick={handlePrint}>
                  <Printer size={14} />
                  Print sheet
                </Button>
              </div>
              {canManage && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  className="!text-rose-600"
                  onClick={() => void handleDeletePlan()}
                >
                  <Trash2 size={14} />
                  Delete
                </Button>
              )}
            </div>

            {/* Coordinator Publish Confirmation Panel */}
            {publishPanelOpen && canManage && (
              <form
                onSubmit={handlePublish}
                className="rounded-xl border border-amber-300/60 bg-amber-500/10 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Publish this plan</h3>
                  <button
                    type="button"
                    className="text-xs text-muted hover:underline cursor-pointer"
                    onClick={() => setPublishPanelOpen(false)}
                  >
                    Cancel
                  </button>
                </div>

                {plan.plan_type === "event" && !plan.event_id ? (
                  <>
                    <label className="flex items-start gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        className="mt-0.5 accent-amber-500"
                        checked={publishToCalendar}
                        onChange={(e) => setPublishToCalendar(e.target.checked)}
                      />
                      <span>
                        <strong>Also add to Church Calendar</strong> (creates an active event in Events &amp; Celebrations linked to this plan)
                      </span>
                    </label>
                    {publishToCalendar && (
                      <div className="grid sm:grid-cols-2 gap-3 pt-1">
                        <label className="ui-field">
                          Start date &amp; time *
                          <input
                            type="datetime-local"
                            required
                            className="ui-input mt-1"
                            value={pubStart}
                            onChange={(e) => setPubStart(e.target.value)}
                          />
                        </label>
                        <label className="ui-field">
                          End date &amp; time
                          <input
                            type="datetime-local"
                            className="ui-input mt-1"
                            value={pubEnd}
                            onChange={(e) => setPubEnd(e.target.value)}
                          />
                        </label>
                        <label className="ui-field sm:col-span-2">
                          Location
                          <input
                            type="text"
                            className="ui-input mt-1"
                            placeholder="e.g. Main Sanctuary / Fellowship Hall"
                            value={pubLocation}
                            onChange={(e) => setPubLocation(e.target.value)}
                          />
                        </label>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-muted">
                    Publishing moves this plan out of Planning so volunteers and ministry coordinators can track it as active.
                  </p>
                )}

                <div className="flex justify-end gap-2 pt-1">
                  <Button size="sm" variant="primary" type="submit" pending={busy}>
                    <Send size={13} />
                    {plan.plan_type === "event" && !plan.event_id && publishToCalendar
                      ? "Publish & add to Calendar"
                      : "Confirm publish"}
                  </Button>
                </div>
              </form>
            )}

            {/* Section Tabs: Volunteer Tasks | Needs & Supplies */}
            <div className="flex items-center gap-2 border-b border-[var(--ui-border)] pb-3">
              <button
                type="button"
                aria-pressed={activeSection === "tasks"}
                className={`plan-drawer-tab ${activeSection === "tasks" ? "is-active" : ""}`}
                onClick={() => setActiveSection("tasks")}
              >
                Volunteer Tasks ({plan.tasks.filter((t) => t.status === "done").length}/{plan.tasks.length})
              </button>
              <button
                type="button"
                aria-pressed={activeSection === "needs"}
                className={`plan-drawer-tab ${activeSection === "needs" ? "is-active" : ""}`}
                onClick={() => setActiveSection("needs")}
              >
                Needs &amp; Supplies ({plan.needs.filter((n) => n.status === "ready").length}/{plan.needs.length})
              </button>
            </div>

            {/* Volunteer Tasks Section */}
            {activeSection === "tasks" && (
              <div className="space-y-4">
                {canManage && (
                  <form onSubmit={handleAddTask} className="rounded-xl border border-[var(--ui-border)] bg-[var(--ui-subtle)] p-3.5 space-y-3">
                    <div className="grid sm:grid-cols-[1fr_160px] gap-2.5">
                      <input
                        type="text"
                        required
                        maxLength={255}
                        placeholder="Add volunteer task (e.g. Prepare worship slides)..."
                        className="ui-input"
                        value={taskTitle}
                        onChange={(e) => setTaskTitle(e.target.value)}
                      />
                      <input
                        type="date"
                        aria-label="Task due date"
                        className="ui-input"
                        value={taskDueDate}
                        onChange={(e) => setTaskDueDate(e.target.value)}
                      />
                    </div>
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      <select
                        aria-label="Assign to app user"
                        className="ui-input"
                        value={taskAssigneeUserId}
                        onChange={(e) => {
                          setTaskAssigneeUserId(e.target.value);
                          const u = users.find((item) => String(item.id) === e.target.value);
                          if (u && !taskAssigneeName.trim()) setTaskAssigneeName(u.name);
                        }}
                      >
                        <option value="">Assign to user account (optional)</option>
                        {users.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} ({u.role_name})
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        maxLength={160}
                        placeholder="Or type volunteer / team name..."
                        className="ui-input"
                        value={taskAssigneeName}
                        onChange={(e) => setTaskAssigneeName(e.target.value)}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        maxLength={2000}
                        placeholder="Optional notes..."
                        className="ui-input flex-1"
                        value={taskNotes}
                        onChange={(e) => setTaskNotes(e.target.value)}
                      />
                      <Button size="sm" variant="primary" type="submit" disabled={busy || !taskTitle.trim()}>
                        <Plus size={14} />
                        Add task
                      </Button>
                    </div>
                  </form>
                )}

                {plan.tasks.length === 0 ? (
                  <p className="text-xs text-muted text-center py-6">
                    No volunteer tasks yet. Add what needs to be done before the event or ministry activity.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {plan.tasks.map((task) => {
                      const canToggle = canManage || (user?.role_name === "Volunteer" && task.assignee_user_id === user.id);
                      return (
                        <div key={task.id} className="plan-item-row">
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className={`text-sm font-medium break-words ${task.status === "done" ? "line-through opacity-60" : ""}`}>
                              {task.title}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                              <span className="inline-flex items-center gap-1">
                                <UserRound size={12} />
                                {task.assignee_display || "Unassigned"}
                              </span>
                              {task.due_date && (
                                <span className="inline-flex items-center gap-1">
                                  <Calendar size={12} />
                                  Due {formatDate(task.due_date)}
                                </span>
                              )}
                            </div>
                            {task.notes && <p className="text-xs text-muted">{task.notes}</p>}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={!canToggle || busy}
                              title={canToggle ? "Click to cycle status" : "Assigned to another volunteer"}
                              className={`plan-status-chip plan-status-chip--${task.status}`}
                              onClick={() => void handleCycleTaskStatus(task.id, task.status)}
                            >
                              {task.status === "done" && <CheckCircle2 size={12} />}
                              {task.status === "todo" ? "To Do" : task.status === "in_progress" ? "In Progress" : "Done"}
                            </button>
                            {canManage && (
                              <button
                                type="button"
                                disabled={busy}
                                aria-label={`Delete task ${task.title}`}
                                className="p-1.5 rounded-lg text-muted hover:text-rose-600 cursor-pointer"
                                onClick={() => void handleDeleteTask(task.id)}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Needs & Supplies Section */}
            {activeSection === "needs" && (
              <div className="space-y-4">
                {canManage && (
                  <form onSubmit={handleAddNeed} className="rounded-xl border border-[var(--ui-border)] bg-[var(--ui-subtle)] p-3.5 space-y-3">
                    <div className="grid sm:grid-cols-[1fr_110px] gap-2.5">
                      <input
                        type="text"
                        required
                        maxLength={200}
                        placeholder="Add needed item or supply (e.g. Bottled water, HDMI cable)..."
                        className="ui-input"
                        value={needName}
                        onChange={(e) => setNeedName(e.target.value)}
                      />
                      <input
                        type="text"
                        maxLength={60}
                        placeholder="Qty (e.g. 2 boxes)"
                        className="ui-input"
                        value={needQty}
                        onChange={(e) => setNeedQty(e.target.value)}
                      />
                    </div>
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                      <input
                        type="text"
                        maxLength={160}
                        placeholder="In charge (optional)"
                        className="ui-input flex-1"
                        value={needAssignedTo}
                        onChange={(e) => setNeedAssignedTo(e.target.value)}
                      />
                      <input
                        type="text"
                        maxLength={2000}
                        placeholder="Notes (optional)"
                        className="ui-input flex-1"
                        value={needNotes}
                        onChange={(e) => setNeedNotes(e.target.value)}
                      />
                      <Button size="sm" variant="primary" type="submit" disabled={busy || !needName.trim()}>
                        <Plus size={14} />
                        Add item
                      </Button>
                    </div>
                  </form>
                )}

                {plan.needs.length === 0 ? (
                  <p className="text-xs text-muted text-center py-6">
                    No supplies or needs listed yet. Track materials, equipment, or logistics needed here.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {plan.needs.map((need) => (
                      <div key={need.id} className="plan-item-row">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Package size={14} className="text-muted shrink-0" />
                            <p className={`text-sm font-medium break-words ${need.status === "ready" ? "line-through opacity-60" : ""}`}>
                              {need.item_name}
                            </p>
                            {need.quantity && (
                              <span className="text-xs text-muted">· {need.quantity}</span>
                            )}
                          </div>
                          {(need.assigned_to || need.notes) && (
                            <p className="text-xs text-muted">
                              {need.assigned_to ? `In charge: ${need.assigned_to}` : ""}
                              {need.assigned_to && need.notes ? " · " : ""}
                              {need.notes}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={!canManage || busy}
                            title={canManage ? "Click to cycle status" : undefined}
                            className={`plan-status-chip plan-status-chip--${need.status}`}
                            onClick={() => void handleCycleNeedStatus(need.id, need.status)}
                          >
                            {need.status === "ready" && <CheckCircle2 size={12} />}
                            {need.status === "needed" ? "Needed" : need.status === "acquired" ? "Acquired" : "Ready"}
                          </button>
                          {canManage && (
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={`Delete item ${need.item_name}`}
                              className="p-1.5 rounded-lg text-muted hover:text-rose-600 cursor-pointer"
                              onClick={() => void handleDeleteNeed(need.id)}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        ) : null}
      </section>
    </ViewportOverlay>
  );
};
