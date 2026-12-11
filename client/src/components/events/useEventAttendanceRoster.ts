import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiHttpError } from '../../api';
import type { EventAttendanceRosterResponse } from '../../types';

// Give the save response and its Socket.IO notification time to arrive together.
const refreshDelayMs = 150;
const defaultRetryDelayMs = 60_000;
const maxTimerDelayMs = 2_147_483_647;

function retryDelayMs(header: string | null): number {
  if (!header) return defaultRetryDelayMs;
  const delay = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(delay) ? Math.max(refreshDelayMs, delay) : defaultRetryDelayMs;
}

export function useEventAttendanceRoster(eventId: number, ministry: string) {
  const [data, setData] = useState<EventAttendanceRosterResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<'delayed' | 'failed' | null>(null);
  const refreshRef = useRef<(() => void) | null>(null);
  const refresh = useCallback(() => refreshRef.current?.(), []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let inFlight = false;
    let pending = false;
    let retried = false;
    let retryAt = 0;

    function schedule(delay = refreshDelayMs) {
      if (signal.aborted || inFlight || timer !== undefined) return;
      const wait = Math.max(delay, retryAt - performance.now());
      timer = setTimeout(() => {
        timer = undefined;
        if (retryAt > performance.now()) schedule(0);
        else void load();
      }, Math.min(wait, maxTimerDelayMs));
    }

    async function load() {
      inFlight = true;
      pending = false;
      try {
        const roster = await api.getEventAttendanceRoster(eventId, ministry, signal);
        if (signal.aborted) return;
        setData(roster);
        setRefreshError(null);
        retryAt = 0;
        retried = false;
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ApiHttpError && error.status === 429) {
          setRefreshError('delayed');
          retryAt = performance.now() + retryDelayMs(error.retryAfter);
          // Retry only the read. A second 429 waits for another refresh request.
          pending ||= !retried;
          retried = true;
        } else {
          setRefreshError('failed');
        }
      } finally {
        inFlight = false;
        if (!signal.aborted) {
          setLoading(false);
          if (pending) schedule();
          else setRefreshing(false);
        }
      }
    }

    refreshRef.current = () => {
      pending = true;
      setRefreshing(true);
      schedule();
    };
    setData(null);
    setLoading(true);
    setRefreshing(false);
    setRefreshError(null);
    schedule(0);

    return () => {
      refreshRef.current = null;
      controller.abort();
      clearTimeout(timer);
    };
  }, [eventId, ministry]);

  return { data, loading, refreshing, refreshError, refresh };
}
