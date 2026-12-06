import React,{useEffect,useId} from 'react';
import {createPortal} from 'react-dom';
import {BookOpen,ClipboardCheck,X,Check} from 'lucide-react';
import type {BibleStudyGroup,BibleStudyMember,StudyTopic} from '../../types';
import {SessionDatePickerCompactRow,SessionFlyoutPanel,type SessionOptionItem} from './SessionDatePicker';
import {StudyProgressFields} from './StudyProgressFields';
import {LessonNoticeField} from './LessonNoticeField';

interface Props {
  activeGroup: BibleStudyGroup; roleName?:string; studyTopics:StudyTopic[];
  rollCallDate:string; rollCallBook:string; rollCallChapter:string; rollCallStage:string; rollCallNotes:string;
  updateGroupProgress:boolean; isSavingRollCall:boolean; isSpecialRollCall:boolean; specialRollCallReason:string;
  isRollCallFlyoutOpen:boolean; rollCallSessionsList:SessionOptionItem[];
  currentMembers:BibleStudyMember[];
  rollCallAttendees:Record<number,boolean>;
  rollCallChangeButtonRef:React.RefObject<HTMLButtonElement|null>;
  setIsRollCallModalOpen:(open:boolean)=>void;
  setIsRollCallFlyoutOpen:React.Dispatch<React.SetStateAction<boolean>>;
  setRollCallBook:(value:string)=>void; setRollCallChapter:(value:string)=>void; setRollCallStage:(value:string)=>void;
  setRollCallNotes:(value:string)=>void; setUpdateGroupProgress:(value:boolean)=>void;
  setRollCallAttendees:React.Dispatch<React.SetStateAction<Record<number,boolean>>>;
  handleSaveRollCall:(event:React.FormEvent)=>void;
  handleSpecialChange:(special:boolean,date:string,reason:string)=>void;
  handleBeforeChangeSession:(session:SessionOptionItem)=>Promise<boolean>;
  handleSessionChange:(date:string,session?:SessionOptionItem)=>void;
  handleLoadOlderRollCallSessions:()=>void;
  canUpdateRollCallProgress:(date:string,sessions:SessionOptionItem[])=>boolean;
  rollCallProgressBlockReason:(date:string,sessions:SessionOptionItem[])=>string|null;
  error?:string;
}

/** Shared Leader/My Bible Study roll-call layout, including the attached session flyout. */
export function WeeklyRollCallDialog({
  activeGroup,
  roleName,
  studyTopics,
  rollCallDate,
  rollCallBook,
  rollCallChapter,
  rollCallStage,
  rollCallNotes,
  updateGroupProgress,
  isSavingRollCall,
  isSpecialRollCall,
  specialRollCallReason,
  isRollCallFlyoutOpen,
  rollCallSessionsList,
  currentMembers,
  rollCallAttendees,
  rollCallChangeButtonRef,
  setIsRollCallModalOpen,
  setIsRollCallFlyoutOpen,
  setRollCallBook,
  setRollCallChapter,
  setRollCallStage,
  setRollCallNotes,
  setUpdateGroupProgress,
  setRollCallAttendees,
  handleSaveRollCall,
  handleSpecialChange,
  handleBeforeChangeSession,
  handleSessionChange,
  handleLoadOlderRollCallSessions,
  canUpdateRollCallProgress,
  rollCallProgressBlockReason,
  error
}:Props) {
  const user={role_name:roleName};
  const headingId=useId();
  useEffect(()=>{
    const escape=(event:KeyboardEvent)=>{
      if(event.key!=='Escape'||isSavingRollCall)return;
      event.preventDefault();
      if(isRollCallFlyoutOpen){setIsRollCallFlyoutOpen(false);rollCallChangeButtonRef.current?.focus();}
      else setIsRollCallModalOpen(false);
    };
    window.addEventListener('keydown',escape);
    return()=>window.removeEventListener('keydown',escape);
  },[isRollCallFlyoutOpen,isSavingRollCall,setIsRollCallModalOpen,setIsRollCallFlyoutOpen,rollCallChangeButtonRef]);
  return createPortal(
        <div
          className="fixed inset-0 z-[100] bg-charcoal/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          onClick={() => {
            if (isSavingRollCall) return;
            if (isRollCallFlyoutOpen) {
              setIsRollCallFlyoutOpen(false);
              rollCallChangeButtonRef.current?.focus();
            } else {
              setIsRollCallModalOpen(false);
            }
          }}
        >
          <div
            role="dialog" aria-modal="true" aria-labelledby={headingId}
            className={`bg-white rounded-3xl shadow-2xl border border-indigo-100 h-[640px] max-h-[90vh] flex flex-col md:flex-row overflow-hidden transition-all duration-200 ease-out w-full ${
              isRollCallFlyoutOpen && !isSpecialRollCall
                ? "max-w-lg md:max-w-3xl lg:max-w-4xl"
                : "max-w-lg"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {(() => {
              const currentSelectedSession = rollCallSessionsList.find(s => s.date === rollCallDate);
              const isEditMode = !isSpecialRollCall && Boolean(currentSelectedSession?.isLogged);

              return (
                <>
                  {/* Left Column: Main Roll-Call Form */}
                  <form
                    data-guide="group-progress-form"
                    onSubmit={handleSaveRollCall}
                    className="flex-1 min-w-0 flex flex-col h-full text-xs"
                  >
                    {/* Sticky Header */}
                    <div className="p-4 sm:p-5 border-b border-gray-100 flex items-start justify-between shrink-0 bg-white">
                      <div className="flex items-center gap-2.5">
                        <div className={`w-10 h-10 rounded-2xl flex items-center justify-center font-medium shrink-0 ${
                          isEditMode ? "bg-indigo-100 text-indigo-900" : "bg-amber-100 text-amber-900"
                        }`}>
                          {isEditMode ? <BookOpen className="w-5 h-5 text-indigo-700" /> : <ClipboardCheck className="w-5 h-5 text-amber-700" />}
                        </div>
                        <div className="min-w-0">
                          <h3 id={headingId} className="text-base font-semibold text-charcoal truncate">
                            {isEditMode ? "Edit Session Attendance" : "Weekly Roll-Call Attendance"}
                          </h3>
                          <p className="text-xs text-muted truncate">
                            {activeGroup.name} {isEditMode ? `• Updating session on ${rollCallDate}` : ""}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isSavingRollCall}
                        onClick={() => setIsRollCallModalOpen(false)}
                        className="p-1.5 text-muted hover:bg-gray-100 rounded-xl cursor-pointer transition-colors"
                      >
                        <X className="w-5 h-5" />
                      </button>
                    </div>

                    {/* The form scrolls while its save/cancel actions remain visible. */}
                    <div className="p-4 sm:p-5 flex-1 min-h-0 space-y-3.5 overflow-y-auto">
                      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-rose-700">{error}</p>}
                      {/* Compact Session Row */}
                      <SessionDatePickerCompactRow
                        sessions={rollCallSessionsList}
                        value={rollCallDate}
                        isSpecial={isSpecialRollCall}
                        specialReason={specialRollCallReason}
                        onSpecialChange={handleSpecialChange}
                        groupScheduleText={activeGroup.meeting_day ? `Every ${activeGroup.meeting_day}${activeGroup.meeting_time ? ` • ${activeGroup.meeting_time}` : ""}` : undefined}
                        disabled={isSavingRollCall}
                        isFlyoutOpen={isRollCallFlyoutOpen}
                        onToggleFlyout={() => setIsRollCallFlyoutOpen((prev) => !prev)}
                        changeButtonRef={rollCallChangeButtonRef}
                      />

                      <fieldset className="shrink-0 space-y-2 p-3 rounded-xl border border-indigo-100 bg-indigo-50/40" disabled={isSavingRollCall}>
                        <legend className="px-1 font-semibold text-indigo-950">Book & chapter covered</legend>
                        <StudyProgressFields
                          value={{ book: rollCallBook, chapter: rollCallChapter, stage: rollCallStage }}
                          onChange={value => { setRollCallBook(value.book); setRollCallChapter(value.chapter); setRollCallStage(value.stage); }}
                          topics={studyTopics}
                          fallbackBook={activeGroup.curriculum}
                          fallbackChapters={activeGroup.curriculum_total_chapters}
                          disabled={isSavingRollCall}
                          readOnlyBook={user?.role_name === "Leader"}
                        />
                        <LessonNoticeField value={rollCallNotes} onChange={setRollCallNotes} disabled={isSavingRollCall} />
                        <label className="flex items-start gap-2 text-charcoal cursor-pointer">
                          <input type="checkbox" checked={updateGroupProgress} disabled={!canUpdateRollCallProgress(rollCallDate, rollCallSessionsList)}
                            onChange={e => setUpdateGroupProgress(e.target.checked)} className="mt-0.5" />
                          <span>{user?.role_name === "Leader" ? "Update the group's current chapter, stage, and lesson notice when saving attendance" : "Update the group's current book, chapter, stage, and lesson notice when saving attendance"}</span>
                        </label>
                        {!canUpdateRollCallProgress(rollCallDate, rollCallSessionsList) && <p className="text-muted">{rollCallProgressBlockReason(rollCallDate, rollCallSessionsList)}</p>}
                      </fieldset>

                      {/* Mark Present Disciples Section */}
                      <div className="flex flex-col">
                        <div className="flex items-center justify-between mb-1.5 shrink-0">
                          <label className="font-medium text-charcoal/70">Mark Present Disciples</label>
                          <span className="text-[12px] text-indigo font-medium">
                            {Object.values(rollCallAttendees).filter(Boolean).length} / {currentMembers.length} Present
                          </span>
                        </div>
                        {/* Disciples list scrolls independently */}
                        <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1 scrollbar-thin">
                          {currentMembers.length > 0 ? (
                            currentMembers.map((m: any, idx: number) => {
                              const mId = m.member_id || m.id || idx;
                              const isPresent = rollCallAttendees[mId] ?? true;
                              return (
                                <div
                                  key={idx}
                                  onClick={() => setRollCallAttendees(prev => ({ ...prev, [mId]: !isPresent }))}
                                  className={`p-2.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${isPresent
                                    ? "bg-emerald-50/70 border-emerald-300 text-emerald-950 font-medium"
                                    : "bg-gray-50 border-gray-200 text-muted"
                                    }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <div className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${isPresent ? "bg-emerald-600 text-white" : "border border-gray-300"}`}>
                                      {isPresent && <Check className="w-3.5 h-3.5" />}
                                    </div>
                                    <span className="truncate">{m.member_name || `${m.first_name || ""} ${m.last_name || ""}`}</span>
                                  </div>
                                  <span className="text-[12px] uppercase font-medium shrink-0">{isPresent ? "Present" : "Absent"}</span>
                                </div>
                              );
                            })
                          ) : (
                            <p className="text-xs text-muted italic py-2 text-center">No disciples registered yet.</p>
                          )}
                        </div>
                      </div>

                    </div>

                    {/* Sticky Footer */}
                    <div className="p-4 border-t border-gray-100 bg-gray-50/90 flex items-center justify-end gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setIsRollCallModalOpen(false)}
                        className="px-4 py-2 rounded-xl bg-white border border-gray-200 hover:bg-gray-100 font-medium text-charcoal cursor-pointer shadow-2xs"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isSavingRollCall}
                        className="px-5 py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-indigo-950 font-medium shadow-md cursor-pointer disabled:opacity-50 transition-all"
                      >
                        {isSavingRollCall ? "Saving..." : isEditMode ? "Update Verified Attendance" : "Log Verified Attendance"}
                      </button>
                    </div>
                  </form>

                  {/* Right Column / Mobile Bottom Sheet: Attached Flyout Panel */}
                  {isRollCallFlyoutOpen && !isSpecialRollCall && (
                    <SessionFlyoutPanel
                      sessions={rollCallSessionsList}
                      value={rollCallDate}
                      onSelect={async (session) => {
                        const ok = await handleBeforeChangeSession(session);
                        if (!ok) return;
                        handleSessionChange(session.date, session);
                        // Do not auto-close flyout on session click so leaders can switch easily
                      }}
                      onClose={() => {
                        setIsRollCallFlyoutOpen(false);
                        rollCallChangeButtonRef.current?.focus();
                      }}
                      onSpecialClick={() => {
                        setIsRollCallFlyoutOpen(false);
                        handleSpecialChange(true, new Date().toISOString().split("T")[0], "");
                      }}
                      groupScheduleText={activeGroup.meeting_day ? `Every ${activeGroup.meeting_day}${activeGroup.meeting_time ? ` • ${activeGroup.meeting_time}` : ""}` : undefined}
                      onLoadOlder={handleLoadOlderRollCallSessions}
                    />
                  )}
                </>
              );
            })()}
          </div>
        </div>
,document.body);
}
