import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, Calendar, CalendarCheck, CheckCircle2, ClipboardList, Clock,
  Copy, Edit3, GripVertical, Kanban, List, MapPin, Package, Plus, Printer, Search, Send, Trash2, UserRound, X
} from "lucide-react";
import { api } from "../../api";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { useSocketEvent } from "../../socket";
import type { PlanDetail, PlanNeedStatus, PlanStatus, PlanTaskStatus, PlanVolunteer, User } from "../../types";
import { Button } from "../../components/common/Button";
import { ListSkeleton } from "../../components/common/SkeletonLoader";
import { formatPlanForChat, printPlanSheet } from "./planShare";
import { LocationSearchPicker } from "./LocationSearchPicker";

interface PlanWorkspaceProps {
  planId: number;
  users: User[];
  embedded?: boolean;
  onBack?: () => void;
  onChanged?: () => void;
  onDeleted?: () => void;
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

const TASK_STATUS_LABELS: Record<PlanTaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
};

const NEED_STATUS_LABELS: Record<PlanNeedStatus, string> = {
  needed: "Needed",
  acquired: "Acquired",
  ready: "Ready",
};

function formatDate(date?: string | null): string {
  if (!date) return "No target date";
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime())) return date;
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function getScheduleMeta(targetDate?: string | null): { value: string; hint: string } {
  if (!targetDate) return { value: "Date TBD", hint: "No target date set yet" };
  const target = new Date(`${targetDate}T00:00:00`);
  if (!Number.isFinite(target.getTime())) return { value: targetDate, hint: "Target date" };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86_400_000);
  if (diffDays === 0) return { value: "Today", hint: formatDate(targetDate) };
  if (diffDays === 1) return { value: "Tomorrow", hint: formatDate(targetDate) };
  if (diffDays > 1) return { value: `${diffDays} days left`, hint: formatDate(targetDate) };
  return { value: `${Math.abs(diffDays)}d ago`, hint: formatDate(targetDate) };
}

interface VolunteerPickerProps {
  volunteers: PlanVolunteer[];
  loading: boolean;
  ministryLabel: string;
  value: string;
  selectedVolunteers?: PlanVolunteer[];
  placeholder: string;
  ariaLabel: string;
  onChangeText: (text: string) => void;
  onToggleVolunteer: (volunteer: PlanVolunteer) => void;
  onRemoveVolunteer?: (volunteerId: number) => void;
}

const VolunteerSearchPicker: React.FC<VolunteerPickerProps> = ({
  volunteers,
  loading,
  ministryLabel,
  value,
  selectedVolunteers = [],
  placeholder,
  ariaLabel,
  onChangeText,
  onToggleVolunteer,
  onRemoveVolunteer,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, []);

  const selectedIds = useMemo(() => new Set(selectedVolunteers.map((v) => v.id)), [selectedVolunteers]);

  const filtered = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return volunteers;
    return volunteers.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        (v.username && v.username.toLowerCase().includes(q)) ||
        (v.email && v.email.toLowerCase().includes(q))
    );
  }, [volunteers, value]);

  return (
    <div ref={containerRef} className="plan-volunteer-picker">
      <div className="relative">
        <Search
          size={13}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
          aria-hidden="true"
        />
        <input
          type="text"
          maxLength={160}
          aria-label={ariaLabel}
          placeholder={selectedVolunteers.length > 0 ? "Add another volunteer..." : placeholder}
          className={`ui-input !pl-8 ${value ? "!pr-8" : ""}`}
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChangeText(e.target.value);
            setOpen(true);
          }}
        />
        {value && (
          <button
            type="button"
            aria-label="Clear volunteer search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-[var(--text)] cursor-pointer"
            onClick={() => onChangeText("")}
          >
            <X size={13} />
          </button>
        )}
      </div>

      {selectedVolunteers.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-1.5" aria-label="Selected volunteers">
          {selectedVolunteers.map((v) => (
            <span key={v.id} className="plan-volunteer-chip">
              <UserRound size={11} />
              <span>{v.name}</span>
              {onRemoveVolunteer && (
                <button
                  type="button"
                  aria-label={`Remove ${v.name}`}
                  className="ml-0.5 hover:opacity-75 cursor-pointer"
                  onClick={() => onRemoveVolunteer(v.id)}
                >
                  <X size={11} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {open && (
        <div className="plan-volunteer-dropdown" role="listbox" aria-multiselectable="true" aria-label={`${ministryLabel} volunteers`}>
          <div className="plan-volunteer-dropdown-head flex items-center justify-between">
            <span>{ministryLabel} volunteers ({filtered.length})</span>
            {selectedVolunteers.length > 0 && (
              <span className="text-[10px] text-emerald-600">{selectedVolunteers.length} selected</span>
            )}
          </div>
          {loading ? (
            <div className="px-3 py-2.5 text-xs text-muted">Loading volunteers…</div>
          ) : filtered.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-muted">
              {volunteers.length === 0
                ? `No Volunteer accounts in ${ministryLabel} yet. You can still type a name directly.`
                : "No matching volunteer found. Press Add to use the typed name."}
            </div>
          ) : (
            <div className="max-h-48 overflow-y-auto divide-y divide-[var(--ui-border)]">
              {filtered.map((v) => {
                const isSelected = selectedIds.has(v.id);
                return (
                  <button
                    key={v.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`plan-volunteer-option ${isSelected ? "is-selected" : ""}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onToggleVolunteer(v);
                      onChangeText("");
                    }}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        readOnly
                        tabIndex={-1}
                        checked={isSelected}
                        className="pointer-events-none"
                      />
                      <span className="font-medium truncate">{v.name}</span>
                    </span>
                    <span className="text-[11px] text-muted truncate">
                      {v.ministry_names || "Volunteer"}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const PlanWorkspace: React.FC<PlanWorkspaceProps> = ({
  planId,
  embedded = false,
  onBack,
  onChanged,
  onDeleted,
}) => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const rootRef = useRef<HTMLDivElement>(null);

  const [plan, setPlan] = useState<PlanDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Task view, collapsible add form, filter & drag-and-drop pipeline state
  const [taskView, setTaskView] = useState<"board" | "list">("board");
  const [addTaskOpen, setAddTaskOpen] = useState(false);
  const [taskFilter, setTaskFilter] = useState<"" | PlanTaskStatus>("");
  const [draggingTaskId, setDraggingTaskId] = useState<number | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<PlanTaskStatus | null>(null);

  // Inline Edit Plan panel
  const [editOpen, setEditOpen] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editTargetDate, setEditTargetDate] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [editDescription, setEditDescription] = useState("");

  // Publish panel
  const [publishPanelOpen, setPublishPanelOpen] = useState(false);
  const [publishToCalendar, setPublishToCalendar] = useState(true);
  const [pubStart, setPubStart] = useState("");
  const [pubEnd, setPubEnd] = useState("");
  const [pubLocation, setPubLocation] = useState("");

  // Quick-add task
  const [taskTitle, setTaskTitle] = useState("");
  const [taskSelectedVolunteers, setTaskSelectedVolunteers] = useState<PlanVolunteer[]>([]);
  const [taskAssigneeText, setTaskAssigneeText] = useState("");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [taskNotes, setTaskNotes] = useState("");

  // Quick-add need
  const [needName, setNeedName] = useState("");
  const [needQty, setNeedQty] = useState("1");
  const [needSelectedVolunteers, setNeedSelectedVolunteers] = useState<PlanVolunteer[]>([]);
  const [needAssignedTo, setNeedAssignedTo] = useState("");
  const [needNotes, setNeedNotes] = useState("");

  // Ministry-scoped Volunteer accounts
  const [ministryVolunteers, setMinistryVolunteers] = useState<PlanVolunteer[]>([]);
  const [volunteersLoading, setVolunteersLoading] = useState(false);

  const loadPlan = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const detail = await api.getPlan(planId);
      setPlan(detail);
      setEditTitle(detail.title || "");
      setEditTargetDate(detail.target_date || "");
      setEditLocation(detail.location || "");
      setEditDescription(detail.description || "");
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
      if (!silent) setLoading(false);
    }
  }, [planId]);

  useEffect(() => {
    setEditOpen(false);
    setPublishPanelOpen(false);
    setTaskFilter("");
    setTaskTitle("");
    setTaskSelectedVolunteers([]);
    setTaskAssigneeText("");
    setTaskDueDate("");
    setTaskNotes("");
    setNeedName("");
    setNeedQty("1");
    setNeedSelectedVolunteers([]);
    setNeedAssignedTo("");
    setNeedNotes("");
    if (!embedded) {
      rootRef.current?.closest("main")?.scrollTo({ top: 0 });
    }
    void loadPlan(false);
  }, [planId, embedded, loadPlan]);

  useEffect(() => {
    if (!plan || !plan.can_manage) {
      setMinistryVolunteers([]);
      return;
    }
    let active = true;
    setVolunteersLoading(true);
    api
      .getPlanVolunteers({ ministry_id: plan.ministry_id })
      .then((res) => {
        if (active) setMinistryVolunteers(res.items || []);
      })
      .catch(() => {
        if (active) setMinistryVolunteers([]);
      })
      .finally(() => {
        if (active) setVolunteersLoading(false);
      });
    return () => {
      active = false;
    };
  }, [plan?.id, plan?.ministry_id, plan?.can_manage]);

  useSocketEvent("plans:changed", () => {
    void loadPlan(true);
  });

  const canManage = Boolean(plan?.can_manage);

  const metrics = useMemo(() => {
    if (!plan) {
      return {
        readinessPct: 0,
        tasksDone: 0,
        tasksTotal: 0,
        tasksPending: 0,
        needsReady: 0,
        needsTotal: 0,
        needsRemaining: 0,
        schedule: { value: "Date TBD", hint: "" },
      };
    }
    const tasksTotal = plan.tasks.length;
    const tasksDone = plan.tasks.filter((t) => t.status === "done").length;
    const needsTotal = plan.needs.length;
    const needsReady = plan.needs.filter((n) => n.status === "ready").length;
    const totalItems = tasksTotal + needsTotal;
    const doneItems = tasksDone + needsReady;
    const readinessPct = totalItems > 0 ? Math.round((doneItems / totalItems) * 100) : 0;
    return {
      readinessPct,
      tasksDone,
      tasksTotal,
      tasksPending: tasksTotal - tasksDone,
      needsReady,
      needsTotal,
      needsRemaining: needsTotal - needsReady,
      schedule: getScheduleMeta(plan.target_date),
    };
  }, [plan]);

  const filteredTasks = useMemo(() => {
    if (!plan) return [];
    if (!taskFilter) return plan.tasks;
    return plan.tasks.filter((t) => t.status === taskFilter);
  }, [plan, taskFilter]);

  const handleCopyForChat = async () => {
    if (!plan) return;
    try {
      await navigator.clipboard.writeText(formatPlanForChat(plan));
      showToast("Plan checklist copied for Messenger / group chat.", "success");
    } catch {
      showToast("Unable to access clipboard. Try Print Sheet instead.", "error");
    }
  };

  const handlePrint = () => {
    if (!plan) return;
    if (!printPlanSheet(plan)) {
      showToast("Pop-up blocked. Allow pop-ups to print the prep sheet.", "error");
    }
  };

  const handleStatusChange = async (status: PlanStatus) => {
    if (!plan || busy) return;
    setBusy(true);
    try {
      await api.updatePlan(plan.id, { status });
      await loadPlan(true);
      onChanged?.();
      showToast(`Plan status updated to ${STATUS_LABELS[status]}.`, "success");
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Unable to update status.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plan || !editTitle.trim() || busy) return;
    setBusy(true);
    try {
      await api.updatePlan(plan.id, {
        title: editTitle.trim(),
        target_date: editTargetDate || null,
        location: editLocation.trim(),
        description: editDescription.trim(),
      });
      setEditOpen(false);
      await loadPlan(true);
      onChanged?.();
      showToast("Plan details updated.", "success");
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Unable to save plan details.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handlePublish = async () => {
    if (!plan || busy) return;
    const addToCal = plan.plan_type === "event" && !plan.event_id && publishToCalendar;
    if (addToCal && !pubStart) {
      showToast("Choose a start date and time to add this event to the Church Calendar.", "error");
      return;
    }
    setBusy(true);
    try {
      await api.publishPlan(plan.id, {
        publish_to_calendar: addToCal,
        start_time: addToCal ? new Date(pubStart).toISOString() : undefined,
        end_time: addToCal && pubEnd ? new Date(pubEnd).toISOString() : undefined,
        location: addToCal ? pubLocation.trim() : undefined,
      });
      setPublishPanelOpen(false);
      await loadPlan(true);
      onChanged?.();
      showToast(
        addToCal ? "Plan published and added to Church Calendar." : "Plan published for volunteers.",
        "success"
      );
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Unable to publish plan.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePlan = async () => {
    if (!plan || busy) return;
    if (!window.confirm(`Delete plan "${plan.title}"? Linked Calendar events will NOT be deleted.`)) return;
    setBusy(true);
    try {
      await api.deletePlan(plan.id);
      showToast("Plan deleted.", "success");
      onChanged?.();
      if (onDeleted) onDeleted();
      else onBack?.();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Unable to delete plan.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plan || !taskTitle.trim() || busy) return;
    setBusy(true);
    try {
      const selectedIds = taskSelectedVolunteers.map((v) => v.id);
      await api.createPlanTask(plan.id, {
        title: taskTitle.trim(),
        assignee_user_ids: selectedIds,
        assignee_name: taskAssigneeText.trim(),
        due_date: taskDueDate || null,
        notes: taskNotes.trim(),
      });
      setTaskTitle("");
      setTaskSelectedVolunteers([]);
      setTaskAssigneeText("");
      setTaskDueDate("");
      setTaskNotes("");
      await loadPlan(true);
      onChanged?.();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Unable to add task.", "error");
    } finally {
      setBusy(false);
    }
  };

  const isVolunteerAssignedToTask = (task: { assignee_user_id: number | null; assignee_user_ids?: number[] }) => {
    if (user?.role_name !== "Volunteer") return false;
    return task.assignee_user_id === user.id || Boolean(task.assignee_user_ids?.includes(user.id));
  };

  const handleMoveTaskStatus = async (taskId: number, targetStatus: PlanTaskStatus) => {
    if (!plan || busy) return;
    const task = plan.tasks.find((t) => t.id === taskId);
    if (!task || task.status === targetStatus) return;
    const canToggle = canManage || isVolunteerAssignedToTask(task);
    if (!canToggle) return;

    const previousTasks = plan.tasks;
    setPlan((prev) =>
      prev
        ? {
          ...prev,
          tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, status: targetStatus } : t)),
        }
        : prev
    );
    setBusy(true);
    try {
      await api.updatePlanTask(plan.id, taskId, { status: targetStatus });
      await loadPlan(true);
      onChanged?.();
    } catch (e) {
      setPlan((prev) => (prev ? { ...prev, tasks: previousTasks } : prev));
      showToast(e instanceof Error ? e.message : "Unable to update task status.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleCycleTaskStatus = async (taskId: number, current: PlanTaskStatus) => {
    await handleMoveTaskStatus(taskId, NEXT_TASK_STATUS[current]);
  };

  const handleDeleteTask = async (taskId: number) => {
    if (!plan || busy) return;
    setBusy(true);
    try {
      await api.deletePlanTask(plan.id, taskId);
      await loadPlan(true);
      onChanged?.();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Unable to delete task.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleAddNeed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plan || !needName.trim() || busy) return;
    setBusy(true);
    try {
      const assignedParts = [
        ...needSelectedVolunteers.map((v) => v.name),
        ...(needAssignedTo.trim() ? [needAssignedTo.trim()] : []),
      ];
      await api.createPlanNeed(plan.id, {
        item_name: needName.trim(),
        quantity: needQty.trim() || "1",
        assigned_to: assignedParts.join(", ").slice(0, 160),
        notes: needNotes.trim(),
      });
      setNeedName("");
      setNeedQty("1");
      setNeedSelectedVolunteers([]);
      setNeedAssignedTo("");
      setNeedNotes("");
      await loadPlan(true);
      onChanged?.();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Unable to add item.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleCycleNeedStatus = async (needId: number, current: PlanNeedStatus) => {
    if (!plan || busy) return;
    setBusy(true);
    try {
      await api.updatePlanNeed(plan.id, needId, { status: NEXT_NEED_STATUS[current] });
      await loadPlan(true);
      onChanged?.();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Unable to update item status.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteNeed = async (needId: number) => {
    if (!plan || busy) return;
    setBusy(true);
    try {
      await api.deletePlanNeed(plan.id, needId);
      await loadPlan(true);
      onChanged?.();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Unable to delete item.", "error");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div ref={rootRef} className="plan-workspace space-y-5">
        {!embedded && onBack && (
          <Button variant="ghost" onClick={onBack}>
            <ArrowLeft size={16} />
            Back to all plans
          </Button>
        )}
        <div className="plan-panel p-6">
          <ListSkeleton count={5} />
        </div>
      </div>
    );
  }

  if (error || !plan) {
    return (
      <div ref={rootRef} className="plan-workspace space-y-4">
        {!embedded && onBack && (
          <Button variant="ghost" onClick={onBack}>
            <ArrowLeft size={16} />
            Back to all plans
          </Button>
        )}
        <div role="alert" className="plan-panel p-6 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-rose-600">{error || "Plan not found."}</p>
          <Button size="sm" onClick={() => void loadPlan(false)}>Retry</Button>
        </div>
      </div>
    );
  }

  const showPublishButton =
    canManage && (plan.status === "planning" || (plan.plan_type === "event" && !plan.event_id && plan.status !== "archived"));

  return (
    <div ref={rootRef} className="plan-workspace space-y-5">
      {/* Top Bar */}
      {!embedded && onBack && (
        <div className="flex items-center justify-between gap-3">
          <Button variant="ghost" onClick={onBack}>
            <ArrowLeft size={16} />
            Back to all plans
          </Button>
          {plan.creator_name && (
            <span className="text-xs text-muted">
              Created by {plan.creator_name}
              {plan.publisher_name ? ` · Published by ${plan.publisher_name}` : ""}
            </span>
          )}
        </div>
      )}

      {/* Focused Plan Header */}
      <section className="plan-panel">
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="plan-type-pill">
                  {plan.plan_type === "event" ? <Calendar size={12} /> : <ClipboardList size={12} />}
                  {plan.plan_type === "event" ? "Event Plan" : "Ministry Plan"}
                </span>
                <span className={`plan-badge plan-badge--${plan.status}`}>
                  {STATUS_LABELS[plan.status]}
                </span>
                <span className="text-xs text-muted">{plan.ministry_name || "Church-wide"}</span>
                {plan.event_id && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600">
                    <CalendarCheck size={13} />
                    On Church Calendar
                  </span>
                )}
              </div>

              <h1 className="text-xl sm:text-2xl font-bold tracking-tight break-words">
                {plan.title}
              </h1>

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
              </div>
            </div>

            {/* Action Toolbar */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {showPublishButton && (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setEditOpen(false);
                    setPublishPanelOpen((v) => !v);
                  }}
                >
                  <Send size={13} />
                  {plan.status === "planning" ? "Publish plan" : "Add to Calendar"}
                </Button>
              )}

              {canManage && (
                <select
                  aria-label="Plan status"
                  className="ui-input text-xs py-1.5 px-2.5 h-8 w-auto"
                  disabled={busy}
                  value={plan.status}
                  onChange={(e) => void handleStatusChange(e.target.value as PlanStatus)}
                >
                  <option value="planning">Planning</option>
                  <option value="published">Published</option>
                  <option value="in_progress">In Progress</option>
                  <option value="completed">Completed</option>
                  <option value="archived">Archived</option>
                </select>
              )}

              <Button size="sm" onClick={handleCopyForChat}>
                <Copy size={13} />
                Copy for GC
              </Button>
              <Button size="sm" onClick={handlePrint}>
                <Printer size={13} />
                Print sheet
              </Button>

              {canManage && (
                <>
                  <Button
                    size="sm"
                    onClick={() => {
                      setPublishPanelOpen(false);
                      setEditOpen((v) => !v);
                    }}
                  >
                    <Edit3 size={13} />
                    Edit
                  </Button>
                  <Button variant="ghost" size="sm" disabled={busy} onClick={handleDeletePlan}>
                    <Trash2 size={13} className="text-rose-500" />
                    <span className="text-rose-500">Delete</span>
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Publish / Calendar Panel */}
          {publishPanelOpen && canManage && (
            <div className="rounded-xl border border-[var(--ui-border)] bg-[var(--ui-subtle)] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">
                  {plan.status === "planning" ? "Publish this plan" : "Add Event Plan to Church Calendar"}
                </p>
                <button
                  type="button"
                  aria-label="Close publish panel"
                  className="text-xs text-muted hover:text-[var(--text)] cursor-pointer"
                  onClick={() => setPublishPanelOpen(false)}
                >
                  <X size={15} />
                </button>
              </div>
              <p className="text-xs text-muted">
                Published plans become visible to assigned volunteers on the local network.
              </p>

              {plan.plan_type === "event" && !plan.event_id && (
                <>
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={publishToCalendar}
                      onChange={(e) => setPublishToCalendar(e.target.checked)}
                    />
                    Also create a Church Calendar event for this plan
                  </label>

                  {publishToCalendar && (
                    <div className="grid sm:grid-cols-3 gap-3 pt-1">
                      <label className="block text-xs">
                        <span className="text-muted">Start date & time *</span>
                        <input
                          type="datetime-local"
                          className="ui-input mt-1"
                          value={pubStart}
                          onChange={(e) => setPubStart(e.target.value)}
                        />
                      </label>
                      <label className="block text-xs">
                        <span className="text-muted">End date & time</span>
                        <input
                          type="datetime-local"
                          className="ui-input mt-1"
                          value={pubEnd}
                          onChange={(e) => setPubEnd(e.target.value)}
                        />
                      </label>
                      <div className="block text-xs">
                        <span className="text-muted">Venue / location</span>
                        <LocationSearchPicker
                          className="mt-1"
                          value={pubLocation}
                          onChange={setPubLocation}
                          ariaLabel="Event venue or location"
                        />
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <Button size="sm" disabled={busy} onClick={() => setPublishPanelOpen(false)}>
                  Cancel
                </Button>
                <Button variant="primary" size="sm" pending={busy} onClick={handlePublish}>
                  <Send size={13} />
                  {plan.plan_type === "event" && !plan.event_id && publishToCalendar
                    ? "Publish & Add to Calendar"
                    : "Confirm Publish"}
                </Button>
              </div>
            </div>
          )}

          {/* Inline Edit Plan Details Panel */}
          {editOpen && canManage && (
            <form
              onSubmit={handleSaveDetails}
              className="rounded-xl border border-[var(--ui-border)] bg-[var(--ui-subtle)] p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">Edit plan details</p>
                <button
                  type="button"
                  aria-label="Close edit form"
                  className="text-xs text-muted hover:text-[var(--text)] cursor-pointer"
                  onClick={() => setEditOpen(false)}
                >
                  <X size={15} />
                </button>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <label className="block text-xs sm:col-span-1">
                  <span className="text-muted">Title *</span>
                  <input
                    type="text"
                    required
                    maxLength={200}
                    className="ui-input mt-1"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                  />
                </label>
                <label className="block text-xs">
                  <span className="text-muted">Target date</span>
                  <input
                    type="date"
                    className="ui-input mt-1"
                    value={editTargetDate}
                    onChange={(e) => setEditTargetDate(e.target.value)}
                  />
                </label>
                <div className="block text-xs">
                  <span className="text-muted">Location</span>
                  <LocationSearchPicker
                    className="mt-1"
                    value={editLocation}
                    onChange={setEditLocation}
                    ariaLabel="Plan location"
                  />
                </div>
              </div>
              <label className="block text-xs">
                <span className="text-muted">Notes / goals</span>
                <textarea
                  rows={2}
                  maxLength={4000}
                  className="ui-input mt-1"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                />
              </label>
              <div className="flex justify-end gap-2">
                <Button type="button" size="sm" disabled={busy} onClick={() => setEditOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" pending={busy} disabled={!editTitle.trim()}>
                  Save changes
                </Button>
              </div>
            </form>
          )}
        </div>

        {/* Compact Progress Dashboard Strip */}
        <div className="plan-kpi-strip" aria-label="Plan progress summary">
          <div className="plan-kpi-cell">
            <span className="plan-kpi-label">Overall Readiness</span>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="plan-kpi-value">{metrics.readinessPct}%</span>
              <span className="text-xs text-muted">
                {metrics.tasksDone + metrics.needsReady}/{metrics.tasksTotal + metrics.needsTotal} ready
              </span>
            </div>
            <div className="plan-progress-track mt-2">
              <div className="plan-progress-fill" style={{ width: `${metrics.readinessPct}%` }} />
            </div>
          </div>

          <div className="plan-kpi-cell">
            <span className="plan-kpi-label">Volunteer Tasks</span>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="plan-kpi-value">
                {metrics.tasksDone} / {metrics.tasksTotal}
              </span>
              <span className="text-xs text-muted">
                {metrics.tasksPending > 0 ? `${metrics.tasksPending} remaining` : "All done"}
              </span>
            </div>
          </div>

          <div className="plan-kpi-cell">
            <span className="plan-kpi-label">Needs & Supplies</span>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="plan-kpi-value">
                {metrics.needsReady} / {metrics.needsTotal}
              </span>
              <span className="text-xs text-muted">
                {metrics.needsRemaining > 0 ? `${metrics.needsRemaining} to prepare` : "All ready"}
              </span>
            </div>
          </div>

          <div className="plan-kpi-cell">
            <span className="plan-kpi-label">Schedule</span>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="plan-kpi-value">{metrics.schedule.value}</span>
            </div>
            <span className="text-xs text-muted mt-0.5 block">
              {plan.event_id ? "Synced with Calendar" : metrics.schedule.hint}
            </span>
          </div>
        </div>
      </section>

      {/* Volunteer Tasks Pipeline / List (Full Width for 3-Column Drag & Drop) */}
      <div className="space-y-5">
        <section className="plan-panel" aria-label="Volunteer tasks">
          <div className="plan-panel-header">
            <div className="flex items-center gap-2">
              <CheckCircle2 size={16} className="text-indigo" />
              <h2 className="plan-section-title">
                Volunteer Tasks ({metrics.tasksDone}/{metrics.tasksTotal})
              </h2>
              {taskView === "board" && (
                <span className="hidden md:inline text-xs text-muted">
                  · Drag tasks across stages
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canManage && (
                <Button
                  size="sm"
                  variant={addTaskOpen ? "secondary" : "primary"}
                  onClick={() => setAddTaskOpen((v) => !v)}
                >
                  {addTaskOpen ? <X size={13} /> : <Plus size={13} />}
                  {addTaskOpen ? "Close" : "Add task"}
                </Button>
              )}
              {taskView === "list" && (
                <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter tasks by status">
                  {(
                    [
                      { value: "", label: "All" },
                      { value: "todo", label: "To do" },
                      { value: "in_progress", label: "In progress" },
                      { value: "done", label: "Done" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value || "all"}
                      type="button"
                      aria-pressed={taskFilter === opt.value}
                      onClick={() => setTaskFilter(opt.value)}
                      className={`plan-filter-pill ${taskFilter === opt.value ? "is-active" : ""}`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-1" role="group" aria-label="Task view mode">
                <button
                  type="button"
                  aria-pressed={taskView === "board"}
                  onClick={() => setTaskView("board")}
                  className={`plan-filter-pill inline-flex items-center gap-1 ${taskView === "board" ? "is-active" : ""}`}
                >
                  <Kanban size={12} />
                  Pipeline
                </button>
                <button
                  type="button"
                  aria-pressed={taskView === "list"}
                  onClick={() => setTaskView("list")}
                  className={`plan-filter-pill inline-flex items-center gap-1 ${taskView === "list" ? "is-active" : ""}`}
                >
                  <List size={12} />
                  List
                </button>
              </div>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            {canManage && addTaskOpen && (
              <form
                onSubmit={handleAddTask}
                className="rounded-xl border border-[var(--ui-border)] bg-[var(--ui-subtle)] p-4 space-y-3"
              >
                <div className="grid sm:grid-cols-[1fr_165px] gap-3">
                  <label className="block">
                    <span className="plan-field-label">Task title *</span>
                    <input
                      type="text"
                      required
                      maxLength={255}
                      placeholder="e.g. Prepare worship slides..."
                      className="ui-input mt-1"
                      value={taskTitle}
                      onChange={(e) => setTaskTitle(e.target.value)}
                    />
                  </label>
                  <label className="block">
                    <span className="plan-field-label">Due date</span>
                    <input
                      type="date"
                      aria-label="Due date"
                      className="ui-input mt-1"
                      value={taskDueDate}
                      onChange={(e) => setTaskDueDate(e.target.value)}
                    />
                  </label>
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="block">
                    <span className="plan-field-label">Assign volunteers ({plan.ministry_name || "Church-wide"})</span>
                    <div className="mt-1">
                      <VolunteerSearchPicker
                        volunteers={ministryVolunteers}
                        loading={volunteersLoading}
                        ministryLabel={plan.ministry_name || "Church-wide"}
                        value={taskAssigneeText}
                        selectedVolunteers={taskSelectedVolunteers}
                        ariaLabel="Assign volunteers"
                        placeholder={`Search ${plan.ministry_name || "ministry"} volunteers (select 1 or more)...`}
                        onChangeText={setTaskAssigneeText}
                        onToggleVolunteer={(v) => {
                          setTaskSelectedVolunteers((prev) =>
                            prev.some((item) => item.id === v.id)
                              ? prev.filter((item) => item.id !== v.id)
                              : [...prev, v]
                          );
                        }}
                        onRemoveVolunteer={(id) => {
                          setTaskSelectedVolunteers((prev) => prev.filter((item) => item.id !== id));
                        }}
                      />
                    </div>
                  </div>
                  <label className="block">
                    <span className="plan-field-label">Notes / instructions</span>
                    <input
                      type="text"
                      maxLength={2000}
                      placeholder="Optional details for the volunteer..."
                      className="ui-input mt-1"
                      value={taskNotes}
                      onChange={(e) => setTaskNotes(e.target.value)}
                    />
                  </label>
                </div>
                <div className="flex justify-end">
                  <Button type="submit" variant="primary" size="sm" pending={busy} disabled={!taskTitle.trim()}>
                    <Plus size={14} />
                    Add task
                  </Button>
                </div>
              </form>
            )}

            {taskView === "board" ? (
              <div className="plan-pipeline-grid" aria-label="Task status pipeline">
                {(
                  [
                    { status: "todo", label: "To do", subtitle: "Waiting to start", dotClass: "plan-pipeline-dot--todo" },
                    { status: "in_progress", label: "In progress", subtitle: "Being worked on", dotClass: "plan-pipeline-dot--in_progress" },
                    { status: "done", label: "Done", subtitle: "Completed", dotClass: "plan-pipeline-dot--done" },
                  ] as const
                ).map((col) => {
                  const colTasks = plan.tasks.filter((t) => t.status === col.status);
                  const isDropTarget = dragOverStatus === col.status && draggingTaskId !== null;
                  return (
                    <div
                      key={col.status}
                      className={`plan-pipeline-col plan-pipeline-col--${col.status} ${isDropTarget ? "is-drop-target" : ""}`}
                      onDragOver={(e) => {
                        if (draggingTaskId === null) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (dragOverStatus !== col.status) setDragOverStatus(col.status);
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                          if (dragOverStatus === col.status) setDragOverStatus(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const rawId = e.dataTransfer.getData("text/plain");
                        const droppedId = Number(rawId) || draggingTaskId;
                        setDragOverStatus(null);
                        setDraggingTaskId(null);
                        if (droppedId) {
                          void handleMoveTaskStatus(droppedId, col.status);
                        }
                      }}
                    >
                      <div className={`plan-pipeline-col-header plan-pipeline-col-header--${col.status}`}>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className={`plan-pipeline-dot ${col.dotClass}`} aria-hidden="true" />
                            <span className="text-xs font-bold uppercase tracking-wider">{col.label}</span>
                          </div>
                          <span className="block text-[11px] opacity-75 mt-0.5">{col.subtitle}</span>
                        </div>
                        <span className={`plan-pipeline-count plan-pipeline-count--${col.status}`}>{colTasks.length}</span>
                      </div>

                      <div className="plan-pipeline-list">
                        {colTasks.length === 0 ? (
                          <div className="plan-pipeline-empty">
                            {isDropTarget ? `Drop here to move to ${col.label}` : `No tasks in ${col.label.toLowerCase()}`}
                          </div>
                        ) : (
                          colTasks.map((task) => {
                            const isMine =
                              Boolean(user) &&
                              (task.assignee_user_id === user.id || Boolean(task.assignee_user_ids?.includes(user.id)));
                            const canToggle = canManage || isVolunteerAssignedToTask(task);
                            const isDragging = draggingTaskId === task.id;
                            return (
                              <div
                                key={task.id}
                                draggable={canToggle && !busy}
                                onDragStart={(e) => {
                                  if (!canToggle || busy) {
                                    e.preventDefault();
                                    return;
                                  }
                                  e.dataTransfer.setData("text/plain", String(task.id));
                                  e.dataTransfer.effectAllowed = "move";
                                  setDraggingTaskId(task.id);
                                }}
                                onDragEnd={() => {
                                  setDraggingTaskId(null);
                                  setDragOverStatus(null);
                                }}
                                className={`plan-pipeline-card plan-pipeline-card--${task.status} ${isMine ? "is-mine" : ""} ${canToggle ? "is-draggable" : ""} ${isDragging ? "is-dragging" : ""}`}
                              >
                                {isMine && (
                                  <span className="plan-mine-pill mb-1.5">Assigned to you</span>
                                )}
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-start gap-1.5 min-w-0">
                                    {canToggle && (
                                      <GripVertical
                                        size={14}
                                        className="text-muted shrink-0 mt-0.5"
                                        aria-hidden="true"
                                      />
                                    )}
                                    <p className={`text-sm font-medium leading-snug break-words ${task.status === "done" ? "line-through text-muted" : ""}`}>
                                      {task.title}
                                    </p>
                                  </div>
                                  {canManage && (
                                    <button
                                      type="button"
                                      aria-label={`Delete task ${task.title}`}
                                      disabled={busy}
                                      onClick={() => void handleDeleteTask(task.id)}
                                      className="p-1 rounded-md text-muted hover:text-rose-500 hover:bg-rose-500/10 shrink-0 cursor-pointer"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  )}
                                </div>

                                {task.notes && (
                                  <p className="text-xs text-muted mt-1.5 line-clamp-2">{task.notes}</p>
                                )}

                                <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 pt-2 border-t border-[var(--ui-border)]">
                                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-muted min-w-0">
                                    <span className="inline-flex items-center gap-1 truncate">
                                      <UserRound size={11} />
                                      {task.assignee_display}
                                    </span>
                                    {task.due_date && (
                                      <span className="inline-flex items-center gap-1">
                                        <Clock size={11} />
                                        {formatDate(task.due_date)}
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    disabled={!canToggle || busy}
                                    onClick={() => void handleCycleTaskStatus(task.id, task.status)}
                                    title={canToggle ? "Click or drag to move stage" : "Read-only"}
                                    className={`plan-status-chip plan-status-chip--${task.status}`}
                                  >
                                    {TASK_STATUS_LABELS[task.status]}
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : filteredTasks.length === 0 ? (
              <div className="text-center py-10 px-4">
                <p className="text-sm font-medium">
                  {plan.tasks.length === 0 ? "No volunteer tasks yet." : "No tasks match this status filter."}
                </p>
                <p className="text-xs text-muted mt-1">
                  {plan.tasks.length === 0
                    ? "Add what needs to be done before the event or ministry activity."
                    : "Switch back to All to view every task in this plan."}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--ui-border)] border border-[var(--ui-border)] rounded-xl overflow-hidden">
                {filteredTasks.map((task) => {
                  const canToggle = canManage || isVolunteerAssignedToTask(task);
                  return (
                    <div
                      key={task.id}
                      className="px-4 py-3 flex items-start justify-between gap-3 bg-[var(--ui-surface)] hover:bg-[var(--ui-subtle)] transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className={`text-sm font-medium ${task.status === "done" ? "line-through text-muted" : ""}`}>
                          {task.title}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
                          <span className="inline-flex items-center gap-1">
                            <UserRound size={12} />
                            {task.assignee_display}
                          </span>
                          {task.due_date && (
                            <span className="inline-flex items-center gap-1">
                              <Clock size={12} />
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
                          onClick={() => void handleCycleTaskStatus(task.id, task.status)}
                          title={canToggle ? "Click to advance status" : "Read-only"}
                          className={`plan-status-chip plan-status-chip--${task.status}`}
                        >
                          {TASK_STATUS_LABELS[task.status]}
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            aria-label={`Delete task ${task.title}`}
                            disabled={busy}
                            onClick={() => void handleDeleteTask(task.id)}
                            className="p-1.5 rounded-lg text-muted hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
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
        </section>

        {/* Bottom 2-Column Row: Needs & Supplies + Plan Notes */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          <section className="plan-panel" aria-label="Needs and supplies">
            <div className="plan-panel-header">
              <div className="flex items-center gap-2">
                <Package size={16} className="text-amber-500" />
                <h2 className="text-sm font-semibold">
                  Needs & Supplies ({metrics.needsReady}/{metrics.needsTotal})
                </h2>
              </div>
            </div>

            <div className="p-4 space-y-3.5">
              {canManage && (
                <form
                  onSubmit={handleAddNeed}
                  className="rounded-xl border border-[var(--ui-border)] bg-[var(--ui-subtle)] p-3 space-y-2"
                >
                  <div className="grid grid-cols-[1fr_84px] gap-2">
                    <input
                      type="text"
                      required
                      maxLength={200}
                      placeholder="Item needed (e.g. HDMI cable)..."
                      className="ui-input"
                      value={needName}
                      onChange={(e) => setNeedName(e.target.value)}
                    />
                    <input
                      type="text"
                      maxLength={60}
                      placeholder="Qty"
                      aria-label="Quantity"
                      className="ui-input"
                      value={needQty}
                      onChange={(e) => setNeedQty(e.target.value)}
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <VolunteerSearchPicker
                        volunteers={ministryVolunteers}
                        loading={volunteersLoading}
                        ministryLabel={plan.ministry_name || "Church-wide"}
                        value={needAssignedTo}
                        selectedVolunteers={needSelectedVolunteers}
                        ariaLabel="Who will bring or buy"
                        placeholder={`Search ${plan.ministry_name || "ministry"} volunteers...`}
                        onChangeText={setNeedAssignedTo}
                        onToggleVolunteer={(v) => {
                          setNeedSelectedVolunteers((prev) =>
                            prev.some((item) => item.id === v.id)
                              ? prev.filter((item) => item.id !== v.id)
                              : [...prev, v]
                          );
                        }}
                        onRemoveVolunteer={(id) => {
                          setNeedSelectedVolunteers((prev) => prev.filter((item) => item.id !== id));
                        }}
                      />
                    </div>
                    <Button type="submit" variant="primary" size="sm" pending={busy} disabled={!needName.trim()}>
                      <Plus size={14} />
                      Add
                    </Button>
                  </div>
                </form>
              )}

              {plan.needs.length === 0 ? (
                <p className="text-xs text-muted text-center py-6">
                  No supplies or materials listed yet.
                </p>
              ) : (
                <div className="divide-y divide-[var(--ui-border)] border border-[var(--ui-border)] rounded-xl overflow-hidden">
                  {plan.needs.map((need) => (
                    <div
                      key={need.id}
                      className="px-3.5 py-2.5 flex items-start justify-between gap-2.5 bg-[var(--ui-surface)] hover:bg-[var(--ui-subtle)] transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">
                          {need.item_name}{" "}
                          {need.quantity && (
                            <span className="text-xs font-normal text-muted">({need.quantity})</span>
                          )}
                        </p>
                        {need.assigned_to && (
                          <p className="text-xs text-muted mt-0.5">In charge: {need.assigned_to}</p>
                        )}
                        {need.notes && <p className="text-xs text-muted mt-0.5">{need.notes}</p>}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={!canManage || busy}
                          onClick={() => void handleCycleNeedStatus(need.id, need.status)}
                          title={canManage ? "Click to advance status" : "Read-only"}
                          className={`plan-status-chip plan-status-chip--${need.status}`}
                        >
                          {NEED_STATUS_LABELS[need.status]}
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            aria-label={`Delete item ${need.item_name}`}
                            disabled={busy}
                            onClick={() => void handleDeleteNeed(need.id)}
                            className="p-1 rounded-lg text-muted hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Plan Notes / Goals */}
          <section className="plan-panel" aria-label="Plan notes and goals">
            <div className="plan-panel-header">
              <div className="flex items-center gap-2">
                <ClipboardList size={15} className="text-muted" />
                <h2 className="text-sm font-semibold">Plan Notes & Goals</h2>
              </div>
              {canManage && (
                <button
                  type="button"
                  className="text-xs font-medium text-indigo hover:underline cursor-pointer"
                  onClick={() => setEditOpen(true)}
                >
                  Edit
                </button>
              )}
            </div>
            <div className="p-4">
              {plan.description ? (
                <p className="text-sm whitespace-pre-wrap leading-relaxed text-[var(--text-secondary)]">
                  {plan.description}
                </p>
              ) : (
                <p className="text-xs text-muted">
                  No notes added yet. Click Edit to add goals, reminders, or program notes for this plan.
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
