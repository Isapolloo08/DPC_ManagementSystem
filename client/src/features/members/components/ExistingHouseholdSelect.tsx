import React, { useEffect, useMemo, useState } from "react";
import { Check, Search, X } from "lucide-react";
import type { Household } from "../../../types";

interface ExistingHouseholdSelectProps {
  households: Household[];
  value: string;
  disabled?: boolean;
  onChange: (id: string) => void;
}

const MAX_QUICK_RESULTS = 50;

export const ExistingHouseholdSelect: React.FC<ExistingHouseholdSelectProps> = ({
  households,
  value,
  disabled = false,
  onChange,
}) => {
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (disabled) setQuery("");
  }, [disabled]);

  const normalizedQuery = query.trim().toLowerCase();

  const filteredHouseholds = useMemo(() => {
    if (!normalizedQuery) return households;
    return households.filter((h) => {
      const name = (h.name || "").toLowerCase();
      const address = (h.address || "").toLowerCase();
      return name.includes(normalizedQuery) || address.includes(normalizedQuery);
    });
  }, [households, normalizedQuery]);

  const selectOptions = useMemo(() => {
    if (!normalizedQuery) return households;
    if (!value) return filteredHouseholds;
    const hasSelected = filteredHouseholds.some((h) => String(h.id) === String(value));
    if (hasSelected) return filteredHouseholds;
    const selected = households.find((h) => String(h.id) === String(value));
    return selected ? [selected, ...filteredHouseholds] : filteredHouseholds;
  }, [filteredHouseholds, households, normalizedQuery, value]);

  const quickResults = useMemo(
    () => filteredHouseholds.slice(0, MAX_QUICK_RESULTS),
    [filteredHouseholds]
  );

  const handlePick = (id: string) => {
    onChange(id);
    setQuery("");
  };

  return (
    <div className="p-3 bg-white rounded-xl border border-indigo-100 space-y-2 animate-in fade-in duration-150">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-medium text-indigo-950">
          Select Registered Household:
        </label>
        {normalizedQuery && (
          <span className="text-[11px] font-medium text-indigo-600">
            {filteredHouseholds.length} {filteredHouseholds.length === 1 ? "match" : "matches"}
          </span>
        )}
      </div>

      {/* Live Search Box */}
      <div className="relative">
        <Search
          aria-hidden="true"
          className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
        />
        <input
          type="text"
          value={query}
          disabled={disabled}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setQuery("");
            } else if (e.key === "Enter" && normalizedQuery && filteredHouseholds.length > 0) {
              e.preventDefault();
              handlePick(String(filteredHouseholds[0].id));
            }
          }}
          placeholder="Search household name or address..."
          aria-label="Search existing household"
          className="w-full bg-[var(--surface-2)] pl-8 pr-8 py-2 rounded-xl border border-gray-200 focus:outline-none focus:border-indigo text-xs text-indigo-950 placeholder:text-muted disabled:opacity-60 disabled:cursor-not-allowed"
        />
        {query && !disabled && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Clear household search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-indigo-950 p-0.5 rounded-md cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Quick-Pick Filtered List when searching */}
      {normalizedQuery && !disabled && (
        <div
          role="listbox"
          aria-label="Matching households"
          className="max-h-48 overflow-y-auto rounded-xl border border-indigo-200 bg-white divide-y divide-gray-100 shadow-sm"
        >
          {quickResults.length === 0 ? (
            <div className="px-3 py-3 text-xs text-muted text-center">
              No households matching &ldquo;{query.trim()}&rdquo;
            </div>
          ) : (
            <>
              {quickResults.map((h) => {
                const isSelected = String(h.id) === String(value);
                return (
                  <button
                    key={h.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handlePick(String(h.id))}
                    className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-indigo-50 text-indigo-950 font-semibold"
                        : "hover:bg-indigo-50/60 text-indigo-950"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{h.name}</div>
                      {h.address && (
                        <div className="truncate text-[11px] text-muted">{h.address}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] text-muted">
                        ({h.member_count || 0} family members)
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-indigo-600" />}
                    </div>
                  </button>
                );
              })}
              {filteredHouseholds.length > MAX_QUICK_RESULTS && (
                <div className="px-3 py-1.5 text-[11px] text-muted bg-gray-50 text-center">
                  Showing first {MAX_QUICK_RESULTS} of {filteredHouseholds.length} matches — keep typing to narrow down.
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Synchronized Native Select (preserves full keyboard & form compatibility) */}
      <select
        data-guide="member-household"
        value={value}
        disabled={disabled}
        onChange={(e) => {
          onChange(e.target.value);
          setQuery("");
        }}
        className="w-full bg-[var(--surface-2)] p-2.5 rounded-xl border border-gray-200 focus:outline-none focus:border-indigo font-medium text-xs text-indigo-950 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
      >
        <option value="">-- Choose Existing Household --</option>
        {selectOptions.map((h) => (
          <option key={h.id} value={h.id}>
            {" "}
            {h.name} ({h.member_count || 0} family members)
          </option>
        ))}
      </select>
    </div>
  );
};
