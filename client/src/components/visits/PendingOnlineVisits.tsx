import {useEffect,useRef,useState} from 'react';
import {Baby,CalendarDays,CheckCircle2,Circle,Cloud,CloudOff,Download,HelpCircle,Mail,Phone,RefreshCw,X} from 'lucide-react';
import {Button} from '../common/Button';
import {Pagination} from '../common/Pagination';
import {ViewportOverlay} from '../common/ViewportOverlay';
import {useListPagination} from '../../hooks/useListPagination';
import {api} from '../../api';
import {useSocketEvent} from '../../socket';
import {useInvitationSyncSession} from '../../services/useInvitationSyncSession';
import type {VisitSyncState,VisitPreview,VisitPullResult} from '../../services/plannedVisitSync';
import {useOnlineSubmissionDetails} from '../../hooks/useOnlineSubmissionDetails';
const visitRoles=['Admin','IT Admin','Pastor'];
const initials=(name:string)=>name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase();
const formatDate=(date:string)=>new Date(date+'T00:00:00Z').toLocaleDateString('en-PH',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
function ReplyBadge({reply}:{reply?:string}){
 const label=reply||'Pending';
 const Icon=label==='Confirmed'?CheckCircle2:label==='Cancelled'?X:Circle;
 const tone=label==='Confirmed'?'emerald':label==='Cancelled'?'neutral':'amber';
 return <span className={`visit-status visit-status--${tone}`}><Icon size={12} aria-hidden="true"/>{label}</span>;
}
export function PendingOnlineVisits({onImported}:{onImported:()=>void}) {
 const authorized=useInvitationSyncSession(visitRoles);
 const [state,setState]=useState<VisitSyncState|null>(null),[preview,setPreview]=useState<VisitPreview|null>(null);
 const [selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [results,setResults]=useState<VisitPullResult[]>([]);
 const alive=useRef(false),generation=useRef(0),working=useRef(false);
 const drawerRef=useRef<HTMLElement>(null),triggerRef=useRef<HTMLElement|null>(null);
 const load=async()=>{const version=generation.current;try{const s=await api.getVisitSyncState();if(alive.current&&version===generation.current)setState(s);return s;}catch(e){if(alive.current&&version===generation.current)setError(e instanceof Error?e.message:'Availability unavailable.');return null;}};
 useEffect(()=>{
  alive.current=authorized;
  if(!authorized){setState(null);setPreview(null);setSelected([]);setResults([]);setError('');}
  else void load();
  return()=>{alive.current=false;generation.current++;};
 },[authorized]);
 useSocketEvent('visit-sync:changed',()=>{if(alive.current)void load();});
 useEffect(()=>{
  if(!preview)return;
  const prevOverflow=document.body.style.overflow;
  document.body.style.overflow='hidden';
  drawerRef.current?.focus({preventScroll:true});
  const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!busy)setPreview(null);};
  window.addEventListener('keydown',onKey);
  return()=>{
   document.body.style.overflow=prevOverflow;
   window.removeEventListener('keydown',onKey);
   if(triggerRef.current?.isConnected)triggerRef.current.focus({preventScroll:true});
  };
 },[preview,busy]);
 const operation=async(fn:()=>Promise<void>)=>{
  if(working.current||!alive.current)return;working.current=true;setBusy(true);setError('');
  try{await fn();}catch(e){if(alive.current)setError(e instanceof Error?e.message:'Online operation failed.');}
  finally{working.current=false;if(alive.current)setBusy(false);}
 };
 const refresh=()=>operation(async()=>{const version=generation.current;try{const s=await api.refreshVisitSync();if(alive.current&&version===generation.current)setState(s);}finally{if(alive.current&&version===generation.current)void load();}});
 const inspect=(id:string)=>operation(async()=>{
  if(document.activeElement instanceof HTMLElement)triggerRef.current=document.activeElement;
  setPreview(null);const version=generation.current,p=await api.previewOnlineVisit(id);
  if(alive.current&&version===generation.current)setPreview(p);
 });
 const pull=(ids:string[])=>operation(async()=>{
  const version=generation.current,all:VisitPullResult[]=[];setResults([]);setPreview(null);
  for(let i=0;i<ids.length&&alive.current&&version===generation.current;i+=25){
   const batch=ids.slice(i,i+25),response=await api.pullOnlineVisits(batch);all.push(...response.results);
   if(alive.current&&version===generation.current){setResults([...all]);onImported();await load();}
   if(response.unprocessed.length||response.results.some(r=>r.status==='Failed'))break;
  }
  if(alive.current&&version===generation.current)setSelected(old=>old.filter(id=>!all.some(r=>r.submission===id&&r.status!=='Failed')));
 });
 const items=state?.pending||[],pending=items.filter(p=>p.status==='Pending'),pendingIds=new Set(pending.map(p=>p.submission));
 const selection=selected.filter(id=>pendingIds.has(id));
 const pages=useListPagination(items,'online-visits',10),pageIds=pages.items.filter(p=>p.status==='Pending').map(p=>p.submission);
 const pageCount=pageIds.filter(id=>selection.includes(id)).length;
 const details=useOnlineSubmissionDetails(pages.items,`${state?.source_id||''}:${state?.last_check||''}`,authorized,api.previewOnlineVisit);
 if(!authorized)return null;

 const isPaired=Boolean(state?.source_id);
 const isReady=isPaired&&state?.state==='Ready';
 const isCompact=!items.length&&!error&&!preview&&!results.length;
 const previewRow=preview?items.find(item=>item.submission===preview.submission):undefined;

 if(isCompact){
  const statusDetail=!state
   ?'Loading availability…'
   :!isPaired
    ?'Not paired · Pair online service in Settings & Backups'
    :isReady
     ?`Up to date${state.last_check?` · Last checked ${new Date(state.last_check).toLocaleString()}`:''}`
     :`${state.state}${state.last_check?` · Last checked ${new Date(state.last_check).toLocaleString()}`:''}`;
  return <section className="visit-sync-strip" aria-label="Pending online visits">
   <div className="flex items-center gap-3 min-w-0">
    <span className={`visit-sync-icon ${isReady?'is-paired':''}`} aria-hidden="true">
     {isReady?<Cloud size={15}/>:<CloudOff size={15}/>}
    </span>
    <div className="min-w-0">
     <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <h2 className="text-xs font-semibold">Pending online visits ({pending.length})</h2>
      <span className="text-xs text-muted">{statusDetail}</span>
     </div>
    </div>
   </div>
   <Button size="sm" disabled={busy||!isPaired} onClick={()=>void refresh()}>
    <RefreshCw size={13} className={busy?'animate-spin':''}/>Check online
   </Button>
  </section>;
 }

 return <section className="visit-ledger p-5 space-y-4" aria-label="Pending online visits">
  <div className="flex flex-wrap items-center justify-between gap-3">
   <div>
    <h2 className="text-sm font-semibold">Pending online visits ({pending.length})</h2>
    <p className="text-xs text-muted mt-1">{state?.state||'Loading availability…'}{state?.last_check?` · Last checked ${new Date(state.last_check).toLocaleString()}`:''}</p>
   </div>
   <Button size="sm" disabled={busy||!isPaired} onClick={()=>void refresh()}>
    <RefreshCw size={13} className={busy?'animate-spin':''}/>Check online
   </Button>
  </div>
  <p className="text-xs text-muted">Review requests and visitor changes here. Only Pull saves them locally; confirming a visit does not mark it Visited.</p>
  {state&&!isPaired&&<p className="text-xs text-muted">An Admin must pair the online service in Settings &amp; Backups first.</p>}
  {error&&<p role="alert" className="text-red-700 text-xs">{error}</p>}
  {pages.items.some(p=>details.rows[p.submission]?.status==='Unavailable')&&<div className="flex gap-2 items-center"><p className="text-xs text-muted">Some online details are unavailable or changed. Check online to refresh revisions.</p><Button size="sm" disabled={busy} onClick={details.retry}>Retry details</Button></div>}
  {!!items.length&&<><div className="flex flex-wrap gap-2 items-center"><Button size="sm" disabled={busy||!pending.length} onClick={()=>setSelected(pending.map(p=>p.submission))}>Select all pending ({pending.length})</Button><Button size="sm" disabled={busy||!selection.length} onClick={()=>setSelected([])}>Clear selection</Button><Button size="sm" variant="primary" disabled={busy||!selection.length} onClick={()=>void pull(selection)}>Pull Selected ({selection.length})</Button></div>
   <div className="overflow-x-auto" role="region" tabIndex={0} aria-label="Online visits table"><table className="visit-table online-visits-table w-full text-sm"><caption className="sr-only">Pending requests and visitor changes</caption><thead><tr><th><input type="checkbox" aria-label="Select online visits on this page" disabled={busy||!pageIds.length} checked={!!pageIds.length&&pageCount===pageIds.length} ref={n=>{if(n)n.indeterminate=pageCount>0&&pageCount<pageIds.length;}} onChange={e=>setSelected(old=>e.target.checked?[...new Set([...old,...pageIds])]:old.filter(id=>!pageIds.includes(id)))}/></th><th scope="col">Visitor</th><th scope="col">Contact</th><th scope="col">Visit date</th><th scope="col">Party</th><th scope="col">Visitor reply</th><th scope="col">Sync status</th><th scope="col">Actions</th></tr></thead><tbody>{pages.items.map(p=>{const detail=details.rows[p.submission],data=detail?.data;return <tr key={p.submission} className={preview?.submission===p.submission?'is-selected':''}>
    <td><input type="checkbox" aria-label={`Select visit ${p.submission.slice(0,8)}`} disabled={busy||p.status!=='Pending'} checked={selection.includes(p.submission)} onChange={e=>setSelected(old=>e.target.checked?[...new Set([...old,p.submission])]:old.filter(id=>id!==p.submission))}/></td>
    <th scope="row"><span className="block">{data?.full_name||(detail?.status==='Unavailable'?'Details unavailable':'Loading details…')}</span><span className="block text-xs text-muted font-normal">{p.submission.slice(0,8)} · Revision {p.revision}</span></th>
    <td className="online-submission-contact">{data?<>{data.email&&<span className="block">{data.email}</span>}{data.phone&&<span className="block">{data.phone}</span>}{!data.email&&!data.phone&&'No contact provided'}</>:'—'}</td>
    <td>{p.visit_date}</td><td>{data?.party||'—'}</td><td>{data?.visitor_reply||'—'}</td><td>{p.status}</td>
    <td><div className="flex gap-2"><Button size="sm" disabled={busy} onClick={()=>void inspect(p.submission)}>Preview</Button><Button size="sm" variant="primary" disabled={busy||p.status!=='Pending'} onClick={()=>void pull([p.submission])}>Pull</Button></div></td>
   </tr>;})}</tbody></table></div>
   <Pagination page={pages.page} pageSize={pages.pageSize} total={pages.total} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} label="online visits" loading={busy}/></>}
  {!!results.length&&<div role="status" className="text-xs space-y-1">{results.map(r=><p key={r.submission}>{r.submission.slice(0,8)}: {r.status}{r.error?' · '+r.error:''}</p>)}</div>}

  {preview&&(
   <ViewportOverlay
    className="z-[90] bg-slate-950/45 backdrop-blur-[2px] flex justify-end"
    onClick={e=>{if(e.target===e.currentTarget&&!busy)setPreview(null);}}
   >
    <article
     ref={drawerRef}
     tabIndex={-1}
     aria-label="Online visit preview"
     className="visit-drawer w-full max-w-lg h-full overflow-y-auto p-6 space-y-6 focus:outline-none"
    >
     <div className="flex items-start justify-between gap-4 border-b border-[var(--ui-border)] pb-5">
      <div className="flex items-start gap-3 min-w-0">
       <span className="visit-avatar visit-avatar--large" aria-hidden="true">{initials(preview.full_name)}</span>
       <div className="min-w-0">
        <p className="text-[11px] text-muted uppercase tracking-wider mb-1">Online visit preview</p>
        <h3 className="text-lg font-semibold break-words">{preview.full_name}</h3>
        <div className="mt-2"><ReplyBadge reply={preview.visitor_reply}/></div>
       </div>
      </div>
      <button
       type="button"
       disabled={busy}
       className="ui-button ui-button--secondary ui-button--icon shrink-0"
       aria-label="Close preview"
       onClick={()=>setPreview(null)}
      >
       <X size={17}/>
      </button>
     </div>

     <dl className="visit-detail-grid grid gap-4 sm:grid-cols-2 text-sm break-words">
      <div>
       <dt className="font-semibold flex items-center gap-1.5"><CalendarDays size={13} aria-hidden="true"/>Visit</dt>
       <dd>
        {formatDate(preview.visit_date)} · {preview.party}
        {preview.visitor_reply&&<p className="text-xs text-muted mt-1">Visitor reply: {preview.visitor_reply}</p>}
       </dd>
      </div>
      <div>
       <dt className="font-semibold flex items-center gap-1.5"><Mail size={13} aria-hidden="true"/>Contact</dt>
       <dd className="space-y-0.5">
        <div>{preview.email||'No email'}</div>
        <div className="inline-flex items-center gap-1 text-xs text-muted"><Phone size={12} aria-hidden="true"/>{preview.phone||'No phone'}</div>
       </dd>
      </div>
      <div>
       <dt className="font-semibold flex items-center gap-1.5"><Baby size={13} aria-hidden="true"/>Children</dt>
       <dd>{preview.bringing_children?(preview.child_age_groups.join(', ')||'Age groups not specified'):'No children this visit'}</dd>
      </div>
      <div>
       <dt className="font-semibold">Online submission</dt>
       <dd className="text-xs text-muted space-y-0.5">
        <div>ID: {preview.submission.slice(0,8)}</div>
        <div>Revision {preview.revision} · {previewRow?.status||'Pending'}</div>
       </dd>
      </div>
      <div className="sm:col-span-2 visit-question-box">
       <dt className="font-semibold flex items-center gap-1.5"><HelpCircle size={13} aria-hidden="true"/>Questions or accessibility needs</dt>
       <dd className="whitespace-pre-wrap mt-1">{preview.questions||'None provided'}</dd>
      </div>
     </dl>

     <div className="border-t border-[var(--ui-border)] pt-5 space-y-3">
      <p className="text-xs text-muted">Previewing does not import this visit. Click Pull to save it into your local Planned visits list.</p>
      <div className="flex items-center justify-end gap-2">
       <Button size="sm" disabled={busy} onClick={()=>setPreview(null)}>Close preview</Button>
       {previewRow?.status==='Pending'&&(
        <Button size="sm" variant="primary" disabled={busy} onClick={()=>void pull([preview.submission])}>
         <Download size={14}/>Pull visit
        </Button>
       )}
      </div>
     </div>
    </article>
   </ViewportOverlay>
  )}
 </section>;
}
