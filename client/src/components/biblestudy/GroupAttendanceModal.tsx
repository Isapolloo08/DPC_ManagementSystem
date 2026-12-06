import {useEffect,useRef,useState} from 'react';
import {api} from '../../api';
import {useAuth} from '../../context/AuthContext';
import type {BibleStudyGroup,BibleStudySessionDetail,StudyTopic} from '../../types';
import {getSessionDates} from '../../utils/sessionDateHelper';
import {ModalShell} from '../common/ModalShell';
import {Button} from '../common/Button';
import type {StudyProgressValue} from './StudyProgressFields';
import type {SessionOptionItem} from './SessionDatePicker';
import {WeeklyRollCallDialog} from './WeeklyRollCallDialog';

interface Props {group:BibleStudyGroup;topics:StudyTopic[];onClose:()=>void;onSaved:()=>void}

/** Records a dated session and its attendance, with an optional current-progress update. */
export function GroupAttendanceModal({group,topics,onClose,onSaved}:Props) {
  const {user}=useAuth();
  const changeButton=useRef<HTMLButtonElement>(null);
  const [flyout,setFlyout]=useState(false);
  const [weeks,setWeeks]=useState(16);
  const initialDraft=useRef('');
  const [data,setData]=useState<Awaited<ReturnType<typeof api.getGroupAttendance>>|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [saving,setSaving]=useState(false);
  const [date,setDate]=useState('');
  const [special,setSpecial]=useState(false);
  const [reason,setReason]=useState('');
  const [lesson,setLesson]=useState<StudyProgressValue>({book:group.curriculum||'',chapter:group.current_chapter||'Chapter 1',stage:group.progress_stage||'in_progress'});
  const [notes,setNotes]=useState('');
  const [update,setUpdate]=useState(true);
  const [attendance,setAttendance]=useState<Record<number,string>>({});
  const currentGroup=data?.group || group;
  const sessions=data?.sessions || [];
  const members=data?.members || [];
  const latest=sessions.reduce((last,s)=>s.session_date>last?s.session_date:last,'');
  const selectedSession=sessions.find(session=>session.session_date===date);
  const blockReason=currentGroup.status!=='active'?'Only active groups can update their current progress.'
    :date<latest?'A newer session exists. This older session can be saved without changing current group progress.'
    :user?.role_name==='Leader'&&selectedSession?.topic_title&&selectedSession.topic_title!==currentGroup.curriculum?'This session has a different assigned book. Ask a coordinator, pastor or administrator to update current progress.':null;
  const options:SessionOptionItem[]=getSessionDates(currentGroup.meeting_day,currentGroup.meeting_time,weeks).map(day=>{
    const session=sessions.find(s=>s.session_date===day.date);
    return {...day,isLogged:Boolean(session),loggedSession:session?{...session,special_reason:session.special_reason||undefined}:undefined};
  });
  for(const session of sessions)if(!options.some(option=>option.date===session.session_date))options.push({date:session.session_date,formattedDate:session.session_date,isLatest:false,isLogged:true,loggedSession:{...session,special_reason:session.special_reason||undefined}});
  options.sort((a,b)=>b.date.localeCompare(a.date));

  function selectSession(nextDate:string,session:BibleStudySessionDetail|undefined,source:NonNullable<typeof data>) {
    const current=source.group || group;
    const latestDate=source.sessions.reduce((last,s)=>s.session_date>last?s.session_date:last,'');
    const canUpdate=current.status==='active' && nextDate>=latestDate;
    setDate(nextDate);setSpecial(Boolean(session?.is_special));setReason(session?.special_reason||'');
    const nextLesson={book:session?.topic_title||current.curriculum||'',chapter:session?.chapter||current.current_chapter||'Chapter 1',stage:session?.progress_stage||current.progress_stage||'in_progress'};
    setLesson(nextLesson);
    const nextNotes=session?.notes || (session?'':canUpdate?current.progress_notes||'':'');
    setNotes(nextNotes);setUpdate(canUpdate);
    const recorded=new Map([...(session?.attendees||[]),...(session?.absentees||[]),...(session?.excused||[])].map(member=>[member.member_id,member.status]));
    const nextAttendance=Object.fromEntries(source.members.map(member=>[member.member_id,session?recorded.get(member.member_id)||'absent':'present']));
    setAttendance(nextAttendance);
    initialDraft.current=JSON.stringify([nextLesson,nextNotes,canUpdate,nextAttendance]);
  }

  function load() {
    setLoading(true);setError('');
    return api.getGroupAttendance(group.id).then(result=>{
      setData(result);
      const first=getSessionDates((result.group||group).meeting_day,(result.group||group).meeting_time,16)[0]?.date;
      if(first)selectSession(first,result.sessions.find(session=>session.session_date===first),result);
      else setError('Configure the group meeting day before recording attendance.');
    }).catch(()=>setError('Could not load session attendance. Retry before saving.')).finally(()=>setLoading(false));
  }
  useEffect(()=>{void load();},[group.id]);

  async function save(event:React.FormEvent) {
    event.preventDefault();if(saving||loading||!data||!date)return;
    if(special&&!reason.trim()){setError('Enter a reason for this special session.');return;}
    setSaving(true);setError('');
    try {
      await api.saveGroupAttendance(group.id,{session_date:date,topic_title:lesson.book.trim(),chapter:lesson.chapter.trim(),progress_stage:lesson.stage,notes:notes.trim(),
        update_group_progress:update&&!blockReason,is_special:special,special_reason:special?reason.trim():undefined,
        records:members.map(member=>({member_id:member.member_id,status:attendance[member.member_id]||'absent',notes:[...(selectedSession?.attendees||[]),...(selectedSession?.absentees||[]),...(selectedSession?.excused||[])].find(record=>record.member_id===member.member_id)?.notes||''}))});
      onSaved();onClose();
    } catch(err){setError(err instanceof Error?err.message:'Attendance could not be saved. Please retry.');}
    finally {setSaving(false);}
  }

  if(loading||!data)return <ModalShell title="Weekly Roll-Call Attendance" subtitle={group.name} onClose={onClose}>
    {loading?<p role="status">Loading attendance…</p>:<div role="alert">{error}<Button onClick={()=>void load()}>Retry</Button></div>}
  </ModalShell>;

  return <WeeklyRollCallDialog activeGroup={currentGroup} roleName={user?.role_name} studyTopics={topics}
    rollCallDate={date} rollCallBook={lesson.book} rollCallChapter={lesson.chapter} rollCallStage={lesson.stage}
    rollCallNotes={notes} updateGroupProgress={update&&!blockReason} isSavingRollCall={saving}
    isSpecialRollCall={special} specialRollCallReason={reason} isRollCallFlyoutOpen={flyout}
    rollCallSessionsList={options} rollCallChangeButtonRef={changeButton}
    currentMembers={members.map(member=>({id:member.member_id,member_id:member.member_id,group_id:group.id,member_name:member.display_name,joined_at:member.joined_at||''}))}
    rollCallAttendees={Object.fromEntries(Object.entries(attendance).map(([id,status])=>[id,status==='present']))}
    setRollCallAttendees={next=>setAttendance(previous=>{
      const present=Object.fromEntries(Object.entries(previous).map(([id,status])=>[id,status==='present']));
      const changed=typeof next==='function'?next(present):next;
      return Object.fromEntries(Object.entries(changed).map(([id,value])=>[id,value?'present':previous[Number(id)]==='excused'&&!present[Number(id)]?'excused':'absent']));
    })}
    setIsRollCallModalOpen={open=>{if(!open&&!saving)onClose();}} setIsRollCallFlyoutOpen={setFlyout}
    setRollCallBook={book=>setLesson(previous=>({...previous,book}))}
    setRollCallChapter={chapter=>setLesson(previous=>({...previous,chapter}))}
    setRollCallStage={stage=>setLesson(previous=>({...previous,stage}))}
    setRollCallNotes={setNotes} setUpdateGroupProgress={setUpdate} handleSaveRollCall={save}
    canUpdateRollCallProgress={()=>!blockReason} rollCallProgressBlockReason={()=>blockReason}
    handleSessionChange={value=>selectSession(value,sessions.find(session=>session.session_date===value),data)}
    handleBeforeChangeSession={async session=>session.date===date||JSON.stringify([lesson,notes,update,attendance])===initialDraft.current||window.confirm('You have unsaved roll-call changes for this session. Discard changes and switch session?')}
    handleSpecialChange={(enabled,value,text)=>{if(value!==date)selectSession(value,sessions.find(session=>session.session_date===value),data);setSpecial(enabled);setReason(text);if(enabled)setFlyout(false);}}
    handleLoadOlderRollCallSessions={()=>setWeeks(previous=>previous+8)} error={error}
  />;
}
