import { useEffect, useState } from 'react';
import { ChevronDown, Globe } from 'lucide-react';
import { api } from '../../api';
import { Button } from '../common/Button';
import type { InvitationSyncState } from '../../services/invitationSync';
import { useInvitationSyncSession } from '../../services/useInvitationSyncSession';
import { VerifyInvitationEvent } from './VerifyInvitationEvent';

export function InvitationSyncSettings() {
  const authorized = useInvitationSyncSession();
  const [state, setState] = useState<InvitationSyncState | null>(null);
  const [error, setError] = useState('');
  const [url, setUrl] = useState('https://dpc-managementsystem.onrender.com');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [source, setSource] = useState('');
  const [replaceSource, setReplaceSource] = useState(false);
  const [busy, setBusy] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState('');

  useEffect(() => {
    let active = true;
    api
      .getInvitationSyncState()
      .then((s) => {
        if (active) {
          setState(s);
          if (s.source_url) setUrl(s.source_url);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);

  const credentials = { url, username, password };
  useEffect(() => {
    if (!authorized) {
      setPassword('');
      setUsername('');
      setSource('');
      setReplaceSource(false);
    }
  }, [authorized]);

  const inspect = async () => {
    setBusy(true);
    setError('');
    setReplaceSource(false);
    try {
      const s = await api.inspectInvitationSource(credentials);
      setSource(s.source);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Source verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const sourceChanged = Boolean(source && state?.source_id && state.source_id !== source);

  const pair = async () => {
    setBusy(true);
    setError('');
    try {
      setState(
        await api.pairInvitationSource({
          ...credentials,
          expected_source: source,
          ...(sourceChanged ? { replace_source: replaceSource } : {}),
        })
      );
      setPassword('');
      setUsername('');
      setSource('');
      setReplaceSource(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Pairing failed.');
    } finally {
      setBusy(false);
    }
  };

  if (!authorized) return null;

  const blockedEvents = Array.from(
    new Set(state?.pending.filter((p) => !p.event_id).map((p) => p.event_identity) || [])
  );
  const statusLabel = state?.state || 'Unavailable';
  const statusClass =
    statusLabel === 'Ready'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : statusLabel === 'Reconnect required' || statusLabel.startsWith('Offline')
        ? 'bg-amber-50 text-amber-800 border-amber-200'
        : 'bg-slate-50 text-muted border-slate-200';

  return (
    <section
      className="bg-white border border-indigo-100 rounded-2xl p-5 flex flex-col justify-between gap-4"
      aria-label="Online invitation synchronization"
    >
      <div className="space-y-3">
        <div className="flex items-start gap-3">
          <span className="p-2.5 rounded-xl bg-indigo-50 text-indigo shrink-0">
            <Globe aria-hidden="true" className="w-5 h-5" />
          </span>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-indigo-950">Online invitation synchronization</h3>
              <span
                role="status"
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusClass}`}
              >
                <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-current" />
                {statusLabel}
              </span>
            </div>
            <p className="text-xs text-muted mt-1.5">
              {state?.last_check
                ? `${state.pending.filter((p) => p.status === 'Pending').length} last-known pending · `
                : 'No successful online check yet · '}
              Import RSVPs &amp; planned visits manually from Events or Planned visits.
            </p>
          </div>
        </div>

        {blockedEvents.map((identity) => {
          const rows = state!.pending.filter((p) => p.event_identity === identity);
          return (
            <VerifyInvitationEvent
              key={identity}
              identity={identity}
              title={rows[0].event_title}
              count={rows.length}
              onVerified={(next, message) => {
                setState(next);
                setVerificationNotice(message);
              }}
            />
          );
        })}

        {verificationNotice && (
          <p role="status" className="text-xs text-emerald-700">
            {verificationNotice}
          </p>
        )}
      </div>

      <details className="pt-3 border-t border-indigo-100 group">
        <summary className="cursor-pointer list-none flex items-center justify-between gap-2 text-xs font-medium text-indigo-950">
          <span>{state?.source_id ? 'Reconnect online service' : 'Pair online service'}</span>
          <ChevronDown
            aria-hidden="true"
            className="w-4 h-4 text-muted transition-transform group-open:rotate-180"
          />
        </summary>
        <div className="grid gap-3 mt-4">
          <label className="ui-field">
            Online API origin
            <input
              className="ui-input"
              type="url"
              value={url}
              disabled={busy}
              onChange={(e) => {
                setUrl(e.target.value);
                setSource('');
                setReplaceSource(false);
              }}
            />
          </label>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="ui-field">
              Cloud Admin email or username
              <input
                className="ui-input"
                autoComplete="off"
                value={username}
                disabled={busy}
                onChange={(e) => {
                  setUsername(e.target.value);
                  setSource('');
                  setReplaceSource(false);
                }}
              />
            </label>
            <label className="ui-field">
              Cloud Admin password
              <input
                className="ui-input"
                type="password"
                autoComplete="off"
                value={password}
                disabled={busy}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setSource('');
                  setReplaceSource(false);
                }}
              />
            </label>
          </div>
          <Button size="sm" disabled={busy || !username || !password} onClick={() => void inspect()}>
            Verify online source
          </Button>
          {source && (
            <>
              <p className="text-xs text-muted break-all">
                Verified source identity: {source}. Confirm that this identifies the intended church database.
              </p>
              {sourceChanged && (
                <div className="rounded-xl border border-amber-300/60 bg-amber-500/10 p-3 space-y-2 text-xs">
                  <p className="font-medium">
                    Different online database detected (e.g., after migrating to a new cloud database).
                  </p>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      className="mt-0.5 accent-amber-500"
                      checked={replaceSource}
                      disabled={busy}
                      onChange={(e) => setReplaceSource(e.target.checked)}
                    />
                    <span>
                      Replace the previous paired online source and clear old cached pending items. Local imported
                      records are preserved.
                    </span>
                  </label>
                </div>
              )}
              <Button
                size="sm"
                variant="primary"
                disabled={busy || (sourceChanged && !replaceSource)}
                onClick={() => void pair()}
              >
                {sourceChanged ? 'Switch & confirm pairing' : 'Confirm pairing'}
              </Button>
            </>
          )}
        </div>
      </details>

      {error && (
        <p role="alert" className="event-invitations-error">
          {error}
        </p>
      )}
    </section>
  );
}
