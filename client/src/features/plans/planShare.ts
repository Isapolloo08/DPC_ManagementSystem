import type { PlanDetail } from "../../types";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] || ch)
  );
}

function formatDate(date?: string | null): string {
  if (!date) return "Date TBD";
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime())) return date;
  return parsed.toLocaleDateString("en-PH", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatPlanForChat(plan: PlanDetail): string {
  const lines: string[] = [];
  const scope = plan.ministry_name ? `${plan.ministry_name} Ministry` : "Church-wide";
  const typeLabel = plan.plan_type === "event" ? "Event Plan" : "Ministry Plan";

  lines.push(`${plan.title} (${typeLabel} · ${scope})`);
  lines.push(`Status: ${plan.status.replace("_", " ").toUpperCase()} | Target: ${formatDate(plan.target_date)}${plan.location ? ` | Location: ${plan.location}` : ""}`);
  if (plan.description) {
    lines.push("");
    lines.push(plan.description);
  }

  lines.push("");
  lines.push(`VOLUNTEER TASKS (${plan.tasks.filter((t) => t.status === "done").length}/${plan.tasks.length} done):`);
  if (!plan.tasks.length) {
    lines.push("- No tasks listed yet.");
  } else {
    for (const task of plan.tasks) {
      const box = task.status === "done" ? "[x]" : task.status === "in_progress" ? "[~]" : "[ ]";
      const who = task.assignee_display ? ` — ${task.assignee_display}` : "";
      const due = task.due_date ? ` (Due ${formatDate(task.due_date)})` : "";
      lines.push(`${box} ${task.title}${who}${due}`);
    }
  }

  lines.push("");
  lines.push(`NEEDS & SUPPLIES (${plan.needs.filter((n) => n.status === "ready").length}/${plan.needs.length} ready):`);
  if (!plan.needs.length) {
    lines.push("- No supplies listed yet.");
  } else {
    for (const need of plan.needs) {
      const tag = need.status === "ready" ? "[READY]" : need.status === "acquired" ? "[ACQUIRED]" : "[NEEDED]";
      const qty = need.quantity ? ` (${need.quantity})` : "";
      const who = need.assigned_to ? ` — ${need.assigned_to}` : "";
      lines.push(`${tag} ${need.item_name}${qty}${who}`);
    }
  }

  lines.push("");
  lines.push("— Daet Presbyterian Church");
  return lines.join("\n");
}

export function printPlanSheet(plan: PlanDetail): boolean {
  const win = window.open("", "_blank", "width=820,height=920");
  if (!win) return false;
  win.opener = null;

  const scope = plan.ministry_name ? `${plan.ministry_name} Ministry` : "Church-wide";
  const typeLabel = plan.plan_type === "event" ? "Event Plan" : "Ministry Plan";

  const taskRows = plan.tasks.length
    ? plan.tasks
        .map(
          (t) => `<tr>
            <td style="width:28px;text-align:center;">${t.status === "done" ? "&#9745;" : "&#9744;"}</td>
            <td><strong>${escapeHtml(t.title)}</strong>${t.notes ? `<div style="color:#475467;font-size:12px;margin-top:2px;">${escapeHtml(t.notes)}</div>` : ""}</td>
            <td>${escapeHtml(t.assignee_display || "Unassigned")}</td>
            <td>${escapeHtml(t.due_date ? formatDate(t.due_date) : "—")}</td>
            <td style="text-transform:capitalize;">${escapeHtml(t.status.replace("_", " "))}</td>
          </tr>`
        )
        .join("")
    : `<tr><td colspan="5" style="color:#667085;text-align:center;padding:16px;">No volunteer tasks recorded.</td></tr>`;

  const needRows = plan.needs.length
    ? plan.needs
        .map(
          (n) => `<tr>
            <td><strong>${escapeHtml(n.item_name)}</strong>${n.notes ? `<div style="color:#475467;font-size:12px;margin-top:2px;">${escapeHtml(n.notes)}</div>` : ""}</td>
            <td>${escapeHtml(n.quantity || "1")}</td>
            <td>${escapeHtml(n.assigned_to || "—")}</td>
            <td style="text-transform:capitalize;">${escapeHtml(n.status)}</td>
          </tr>`
        )
        .join("")
    : `<tr><td colspan="4" style="color:#667085;text-align:center;padding:16px;">No supplies or needs recorded.</td></tr>`;

  win.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(plan.title)} — Prep Sheet</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #101828; margin: 32px; line-height: 1.5; }
    .header { border-bottom: 3px solid #c99738; padding-bottom: 14px; margin-bottom: 20px; }
    .eyebrow { font-size: 11px; letter-spacing: 1.5px; text-transform: uppercase; color: #1b2a4a; font-weight: 700; margin: 0 0 6px 0; }
    h1 { margin: 0 0 6px 0; font-size: 22px; color: #1b2a4a; }
    .meta { font-size: 13px; color: #475467; }
    h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.8px; color: #1b2a4a; margin: 24px 0 10px 0; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { border: 1px solid #d0d5dd; padding: 8px 10px; text-align: left; vertical-align: top; }
    th { background: #f8fafc; font-weight: 600; color: #344054; font-size: 12px; }
    .desc { background: #f8fafc; border: 1px solid #e4e7ec; border-radius: 8px; padding: 12px 14px; font-size: 13px; color: #344054; margin-bottom: 16px; white-space: pre-wrap; }
    .footer { margin-top: 28px; font-size: 11px; color: #667085; border-top: 1px solid #e4e7ec; padding-top: 10px; }
    @media print { body { margin: 16px; } }
  </style>
</head>
<body>
  <div class="header">
    <p class="eyebrow">Daet Presbyterian Church &middot; ${escapeHtml(typeLabel)} &middot; ${escapeHtml(scope)}</p>
    <h1>${escapeHtml(plan.title)}</h1>
    <div class="meta">Status: <strong>${escapeHtml(plan.status.replace("_", " "))}</strong> &middot; Target Date: <strong>${escapeHtml(formatDate(plan.target_date))}</strong>${plan.location ? ` &middot; Location: <strong>${escapeHtml(plan.location)}</strong>` : ""}</div>
  </div>
  ${plan.description ? `<div class="desc">${escapeHtml(plan.description)}</div>` : ""}
  <h2>Volunteer Tasks</h2>
  <table>
    <thead><tr><th></th><th>Task</th><th>Assigned To</th><th>Due Date</th><th>Status</th></tr></thead>
    <tbody>${taskRows}</tbody>
  </table>
  <h2>Needs &amp; Supplies</h2>
  <table>
    <thead><tr><th>Item</th><th>Qty</th><th>In Charge</th><th>Status</th></tr></thead>
    <tbody>${needRows}</tbody>
  </table>
  <div class="footer">Printed from Daet Presbyterian Church Management System on ${escapeHtml(new Date().toLocaleString("en-PH", { timeZone: "Asia/Manila" }))}</div>
</body>
</html>`);
  win.document.close();
  win.focus();
  win.print();
  return true;
}
