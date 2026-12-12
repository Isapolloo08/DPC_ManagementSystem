import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../api';
import { Button } from '../common/Button';
import { PageHeader } from '../common/PageHeader';
import { CalendarDays, Check, ChevronDown, Clock, MapPin, Search, X } from 'lucide-react';
import { EventAttendancePanel } from '../events/EventAttendancePanel';
import type { EventItem } from '../../types';
import '../events/event-invitations.css';
import './event-check-in.css';

const MAX_VISIBLE_EVENTS = 40;

export function EventAttendanceCheckInView({ initialEventId }: { initialEventId?: number }) {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [selected, setSelected] = useState<number | null>(initialEventId || null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [dropdownPos, setDropdownPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const [eventSearch, setEventSearch] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await api.getEvents();
      setEvents(rows);
      setSelected(current => current || rows[0]?.id || null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load events.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);
  useEffect(() => { if (initialEventId) setSelected(initialEventId); }, [initialEventId]);

  useEffect(() => {
    if (!dropdownOpen) return;
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.max(rect.width, 360);
      const maxLeft = window.innerWidth - width - 12;
      const left = Math.max(12, Math.min(rect.right - width, maxLeft));
      setDropdownPos({ top: rect.bottom + 6, left, width: Math.min(width, window.innerWidth - 24) });
    };
    updatePosition();
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (dropdownRef.current?.contains(target)) return;
      setDropdownOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDropdownOpen(false);
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.setTimeout(() => searchInputRef.current?.focus(), 0);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [dropdownOpen]);

  const indexedEvents = useMemo(
    () =>
      events.map(e => {
        const dateLabel = new Date(e.start_time).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila' });
        const longDate = new Date(e.start_time).toLocaleDateString('en-PH', {
          timeZone: 'Asia/Manila',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });
        return {
          event: e,
          dateLabel,
          longDate,
          searchHaystack: `${e.title} ${dateLabel} ${longDate} ${e.location || ''}`.toLowerCase(),
        };
      }),
    [events]
  );

  const filteredEvents = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    if (!q) return indexedEvents;
    return indexedEvents.filter(item => item.searchHaystack.includes(q));
  }, [indexedEvents, eventSearch]);

  const visibleEvents = filteredEvents.slice(0, MAX_VISIBLE_EVENTS);
  const event = events.find(e => e.id === selected);
  const selectedLabel = event
    ? `${event.title} · ${new Date(event.start_time).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila' })}`
    : 'Choose an event';

  const eventPicker = (
    <div className="ui-field relative min-w-[260px] sm:w-[340px]">
      <span className="block mb-1">Select special event</span>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setDropdownOpen(open => !open)}
        aria-expanded={dropdownOpen}
        aria-haspopup="listbox"
        className="ui-input w-full flex items-center justify-between gap-2 text-left cursor-pointer"
      >
        <span className="truncate">{selectedLabel}</span>
        <ChevronDown
          size={16}
          className={`shrink-0 text-[var(--text-muted)] transition-transform duration-150 ${dropdownOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {dropdownOpen && dropdownPos && createPortal(
        <div
          ref={dropdownRef}
          role="listbox"
          aria-label="Special events"
          style={{ top: `${dropdownPos.top}px`, left: `${dropdownPos.left}px`, width: `${dropdownPos.width}px` }}
          className="fixed z-[120] rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-2xl overflow-hidden"
        >
          <div className="p-2.5 border-b border-[var(--border)] bg-[var(--surface-2)]/60">
            <div className="relative flex items-center">
              <Search size={15} className="absolute left-3 text-[var(--text-muted)] pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={eventSearch}
                onChange={e => setEventSearch(e.target.value)}
                placeholder="Search event title, date, or venue..."
                className="w-full pl-9 pr-8 py-2 text-xs rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] focus:outline-none focus:ring-0 focus:border-amber-500"
              />
              {eventSearch && (
                <button
                  type="button"
                  onClick={() => setEventSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2 p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5">
            {visibleEvents.length === 0 ? (
              <p className="py-6 px-3 text-center text-xs text-[var(--text-muted)]">
                No matching events found.
              </p>
            ) : (
              visibleEvents.map(({ event: item, dateLabel }) => {
                const isSelected = item.id === selected;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      setSelected(item.id);
                      setDropdownOpen(false);
                      setEventSearch('');
                    }}
                    className={`w-full px-3 py-2 rounded-xl text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-amber-500/15 text-[var(--text)] font-semibold'
                        : 'hover:bg-[var(--surface-2)] text-[var(--text)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs truncate">{item.title}</div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        {dateLabel}{item.location ? ` · ${item.location}` : ''}
                      </div>
                    </div>
                    {isSelected && <Check size={15} className="shrink-0 text-amber-500" />}
                  </button>
                );
              })
            )}
          </div>

          {filteredEvents.length > MAX_VISIBLE_EVENTS && (
            <div className="px-3 py-2 border-t border-[var(--border)] bg-[var(--surface-2)]/40 text-[11px] text-[var(--text-muted)] text-center">
              Showing {MAX_VISIBLE_EVENTS} of {filteredEvents.length.toLocaleString()} events — type to filter
            </div>
          )}
        </div>,
        document.body
      )}
    </div>
  );

  const header = (
    <PageHeader
      className="event-check-in-header"
      icon={<CalendarDays />}
      title="Special Event Attendance"
      description="Track event arrivals, record absences and excuses, and manage the attendance roster."
      actions={loading ? <p role="status">Loading events...</p> : eventPicker}
    >
      {event && (
        <div className="event-check-in-details">
          <span>
            <Clock size={14} />
            {new Date(event.start_time).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' })} –{' '}
            {new Date(event.end_time).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' })}
          </span>
          <span>
            <MapPin size={14} />
            {event.location || 'Location to follow'}
          </span>
          <small>Philippine time (UTC+8)</small>
        </div>
      )}
    </PageHeader>
  );

  return (
    <div className="event-check-in space-y-5">
      {error && (
        <p role="alert" className="event-invitations-error">
          {error}
          <Button onClick={() => void load()}>Retry events</Button>
        </p>
      )}
      {selected && !loading ? <EventAttendancePanel key={selected} eventId={selected} header={header} /> : header}
    </div>
  );
}
