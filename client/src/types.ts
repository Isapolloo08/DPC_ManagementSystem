export interface Ministry {
  id: number;
  name: string;
  min_age: number | null;
  max_age: number | null;
  description: string;
  color: string;
  active_members_count?: number;
  today_checkins_count?: number;
  coordinators?: { id: number; name: string; email: string }[];
  volunteers?: { id: number; name: string; email: string }[];
}

export interface Role {
  id: number;
  name: "Admin" | "Pastor" | "Coordinator" | "Leader" | "Volunteer" | "Member" | string;
  description?: string;
  user_count?: number;
}

export interface User {
  id: number;
  name: string;
  username?: string;
  email?: string | null;
  role_id: number;
  role_name: string;
  ministries: { id: number; name: string; color: string; min_age?: number | null; max_age?: number | null }[];
  contact_phone?: string | null;
  contact_email?: string | null;
  created_at?: string;
  profile_details?: Omit<UpdateProfilePayload, "name" | "username" | "email">;
  member?: Member | null;
  member_id?: number | null;
  linked_member_name?: string | null;
}

export type NotificationEventType =
  | "bible_study_update"
  | "absence_alert"
  | "session_rescheduled"
  | "at_risk_member"
  | "sunday_absence_streak"
  | "duty_incomplete"
  | "dishwashing_unresolved";

export interface AppNotification {
  id: number;
  user_id: number;
  type: NotificationEventType;
  title: string;
  message: string;
  link_tab: string | null;
  link_ref_id: number | null;
  is_read: boolean;
  created_at: string;
  recipient_name?: string;
  recipient_email?: string;
}

export interface NotificationsResponse {
  items: AppNotification[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface NotificationRule {
  id: number;
  event_type: NotificationEventType;
  recipient_type: "user" | "role" | "email";
  recipient_value: string;
  ministry_id: number | null;
  ministry_name?: string | null;
  threshold: number | null;
  email_enabled: boolean;
  in_app_enabled: boolean;
  enabled: boolean;
}

export interface NotificationEmailSettings {
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  fromName: string;
  fromEmail: string;
  pastorEmail: string;
  hasSmtpPassword: boolean;
}

export interface UpdateProfilePayload {
  name?: string;
  username?: string;
  email?: string;
  contact_phone?: string;
  birthdate?: string;
  gender?: string;
  address?: string;
  occupation?: string;
  hobbies?: string;
  school_name?: string;
  program_major?: string;
  guardian_names?: string;
  guardian_phone?: string;
  family_details?: string;
  facebook_account?: string;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

export interface UserActivityStats {
  attendanceCount: number;
  groupsLed: { id: number; name: string; schedule_day: string; schedule_time: string; meeting_location?: string }[];
  groupsAttended: { id: number; name: string; schedule_day: string; schedule_time: string; meeting_location?: string }[];
  dutiesAssigned: { team_id: number; team_name: string; duty_role?: string }[];
}

export interface Member {
  id: number;
  first_name: string;
  last_name: string;
  birthdate: string;
  gender: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  household_id: number | null;
  household_name?: string;
  household_address?: string;
  household_phone?: string;
  ministry_id: number | null;
  ministry_name?: string;
  ministry_color?: string;
  user_id: number | null;
  status: "active" | "inactive" | "visitor";
  photo_url: string | null;
  medical_notes: string | null;
  grade_level: string | null;
  address?: string | null;
  guardian_names?: string | null;
  guardian_phone?: string | null;
  invited_by?: string | null;
  school_name?: string | null;
  program_major?: string | null;
  class_schedule?: string | null;
  occupation?: string | null;
  hobbies?: string | null;
  previous_church?: string | null;
  facebook_account?: string | null;
  family_details?: string | null;
  household_family_details?: string | null;
  application_date?: string | null;
  civil_status?: "Single" | "Married" | "Widowed" | "Separated" | string | null;
  has_children?: boolean | null;
  spouse_name?: string | null;
  spouse_id?: number | null;
  linked_spouse_first_name?: string | null;
  linked_spouse_last_name?: string | null;
  linked_spouse_birthdate?: string | null;
  linked_spouse_ministry_id?: number | null;
  linked_spouse_ministry_name?: string | null;
  is_baptized?: boolean | null;
  baptism_status?: "not_baptized" | "candidate" | "scheduled" | "baptized" | string | null;
  baptism_date?: string | null;
  baptism_notes?: string | null;
  partner_record?: {
    first_name: string;
    last_name: string;
    birthdate?: string;
    gender?: string;
    contact_phone?: string;
    contact_email?: string;
    occupation?: string;
    facebook_account?: string;
    medical_notes?: string;
    hobbies?: string;
    address?: string;
  };
  created_at?: string;
  age?: number;
  is_aging_out?: boolean;
  birth_month?: number;
  birth_day?: number;
  birth_month_name?: string;
  turning_age?: number;
  days_until_birthday?: number;
  is_birthday_today?: boolean;
  is_birthday_this_week?: boolean;
  is_birthday_this_month?: boolean;
  next_birthday_date?: string;
  family_members?: { id: number; first_name: string; last_name: string; birthdate: string; ministry_id: number }[];
  attendance_history?: AttendanceRecord[];
  membership_type?: "baptized_regular" | "unbaptized_regular" | "guest" | "inactive";
  attendance_health?: "healthy" | "warning" | "action_required" | "inactive";
  consecutive_absences?: number;
  last_attended_date?: string | null;
  bible_study_group_id?: number | null;
  bible_study_group_name?: string | null;
  bible_study_leader_name?: string | null;
}

export interface QualifiedBaptismCandidate {
  id: number;
  first_name: string;
  last_name: string;
  gender?: string;
  birthdate?: string;
  age?: number;
  contact_phone?: string;
  ministry_id?: number;
  ministry_name?: string;
  ministry_color?: string;
  household_name?: string;
  application_date?: string;
  baptism_status?: string;
  is_baptized?: boolean;
  total_present: number;
  total_absent: number;
  total_excused: number;
  total_logged: number;
  consistency_rate: number;
  annual_sundays_target?: number;
  has_bible_study?: boolean;
  bible_study_group_id?: number | null;
  bible_study_group_name?: string | null;
  bible_study_leader_name?: string | null;
  is_candidate: boolean;
  is_ready_for_nomination: boolean;
  qualification_reason: string;
}

export interface BaptismCandidatesResponse {
  candidates: QualifiedBaptismCandidate[];
  counts: {
    total_qualified: number;
    already_candidates: number;
    pending_nomination: number;
  };
}


export interface MemberAnnualAttendanceResponse {
  member: Member;
  year: number;
  available_years: number[];
  stats: {
    total_present: number;
    total_absent: number;
    total_excused: number;
    total_logged_services: number;
    consistency_rate: number;
    annual_percentage: number;
    estimated_sundays: number;
  };
  baptism_tracker: {
    is_baptized: boolean;
    baptism_status: string;
    baptism_date?: string | null;
    baptism_notes?: string | null;
    is_attendance_qualified: boolean;
    is_candidate: boolean;
    should_alert: boolean;
    alert_reason?: string | null;
  };
  monthly_breakdown: {
    month_num: number;
    month_name: string;
    present: number;
    absent: number;
    excused: number;
    total: number;
  }[];
  records: {
    id: number;
    member_id: number;
    ministry_id: number;
    event_id?: number | null;
    checked_in_at: string;
    checked_out_at?: string | null;
    security_code?: string | null;
    notes?: string | null;
    ministry_name?: string | null;
    ministry_color?: string | null;
    checked_in_by_name?: string | null;
    status: "present" | "absent" | "excused";
  }[];
}

export interface HouseholdFamilyMember {
  name: string;
  relationship: string;
  member_id?: number | null;
  aliases?: string[];
}

export type FamilyKind = 'parent' | 'guardian' | 'spouse';
export interface FamilyPersonInput { person_id?: number; member_id?: number; name?: string; household_id?: number | null }
export interface FamilyLinksInput { parents_household_id: number | null; parents: (FamilyPersonInput & { role: 'father' | 'mother' | 'parent' })[] }
export interface FamilyPerson { id: number; stable_key: string; member_id: number | null; name: string; household_id: number | null; household_name: string | null; photo_url?: string | null }
export interface FamilyRelationship { id: number; from_person_id: number; to_person_id: number; kind: FamilyKind; parent_role?: 'father' | 'mother' | 'parent' | null }
export interface FamilyTreeResponse { household: {id:number;name:string}; people: FamilyPerson[]; relationships: FamilyRelationship[]; legacy_suggestions?: Pick<Household,'father_name'|'mother_name'|'guardian_name'|'family_members'> }
export interface MemberParentsResponse {parents_household_id:number|null;parents:{person_id:number;name:string;role:'father'|'mother'|'parent'}[]}

export interface Household {
  id: number;
  name: string;
  address: string | null;
  primary_contact_phone: string | null;
  father_name?: string | null;
  mother_name?: string | null;
  guardian_name?: string | null;
  family_members?: HouseholdFamilyMember[];
  member_count?: number;
  members?: (Member & { age: number })[];
}

export interface AttendanceRecord {
  id: number;
  member_id: number;
  first_name?: string;
  last_name?: string;
  birthdate?: string;
  ministry_id: number;
  ministry_name?: string;
  ministry_color?: string;
  event_id: number | null;
  event_title?: string;
  security_code: string | null;
  checked_in_at: string;
  checked_out_at: string | null;
  checked_in_by?: number;
  checked_in_by_name?: string;
  notes: string | null;
  medical_notes?: string | null;
  household_name?: string;
  parent_phone?: string;
}

export interface AttendanceRosterItem {
  member_id: number;
  first_name: string;
  last_name: string;
  birthdate: string;
  gender: string | null;
  member_status: string;
  grade_level?: string | null;
  medical_notes?: string | null;
  photo_url?: string | null;
  ministry_id: number;
  ministry_name: string;
  ministry_color: string;
  household_id: number | null;
  household_name?: string | null;
  parent_phone?: string | null;
  attendance_id: number | null;
  checked_in_at: string | null;
  checked_out_at: string | null;
  security_code: string | null;
  attendance_notes: string | null;
  reflected_from_event_title?: string | null;
  checked_in_by_name?: string | null;
  is_present: number;
  attendance_status?: "present" | "absent" | "excused" | "checked_out" | "unmarked";
}

export interface EventItem {
  id: number;
  ministry_ids?: number[];
  ministry_id: number | null;
  ministry_name?: string;
  ministry_color?: string;
  title: string;
  description: string | null;
  start_time: string;
  end_time: string;
  location: string | null;
  creator_name?: string;
  rsvp_count?: number;
  registrations?: { id: number; member_id: number; first_name: string; last_name: string; status: string }[];
}

export interface RecurringSundayEvent {
  id: number;
  ministry_ids?: number[];
  title: string;
  theme_tagline?: string | null;
  description?: string | null;
  month: number;
  week_pattern: "1st_sunday" | "2nd_sunday" | "3rd_sunday" | "4th_sunday" | "last_sunday" | string;
  target_ministry_id?: number | null;
  target_ministry_name?: string | null;
  db_ministry_name?: string | null;
  db_ministry_color?: string | null;
  color?: string;
  icon?: string;
  liturgical_notes?: string | null;
  program_highlights?: string | null;
  is_active: boolean;
  target_year?: number;
  projected_date?: string;
  projected_day?: number;
  projected_formatted?: string;
  is_past?: boolean;
  is_today?: boolean;
  is_synced_to_calendar?: boolean;
  synced_event_id?: number | null;
}

export interface RecurringSundayEventsResponse {
  year: number;
  available_years: number[];
  events: RecurringSundayEvent[];
  total_annual_events: number;
}


export interface Announcement {
  id: number;
  ministry_id: number | null;
  ministry_name?: string;
  ministry_color?: string;
  author_id: number;
  author_name: string;
  author_role: string;
  title: string;
  body: string;
  is_pinned: number;
  created_at: string;
}

export interface DashboardMetrics {
  metrics: {
    total_active_members: number;
    total_households: number;
    today_checkins: number;
    active_announcements?: number;
    upcoming_events_count: number;
    aging_out_alerts_count: number;
    birthdays_this_month_count?: number;
    birthdays_today_count?: number;
    unenrolled_members_count?: number;
  };
  upcoming_birthdays?: BirthdayCelebrant[];
  ministry_breakdown: {
    id: number;
    name: string;
    color: string;
    member_count: number;
    today_checkins: number;
  }[];
}

export interface AuditLog {
  id: number;
  user_id: number | null;
  user_name: string | null;
  user_email: string | null;
  role_name: string | null;
  action: string;
  target_table: string;
  target_id: number | null;
  details: string;
  created_at: string;
}

export interface BibleStudyGroupTransitionSource {
  id: number;
  name: string;
  leader_name: string;
  leader_contact?: string | null;
  category?: string;
  status?: string;
  member_count?: number;
}

export interface BibleStudyGroupTransition {
  id: number;
  transition_type: "MERGE" | "SPLIT" | "MOVE_MEMBERS" | "LEADER_CHANGE" | "MINISTRY_TRANSITION" | string;
  new_group_id: number | null;
  new_group_name?: string | null;
  effective_date: string;
  reason?: string | null;
  notes?: string | null;
  metadata?: any;
  created_by?: number | null;
  created_by_name?: string | null;
  created_at: string;
  source_groups?: BibleStudyGroupTransitionSource[];
}

export interface BibleStudyGroupLeader {
  id: number;
  group_id: number;
  user_id?: number | null;
  member_id?: number | null;
  leader_name: string;
  leader_contact?: string | null;
  role: "primary" | "assistant" | "former" | string;
  started_at: string;
  ended_at?: string | null;
  status: "active" | "inactive" | string;
}

export interface BibleStudyGroupHistoryResponse {
  group: BibleStudyGroup;
  created_transition: (BibleStudyGroupTransition & { source_groups: BibleStudyGroupTransitionSource[] }) | null;
  merged_into_group: Partial<BibleStudyGroup> | null;
  leaders: BibleStudyGroupLeader[];
}

export interface MergeGroupsPayload {
  source_group_ids: number[];
  new_group_name: string;
  description?: string;
  curriculum?: string;
  category?: string;
  meeting_day?: string;
  meeting_time?: string;
  location?: string;
  ministry_id?: number | null;
  max_capacity?: number;
  primary_leader_name: string;
  primary_leader_contact?: string;
  primary_leader_id?: number | null;
  assistant_leader_name?: string;
  assistant_leader_contact?: string;
  assistant_leader_id?: number | null;
  effective_date: string;
  reason?: string;
  notes?: string;
}

export interface BibleStudyMember {
  id: number;
  group_id: number;
  member_id: number | null;
  member_name: string | null;
  display_name?: string;
  first_name?: string;
  last_name?: string;
  contact_email?: string;
  contact_phone?: string;
  status?: "active" | "transferred" | "inactive" | string;
  member_status?: "active" | "transferred" | "inactive" | string;
  joined_at: string;
  left_at?: string | null;
  transition_id?: number | null;
}

export interface BibleStudyGroup {
  id: number;
  name: string;
  description: string | null;
  curriculum: string | null;
  ministry_id: number | null;
  ministry_name?: string;
  ministry_color?: string;
  leader_id?: number | null;
  leader_name: string;
  leader_contact: string | null;
  assistant_leader_name?: string | null;
  assistant_leader_contact?: string | null;
  assistant_leader_id?: number | null;
  meeting_day: string;
  meeting_time: string;
  location: string;
  category: string;
  max_capacity: number;
  current_member_count?: number;
  members?: BibleStudyMember[];
  current_chapter?: string;
  curriculum_total_chapters?: number;
  progress_stage?: string;
  progress_notes?: string | null;
  is_rescheduled?: boolean | number;
  rescheduled_date?: string | null;
  rescheduled_time?: string | null;
  reschedule_reason?: string | null;
  status?: "active" | "completed" | "archived" | "merged" | string;
  merged_into_group_id?: number | null;
  merged_into_group_name?: string | null;
  closed_at?: string | null;
  effective_date?: string | null;
  completed_at?: string | null;
  completed_book_id?: number | null;
  completed_book_title_snapshot?: string | null;
  completed_chapter?: string | null;
  completed_total_chapters?: number | null;
  archived_at?: string | null;
  archived_by?: number | null;
  archived_by_name?: string | null;
  archive_reason?: string | null;
  created_transition_id?: number | null;
  created_transition_type?: string | null;
  source_group_names?: string | null;
  created_transition?: BibleStudyGroupTransition | null;
  merged_into_group?: Partial<BibleStudyGroup> | null;
  created_at?: string;
}

export interface BibleStudyAttendanceHistoryItem {
  session_date: string;
  topic_title: string;
  chapter: string;
  status: "present" | "absent" | "excused";
  notes?: string;
}

export interface BibleStudyMemberAttendance {
  member_id: number;
  display_name: string;
  first_name?: string;
  last_name?: string;
  contact_phone?: string | null;
  contact_email?: string | null;
  photo_url?: string | null;
  ministry_name?: string | null;
  ministry_color?: string | null;
  joined_at?: string;
  total_sessions: number;
  present_count: number;
  absent_count: number;
  excused_count: number;
  consecutive_absences: number;
  attendance_rate: number;
  health_status: "consistent" | "moderate" | "at_risk";
  history: BibleStudyAttendanceHistoryItem[];
}

export interface BibleStudySessionAttendee {
  member_id: number;
  name: string;
  photo_url?: string | null;
  contact_phone?: string | null;
  status: "present" | "absent" | "excused";
  notes?: string;
}

export interface BibleStudySessionDetail {
  id: number;
  session_date: string;
  topic_title: string;
  chapter: string;
  progress_stage?: string | null;
  notes?: string;
  is_special?: boolean;
  special_reason?: string | null;
  recorded_by_name: string;
  present_count: number;
  absent_count: number;
  excused_count: number;
  total_enrolled: number;
  attendees: BibleStudySessionAttendee[];
  absentees: BibleStudySessionAttendee[];
  excused: BibleStudySessionAttendee[];
}

export interface GroupAttendanceResponse {
  group: BibleStudyGroup;
  summary: {
    total_sessions: number;
    total_enrolled: number;
    overall_attendance_rate: number;
    total_absences: number;
    total_presents: number;
    at_risk_count: number;
    average_attendees_per_session: string;
  };
  members: BibleStudyMemberAttendance[];
  sessions: BibleStudySessionDetail[];
}

export type LookupType = 
  | "bible_study_category"
  | "event_category"
  | "event_location"
  | "announcement_category"
  | "member_status";

export interface SystemLookup {
  id: number;
  type: LookupType | string;
  name: string;
  description: string | null;
  color: string;
  sort_order: number;
  is_active: number;
  created_at?: string;
  usage_count?: number;
}

export interface BirthdayCelebrant {
  id: number;
  first_name: string;
  last_name: string;
  birthdate: string;
  gender: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  photo_url?: string | null;
  household_name?: string | null;
  ministry_id: number | null;
  ministry_name?: string | null;
  ministry_color?: string | null;
  birth_month: number;
  birth_day: number;
  birth_month_name: string;
  current_age: number;
  turning_age: number;
  days_until_birthday: number;
  is_today: boolean;
  is_this_week: boolean;
  is_this_month: boolean;
  next_birthday_date: string;
}

export interface BirthdaySummary {
  celebrants: BirthdayCelebrant[];
  counts: {
    today: number;
    this_week: number;
    this_month: number;
    next_30_days: number;
    total_active: number;
  };
  monthly_distribution: {
    month: number;
    month_name: string;
    count: number;
    celebrants: { id: number; first_name: string; last_name: string; birth_day: number; ministry_name?: string }[];
  }[];
}

export interface SystemSetting {
  key: string;
  value: string;
  category: string;
  updated_at?: string;
}

export interface StudyTopic {
  has_discussion?: boolean;
  has_review?: boolean;
  has_exam?: boolean;
  id: number;
  title: string;
  total_chapters: number;
  summary_notes?: string | null;
  created_at?: string;
  group_counts?: { active: number; completed: number; ongoing: number; merged: number };
  group_preview?: BibleStudyGroup[];
}

export interface StudyTopicDetailResponse {
  topic: StudyTopic;
  all_groups: BibleStudyGroup[];
}

export interface StudyTopicsSummary {
  topics: StudyTopic[];
  all?: StudyTopic[];
  total_count: number;
  pagination?: { page: number; limit: number; total: number; totalPages: number };
  summary?: { totalBooks: number; totalChapters: number; totalGroups: number; groupsDone: number; groupsOngoing: number };
}

export interface DutyTeamMember {
  assignment_id: number;
  team_role: "Team Leader" | "Member";
  joined_at?: string;
  member_id: number;
  first_name: string;
  last_name: string;
  contact_phone?: string | null;
  contact_email?: string | null;
  photo_url?: string | null;
  ministry_name?: string | null;
}

export interface DutyTeam {
  id: number;
  name: string;
  ministry_id?: number | null;
  ministry_name?: string | null;
  ministry_color?: string | null;
  leader_id?: number | null;
  leader_name?: string | null;
  leader_phone?: string | null;
  color: string;
  order_seq: number;
  tasks_checklist?: string | null;
  created_at?: string;
  members_count: number;
  members: DutyTeamMember[];
}

export interface SaturdayDutyScheduleItem {
  duty_date: string;
  date_formatted: string;
  week_number: number;
  is_this_saturday: boolean;
  is_next_saturday?: boolean;
  is_past: boolean;
  status: "on_duty" | "scheduled" | "completed" | "swapped";
  completed_at?: string | null;
  notes?: string | null;
  team: DutyTeam | null;
}

export interface SaturdayDutyScheduleResponse {
  total_teams: number;
  cycle_interval_weeks: number;
  schedule: SaturdayDutyScheduleItem[];
}

export interface DishwashingTeam {
  id: number;
  name: string;
  cycle_mode: "biblestudy_group" | "ministry" | "combined" | "custom";
  biblestudy_group_id?: number | null;
  biblestudy_group_ids?: number[] | null;
  ministry_id?: number | null;
  ministry_ids?: number[] | null;
  ministry_name?: string | null;
  ministry_color?: string | null;
  group_name?: string | null;
  group_meeting_day?: string | null;
  leader_id?: number | null;
  leader_name?: string | null;
  leader_phone?: string | null;
  leader_contact?: string | null;
  color: string;
  order_seq: number;
  tasks_checklist?: string | null;
  volunteers_count: number;
  created_at?: string;
  members_count: number;
  members: DutyTeamMember[];
}

export interface SundayDutyScheduleItem {
  duty_date: string;
  date_formatted: string;
  week_number: number;
  is_this_sunday: boolean;
  is_next_sunday: boolean;
  status: "on_duty" | "scheduled" | "completed" | "swapped";
  completed_at?: string | null;
  notes?: string | null;
  team: DishwashingTeam | null;
}

export interface SundayDutyScheduleResponse {
  total_teams: number;
  cycle_interval_weeks: number;
  thisSunday: SundayDutyScheduleItem | null;
  nextSunday: SundayDutyScheduleItem | null;
  schedule: SundayDutyScheduleItem[];
}

export interface DishwashingDutyItem {
  id: number;
  duty_date: string;
  event_name: string;
  cycle_mode: "biblestudy_group" | "ministry";
  cycle_order_index: number;
  biblestudy_group_id?: number | null;
  ministry_id?: number | null;
  assigned_name: string;
  leader_name?: string | null;
  partner_assigned_name?: string | null;
  partner_leader_name?: string | null;
  partner_biblestudy_group_id?: number | null;
  partner_ministry_id?: number | null;
  is_joint_duty?: boolean;
  volunteers_count: number;
  status: "scheduled" | "completed" | "swapped";
  notes?: string | null;
  created_at?: string;
  ministry_name?: string | null;
  ministry_color?: string | null;
  group_name?: string | null;
  group_meeting_day?: string | null;
  group_leader_name?: string | null;
}

export interface DishwashingResponse {
  duties: DishwashingDutyItem[];
  thisSunday: DishwashingDutyItem | null;
  nextSunday: DishwashingDutyItem | null;
  cycleOptions: {
    groups: { id: number; name: string; leader_name?: string; ministry_id?: number }[];
    ministries: { id: number; name: string; color?: string; coordinator_name?: string }[];
  };
  stats: { assigned_name: string; total_assigned: number; total_completed: number }[];
}

export interface DishwashingCyclePayload {
  cycle_mode: "biblestudy_group" | "ministry";
  start_date: string;
  weeks_count: number;
  replace_existing?: boolean;
  teams_per_turn?: number;
}

export interface BackupYearStats {
  year: number;
  totalRecords: number;
  attendance: number;
  events: number;
  dutySchedules: number;
  dishwashingRoster: number;
  announcements: number;
  notifications: number;
  membersCreated: number;
}

export interface BackupSummaryResponse {
  success: boolean;
  totalStats: Record<string, number>;
  yearlyBreakdown: BackupYearStats[];
  generatedAt: string;
}

export interface BackupYearDetailsResponse {
  success: boolean;
  year: number;
  tables: {
    attendance: any[];
    events: any[];
    duty_schedules: any[];
    dishwashing_roster: any[];
    announcements: any[];
    notifications: Record<string, unknown>[];
    members_created: any[];
  };
}

export interface BackupPreviewResponse {
  success: boolean;
  system: string;
  backupType: string;
  targetYear: string | number;
  createdAt: string;
  exportedBy: string;
  totalRows: number;
  tableCounts: Record<string, number>;
  samplePreviews: Record<string, any[]>;
}

export interface BackupExportPayload {
  system: string;
  version: string;
  backupType: string;
  targetYear: string | number;
  createdAt: string;
  exportedBy: string;
  totalRows: number;
  tableCounts: Record<string, number>;
  data: Record<string, any[]>;
}

export interface BibleReadingProgressResponse {
  success: boolean;
  completedKeys: string[];
  records: {
    id: number;
    day_key: string;
    completed_at: string;
    notes: string | null;
  }[];
}

export interface BibleReadingToggleResponse {
  success: boolean;
  day_key: string;
  isCompleted: boolean;
}

export interface BibleReadingStatsResponse {
  success: boolean;
  totalCompletionsCount: number;
  activeReadersCount: number;
}

export interface SyncCountComparison {
  table: string;
  label: string;
  localCount: number;
  cloudCount: number;
}

export interface CloudSyncStatusResponse {
  configured: boolean;
  cloudHost: string | null;
  connected: boolean;
  lastSyncedAt: string | null;
  lastSyncedBy: string | null;
  lastSyncDirection: "push" | "pull" | null;
  comparison: SyncCountComparison[];
  error?: string;
}

export interface CloudSyncProgressEvent {
  step: string;
  current: number;
  total: number;
  percentage: number;
  message: string;
}

export interface CloudSyncResult {
  success: boolean;
  syncedTables: number;
  totalRows: number;
  message: string;
}

export interface GrowthSummary {
  total_active_members: number;
  discipleship_ratio: number;
  disciples_in_groups: number;
  total_groups: number;
  total_capacity: number;
  capacity_utilization: number;
  retention_rate: number;
  total_new_members: number;
  new_members_attended: number;
  new_members_in_groups: number;
  new_members_baptized: number;
  total_baptisms_period: number;
  avg_weekly_attendance: number;
  peak_attendance: number;
}

export interface BaptismTrendItem {
  month_key: string;
  month_label: string;
  count: number;
  male_count: number;
  female_count: number;
}

export interface AttendanceTrendItem {
  date: string;
  date_label: string;
  day_name: string;
  total: number;
  present: number;
  late: number;
  unique_members: number;
}

export interface MinistryAttendanceItem {
  date: string;
  ministry_id: number;
  ministry_name: string;
  ministry_color: string;
  count: number;
}

export interface GroupInsightItem {
  id: number;
  name: string;
  curriculum: string;
  current_chapter: string;
  progress_stage: string;
  meeting_day: string;
  meeting_time: string;
  max_capacity: number;
  enrolled_count: number;
  utilization_rate: number;
}

export interface GrowthInsightsData {
  timeframe: string;
  summary: GrowthSummary;
  baptisms: BaptismTrendItem[];
  attendance_trends: AttendanceTrendItem[];
  ministry_attendance: MinistryAttendanceItem[];
  groups_list: GroupInsightItem[];
}

export type AttendanceLogType = "sunday_service" | "bible_study" | "event";
export type AttendanceLogStatus = "present" | "absent" | "excused";

export interface AttendanceLogItem {
  logType: AttendanceLogType;
  logDate: string; // YYYY-MM-DD
  memberId: number;
  memberName: string;
  ministryId?: number | null;
  ministryName: string;
  groupId?: number | null;
  groupName?: string;
  eventId?: number | null;
  eventName?: string;
  status: AttendanceLogStatus;
  recordedAt: string;
}

export interface AttendanceLogSummary {
  total: number;
  present: number;
  absent: number;
  excused: number;
}

export interface AttendanceLogResponse {
  rows: AttendanceLogItem[];
  total: number;
  page: number;
  pageSize: number;
  summary: AttendanceLogSummary;
}

export interface AttendanceLogFilters {
  from?: string;
  to?: string;
  type?: AttendanceLogType | "";
  status?: AttendanceLogStatus | "";
  ministryId?: number | string;
  groupId?: number | string;
  eventId?: number | string;
  memberId?: number | string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface ServiceItem {
  id: number;
  service_date: string;
  service_type: "sunday_service" | "special_service";
  title: string;
  status: "held" | "cancelled";
  notes?: string | null;
  check_in_count: number;
  is_recorded: boolean;
}

export interface ServicesResponse {
  services: ServiceItem[];
  total: number;
  from_date: string;
  to_date: string;
}

export interface CreateServicePayload {
  service_date: string;
  service_type?: "sunday_service" | "special_service";
  title: string;
  status?: "held" | "cancelled";
  notes?: string;
}

export interface UpdateServicePayload {
  title?: string;
  status?: "held" | "cancelled";
  notes?: string;
}

export interface MonthlyAttendanceItem {
  month_num: number;
  month_name: string;
  present: number;
  absent: number;
  excused: number;
  total_sundays_in_month: number;
  elapsed_sundays: number;
  is_future: boolean;
}

export interface AttendanceRecordItem {
  id: number;
  checked_in_at: string;
  date_str: string;
  time_str: string;
  status: "present" | "absent" | "excused";
  notes?: string | null;
  security_code?: string | null;
  checked_in_by_name?: string | null;
  ministry_name?: string | null;
  ministry_color?: string | null;
}

export interface BaptismMilestoneTracker {
  is_baptized: boolean;
  baptism_status: string;
  baptism_date?: string | null;
  baptism_notes?: string | null;
  is_eligible_for_ceremony: boolean;
  should_alert: boolean;
  alert_reason?: string | null;
}

export interface AttendanceSummaryMetrics {
  attended: number;
  missed: number;
  absent?: number;
  excused: number;
  unrecorded_services_count: number;
  total_held_services: number;
  attendance_rate_percentage: number | null;
  consistency_rate_percentage?: number | null;
  current_streak: number;
  longest_streak: number;
  last_attended_date: string | null;
}

export interface EventAttendanceMetrics {
  attended: number;
  total_events: number;
  last_attended_date: string | null;
  events_list: { id: number; title: string; event_date: string; attended_at: string }[];
}

export interface MemberComprehensiveAttendanceSummary {
  member: {
    id: number;
    first_name: string;
    last_name: string;
    birthdate?: string | null;
    age?: number | null;
    gender?: string | null;
    civil_status?: string | null;
    ministry_id: number | null;
    ministry_name: string;
    ministry_color?: string | null;
    household_id?: number | null;
    household_name?: string | null;
    photo_url: string | null;
    status: string;
    is_baptized: boolean;
    baptism_status: string;
    baptism_date?: string | null;
    baptism_notes?: string | null;
  };
  member_id: number;
  from_date: string;
  to_date: string;
  sunday_service: AttendanceSummaryMetrics;
  bible_study: AttendanceSummaryMetrics;
  events: EventAttendanceMetrics;
  overall_attendance_rate: number | null;
  consistency_score: number | null;
  consistency_tier: "Consistent Regular" | "Regular Attendee" | "Developing Habit" | "Needs Encouragement" | "Inactive / Disengaged" | "No Data";
  monthly_breakdown: MonthlyAttendanceItem[];
  records: AttendanceRecordItem[];
  baptism_tracker: BaptismMilestoneTracker;
}

export interface EventAttendeeItem {
  household_name?:string|null;
  attendance_closed?:boolean;
  invitation_answer?: 'yes'|'no'|'maybe'|null;
  invitation_reason?:string|null;
  attendance_confirmed?:boolean;
  member_id: number;
  first_name: string;
  last_name: string;
  contact_phone?: string;
  contact_email?: string;
  ministry_id?: number | null;
  ministry_name: string;
  ministry_color?: string | null;
  status: "attended" | "registered" | "unregistered" | "absent" | "excused";
  attendance_notes?: string | null;
  registered_at?: string | null;
  checked_in_at?: string | null;
  attendance_id?: number | null;
}

export interface EventAttendanceRosterResponse {
  can_finalize_attendance?:boolean;
  attendance_fully_closed?:boolean;
  can_reopen_attendance?:boolean;
  scope_ministries?:{id:number;name:string;closed?:boolean}[];
  attendance_window?:{open:boolean;first_date:string;last_date:string;today:string;message:string};
  can_manage_sunday_reflection?:boolean;
  attendance_closed_at?:string|null;
  guests?: {response_id:number;name:string;answer:'yes'|'no'|'maybe';invitation_reason:string;status:string;reason:string;attendance_confirmed:boolean;recorded_at:string|null}[];
  event: {
    id: number;
    title: string;
    start_time: string;
    end_time: string;
    location?: string | null;
    sunday_service_date?: string | null;
  };
  summary: {
    total_registered: number;
    total_attended: number;
    total_absent?: number;
    total_excused?: number;
    total_active_members: number;
  };
  attendees: EventAttendeeItem[];
}

export interface EventClosePreview {
  event_members:{member_id:number;name:string;answer:string|null;reason:string|null}[];
  event_guests:{response_id:number;name:string;answer:string;reason:string|null}[];
  sunday_members:{member_id:number;name:string}[];
  preserved_sunday:number;
  sunday_service_date:string|null;
  preview_token:string;
}

export interface BackupStorageResponse {
  databaseBytes: number;
  budgetBytes: number | null;
  updatedAt: string;
}


// Ministry & Event Plans
export type PlanType = "event" | "ministry";
export type PlanStatus = "planning" | "published" | "in_progress" | "completed" | "archived";
export type PlanTaskStatus = "todo" | "in_progress" | "done";
export type PlanNeedStatus = "needed" | "acquired" | "ready";

export interface MinistryPlan {
  id: number;
  title: string;
  description: string;
  plan_type: PlanType;
  status: PlanStatus;
  ministry_id: number | null;
  ministry_name?: string | null;
  ministry_color?: string | null;
  event_id: number | null;
  event_title?: string | null;
  event_start_time?: string | null;
  target_date: string | null;
  location: string;
  published_at: string | null;
  published_by: number | null;
  publisher_name?: string | null;
  created_by: number | null;
  creator_name?: string | null;
  created_at: string;
  updated_at: string;
  tasks_total: number;
  tasks_done: number;
  needs_total: number;
  needs_ready: number;
}

export interface PlanTask {
  id: number;
  plan_id: number;
  title: string;
  notes: string;
  assignee_user_id: number | null;
  assignee_user_ids?: number[];
  assignee_member_id: number | null;
  assignee_name: string;
  assignee_display: string;
  due_date: string | null;
  status: PlanTaskStatus;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface PlanNeed {
  id: number;
  plan_id: number;
  item_name: string;
  quantity: string;
  status: PlanNeedStatus;
  assigned_to: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface PlanDetail extends MinistryPlan {
  can_manage: boolean;
  tasks: PlanTask[];
  needs: PlanNeed[];
}

export interface UpcomingPlanTask {
  id: number;
  plan_id: number;
  title: string;
  notes: string;
  assignee_user_id: number | null;
  assignee_user_ids?: number[];
  assignee_member_id: number | null;
  assignee_display: string;
  due_date: string | null;
  status: PlanTaskStatus;
  plan_title: string;
  plan_type: PlanType;
  plan_status: PlanStatus;
  ministry_name?: string | null;
  can_manage?: boolean;
}

export interface PlanVolunteer {
  id: number;
  name: string;
  username?: string | null;
  email?: string | null;
  ministry_names?: string | null;
}

export interface ChurchMilestone {
  id: number;
  year: number | null;
  title: string;
  description: string;
  photo_url: string | null;
  photo_alt: string | null;
  photo_caption: string | null;
  is_present: boolean;
  is_published: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}
