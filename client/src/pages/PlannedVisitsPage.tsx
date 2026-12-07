import { useEffect, useRef, useState } from 'react';
import {
  CalendarDays, Users, ArrowUpRight, RefreshCw, Clock, MessageSquare,
  CheckCircle2, X, Circle, Save, Search, Mail, Phone, Baby, HelpCircle
} from 'lucide-react';
import { FilterPanel } from '../components/common/FilterPanel';
import { Pagination } from '../components/common/Pagination';
import { PageHeader } from '../components/common/PageHeader';
import { AnimatedNumber } from '../components/common/AnimatedNumber';
import { Button } from '../components/common/Button';
import { ListSkeleton, AttendanceTableSkeleton } from '../components/common/SkeletonLoader';
import { ViewportOverlay } from '../components/common/ViewportOverlay';
import { PendingOnlineVisits } from '../components/visits/PendingOnlineVisits';
import { useDebouncedValue } from '../hooks/useListPagination';
import { api, PlannedVisit, PlannedVisitSummary } from '../api';
import './plannedVisits.css';

const statuses = ['New', 'Contacted', 'Visited', 'Cancelled'] as const;
const dateLabel = (date: string) =>
  new Date(date + 'T00:00:00Z').toLocaleDateString('en-PH', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
const submittedLabel = (date: string) =>
  new Date(date).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
const fieldClass = 'ui-input mt-1.5';

function VisitStatus({ status }: { status: string }) {
  const Icon =
    status === 'Visited'
      ? CheckCircle2
      : status === 'Contacted'
        ? MessageSquare
        : status === 'Cancelled'
          ? X
          : Circle;
  const tone =
    status === 'Visited'
      ? 'emerald'
      : status === 'Contacted'
        ? 'sky'
        : status === 'Cancelled'
          ? 'neutral'
          : 'amber';
  return (
    <span className={`visit-status visit-status--${tone}`}>
      <Icon size={12} aria-hidden="true" />
      {status}
    </span>
  );
}

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

export function PlannedVisitsPage() {
  const [items, setItems] = useState<PlannedVisitSummary[]>([]);
  const [pageSize, setPageSize] = useState(20);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [date, setDate] = useState('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search.trim(), 250);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState<PlannedVisit | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [editStatus, setEditStatus] = useState<PlannedVisit['status']>('New');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const requestId = useRef(0);
  const drawerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    api
      .getPlannedVisits({ page, limit: pageSize, status, visit_date: date, search: debouncedSearch })
      .then((result) => {
        if (cancelled) return;
        setItems(result.items);
        setTotal(result.total);
        if (page > result.totalPages) setPage(result.totalPages);
      })
      .catch((failure) => {
        if (!cancelled) setError(failure instanceof Error ? failure.message : 'Unable to load visits.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, pageSize, status, date, debouncedSearch, refresh]);

  useEffect(() => () => { requestId.current++; }, []);

  const drawerOpen = Boolean(selected || detailLoading || detailError);

  useEffect(() => {
    if (!drawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    drawerRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) {
        requestId.current++;
        setSelected(null);
        setDetailLoading(false);
        setDetailError('');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
      if (triggerRef.current?.isConnected) triggerRef.current.focus({ preventScroll: true });
    };
  }, [drawerOpen, saving]);

  const closeDrawer = () => {
    if (saving) return;
    requestId.current++;
    setSelected(null);
    setDetailLoading(false);
    setDetailError('');
  };

  const open = async (id: number) => {
    if (saving) return;
    if (!drawerOpen && document.activeElement instanceof HTMLElement) {
      triggerRef.current = document.activeElement;
    }
    const current = ++requestId.current;
    setSelected(null);
    setDetailLoading(true);
    setDetailError('');
    setSaved(false);
    try {
      const result = await api.getPlannedVisit(id);
      if (current !== requestId.current) return;
      setSelected(result);
      setEditStatus(result.status);
      setNotes(result.staff_notes);
    } catch (failure) {
      if (current === requestId.current) {
        setDetailError(failure instanceof Error ? failure.message : 'Unable to load visit.');
      }
    } finally {
      if (current === requestId.current) setDetailLoading(false);
    }
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected || saving) return;
    setSaving(true);
    setDetailError('');
    setSaved(false);
    try {
      await api.updatePlannedVisit(selected.id, { status: editStatus, staff_notes: notes });
      setSelected((current) => (current ? { ...current, status: editStatus, staff_notes: notes } : null));
      setSaved(true);
      setRefresh((value) => value + 1);
    } catch (failure) {
      setDetailError(failure instanceof Error ? failure.message : 'Unable to save visit.');
    } finally {
      setSaving(false);
    }
  };

  const hasFilters = Boolean(status || date || search.trim());
  const reset = () => {
    setStatus('');
    setDate('');
    setSearch('');
    setPage(1);
    setRefresh((value) => value + 1);
  };

  return (
    <section className="planned-visits space-y-4 text-charcoal">
      <PageHeader
        icon={<CalendarDays />}
        title="Planned visits"
        description="Review upcoming Sunday visitor plans and coordinate welcome follow-ups."
        meta={
          <span className="inline-flex items-center gap-1.5 text-xs text-muted">
            <Clock size={13} />
            Philippine time · UTC+8
          </span>
        }
        actions={
          <Button disabled={loading} onClick={() => setRefresh((value) => value + 1)}>
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            Refresh visits
          </Button>
        }
      />

      {/* Compact Online Sync Strip (expands automatically when pending online visits exist) */}
      <PendingOnlineVisits onImported={() => setRefresh((value) => value + 1)} />

      {/* Single Unified Filter Bar (no card-inside-a-card nesting) */}
      <FilterPanel
        title="Visit filters"
        summary={[status || 'All statuses', date || 'All dates', search.trim() ? `"${search.trim()}"` : '']
          .filter(Boolean)
          .join(' · ')}
        aria-label="Visit filters"
      >
        <div className="visit-filters-bar space-y-3">
          {/* 1-click Status Pills */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter visits by status">
            {(['', ...statuses] as const).map((value) => {
              const active = status === value;
              return (
                <button
                  key={value || 'all'}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setStatus(value);
                    setPage(1);
                  }}
                  className={`visit-filter-pill ${active ? 'is-active' : ''}`}
                >
                  {value || 'All visits'}
                </button>
              );
            })}
          </div>

          {/* Search + Date + Clear */}
          <div className="grid gap-3 sm:grid-cols-[1fr_200px_auto] items-center">
            <div className="relative">
              <Search
                size={14}
                aria-hidden="true"
                className="text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                type="text"
                aria-label="Search visitors"
                placeholder="Search visitor name..."
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                className="ui-input !pl-9 !pr-8"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearch('');
                    setPage(1);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-charcoal p-0.5 cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <input
              aria-label="Filter visits by date"
              className="ui-input"
              type="date"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                setPage(1);
              }}
            />

            {hasFilters && (
              <Button size="sm" onClick={reset}>
                <X size={14} />
                Clear filters
              </Button>
            )}
          </div>
        </div>
      </FilterPanel>

      {/* Main Visitor Plans Ledger + Docked Pagination */}
      {error ? (
        <div role="alert" className="visit-ledger p-5">
          <p className="text-red-700 text-sm">{error}</p>
          <Button className="mt-3" onClick={() => setRefresh((value) => value + 1)}>
            Retry
          </Button>
        </div>
      ) : loading ? (
        <AttendanceTableSkeleton columns={6} showAvatar={false} showDirectoryHeader={false} />
      ) : (
        <section className="visit-ledger visit-enter" aria-label="Visitor plans">
          <div className="visit-ledger-heading">
            <div className="flex items-center gap-2.5">
              <Users size={16} className="text-indigo" aria-hidden="true" />
              <h2 className="text-sm font-semibold">Visitor plans</h2>
              <span className="visit-total">
                <AnimatedNumber value={total} />
              </span>
            </div>
            <p className="text-xs text-muted">
              {hasFilters ? 'Filtered results' : 'Upcoming & most recent Sunday visits'}
            </p>
          </div>

          {items.length === 0 ? (
            <div className="text-center py-12 px-5 space-y-3">
              <span className="visit-empty-icon">
                <CalendarDays size={24} />
              </span>
              <h3 className="font-semibold text-sm">No planned visits match these filters.</h3>
              <p className="text-xs text-muted">
                {hasFilters
                  ? 'Try another status, date, or search term.'
                  : 'New visitor plans will appear here when submitted.'}
              </p>
              {hasFilters && <Button onClick={reset}>Clear filters</Button>}
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="visit-table w-full text-sm text-left min-w-[720px]">
                  <thead>
                    <tr>
                      {['Visitor', 'Visit date', 'Party', 'Status', 'Submitted', ''].map((label) => (
                        <th key={label || 'actions'} scope="col" className={label === '' ? 'text-right' : ''}>
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item, index) => {
                      const isSelected = selected?.id === item.id;
                      return (
                        <tr
                          key={item.id}
                          onClick={() => void open(item.id)}
                          className={`visit-row cursor-pointer ${isSelected ? 'is-selected' : ''}`}
                          style={{ animationDelay: `${Math.min(index, 6) * 35}ms` }}
                        >
                          <td>
                            <div className="flex items-center gap-3">
                              <span className="visit-avatar" aria-hidden="true">
                                {initials(item.full_name)}
                              </span>
                              <p className="font-semibold break-words max-w-60">{item.full_name}</p>
                            </div>
                          </td>
                          <td>
                            <span className="inline-flex items-center gap-2 text-xs font-medium whitespace-nowrap">
                              <CalendarDays size={14} className="text-muted" />
                              {dateLabel(item.visit_date)}
                            </span>
                          </td>
                          <td>
                            <span className="inline-flex items-center gap-1.5 text-xs">
                              <Users size={13} className="text-muted" />
                              {item.party}
                            </span>
                          </td>
                          <td>
                            <VisitStatus status={item.status} />
                          </td>
                          <td className="text-muted text-xs whitespace-nowrap">
                            <time dateTime={item.created_at}>{submittedLabel(item.created_at)}</time>
                          </td>
                          <td className="text-right">
                            <button
                              type="button"
                              disabled={saving}
                              className="visit-view"
                              onClick={(event) => {
                                event.stopPropagation();
                                void open(item.id);
                              }}
                              aria-label={`View visit for ${item.full_name}`}
                            >
                              View
                              <ArrowUpRight size={14} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="md:hidden divide-y divide-gray-100">
                {items.map((item, index) => (
                  <article
                    key={item.id}
                    className="visit-mobile-card visit-row"
                    style={{ animationDelay: `${Math.min(index, 6) * 35}ms` }}
                    aria-label={`Visit plan for ${item.full_name}`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="visit-avatar shrink-0" aria-hidden="true">
                        {initials(item.full_name)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-semibold text-sm break-words">{item.full_name}</h3>
                        <p className="text-xs text-muted mt-0.5">
                          {dateLabel(item.visit_date)} · {item.party}
                        </p>
                      </div>
                      <VisitStatus status={item.status} />
                    </div>
                    <div className="flex items-center justify-between gap-3 mt-3 pt-3 border-t border-gray-100">
                      <time dateTime={item.created_at} className="text-[11px] text-muted">
                        Submitted {submittedLabel(item.created_at)}
                      </time>
                      <button
                        type="button"
                        disabled={saving}
                        className="visit-view shrink-0"
                        onClick={() => void open(item.id)}
                        aria-label={`View visit for ${item.full_name}`}
                      >
                        View
                        <ArrowUpRight size={14} />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}

          {/* Docked Pagination Footer */}
          <div className="visit-ledger-footer">
            <Pagination
              label="planned visits"
              page={page}
              pageSize={pageSize}
              total={total}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
              loading={loading}
            />
          </div>
        </section>
      )}

      {/* Slide-Over Visitor Detail Drawer (keeps table scroll position intact) */}
      {drawerOpen && (
        <ViewportOverlay
          className="z-[90] bg-slate-950/45 backdrop-blur-[2px] flex justify-end"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeDrawer();
          }}
        >
          <section
            ref={drawerRef}
            tabIndex={-1}
            aria-label="Visit details"
            className="visit-drawer w-full max-w-lg h-full overflow-y-auto p-6 space-y-6 focus:outline-none"
          >
            {detailLoading && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold">Loading visitor details…</p>
                  <button
                    type="button"
                    className="ui-button ui-button--secondary ui-button--icon"
                    aria-label="Close details"
                    onClick={closeDrawer}
                  >
                    <X size={17} />
                  </button>
                </div>
                <ListSkeleton count={4} label="Loading visit details..." />
              </div>
            )}

            {detailError && !selected && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold">Visitor details</h2>
                  <button
                    type="button"
                    className="ui-button ui-button--secondary ui-button--icon"
                    aria-label="Close details"
                    onClick={closeDrawer}
                  >
                    <X size={17} />
                  </button>
                </div>
                <p role="alert" className="text-red-700 text-sm">
                  {detailError}
                </p>
              </div>
            )}

            {selected && (
              <>
                <div className="flex items-start justify-between gap-4 border-b border-[var(--ui-border)] pb-5">
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="visit-avatar visit-avatar--large" aria-hidden="true">
                      {initials(selected.full_name)}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] text-muted uppercase tracking-wider mb-1">
                        Visitor details
                      </p>
                      <h2 className="text-lg font-semibold break-words">{selected.full_name}</h2>
                      <div className="mt-2">
                        <VisitStatus status={selected.status} />
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    className="ui-button ui-button--secondary ui-button--icon shrink-0"
                    aria-label="Close details"
                    onClick={closeDrawer}
                  >
                    <X size={17} />
                  </button>
                </div>

                {detailError && (
                  <p role="alert" className="text-red-700 text-sm">
                    {detailError}
                  </p>
                )}

                <dl className="visit-detail-grid grid gap-4 sm:grid-cols-2 text-sm break-words">
                  <div>
                    <dt className="font-semibold flex items-center gap-1.5">
                      <CalendarDays size={13} aria-hidden="true" />
                      Visit
                    </dt>
                    <dd>
                      {dateLabel(selected.visit_date)} · {selected.party}
                      {selected.visitor_reply && (
                        <p className="text-xs text-muted mt-1">Visitor reply: {selected.visitor_reply}</p>
                      )}
                    </dd>
                  </div>

                  <div>
                    <dt className="font-semibold flex items-center gap-1.5">
                      <Mail size={13} aria-hidden="true" />
                      Contact
                    </dt>
                    <dd className="space-y-0.5">
                      <div>{selected.email || 'No email'}</div>
                      <div className="inline-flex items-center gap-1 text-xs text-muted">
                        <Phone size={12} aria-hidden="true" />
                        {selected.phone || 'No phone'}
                      </div>
                    </dd>
                  </div>

                  <div>
                    <dt className="font-semibold flex items-center gap-1.5">
                      <Baby size={13} aria-hidden="true" />
                      Children
                    </dt>
                    <dd>
                      {selected.bringing_children
                        ? selected.child_age_groups.join(', ') || 'Bringing children; ages not provided'
                        : 'No children this visit'}
                    </dd>
                  </div>

                  <div>
                    <dt className="font-semibold">Submitted / consent</dt>
                    <dd className="text-xs text-muted space-y-0.5">
                      <div>{submittedLabel(selected.created_at)}</div>
                      <div>Consent: {submittedLabel(selected.consent_at)}</div>
                    </dd>
                  </div>

                  <div className="sm:col-span-2 visit-question-box">
                    <dt className="font-semibold flex items-center gap-1.5">
                      <HelpCircle size={13} aria-hidden="true" />
                      Questions or accessibility needs
                    </dt>
                    <dd className="whitespace-pre-wrap mt-1">
                      {selected.questions || 'None provided'}
                    </dd>
                  </div>
                </dl>

                <form onSubmit={save} className="border-t border-[var(--ui-border)] pt-5">
                  <fieldset disabled={saving} className="space-y-4">
                    <h3 className="text-sm font-semibold flex items-center gap-2">
                      <MessageSquare size={15} className="text-indigo" />
                      Welcome &amp; follow-up
                    </h3>
                    <label className="block ui-field">
                      Status
                      <select
                        className={fieldClass}
                        value={editStatus}
                        onChange={(event) => {
                          setEditStatus(event.target.value as PlannedVisit['status']);
                          setSaved(false);
                        }}
                      >
                        {statuses.map((value) => (
                          <option key={value}>{value}</option>
                        ))}
                      </select>
                    </label>
                    <p className="text-xs text-muted">
                      Mark Visited only after confirming arrival. This does not create a member or attendance record.
                    </p>
                    <label className="block ui-field">
                      Staff notes
                      <textarea
                        className={fieldClass}
                        rows={4}
                        maxLength={4000}
                        placeholder="Add a follow-up, question, or welcome arrangement…"
                        value={notes}
                        onChange={(event) => {
                          setNotes(event.target.value);
                          setSaved(false);
                        }}
                      />
                    </label>
                    <div className="flex items-center justify-between gap-3 pt-1">
                      {saved ? (
                        <p role="status" className="text-emerald-700 text-sm flex items-center gap-1.5">
                          <CheckCircle2 size={16} />
                          Visit updated.
                        </p>
                      ) : (
                        <span />
                      )}
                      <Button variant="primary" type="submit">
                        <Save size={15} />
                        {saving ? 'Saving…' : 'Save changes'}
                      </Button>
                    </div>
                  </fieldset>
                </form>
              </>
            )}
          </section>
        </ViewportOverlay>
      )}
    </section>
  );
}
