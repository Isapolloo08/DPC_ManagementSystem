import { useEffect, useRef, useState } from "react";
import { Database, RefreshCw } from "lucide-react";
import { api } from "../../api";
import { socket } from "../../socket";
import type { BackupStorageResponse } from "../../types";
import { Button } from "../common/Button";

function formatBytes(bytes: number) {
  return bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(2)} GB` : `${(bytes / 1024 ** 2).toFixed(2)} MB`;
}

export function StorageUsagePanel({ onBackup }: { onBackup: () => void }) {
  const [usage, setUsage] = useState<BackupStorageResponse | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState("MB");
  const [saving, setSaving] = useState(false);
  const refresh = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    let alive = true;
    let pending = false;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      if (!alive || pending || document.hidden) return;
      pending = true;
      setBusy(true);
      try {
        const result = await api.getBackupStorage();
        if (!Number.isSafeInteger(result.databaseBytes) || result.databaseBytes < 0 || !result.updatedAt) throw new Error("Storage measurement unavailable.");
        if (alive) { setUsage(result); setError(""); }
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : "Unable to measure storage.");
      } finally {
        pending = false;
        if (alive) setBusy(false);
      }
    }
    refresh.current = load;
    void load();
    const interval = setInterval(() => void load(), 30_000);
    const changed = (event: string) => {
      if (!event.endsWith(":changed")) return;
      clearTimeout(debounce);
      debounce = setTimeout(() => void load(), 1500);
    };
    const visible = () => { void load(); };
    socket.onAny(changed);
    socket.on("connect", visible);
    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);
    return () => {
      alive = false;
      clearInterval(interval);
      clearTimeout(debounce);
      socket.offAny(changed);
      socket.off("connect", visible);
      window.removeEventListener("focus", visible);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);

  const percent = usage?.budgetBytes ? usage.databaseBytes / usage.budgetBytes * 100 : null;
  const warning = percent !== null && percent >= 80;
  async function save(clear = false) {
    const bytes = clear ? null : Math.round(Number(amount) * (unit === "GB" ? 1024 ** 3 : 1024 ** 2));
    if (bytes !== null && (!amount.trim() || !Number.isSafeInteger(bytes) || bytes < 1024 ** 2 || bytes > 100 * 1024 ** 4)) {
      setError("Enter a reminder size between 1 MB and 100 TB."); return;
    }
    setSaving(true);
    try {
      await api.setBackupStorageBudget(bytes);
      setUsage(previous => previous ? { ...previous, budgetBytes: bytes } : previous);
      setEditing(false);
      setError("");
      await refresh.current();
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to save reminder."); }
    finally { setSaving(false); }
  }

  return <section aria-label="Database storage" className="rounded-2xl border border-indigo-100 bg-white p-5 sm:p-6 space-y-4 min-w-0">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex gap-3 items-start">
        <span className="rounded-xl p-2.5 bg-indigo-50 text-indigo"><Database aria-hidden="true" className="w-5 h-5" /></span>
        <div><h3 className="font-semibold text-indigo-950">Database storage</h3>
          <p className="text-xs text-muted mt-1">Updates after system changes and every 30 seconds while this tab is visible.</p></div>
      </div>
      <Button size="sm" pending={busy} aria-label="Refresh storage usage" onClick={() => void refresh.current()}><RefreshCw aria-hidden="true" className="w-3.5 h-3.5" /> Refresh</Button>
    </div>
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="text-3xl font-semibold text-indigo-950 tabular-nums">{usage ? formatBytes(usage.databaseBytes) : "Measuring..."}</p>
        <p className="text-xs text-muted mt-1">{usage ? `Measured ${new Date(usage.updatedAt).toLocaleTimeString()}` : "Waiting for a storage measurement"}{error && usage ? " / Previous measurement" : ""}</p></div>
      <Button size="sm" onClick={() => { setAmount(usage?.budgetBytes ? String(usage.budgetBytes / 1024 ** 2) : ""); setUnit("MB"); setEditing(!editing); }}>{editing ? "Cancel reminder settings" : "Set backup reminder"}</Button>
    </div>
    {percent !== null && <div className="space-y-2">
      <div className="flex flex-wrap justify-between gap-2 text-xs text-muted"><span>{percent.toFixed(1)}% of {formatBytes(usage!.budgetBytes!)} reminder budget</span><span>{warning ? percent >= 100 ? "Reminder budget reached" : "Approaching reminder budget" : "Below reminder budget"}</span></div>
      <div role="progressbar" aria-label="Storage reminder budget usage" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(percent))} aria-valuetext={`${percent.toFixed(1)} percent of reminder budget`} className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className={warning ? "h-full bg-amber-500" : "h-full bg-emerald-500"} style={{ width: `${Math.min(percent, 100)}%` }} /></div>
    </div>}
    {usage && percent === null && <p className="text-xs text-muted">No total storage cap is configured. Set a reminder budget to get a backup prompt at 80% usage.</p>}
    {warning && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3"><p className="text-sm text-amber-800">Storage has reached {percent!.toFixed(1)}% of your reminder budget. Keep a current backup.</p><Button size="sm" onClick={onBackup}>Back up now</Button></div>}
    {editing && <form className="flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); void save(); }}>
      <div><label className="ui-field" htmlFor="storage-budget">Reminder budget</label><input id="storage-budget" className="ui-input mt-1" type="number" min="0.001" step="any" value={amount} onChange={event => setAmount(event.target.value)} disabled={saving} /></div>
      <div><label className="ui-field" htmlFor="storage-budget-unit">Unit</label><select id="storage-budget-unit" className="ui-input mt-1" value={unit} onChange={event => setUnit(event.target.value)} disabled={saving}><option>MB</option><option>GB</option></select></div>
      <Button size="sm" type="submit" pending={saving}>Save reminder</Button><Button size="sm" disabled={saving} onClick={() => void save(true)}>Clear reminder</Button>
    </form>}
    {error && <p role="alert" className="ui-error text-sm">{error}{usage ? " Showing the previous measurement; refresh to retry." : " Refresh to retry."}</p>}
    <p className="text-xs text-muted">Includes database records, indexes and database overhead; this is not the JSON backup file size. Backing up creates a copy and does not free storage. The backend 50 MB request limit applies to uploads, not total database storage.</p>
  </section>;
}
