import {useCallback,useEffect,useRef,useState} from 'react';
import {Calendar,ArrowLeft,ClipboardList,Plus} from 'lucide-react';
import {api} from '../api';
import {useAuth} from '../context/AuthContext';
import {useToast} from '../context/ToastContext';
import {useSocketEvent} from '../socket';
import {Button} from '../components/common/Button';
import {PageHeader} from '../components/common/PageHeader';
import {EventInvitationsPanel} from '../components/events/EventInvitationsModal';
import {EventAttendancePanel} from '../components/events/EventAttendancePanel';
import {PlanWorkspace} from '../features/plans/PlanWorkspace';
import type {EventItem,MinistryPlan,User} from '../types';
import '../components/events/event-invitations.css';
import './plans.css';

export function EventWorkspacePage({event,initialTab='invitations',onBack,onAttendanceLive}:{event:EventItem;initialTab?:string;onBack:()=>void;onAttendanceLive:()=>void}) {
  const {user,allowedMinistries}=useAuth();
  const {showToast}=useToast();
  const [tab,setTab]=useState(initialTab);
  const root=useRef<HTMLDivElement>(null);

  const [linkedPlan,setLinkedPlan]=useState<MinistryPlan|null>(null);
  const [planLoading,setPlanLoading]=useState(false);
  const [planError,setPlanError]=useState('');
  const [creatingPlan,setCreatingPlan]=useState(false);
  const [users,setUsers]=useState<User[]>([]);

  const isFullAdmin=['Admin','IT Admin','Pastor'].includes(user?.role_name||'');
  const isCoordinator=user?.role_name==='Coordinator';
  const canCreatePlanForEvent=isFullAdmin||(isCoordinator&&Boolean(event.ministry_id&&allowedMinistries.some(m=>m.id===event.ministry_id)));
  const isManager=isFullAdmin||isCoordinator;
  const canViewPlanning=isManager||user?.role_name==='Volunteer';

  useEffect(()=>{root.current?.closest('main')?.scrollTo({top:0});},[event.id,tab]);

  const loadLinkedPlan=useCallback(async()=>{
    if(!canViewPlanning)return;
    setPlanLoading(true);
    setPlanError('');
    try{
      const res=await api.getPlans({event_id:event.id});
      setLinkedPlan(res.items?.[0]||null);
    }catch(err:any){
      setLinkedPlan(null);
      setPlanError(err?.message||'Unable to load linked plan.');
    }finally{
      setPlanLoading(false);
    }
  },[canViewPlanning,event.id]);

  useEffect(()=>{
    if(tab==='planning'){
      void loadLinkedPlan();
      if(isManager&&users.length===0){
        api.getUsers().then((res:any)=>setUsers(Array.isArray(res)?res:res?.items||[])).catch(()=>setUsers([]));
      }
    }
  },[tab,loadLinkedPlan,isManager,users.length]);

  useSocketEvent('plans:changed',()=>{
    if(tab==='planning') void loadLinkedPlan();
  });

  const handleCreatePlanForEvent=async()=>{
    setCreatingPlan(true);
    try{
      const targetDate=event.start_time?String(event.start_time).slice(0,10):null;
      const created=await api.createPlan({
        title:event.title,
        plan_type:'event',
        event_id:event.id,
        ministry_id:event.ministry_id??null,
        target_date:targetDate,
        location:event.location||'',
        description:event.description||'',
      });
      setLinkedPlan(created);
      showToast('Event plan created in Planning stage.','success');
    }catch(err:any){
      showToast(err?.message||'Failed to create plan for this event.','error');
    }finally{
      setCreatingPlan(false);
    }
  };

  return <div ref={root} className="event-workspace space-y-5">
    <Button variant="ghost" onClick={onBack}><ArrowLeft size={16}/>Back to calendar</Button>
    <PageHeader icon={<Calendar/>} title={event.title} description={`${new Date(event.start_time).toLocaleString()} · ${event.location||'Location to follow'}`} actions={<Button onClick={onAttendanceLive}>Open in Attendance Live</Button>}/>
    <div className="flex flex-wrap gap-2" aria-label="Event sections">
      <Button aria-pressed={tab==='invitations'} variant={tab==='invitations'?'primary':'secondary'} onClick={()=>setTab('invitations')}>Invitations & responses</Button>
      <Button aria-pressed={tab==='attendance'} variant={tab==='attendance'?'primary':'secondary'} onClick={()=>setTab('attendance')}>Attendance & check-in</Button>
      {canViewPlanning&&<Button aria-pressed={tab==='planning'} variant={tab==='planning'?'primary':'secondary'} onClick={()=>setTab('planning')}><ClipboardList size={15}/>Planning & tasks</Button>}
    </div>
    <div className="bg-white border border-indigo-100 rounded-2xl p-4 sm:p-6">
      {tab==='invitations'?<><h2 className="text-lg font-semibold mb-4">Event invitations & responses</h2><EventInvitationsPanel event={event}/></>:tab==='attendance'?<EventAttendancePanel eventId={event.id}/>:(
        <div className="space-y-4">
          {planLoading?(
            <p className="text-sm text-[var(--text-muted)] py-6">Loading linked plan…</p>
          ):planError?(
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50/70 p-4 text-sm text-red-700 flex items-center justify-between gap-3">
              <span>{planError}</span>
              <Button size="sm" variant="secondary" onClick={()=>void loadLinkedPlan()}>Retry</Button>
            </div>
          ):linkedPlan?(
            <PlanWorkspace
              planId={linkedPlan.id}
              users={users}
              embedded
              onChanged={loadLinkedPlan}
              onDeleted={()=>setLinkedPlan(null)}
            />
          ):(
            <div className="rounded-xl border border-dashed border-[var(--border)] p-6 text-center space-y-3">
              <p className="text-sm font-medium text-[var(--text)]">No plan linked to this event yet.</p>
              <p className="text-xs text-[var(--text-muted)]">
                {canCreatePlanForEvent?'Create a plan to organize volunteer tasks and needed supplies before the event.':'A coordinator or admin has not published a plan for this event yet.'}
              </p>
              {canCreatePlanForEvent&&(
                <Button variant="primary" disabled={creatingPlan} onClick={handleCreatePlanForEvent}>
                  <Plus size={15}/>{creatingPlan?'Creating plan…':'Create plan for this event'}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  </div>;
}
