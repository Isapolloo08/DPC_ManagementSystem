import React, { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Loader2 } from "lucide-react";
import { operationActivity } from "../../services/operationActivity";

const READ_SHOW_DELAY_MS = 200;

export function GlobalOperationIndicator() {
  const activity = useSyncExternalStore(operationActivity.subscribe, operationActivity.getSnapshot);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!activity.count) {
      setVisible(false);
      return;
    }
    if (activity.priority > 0 || visible) {
      setVisible(true);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), READ_SHOW_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [activity.count, activity.priority, visible]);

  if (!activity.count || !visible) return null;

  return createPortal(
    <div className="global-operation-indicator pointer-events-none fixed bottom-4 right-3 sm:bottom-5 sm:right-5 z-[10000] max-w-[calc(100vw-1.5rem)]">
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        aria-label="System activity"
        className="w-fit max-w-full overflow-hidden rounded-2xl border border-indigo-200 bg-white shadow-lg text-charcoal"
      >
        <div className="h-1 overflow-hidden bg-indigo-100" aria-hidden="true">
          <div className="global-operation-progress h-full w-1/3 bg-amber-500" />
        </div>
        <div className="px-4 py-3 flex items-center gap-3">
          <Loader2 aria-hidden="true" className="w-5 h-5 text-indigo animate-spin shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-medium text-indigo-950">{activity.message}</p>
            <p className="text-[12px] text-muted mt-0.5">
              {activity.count > 1 ? `${activity.count} operations running` : "Please wait while this finishes."}
            </p>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
