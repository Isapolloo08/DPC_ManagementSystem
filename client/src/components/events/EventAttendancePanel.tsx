import {ActionMenu, type MenuAction} from '../common/ActionMenu';
import {useRef,useState,type ReactNode} from 'react';
import {api} from '../../api';
import {useAuth} from '../../context/AuthContext';
import {useSocketEvent} from '../../socket';
import {Button} from '../common/Button';
import {Pagination} from '../common/Pagination';
import {useListPagination} from '../../hooks/useListPagination';
import {Dialog} from '../common/Dialog';
import {EventRsvpModal} from './EventRsvpModal';
import {EventSundayReflection} from './EventSundayReflection';
import {EventCloseAttendanceDialog} from './EventCloseAttendanceDialog';
import {StatCard} from '../common/StatCard';
import {FilterPanel} from '../common/FilterPanel';
import {BatchRollCallToolbar} from '../attendance/BatchRollCallToolbar';
import {UserCheck,UserX,Users,ListChecks,Clock,CheckCircle2,Check,Home,RefreshCw,UserPlus,Info,Search} from 'lucide-react';
import './event-attendance.css';
import {useEventAttendanceRoster} from './useEventAttendanceRoster';

type Participant={key:string;name:string;kind:'Member'|'Guest';member_id?:number;response_id?:number;status:string;reason:string;confirmed:boolean;closed?:boolean;answer:string|null;ministry?:string;household?:string|null;checkedIn?:string|null};
export function EventAttendancePanel({eventId,header}:{eventId:number;header?:ReactNode}) {
  const {user}=useAuth();
  const [error,setError]=useState('');
  const [filter,setFilter]=useState('expected'),[query,setQuery]=useState(''),[busy,setBusy]=useState(false),[walkIn,setWalkIn]=useState(false),[ministry,setMinistry]=useState('all'),[household,setHousehold]=useState('all');
  const [action,setAction]=useState<{person:Participant;status:string}|null>(null),[reason,setReason]=useState('');
  const [closing,setClosing]=useState<'close'|'reopen'|null>(null),[notice,setNotice]=useState('');
  const {data,loading,refreshing,refreshError,refresh}=useEventAttendanceRoster(eventId,ministry);
  const waitingForSavedRoster = !!notice && (refreshing || !!refreshError);
  const attendanceLocked = busy || waitingForSavedRoster;
  const writeInFlight = useRef(false);
  const deferredLiveRefresh = useRef(false);
  const closed=!!data?.attendance_closed_at;
  const dateInManila=(value:string|number)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));
  const attendanceOpen=data?.attendance_window?.open??(!!data&&dateInManila(Date.now())>=dateInManila(data.event.start_time)&&dateInManila(Date.now())<=dateInManila(data.event.end_time));
  const canMark=!waitingForSavedRoster&&attendanceOpen&&!!user&&['Admin','IT Admin','Pastor','Coordinator','Leader','Volunteer'].includes(user.role_name);
  const [batch,setBatch]=useState(false),[method,setMethod]=useState<'present_only'|'absent_rest_present'|'present_rest_absent'>('present_only');
  const [selection,setSelection]=useState<Set<number>>(new Set()),[batchReview,setBatchReview]=useState(false),[batchReason,setBatchReason]=useState('');
  useSocketEvent('events:changed', event => {
    if (event.id !== eventId && event.event_id !== eventId) return;
    if (writeInFlight.current) deferredLiveRefresh.current = true;
    else refresh();
  }, [eventId]);

  function refreshAfterSave(message: string) {
    setNotice(message);
    refresh();
  }

  async function saveAttendance(write: () => Promise<void>, fallbackError: string) {
    if (writeInFlight.current) return;
    writeInFlight.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await write();
    } catch (error) {
      setError(error instanceof Error ? error.message : fallbackError);
    } finally {
      writeInFlight.current = false;
      setBusy(false);
      if (deferredLiveRefresh.current) {
        deferredLiveRefresh.current = false;
        refresh();
      }
    }
  }
  const people:Participant[]=[...(data?.attendees||[]).map(m=>({key:'member:'+m.member_id,name:`${m.first_name} ${m.last_name}`,kind:'Member' as const,member_id:m.member_id,status:m.status,reason:m.attendance_notes||(m.attendance_confirmed?'':m.invitation_reason)||'',ministry:m.ministry_name||'Unassigned',household:m.household_name,checkedIn:m.checked_in_at,closed:m.attendance_closed,confirmed:!!m.attendance_confirmed,answer:m.invitation_answer||null})),...(data?.guests||[]).map(g=>({key:'guest:'+g.response_id,name:g.name,kind:'Guest' as const,response_id:g.response_id,status:g.status,reason:g.reason||(g.attendance_confirmed?'':g.invitation_reason)||'',ministry:'Guests',checkedIn:g.status==='attended'?g.recorded_at:null,confirmed:g.attendance_confirmed,answer:g.answer}))];
  const matchesStatus=(p:Participant,value=filter)=>value==='all'||(value==='expected'&&((p.status==='registered'||p.status==='unregistered'||p.status==='unconfirmed')&&(p.answer==='yes'||p.member_id!==undefined&&p.status==='registered'&&p.answer===null)||p.status==='attended'))||(value==='present'&&p.status==='attended')||(value==='absent'&&['absent','excused'].includes(p.status))||(value==='pending'&&['registered','unregistered','unconfirmed'].includes(p.status));
  const matchesSearch=(p:Participant)=>[p.name,p.ministry,p.household].filter(Boolean).join(' ').toLowerCase().includes(query.toLowerCase());
  const shown=people.filter(p=>matchesSearch(p)&&(!batch||household==='all'||p.household===household)&&matchesStatus(p));
  const pagination=useListPagination(shown,`${eventId}:${filter}:${query}:${ministry}:${household}:${batch}`);
  const ministries=data?.scope_ministries||[];
  const scopeLabel=ministry==='all'?(['Admin','IT Admin','Pastor'].includes(user?.role_name||'')?'All event ministries & guests':'Assigned event ministries'):ministries.find(m=>String(m.id)===ministry)?.name||'Selected ministry';
  const batchScope=people.filter(p=>p.member_id!==undefined&&!p.closed&&!p.confirmed&&['registered','unregistered','unconfirmed'].includes(p.status)&&(household==='all'||p.household===household)&&matchesStatus(p));
  const matching=batchScope.filter(matchesSearch);
  const households=[...new Set(people.flatMap(p=>p.household?[p.household]:[]))].sort();
  const toggleMember=(id:number)=>setSelection(previous=>{const next=new Set(previous);if(next.has(id))next.delete(id);else next.add(id);return next;});
  const selectMatching=()=>setSelection(previous=>new Set([...previous,...matching.map(p=>p.member_id!)]));
  const allMatchingSelected=matching.length>0&&matching.every(p=>selection.has(p.member_id!));
  const selectedIds=batchScope.filter(p=>selection.has(p.member_id!)).map(p=>p.member_id!);
  const presentIds=batchScope.filter(p=>method==='absent_rest_present'?!selection.has(p.member_id!):selection.has(p.member_id!)).map(p=>p.member_id!);
  const absentIds=method==='present_only'?[]:batchScope.filter(p=>method==='absent_rest_present'?selection.has(p.member_id!):!selection.has(p.member_id!)).map(p=>p.member_id!);
  const targetFor=(p:Participant)=>!batchScope.some(person=>person.key===p.key)?'unchanged':absentIds.includes(p.member_id!)?(selection.has(p.member_id!)?'absent':'absent-default'):presentIds.includes(p.member_id!)?(selection.has(p.member_id!)?'present':'present-default'):'unchanged';
  const saveBatch=async()=>{
    if(!canMark||closed||busy||!presentIds.length&&!absentIds.length)return;
    await saveAttendance(async () => {
      await api.batchMarkEventAttendance(eventId,{present_ids:presentIds,absent_ids:absentIds,notes:batchReason.trim(),expected_sunday_service_date:data?.event.sunday_service_date||null});
      setBatchReview(false);
      setSelection(new Set());
      setBatchReason('');
      refreshAfterSave(`Batch roll call saved: ${presentIds.length} Present, ${absentIds.length} Absent.`);
    }, 'Batch attendance was not saved.');
  };
  const save=async()=>{
    if (!action || !canMark || busy) return;
    await saveAttendance(async () => {
      await api.markEventParticipant(eventId,{member_id:action.person.member_id,response_id:action.person.response_id,status:action.status,reason,expected_sunday_service_date:data?.event.sunday_service_date||null});
      setAction(null);
      refreshAfterSave('Attendance saved.');
    }, 'Attendance was not saved.');
  };
  const start=(person:Participant,status:string)=>{setReason('');setAction({person,status});};
  const finalize=async(options:{reflect_sunday_absences?:boolean;preview_token?:string;expected_sunday_service_date?:string|null;ministry_ids?:number[]}={})=>{
    if (!closing || attendanceLocked) return;
    await saveAttendance(async () => {
      const result = await api.closeEventAttendance(eventId,closing==='reopen',{...options,ministry_id:ministry});
      setClosing(null);
      setBatch(false);
      setBatchReview(false);
      setSelection(new Set());
      refreshAfterSave(result.closed?`Selected attendance scope closed. Other ministries remain open until finalized. ${result.no_shows} no-show(s) recorded as Absent; ${result.declined} declined response(s) recorded with their reasons. ${result.sunday_absent||0} marked Absent in Sunday Worship; existing Sunday records were preserved.`:'Attendance reopened. Existing decisions remain available for correction.');
    }, 'Attendance closing failed.');
  };
  const title=(p:Participant)=>p.status==='attended'?'Present':p.status==='absent'?'Absent':p.status==='excused'?'Excused':p.answer==='maybe'?'Not sure · Unconfirmed':'Waiting for check-in';
  return <section className="event-attendance space-y-5" aria-label="Event attendance">
    <div className={header?"event-check-in-hero":"event-attendance-intro"}>
    {header}
    {data&&<div className="event-check-in-session-badge"><span className={`event-attendance-status event-attendance-status--${closed?'excused':attendanceOpen?'attended':'pending'}`}><Clock size={12}/>{closed?'Attendance closed':attendanceOpen?'Attendance open':'Review only'}</span></div>}
    {data&&!attendanceOpen&&<p role="status" className="rounded-xl border border-line p-4 text-sm">{data.attendance_window?.message||`Attendance can only be marked on ${dateInManila(data.event.start_time)}${dateInManila(data.event.start_time)!==dateInManila(data.event.end_time)?` through ${dateInManila(data.event.end_time)}`:''} (Philippine time).`} You can review the roster and prepare Sunday reflection settings.</p>}
    <div className="event-check-in-actions"><div><h2 className="font-semibold">Attendance & check-in</h2><p className="text-sm text-muted">RSVP confirms intention. Mark Present only after confirming the person has arrived.</p></div><div className="flex gap-2"><Button disabled={busy||loading||refreshing} onClick={refresh}><RefreshCw size={14}/>Refresh attendance</Button>{['Admin','IT Admin','Pastor','Coordinator'].includes(user?.role_name||'')&&<Button disabled={attendanceLocked||closed} onClick={()=>setWalkIn(true)}><UserPlus size={14}/>Add member walk-in</Button>}</div></div>
    </div>
    <div className="event-attendance-controls">
    <div className="event-attendance-scope"><label className="ui-field">Attendance scope<select aria-label="Attendance scope" className="ui-input" value={ministry} disabled={busy||!!action||!!closing||batchReview} onChange={e=>{setMinistry(e.target.value);setSelection(new Set());setBatch(false);setNotice('');setError('');}}><option value="all">{['Admin','IT Admin','Pastor'].includes(user?.role_name||'')?'All event ministries & guests':'Assigned event ministries'}</option>{(data?.scope_ministries||[]).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select><span className="ui-help">{scopeLabel}. Roll call and closing attendance apply to this scope, including active members without an RSVP. Guests are handled by Admin or Pastor in the all-ministry scope.</span></label></div>
    {data&&<EventSundayReflection data={data} busy={attendanceLocked||!!action||batchReview} onBusyChange={setBusy} onSaved={()=>refreshAfterSave('Sunday reflection saved.')} onError={setError}/>}
    </div>
    <div className="event-attendance-metrics grid grid-cols-2 xl:grid-cols-4 gap-4" aria-label="Event attendance summary">
      <StatCard label="Present at Event" value={people.filter(p=>p.status==='attended').length} icon={<UserCheck/>} tone="emerald" description="Confirmed physical arrivals" />
      <StatCard label="Absent / Excused" value={people.filter(p=>['absent','excused'].includes(p.status)).length} icon={<UserX/>} tone="rose" description={`${people.filter(p=>p.status==='absent').length} Absent · ${people.filter(p=>p.status==='excused').length} Excused`} />
      <StatCard label="Waiting for Check-In" value={people.filter(p=>['registered','unconfirmed','unregistered'].includes(p.status)).length} icon={<Clock/>} tone="amber" description="Attendance not yet confirmed" />
      <StatCard label="Participants" value={people.length} icon={<Users/>} description={`${people.filter(p=>p.kind==='Member').length} Members · ${people.filter(p=>p.kind==='Guest').length} Guests`} />
    </div>
    <div className={`event-attendance-session ${closed?'is-closed':'is-open'}`}><Info size={17} aria-hidden="true"/><p className="text-sm text-muted">{closed?`Closed ${new Date(data!.attendance_closed_at!).toLocaleString()}. Reopen to process newly pulled responses; marking corrections is available on event dates.`:'Open. Participants remain unconfirmed until an actual arrival is recorded or the organizer finalizes absences.'}</p>{(data?.can_finalize_attendance??data?.can_manage_sunday_reflection)&&<Button disabled={attendanceLocked||loading||closed&&data.can_reopen_attendance===false||(!closed&&new Date(data.event.end_time).getTime()>Date.now())} onClick={()=>{setError('');setClosing(closed?'reopen':'close');}}>{closed?'Reopen attendance':'Close attendance & mark remaining Absent'}</Button>}</div>
    {closed&&data?.can_reopen_attendance===false&&<p className="ui-help">Attendance was closed for all ministries. Ask Admin or Pastor to reopen it in the all-ministry scope.</p>}
    {!closed&&data&&new Date(data.event.end_time).getTime()>Date.now()&&<p className="text-xs text-muted">Close attendance after the scheduled end to classify expected participants with no confirmed arrival as Absent.</p>}
    {data?.attendance_fully_closed&&<p className="ui-help">All event ministries are closed. Event attendance is fully finalized.</p>}
    {notice&&<p role="status" className="text-sm">
      {notice}
      {refreshError==='delayed'&&' Roster refresh is delayed.'}
      {refreshError==='failed'&&' Roster refresh failed. Select Refresh attendance to try again.'}
    </p>}
    <FilterPanel className="event-attendance-filters" title="Attendance filters" summary="Expected & present shows accepted invitations, registered walk-ins, and confirmed arrivals.">
    <div className="flex flex-wrap gap-2" aria-label="Attendance filters">{[['expected','Expected & present'],['present','Present'],['absent','Absent / Excused'],['pending','Unconfirmed'],['all','All participants']].map(([value,label])=><Button size="sm" key={value} disabled={busy} aria-label={label} aria-pressed={filter===value} variant={filter===value?'primary':'secondary'} onClick={()=>{setFilter(value);setSelection(new Set());}}>{label} <span className="event-filter-count">{people.filter(p=>matchesStatus(p,value)).length}</span></Button>)}</div>
    <div className="event-attendance-search mt-3">
    <label className="ui-field">Search participants<span className="event-attendance-search-field"><Search size={16} aria-hidden="true"/><input className="ui-input" placeholder="Search by name, household, or ministry..." disabled={busy} value={query} onChange={e=>setQuery(e.target.value)}/></span></label>

    </div></FilterPanel>
    <div className="event-attendance-directory">
    <header className="event-attendance-directory-heading"><div className="flex items-center gap-3"><span className={`event-attendance-icon ${batch?'event-attendance-icon--batch':''}`}>{batch?<ListChecks size={20}/>:<UserCheck size={20}/>}</span><div><div className="event-attendance-directory-title"><h2 className="font-semibold text-sm">Special Event Attendance Directory <span className="text-xs text-muted font-normal">({shown.length} participants shown)</span></h2>{batch&&<span className="event-attendance-batch-active">Batch Mode Active</span>}</div><p className="text-xs text-muted mt-1">{batch?'Choose a method, select members, then review before saving.':'Confirm arrivals, record absences, or update attendance in one roll call.'}</p></div></div><div className="event-attendance-directory-tools"><Button className={batch?'event-attendance-batch-exit':''} variant={batch?'secondary':'primary'} aria-expanded={batch} disabled={!canMark||busy||loading||(!batch&&(closed||!batchScope.length))} onClick={()=>{setBatch(!batch);setSelection(new Set());setHousehold('all');}}><ListChecks size={16}/>{batch?'Exit Batch Roll Call':'Batch Roll Call'}</Button><div className="event-attendance-directory-counts"><span className="event-attendance-status event-attendance-status--attended">{people.filter(p=>p.status==='attended').length} Present</span><span className="event-attendance-status event-attendance-status--absent">{people.filter(p=>p.status==='absent').length} Absent</span><span className="event-attendance-status event-attendance-status--excused">{people.filter(p=>p.status==='excused').length} Excused</span></div></div></header>
    {batch&&!closed&&<><BatchRollCallToolbar method={method} onMethodChange={value=>{setMethod(value);setSelection(new Set());}} selectedCount={selectedIds.length} scopeCount={batchScope.length} matchingCount={matching.length} search={query} onSearchChange={setQuery} households={households} household={household} onHouseholdChange={value=>{setHousehold(value);setSelection(new Set());}} onSelectAll={selectMatching} onClear={()=>setSelection(new Set())} onInvert={()=>setSelection(new Set(batchScope.filter(p=>matching.includes(p)?!selection.has(p.member_id!):selection.has(p.member_id!)).map(p=>p.member_id!)))} onSave={()=>{if(presentIds.length+absentIds.length>100){setError('Select up to 100 members per batch, or narrow the ministry scope.');return;}setBatchReason('');setBatchReview(true);}} submitting={busy}/><p className="event-attendance-batch-note">Batch roll call applies to unconfirmed members in the selected ministry, household, and status scope. Guests are confirmed individually. Recorded attendance stays unchanged.</p></>}
    {error&&<p role="alert" className="event-invitations-error">{error}</p>}
    {!notice&&refreshError&&<p role="status" className="event-invitations-error">
      {refreshError==='delayed'?'Roster refresh is delayed due to too many requests.':'Unable to refresh the roster. Select Refresh attendance to try again.'}
    </p>}
    {loading?<p role="status" className="p-5">Loading participants…</p>:!shown.length?<p className="text-sm text-muted p-5">No participants in this view. Invitation responses become available locally after manual Pull.</p>:<div className="event-attendance-table-wrap"><table className="event-attendance-table" data-batch={batch}><thead><tr>{batch&&!closed&&<th scope="col" className="event-attendance-select"><input type="checkbox" aria-label="Select all matching event members" checked={allMatchingSelected} disabled={busy||!matching.length} onChange={()=>{if(allMatchingSelected)setSelection(previous=>new Set([...previous].filter(id=>!matching.some(p=>p.member_id===id))));else selectMatching();}}/></th>}<th scope="col">Member / Guest Name</th><th scope="col">Ministry</th><th scope="col">Registration</th><th scope="col">Household / Family</th><th scope="col">Check-in time</th><th scope="col">Attendance Status</th><th scope="col">{batch?'Roll Call Target':'Attendance Action'}</th></tr></thead><tbody>{pagination.items.map(p=><tr key={p.key} aria-label={p.name} data-status={p.status} data-batch-target={batch?targetFor(p):undefined} onClick={e=>{if(batch&&!busy&&batchScope.some(person=>person.key===p.key)&&!(e.target as HTMLElement).closest('input,button,a'))toggleMember(p.member_id!);}}>
      {batch&&!closed&&<td className="event-attendance-select">{batchScope.some(person=>person.key===p.key)&&<input type="checkbox" aria-label={`Select ${p.name}`} checked={selection.has(p.member_id!)} disabled={busy} onChange={e=>{const checked=e.target.checked;setSelection(previous=>{const next=new Set(previous);if(checked)next.add(p.member_id!);else next.delete(p.member_id!);return next;});}}/>}</td>}
      <th scope="row"><div className="flex items-center gap-3"><span className="event-attendance-avatar">{p.name.split(/\s+/).slice(0,2).map(part=>part[0]).join('')}</span><div><strong>{p.name}</strong><p className="text-xs text-muted font-normal mt-1">{p.kind}</p></div></div></th>
      <td><span className="event-attendance-ministry">{p.ministry}</span></td><td><span className="event-attendance-registration">{p.answer==='yes'?'RSVP confirmed':p.answer==='no'?'RSVP declined':p.answer==='maybe'?'RSVP undecided':p.status==='registered'?'Registered walk-in':'No RSVP'}</span></td><td>{p.household?<span className="event-attendance-household"><Home size={14}/>{p.household} Family</span>:<span className="text-muted italic">{p.kind==='Guest'?'Guest':'Individual'}</span>}</td><td className="event-attendance-checkin-time">{p.status==='attended'&&p.checkedIn?new Date(p.checkedIn).toLocaleTimeString('en-PH',{timeZone:'Asia/Manila',hour:'numeric',minute:'2-digit'}):<span className="text-muted">—</span>}</td><td><span className={`event-attendance-status event-attendance-status--${p.status}`}><CheckCircle2 size={12}/>{title(p)}</span>{p.status==='absent'&&!p.confirmed&&<p className="text-xs text-muted mt-2">From RSVP: Cannot attend. No arrival has been recorded.</p>}{p.reason&&<p className="text-xs text-muted mt-2">Reason / notes: {p.reason.replace(/^\[(ABSENT|EXCUSED|RSVP DECLINED)\]\s*/,'')}</p>}</td>
      <td>{batch?<span className={`event-attendance-target event-attendance-target--${targetFor(p)}`}>{targetFor(p).startsWith('absent')?<UserX size={13}/>:targetFor(p).startsWith('present')?<Check size={13}/>:null}{({'absent':'Will Mark Absent','absent-default':'Will Mark Absent (Default)','present':'Will Mark Present','present-default':'Will Mark Present (Default)','unchanged':p.kind==='Guest'?'Confirm guest individually':p.confirmed||p.closed?'Recorded · Unchanged':'Unchanged'} as Record<string,string>)[targetFor(p)]}</span>:<AttendanceActions label={`Attendance actions for ${p.name}`} items={[
        ...(p.status!=='attended'?[{label:'Confirm present',onClick:()=>start(p,'attended'),disabled:!canMark||busy||closed||p.closed}]:[]),
        {label:'Record absent',onClick:()=>start(p,'absent'),disabled:!canMark||busy||closed||p.closed},
        {label:'Record excused',onClick:()=>start(p,'excused'),disabled:!canMark||busy||closed||p.closed},
        ...(p.confirmed?[{label:'Reset confirmation',onClick:()=>start(p,'pending'),disabled:!canMark||busy||closed||p.closed}]:[]),
      ]}/>}</td>
    </tr>)}</tbody></table></div>}
    {!loading&&shown.length>0&&<Pagination page={pagination.page} pageSize={pagination.pageSize} total={pagination.total} onPageChange={pagination.setPage} onPageSizeChange={pagination.setPageSize} label="participants"/>}
    </div>
    {batchReview&&!closed&&<Dialog title="Review batch roll call" onClose={()=>{if(!busy)setBatchReview(false);}} busy={busy} footer={<><Button disabled={busy} onClick={()=>setBatchReview(false)}>Cancel</Button><Button variant="primary" disabled={!canMark||busy||!presentIds.length&&!absentIds.length||absentIds.length>0&&!batchReason.trim()} onClick={()=>void saveBatch()}>Confirm batch attendance</Button></>}>
      <p className="text-sm">{presentIds.length} Present · {absentIds.length} Absent. Confirm that every person marked Present is physically at the event. Unselected records stay unchanged when using Selected Present Only.</p>
      {data?.event.sunday_service_date&&presentIds.length>0&&<p className="text-sm">Also mark these members Present in Sunday Worship on {data.event.sunday_service_date}. Confirm they attended worship too. Existing Sunday records will be preserved.</p>}
      <ul className="text-sm space-y-1 max-h-48 overflow-auto">{batchScope.filter(p=>presentIds.includes(p.member_id!)||absentIds.includes(p.member_id!)).map(p=><li key={p.key}>{p.name} · {presentIds.includes(p.member_id!)?'Present':'Absent'}</li>)}</ul>
      {absentIds.length>0&&<label className="ui-field">Batch absence reason<textarea className="ui-input" value={batchReason} maxLength={1000} disabled={busy} onChange={e=>setBatchReason(e.target.value)}/></label>}
      {error&&<p role="alert" className="event-invitations-error">{error}</p>}
    </Dialog>}
    {action&&<Dialog title={action.status==='attended'?'Confirm actual arrival':action.status==='pending'?'Reset attendance confirmation':'Record absence'} description={action.person.name} onClose={()=>{if(!busy)setAction(null);}} busy={busy} footer={<><Button disabled={busy} onClick={()=>setAction(null)}>Cancel</Button><Button variant="primary" disabled={!canMark||busy||(['absent','excused'].includes(action.status)&&!reason.trim())} onClick={()=>void save()}>{action.status==='attended'?'Person is here — mark Present':action.status==='pending'?'Reset confirmation':'Save absence'}</Button></>}>
      {action.status==='attended'?<p className="text-sm">Confirm that this person is physically at the event. Their RSVP alone does not count as attendance.</p>:action.status==='pending'?<p className="text-sm">Remove the recorded attendance decision. The invitation answer remains unchanged.</p>:<label className="ui-field">Absence reason<textarea className="ui-input" value={reason} maxLength={1000} onChange={e=>setReason(e.target.value)}/></label>}
      {action.status==='attended'&&action.person.kind==='Member'&&data?.event.sunday_service_date&&<p className="text-sm">Also mark Present in Sunday Worship on {data.event.sunday_service_date}. Confirm this member attended worship too. Existing Sunday records will be preserved.</p>}
      {error&&<p role="alert" className="event-invitations-error">{error}</p>}
    </Dialog>}
    {closing==='close'&&<EventCloseAttendanceDialog eventId={eventId} serviceDate={data?.event.sunday_service_date||null} ministryId={ministry} scopeLabel={scopeLabel} ministries={data?.scope_ministries||[]} busy={busy} error={error} onClose={()=>setClosing(null)} onConfirm={finalize}/>}
    {closing==='reopen'&&<Dialog title="Reopen event attendance" onClose={()=>{if(!busy)setClosing(null);}} busy={busy} footer={<><Button disabled={busy} onClick={()=>setClosing(null)}>Cancel</Button><Button variant="primary" disabled={busy} onClick={()=>void finalize()}>Confirm reopen attendance</Button></>}>
      <p className="text-sm">Reopen the selected attendance scope to finalize remaining active members or newly imported responses. Existing decisions are preserved; marking corrections is available only on the event’s scheduled dates.</p>
      {error&&<p role="alert" className="event-invitations-error">{error}</p>}
    </Dialog>}
    {walkIn&&<EventRsvpModal eventId={eventId} onClose={()=>setWalkIn(false)} onSaved={()=>refreshAfterSave('Walk-in registered.')}/>}
  </section>;
}

function AttendanceActions({label,items}:{label:string;items:MenuAction[]}) {
  return items.length >= 3 ? <ActionMenu label={label} items={items}/> : <div className="flex flex-wrap gap-2">{items.map(item=><Button key={item.label} size="sm" disabled={item.disabled} onClick={item.onClick}>{item.label}</Button>)}</div>;
}
