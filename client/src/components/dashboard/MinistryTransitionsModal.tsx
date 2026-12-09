import React, { useMemo, useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Check, ExternalLink, Loader2, Search, Sparkles, X } from "lucide-react";
import { ModalPanel } from "../common/ModalPanel";
import { Pagination } from "../common/Pagination";
import { Member, Ministry } from "../../types";

export type AgingOutMemberItem = Member & {
  current_age: number;
  current_ministry_name?: string;
  household_name?: string;
  suggested_next_ministry: Ministry | null;
};

interface MinistryTransitionsModalProps {
  open: boolean;
  members: AgingOutMemberItem[];
  initialSearch?: string;
  promotingId: number | null;
  isBulkPromoting: boolean;
  onClose: () => void;
  onViewMember: (member: AgingOutMemberItem) => void;
  onPromoteOne: (member: AgingOutMemberItem) => Promise<void>;
  onPromoteAll: () => Promise<void>;
}

const PAGE_SIZE = 10;

export const MinistryTransitionsModal: React.FC<MinistryTransitionsModalProps> = ({
  open,
  members,
  initialSearch = "",
  promotingId,
  isBulkPromoting,
  onClose,
  onViewMember,
  onPromoteOne,
  onPromoteAll,
}) => {
  const [search, setSearch] = useState(initialSearch);
  const [targetFilter, setTargetFilter] = useState<string>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);

  useEffect(() => {
    if (open) {
      setSearch(initialSearch);
      setTargetFilter("all");
      setPage(1);
    }
  }, [open, initialSearch]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const targetCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of members) {
      const name = m.suggested_next_ministry?.name || "Next Ministry";
      map.set(name, (map.get(name) || 0) + 1);
    }
    return Array.from(map.entries());
  }, [members]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      const targetName = m.suggested_next_ministry?.name || "Next Ministry";
      if (targetFilter !== "all" && targetName !== targetFilter) return false;
      if (!q) return true;
      const fullName = `${m.first_name} ${m.last_name}`.toLowerCase();
      return (
        fullName.includes(q) ||
        targetName.toLowerCase().includes(q) ||
        String(m.current_ministry_name || "").toLowerCase().includes(q)
      );
    });
  }, [members, search, targetFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-label="Ministry Transitions Review"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[var(--surface)] border border-[var(--border)] rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
      >
      {/* Header */}
      <div className="px-6 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3 shrink-0">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-[var(--text)]">Ministry Transitions Review</h2>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
              {members.length} {members.length === 1 ? "Member" : "Members"}
            </span>
          </div>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Promote members individually or auto-promote everyone according to DPC age and civil status rules.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-2 rounded-xl hover:bg-[var(--surface-2)] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer transition-colors"
          aria-label="Close modal"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Search & Target Ministry Filter Bar (handles 1 or 200+ members cleanly) */}
      {members.length > 1 && (
        <div className="px-6 py-3 border-b border-[var(--border)] bg-[var(--surface-2)]/50 space-y-2.5 shrink-0">
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search member name or target ministry..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] focus:outline-none focus:border-amber-500"
            />
          </div>
          {targetCounts.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setTargetFilter("all");
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                  targetFilter === "all"
                    ? "bg-amber-500 text-white border-amber-600"
                    : "bg-[var(--surface)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text)]"
                }`}
              >
                All ({members.length})
              </button>
              {targetCounts.map(([name, count]) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => {
                    setTargetFilter(name);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                    targetFilter === name
                      ? "bg-amber-500 text-white border-amber-600"
                      : "bg-[var(--surface)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text)]"
                  }`}
                >
                  → {name} ({count})
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Member List */}
      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-2.5">
        {paged.length === 0 ? (
          <div className="text-center py-10 text-xs text-[var(--text-muted)]">
            {members.length === 0
              ? "All members are up to date in their ministries."
              : "No matching members found for this filter."}
          </div>
        ) : (
          paged.map((m) => {
            const isPromotingThis = promotingId === m.id;
            const statusLabel =
              (m.civil_status === "Widowed" || m.civil_status === "Separated") && m.has_children
                ? `${m.civil_status} · w/ Kids`
                : (m.civil_status || "Single");
            return (
              <div
                key={m.id}
                className="p-3.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => onViewMember(m)}
                      className="text-sm font-semibold text-[var(--text)] hover:text-amber-500 truncate cursor-pointer text-left transition-colors"
                      title="Open Member Details"
                    >
                      {m.first_name} {m.last_name}
                    </button>
                    <span className="text-[11px] px-2 py-0.5 rounded-md bg-[var(--surface-2)] text-[var(--text-muted)] font-medium">
                      Age {m.current_age}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 font-medium">
                      {statusLabel}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)] mt-1.5 flex-wrap">
                    <span>{m.current_ministry_name || "Current Ministry"}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <strong className="text-[var(--text)]">
                      {m.suggested_next_ministry?.name || "Next Ministry"}
                    </strong>
                  </div>
                </div>

                <div className="self-start sm:self-center flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isPromotingThis || isBulkPromoting}
                    onClick={() => onViewMember(m)}
                    className="px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] hover:bg-[var(--surface)] text-[var(--text)] text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Details</span>
                  </button>
                  <button
                    type="button"
                    disabled={isPromotingThis || isBulkPromoting || !m.suggested_next_ministry}
                    onClick={() => void onPromoteOne(m)}
                    className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    {isPromotingThis ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>{isPromotingThis ? "Promoting..." : "Promote"}</span>
                  </button>
                </div>
              </div>
            );
          })
        )}

        {filtered.length > pageSize && (
          <div className="pt-2">
            <Pagination
              page={safePage}
              pageSize={pageSize}
              total={filtered.length}
              label="members"
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="px-6 py-3.5 border-t border-[var(--border)] bg-[var(--surface-2)]/40 flex items-center justify-between gap-3 shrink-0 flex-wrap">
        <button
          type="button"
          onClick={onClose}
          disabled={isBulkPromoting}
          className="px-4 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-2)] text-xs font-medium text-[var(--text)] cursor-pointer transition-colors"
        >
          Close
        </button>

        {members.length > 0 && (
          <button
            type="button"
            disabled={isBulkPromoting || promotingId !== null}
            onClick={() => void onPromoteAll()}
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
          >
            {isBulkPromoting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>
              {isBulkPromoting
                ? "Promoting All..."
                : `Auto-Promote All (${members.length})`}
            </span>
          </button>
        )}
      </div>
      </ModalPanel>
    </div>,
    document.body
  );
};
