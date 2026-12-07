import React, { useEffect, useMemo, useRef, useState } from "react";
import { MapPin, Search, X } from "lucide-react";
import { api } from "../../api";
import type { SystemLookup } from "../../types";

interface LocationSearchPickerProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

export const LocationSearchPicker: React.FC<LocationSearchPickerProps> = ({
  value,
  onChange,
  placeholder = "Search church venue or choose Other...",
  ariaLabel = "Location",
  className = "",
}) => {
  const [locations, setLocations] = useState<SystemLookup[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [isOtherMode, setIsOtherMode] = useState(false);
  const [searchText, setSearchText] = useState(value);
  const containerRef = useRef<HTMLDivElement>(null);
  const customInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    api
      .getLookups({ type: "event_location", active_only: true })
      .then((res) => {
        if (active) setLocations(Array.isArray(res) ? res : []);
      })
      .catch(() => {
        if (active) setLocations([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Keep searchText synced if external value changes (e.g. switching plans or resetting form)
  useEffect(() => {
    setSearchText(value);
    if (!value) {
      setIsOtherMode(false);
    }
  }, [value]);

  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, []);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return locations;
    return locations.filter(
      (loc) =>
        loc.name.toLowerCase().includes(q) ||
        (loc.description && loc.description.toLowerCase().includes(q))
    );
  }, [locations, searchText]);

  if (isOtherMode) {
    return (
      <div className={`space-y-1.5 ${className}`}>
        <div className="relative">
          <MapPin
            size={13}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
            aria-hidden="true"
          />
          <input
            ref={customInputRef}
            type="text"
            maxLength={255}
            aria-label={`${ariaLabel} (Other / custom)`}
            placeholder="Type custom / off-site location..."
            className="ui-input !pl-8 !pr-24"
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
          <button
            type="button"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-medium text-indigo hover:underline cursor-pointer"
            onClick={() => {
              setIsOtherMode(false);
              setSearchText("");
              onChange("");
              setOpen(true);
            }}
          >
            Choose venue
          </button>
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className={`plan-volunteer-picker ${className}`}>
      <div className="relative">
        <Search
          size={13}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
          aria-hidden="true"
        />
        <input
          type="text"
          maxLength={255}
          aria-label={ariaLabel}
          placeholder={placeholder}
          className={`ui-input !pl-8 ${searchText ? "!pr-8" : ""}`}
          value={searchText}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            const next = e.target.value;
            setSearchText(next);
            onChange(next);
            setOpen(true);
          }}
        />
        {searchText && (
          <button
            type="button"
            aria-label="Clear location"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-[var(--text)] cursor-pointer"
            onClick={() => {
              setSearchText("");
              onChange("");
            }}
          >
            <X size={13} />
          </button>
        )}
      </div>

      {open && (
        <div className="plan-volunteer-dropdown" role="listbox" aria-label="Church venues and locations">
          <div className="plan-volunteer-dropdown-head">
            <span>Church venues ({filtered.length})</span>
          </div>
          <div className="max-h-48 overflow-y-auto divide-y divide-[var(--ui-border)]">
            {loading ? (
              <div className="px-3 py-2.5 text-xs text-muted">Loading locations…</div>
            ) : filtered.length === 0 ? (
              <div className="px-3 py-2 text-xs text-muted">No matching church venue found.</div>
            ) : (
              filtered.map((loc) => (
                <button
                  key={loc.id}
                  type="button"
                  role="option"
                  aria-selected={value === loc.name}
                  className={`plan-volunteer-option ${value === loc.name ? "is-selected" : ""}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setSearchText(loc.name);
                    onChange(loc.name);
                    setOpen(false);
                  }}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <MapPin size={12} className="text-muted shrink-0" />
                    <span className="font-medium truncate">{loc.name}</span>
                  </span>
                  {loc.description && (
                    <span className="text-[11px] text-muted truncate">{loc.description}</span>
                  )}
                </button>
              ))
            )}
            <button
              type="button"
              role="option"
              aria-selected={false}
              className="plan-volunteer-option font-medium text-indigo"
              onMouseDown={(e) => {
                e.preventDefault();
                setIsOtherMode(true);
                setOpen(false);
                if (locations.some((l) => l.name === value)) {
                  onChange("");
                }
                setTimeout(() => customInputRef.current?.focus(), 0);
              }}
            >
              <span>+ Other (custom / off-site location)</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
