# DPC Management System — App Flow

Source-reviewed on **October 14, 2026** against the current working tree. This is the current DPC application reference; the other diagrams in this directory contain historical school/organization concepts and must not establish current capabilities. This document describes existing behavior, including known access inconsistencies. It does not certify an external deployment or change application permissions.

## Contents and legend

- [Startup, authentication, and navigation](#startup-authentication-and-navigation)
- [Role access](#role-access)
- [Members & Families](#members--families)
- [Planned visits](#planned-visits)
- [Attendance Live — Sunday worship](#attendance-live--sunday-worship)
- [Attendance Live — special events](#attendance-live--special-events)
- [Attendance Log and Service Calendar](#attendance-log-and-service-calendar)
- [Bible study and personal groups](#bible-study-and-personal-groups)
- [Curriculum and Daily Bible Reading](#curriculum-and-daily-bible-reading)
- [Calendar and Events & Celebrations](#calendar-and-events--celebrations)
- [Event invitations and online Pull](#event-invitations-and-online-pull)
- [Saturday Duty and Dishwashing Rosters](#saturday-duty-and-dishwashing-rosters)
- [Announcements, Notifications, and Analytics & Trends](#announcements-notifications-and-analytics--trends)
- [User Management, Settings, and Audit Logs](#user-management-settings-and-audit-logs)
- [Profile and Help Center](#profile-and-help-center)
- [Known differences and verification](#known-differences-and-verification)

Every fenced `mermaid` block is editable source. Rounded endpoints indicate entry/return; rectangles indicate screens or actions; diamonds indicate decisions; cylinders indicate saved records. Edge labels describe choices or results. Role names and screen labels follow the application. Short action descriptions are explanatory rather than exact button text.

**Shared behavior:** role-visible navigation does not authorize an API operation. Protected operations have separate authentication, role, eligibility and scope checks, whose coverage varies by endpoint; known gaps are recorded below. Failed requests show an error and permit correction/retry; a failure must not be read as success. Close/Cancel returns to the originating screen; sidebar selection opens another allowed screen. A rejected tab selection falls back to the role's default tab. Session expiration applies throughout the authenticated flows.

## Startup, authentication, and navigation

```mermaid
flowchart TD
    S([Launch application]) --> P{Public invitation hash?}
    P -->|Yes| I[Event invitation page]
    I --> IR([Public response flow below])
    P -->|No| L[Loading screen and authentication initialization]
    L --> T{Saved session valid?}
    T -->|Yes: getMe succeeds| R[Load account role and ministries]
    T -->|No saved session| Login[Login screen]
    T -->|Expired or getMe fails| X[Session expired dialog]
    X -->|Acknowledge and clear session| Login
    Login --> C{Submit credentials succeeds?}
    C -->|No| E[Show login or connection error]
    E --> Login
    C -->|Yes| R
    R --> M{Member role?}
    M -->|Yes| B[Daily Bible Reading]
    M -->|No| D[Role-specific Dashboard]
    D --> N[Choose permitted sidebar module or shortcut]
    B --> N
    N --> A{Tab allowed for role?}
    A -->|Yes| W[Module workspace]
    A -->|No| M
    W -->|Change module| N
    W -->|Expired session or protected API 401| X
    W -->|Sign Out of Account| O[Clear token and account state]
    O --> Login
```

The Dashboard has System, Pastoral, Ministry, Leader, and Volunteer variants. Members start in Daily Bible Reading and have no Dashboard sidebar entry. The top bar exposes profile and **Start Here** help. The server connection dialog is also available through Ctrl/Cmd+P; saving its configuration reloads the application. Login supports initial administrator setup when setup status permits it. Demo accounts and the guide sandbox are conditional features, not normal production authentication paths.

### Navigation map

The groups below organize documentation; they are not additional screens or new sidebar sections. Only role-visible entries appear in the application; use the matrix below for exact availability.

```mermaid
flowchart LR
    S([Role landing screen]) --> N[Sidebar and top-bar navigation]
    N --> M[Members & Families / Planned visits]
    N --> A[Attendance Live / Attendance Log / Service Calendar]
    N --> B[Bible Study Groups / My Bible Study Group]
    B --> C[Curriculum Books/Topics / Daily Bible Reading]
    N --> E[Calendar / Events & Celebrations]
    E --> EW[Event invitations and attendance workspace]
    N --> R[Saturday Duty Roster / Dishwashing Roster]
    N --> CO[Announcements / Notifications / Analytics & Trends]
    N --> AD[User Management / Settings / System Audit Logs]
    N --> P[My Profile & Settings / Start Here]
    M --> RT([Choose another permitted module])
    A --> RT
    C --> RT
    EW --> RT
    R --> RT
    CO --> RT
    AD --> RT
    P --> RT
    N --> OUT([Sign Out of Account])
```

Curriculum and Daily Bible Reading are also direct sidebar destinations; the edge from Bible study describes their related material, not a required intermediate screen. Dashboard shortcuts and notification links can open related workspaces subject to their current handler and tab availability.

## Role access

### Visible screens

`Y` = standard navigation entry; `—` = no standard entry. This table follows `Sidebar.tsx` plus the profile/help launchers. It is not a backend authorization table.

| Screen | Admin | Pastor | IT Admin | Coordinator | Leader | Volunteer | Member |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Dashboard | Y | Y | Y | Y | Y | Y | — |
| Members & Families | Y | Y | Y | Y | — | — | — |
| Planned visits | Y | Y | Y | — | — | — | — |
| Attendance Live | Y | Y | Y | Y | — | Y | — |
| Attendance Log | Y | Y | Y | Y | — | Y | — |
| Service Calendar | Y | Y | Y | Y | — | — | — |
| Bible Study Groups | Y | Y | Y | Y | — | — | — |
| My Bible Study Group | Y | Y | Y | Y | Y | — | Y |
| Curriculum Books/Topics | Y | Y | Y | Y | — | — | Y |
| Daily Bible Reading | Y | Y | Y | Y | Y | Y | Y |
| Calendar | Y | Y | Y | Y | Y | Y | Y |
| Events & Celebrations | Y | Y | Y | Y | Y | Y | Y |
| Saturday Duty Roster | Y | Y | Y | Y | Y | Y | Y |
| Dishwashing Roster | Y | Y | Y | Y | Y | Y | Y |
| Announcements | Y | Y | Y | Y | Y | Y | Y |
| Notifications page | Y | Y | Y | — | — | — | — |
| Analytics & Trends | Y | Y | Y | Y | — | — | — |
| User Management | Y | Y | Y | — | — | — | — |
| System Audit Logs | Y | Y | Y | — | — | — | — |
| Settings & Backups / Settings & Lookups | Y | Y | Y | — | — | — | — |
| My Profile & Settings; Start Here | Y | Y | Y | Y | Y | Y | Y |

### Restricted actions and effective backend rules

**A** = Admin, **P** = Pastor, **IT** = legacy IT Admin, **C** = Coordinator, **L** = Leader, **V** = Volunteer. “Assigned” does not imply unrestricted church-wide access. The backend helper makes `requireRoles('Admin')` include IT; a guard containing only `'Pastor'` adds Admin but **does not** add IT.

| Capability | Effective roles / boundary |
| --- | --- |
| Create/edit members and households | A, P, IT, C; UI ministry filters and record validation still apply. Member deletion: A, P, IT. |
| Review/update local planned visits; preview/Pull online visits | A, P, IT. Visitor replies are separate from staff status. |
| Pair the online source; preview/Pull invitation responses | A, IT. Pastor access to visits does not grant invitation Pull. |
| Sunday attendance check-in, batch marking, checkout, undo | A, P, IT, C, V; selected service and applicable record/scope checks. |
| Event attendance roster and marking | A, P, IT, C, L, V; nonprivileged staff need an assigned ministry intersecting event targets. Guests: A, P, IT in all-ministry scope. |
| Finalize/reopen event attendance | A, P, IT, C, V; Leader cannot finalize. Scoped and global closure rules below apply. |
| Attendance Log API and CSV export | A, P, IT; C scoped to assigned ministries; L scoped to led groups. V is rejected despite a visible screen. |
| Create/edit worship services and generate Sundays | A, P, IT, C. |
| Create groups; archive/delete/restore/merge groups | A, P, IT, C. |
| Edit group, progress, rescheduling, completion | A, P, IT, C, L; Leader-specific assignment checks and edit limitations vary by endpoint. See limitations below. |
| Curriculum create/edit/delete | A, P, IT, C. Members can browse from their visible screen. |
| Create/edit/delete calendar events and recurring cycles | A, P, IT, C; event invitation management additionally checks organizer eligibility. |
| Event RSVP | Authenticated users; self-linked member or authorized event manager. Public invitation responses use the bearer link separately. |
| Manage duty/dishwashing teams, membership, swaps, completion, overrides | A, P, IT. C, L, V, Member browse schedules; Coordinator navigation is not roster write access. |
| Post announcements | A, P, IT; C must select an assigned ministry. Delete: same role gate. |
| Growth insights | A, P, IT, C. Dashboard data uses authenticated role-specific handling. |
| User detail/create/edit/reset/delete | A, P; IT is rejected by the older Pastor-only role guards. Pastor cannot create/manage privileged targets as specified by each operation. Password reset/reveal requires administrator verification. |
| General settings, reference lists, ministries write operations | A, P; IT is rejected by Pastor-only guards despite visible controls. |
| Notification rules/email configuration; audit read/export | A, P, IT. Notification rows have recipient/privileged access checks. |
| Backup, restore, yearly deletion, broad cloud sync | A, IT; required password and operation confirmations still apply. Pastor has no backup management UI. |
| Own profile/password and help | All signed-in roles; password change requires current password. Help navigation respects role availability. |

Source anchors: [navigation](../../client/src/components/layout/Sidebar.tsx), [tab guards and rendering](../../client/src/App.tsx), [role middleware](../../server/src/middleware/auth.ts), and the matching files in [server routes](../../server/src/routes/). Per-action claims describe route guards and inspected service checks, not a claim that every endpoint applies identical scope enforcement.

## Members & Families

```mermaid
flowchart TD
    S([Members & Families]) --> D[Search and filter directory or Households]
    D --> A{Choose action}
    A -->|Inspect| P[Member profile, household, attendance summary, family tree]
    P --> D
    A -->|Add or edit| F[Enter member application or household family details]
    A -->|Import Form / File| I[Upload file or paste text and analyze]
    I --> V[Review detected records, duplicates and required fields]
    V --> F
    F --> C{Valid details and allowed action?}
    C -->|No| E[Show validation or permission error]
    E --> F
    C -->|Yes: save reviewed records| DB[(Saved members or households)]
    DB --> D
    A -->|Delete member: privileged staff| Q[Review deletion confirmation]
    Q --> K{Confirm and request succeeds?}
    K -->|Yes| DB
    K -->|No or cancel| D
    D --> R([Return to navigation])
```

Link an existing household and relationship on a member application. Household father/mother/guardian and family rows feed the linked application; edit shared family details in the household. Avoid duplicate member creation during import or relative registration. Profiles expose family-tree and attendance inspection; permitted baptism nomination/update and ministry transition controls operate on reviewed member records. Household relations do not create sign-in accounts automatically.

## Planned visits

```mermaid
flowchart TD
    V([External Plan a visit form]) --> O[(Online visit receipt and revision)]
    O --> L[Private visit management link]
    L --> C{Confirm, cancel or reschedule?}
    C -->|Valid explicit action| O
    C -->|Stale revision or invalid date| E[Reload latest reply or contact church]
    E --> L
    S([Planned visits: Admin, Pastor or IT Admin]) --> D[Check online or availability notification]
    S --> W[Filter visits and open details]
    O -. Metadata discovery only .-> D
    D --> P[Preview selected pending visit revisions]
    P --> Q{Choose Pull Selected?}
    Q -->|No| D
    Q -->|Yes and authorized| T{Local import succeeds?}
    T -->|No| ER[Show item error; retain pending revision]
    ER --> P
    T -->|Yes| DB[(Local visit and import receipt)]
    DB --> ACK{Online confirmation succeeds?}
    ACK -->|No| CP[Confirmation pending: retry confirmation only]
    CP --> ACK
    ACK -->|Yes| SY[Synchronized revision]
    DB --> W
    SY --> W
    W --> N[Edit staff notes and New, Contacted, Visited or Cancelled status]
    N --> VS{Valid update?}
    VS -->|Yes: confirmed arrival for Visited| W
    VS -->|No| VE[Show error and review current record]
    VE --> N
    W --> R([Return to navigation])
```

The external form/link UI belongs to the public church website; this repository supplies visit submission/management APIs and the local staff screen. Its deployment is not verified here. Opening a private link does not change a reply. Rescheduling chooses an upcoming Sunday and resets visitor confirmation to Pending. Changed revisions need a new Pull. Staff notes and Visited status are preserved; moving a Visited receipt to another date is blocked for review. Pull creates neither a member nor attendance. Offline discovery keeps cached availability; unavailable previews show errors/retry rather than importing automatically. Pairing is configured by A/IT and reused by P.

Sources: [ADR-0003](../adr/0003-manual-online-planned-visits.md), [visit integration documentation](../online-planned-visit-sync.md), [visit routes](../../server/src/routes/plannedVisits.ts), [manual visit Pull](../../server/src/routes/plannedVisitSync.ts).

## Attendance Live — Sunday worship

```mermaid
flowchart TD
    S([Attendance Live]) --> W[Sunday Worship Check-In]
    W --> D[Choose service date and ministry scope]
    D --> E{Service editable?}
    E -->|Future service| RO[Preview roster only]
    RO --> D
    E -->|Eligible service| A{Attendance method}
    A -->|Individual| I[Find member; Present or child Check In]
    A -->|Absent or Excused| N[Review status and reason where requested]
    A -->|Guest| G[Enter visitor details for selected service]
    A -->|Batch Roll Call| B[Choose method and select members]
    B --> BR[Review full ministry scope and proposed totals]
    I --> Q{Save succeeds?}
    N --> Q
    G --> Q
    BR -->|Save Roll Call| Q
    Q -->|No| ER[Show error; correct details or retry]
    ER --> D
    Q -->|Yes| DB[(Updated service attendance)]
    DB --> R[Verify roster, status and child security tag]
    R --> CO{Child pickup?}
    CO -->|Yes| C[Enter pickup code and Verify Code]
    C --> K{Verification succeeds?}
    K -->|No| C
    K -->|Yes or permitted force checkout| OUT[Record checkout and verify]
    OUT --> R
    CO -->|No| D
    R -->|Permitted Undo| D
    D --> END([Return to navigation])
```

Sunday batch methods: selected absentees/rest Present; selected present/rest Absent; selected Present only/rest unchanged. Search and household filters narrow visible rows, not the full Sunday save scope. Changing service, ministry or method clears selections. Future services are preview-only; Sunday worship can be recorded for eligible past services, unlike the event date-only marking rule below. Child force checkout is subject to server validation; it is not a general bypass granted by this diagram.

## Attendance Live — special events

Entry is **Special Event Check-In** in Attendance Live or **Attendance & check-in** in the Calendar event workspace. Leaders have no Attendance Live sidebar tab but can access event attendance through Calendar where their assignment permits it.

```mermaid
flowchart TD
    S([Select event attendance workspace]) --> R[Load eligible members, responses and guests in permitted scope]
    R --> A{Choose action}
    A -->|Mark, batch or reset| W{Today within scheduled Manila dates and scope open?}
    W -->|No| RO[Review only; show date or closure restriction]
    RO --> R
    W -->|Yes| M[Confirm present, record absent/excused with reason, or reset]
    M --> V{Valid participant, scope and request?}
    V -->|No| E[Show error and refresh if needed]
    E --> R
    V -->|Yes| DB[(Confirmed actual attendance)]
    DB --> R
    A -->|Finalize remaining absences| T{Event ended and finalizer authorized?}
    T -->|No| E
    T -->|Yes| P[Choose ministries; review remaining absences and optional Sunday reflection]
    P --> Q{Confirm current preview?}
    Q -->|Cancel| R
    Q -->|Stale or invalid preview| E
    Q -->|Yes| C[(Atomically save absences and scope closures)]
    C --> R
    A -->|Reopen| O{Authorized for requested closed scope?}
    O -->|No| E
    O -->|Yes: confirm| U[Reopen scope; preserve recorded decisions]
    U --> R
    R --> END([Back to calendar or navigation])
```

- Invitation intention never creates Present. A Cannot attend reply displays **Absent from RSVP** with its reason until an actual decision exists. Confirmed attendance takes precedence over changed invitations.
- Roster scope includes eligible active members even without registration/RSVP. C, V, and L marking is restricted to current assigned ministries intersecting event targets; event ownership does not expand C attendance scope. A/P/IT may choose all event ministries and guests or a permitted named scope.
- Individual and batch marks/resets require today's Philippine calendar date to be inside the event's scheduled date range. Reopening does not bypass this rule. Absent/Excused actual decisions require reasons.
- Event batch roll call applies to its eligible **unconfirmed member** batch scope and reviewed filters; confirmed/closed rows remain unchanged and guests are confirmed individually. Do not apply the Sunday full-scope filter rule to this screen.
- Finalization is explicit and available only after the scheduled end. It includes remaining eligible members and invitation guests in scope, including Not yet sure replies. Existing actual decisions remain unchanged. Multiple selected ministries close together; unselected ministries stay open. Named scopes do not finalize guests or unassigned members.
- Optional linked Sunday absences require the review checkbox and use the same scope. Existing Sunday records are preserved and guests remain event-only. Event and linked Sunday writes commit or roll back together; changed previews need fresh review.
- Scoped reopening preserves decisions. A global closure must first be reopened in all-ministry scope by A/P/IT. Full finalization requires all event ministries closed and no unresolved guests/unassigned active members.

Sources: [ADR-0002](../adr/0002-confirm-event-arrivals-and-finalize-no-shows.md), [event participation service](../../server/src/services/eventParticipation.ts), [event date window](../../server/src/utils/eventAttendanceWindow.ts), [attendance panel](../../client/src/components/events/EventAttendancePanel.tsx).

## Attendance Log and Service Calendar

```mermaid
flowchart TD
    L([Attendance Log]) --> A{Backend permits role?}
    A -->|No: Volunteer| E[Access denied despite visible navigation]
    E --> END([Return to navigation])
    A -->|Yes| F[Set date range, type, status, ministry/group and search]
    F --> R[Inspect saved records and pagination]
    R --> X{Export?}
    X -->|CSV or PDF| P[Generate filtered export; verify output]
    P --> F
    X -->|No| END
    S([Service Calendar]) --> V[Choose List or Month and inspect service]
    V --> C{Create or edit?}
    C -->|No| END
    C -->|Yes| D[Set date, service type, title, availability and notes]
    D --> Q{Valid and authorized save?}
    Q -->|No| ER[Show error and correct service]
    ER --> D
    Q -->|Yes| DB[(Saved worship service)]
    DB --> V
```

Service Calendar also supports generating Sundays through its authorized API. Recorded attendance is inspected/exported in Attendance Log and changed through the appropriate attendance workspace. The log API supports Leader group scope although Leader lacks a standalone log navigation entry.

## Bible study and personal groups

```mermaid
flowchart TD
    S([Bible Study Groups]) --> D[Search active, completed or archived groups]
    D --> A{Choose manager action}
    A -->|Create or edit| F[Assign leader, disciples, ministry, curriculum and schedule]
    A -->|Transition or lifecycle| T[Review merge, completion, archive, restore or deletion]
    F --> V{Valid and permitted?}
    T --> V
    V -->|No| E[Show error and correct request]
    E --> D
    V -->|Yes| DB[(Saved group state and history)]
    DB --> D
    P([My Bible Study Group]) --> G{Assigned group available?}
    G -->|No| N[Refresh assignments or ask coordinator to link account/member]
    N --> P
    G -->|Yes| O[Select group and inspect overview]
    O --> L{Facilitator controls available?}
    L -->|No: disciple view| RV[View assigned group details]
    RV --> END([Return to navigation])
    L -->|Yes| C[Add disciples, progress or Curriculum & Roll-Call]
    C --> R[Review disciples or session date, lesson, chapter, stage and attendance]
    R --> Q{Explicit save succeeds?}
    Q -->|No| ER[Show assignment, date or validation error]
    ER --> O
    Q -->|Yes| H[Verify disciples or session history]
    H --> O
    D --> END
    O --> END
```

Account/member links determine personal group assignment; typing an unrelated leader name alone does not establish an account link. Members browse their enrolled groups; assigned Leaders have facilitator controls. Session attendance rejects future dates and validates the scheduled/special-session context. Progress stages follow the chosen curriculum. Group details expose rescheduling and session/group histories. A UI-only facilitator restriction is not proof of an equivalent backend guard; see verification limitations below.

## Curriculum and Daily Bible Reading

```mermaid
flowchart TD
    C([Curriculum Books/Topics]) --> B[Browse and open book/topic chapters and stages]
    B --> M{Manager chooses create/edit/delete?}
    M -->|No| END([Return to navigation])
    M -->|Yes| F[Review topic details and stage options]
    F --> V{Authorized valid request?}
    V -->|No| E[Show error and correct topic]
    E --> F
    V -->|Yes| DB[(Updated curriculum)]
    DB --> B
    R([Daily Bible Reading]) --> T[Today's Reading Assignment]
    T --> P[Open passage reader and chapter controls]
    P --> S[Explore 365-Day Daily Schedule Plan or Photo Sheet Grid]
    S --> A{Choose action}
    A -->|Read another chapter| P
    A -->|Calibrate Schedule| Q[Review preview and apply adjustment]
    Q --> S
    A -->|Printable Guide or Print Sheet| PR[Review print output]
    PR --> S
    A -->|Finish| END
```

The reading grid automatically marks **scheduled coverage by date**; its totals do not confirm personal reading completion. The API also exposes personal progress endpoints, but those endpoints must not be used to describe the current grid as a personal completion tracker. Curriculum writes are restricted to A/P/IT/C; other visible readers browse.

## Calendar and Events & Celebrations

```mermaid
flowchart TD
    S([Calendar]) --> V[Choose date/view; open activity details]
    V --> A{Choose event action}
    A -->|Browse| END([Return to navigation])
    A -->|Create/edit/delete: manager| F[Review dates, location and target ministries]
    F --> Q{Valid and permitted request?}
    Q -->|No| E[Show validation or permission error]
    E --> V
    Q -->|Yes| DB[(Saved event)]
    DB --> V
    A -->|RSVP| R[Review member participation and submit response]
    R --> Q
    A -->|Invitations or attendance| W[Event workspace: Invitations & responses / Attendance & check-in]
    W -->|Back to calendar| V
    W -->|Open in Attendance Live: allowed role| AL[Special Event Check-In]
    AL --> END
    C([Events & Celebrations]) --> L[Inspect recurring Sunday cycles and celebrations]
    L --> M{Manager changes cycle?}
    M -->|No| END
    M -->|Yes| CF[Review cycle details or sync-to-calendar selection]
    CF --> CV{Save/sync succeeds?}
    CV -->|No| CE[Show error and correct cycle]
    CE --> CF
    CV -->|Yes| L
```

Calendar management is available to A/P/IT/C. Event invitations additionally require organizer eligibility: privileged staff, or a Coordinator who created the event or shares a target ministry. RSVP/self-registration checks the linked member; managing another member requires event-manager authority. Neither RSVP nor a cycle synchronization establishes actual attendance.

## Event invitations and online Pull

```mermaid
flowchart TD
    S([Calendar event: Invitations & responses]) --> M[Organizer creates personal or general invitation link]
    M --> P[Recipient opens public invitation page]
    P --> V{Link valid and responses open?}
    V -->|No| E[Show invalid, inactive or closed-link message]
    V -->|Yes| F[Choose member/guest identity and Attending, Cannot attend or Not yet sure]
    F --> Q{Valid response and required reason?}
    Q -->|No| F
    Q -->|Yes| O[(Response revision saved on serving backend)]
    O --> A[Recipient sees response confirmation]
    A -->|Change before responses close| P
    O -. Online source: metadata discovery only .-> N[Admin or IT Admin sees pending online submissions]
    N --> PR[Preview revisions and verify parent event identity]
    PR --> C{Explicit authorized Pull?}
    C -->|No or identity unverified| N
    C -->|Yes| IM{Local transaction succeeds?}
    IM -->|No| ER[Show error; revision remains pending]
    ER --> PR
    IM -->|Yes| DB[(Local response and durable import receipt)]
    DB --> ACK{Online acknowledgement succeeds?}
    ACK -->|No| CP[Confirmation pending: retry acknowledgement only]
    CP --> ACK
    ACK -->|Yes| SY[Synchronized revision]
    SY --> END([Return to event or navigation])
    A --> DONE([Recipient finished])
```

The public invitation page is selected by `#/invite/<token>` before authenticated app startup. A response submitted directly to the local backend is already local; **manual Pull is for revisions retained on the paired online source**. Read/dismiss/refresh/preview never imports business data. Changed online answers become pending again, and each selected response commits independently. A failed acknowledgement after a local commit retries confirmation without importing again. Actual attendance is preserved through invitation changes and Pull.

Pairing and cloud authorization are A/IT-only in current code. Notifications are discovered while the Local Master runs with an authorized session; offline online submissions remain on the source. Source identity, verified parent mappings, and import receipts constrain import and backup recovery. Broad Cloud Sync must preserve this manual boundary. External deployment/online availability requires its own verification.

Sources: [ADR-0001](../adr/0001-manual-online-invitation-import.md), [invitation routes](../../server/src/routes/eventInvitations.ts), [invitation synchronization routes](../../server/src/routes/invitationSync.ts).

## Saturday Duty and Dishwashing Rosters

```mermaid
flowchart TD
    S([Saturday Duty Roster or Dishwashing Roster]) --> V[Inspect teams, members and dated rotation]
    V --> A{Admin, Pastor or IT Admin managing?}
    A -->|No| END([Return to navigation])
    A -->|Yes| C{Choose roster action}
    C -->|Team and membership| T[Create/edit team, lead, tasks and members]
    C -->|Schedule| R[Review swap, override or completion]
    T --> Q{Valid authorized request?}
    R --> Q
    Q -->|No| E[Show error; correct team/date selection]
    E --> V
    Q -->|Yes| DB[(Saved roster changes)]
    DB --> V
    V -->|Switch roster| S
```

Saturday cleaning and Sunday fellowship dishwashing use distinct schedules. Coordinator, Leader, Volunteer and Member can inspect available rotations but cannot manage teams or schedule writes. Saturday schedule reset is also privileged. Review the assigned date/team before confirming a swap or completion.

## Announcements, Notifications, and Analytics & Trends

```mermaid
flowchart TD
    A([Announcements]) --> B[Read pinned and recent notices; check ministry audience]
    B --> P{Authorized staff chooses post/delete?}
    P -->|No| END([Return to navigation])
    P -->|Yes| F[Review title, message, audience and pin option]
    F --> V{Valid role, ministry and request?}
    V -->|No| E[Show error and correct notice]
    E --> F
    V -->|Yes| DB[(Updated announcement board)]
    DB --> B
    N([Notifications page or bell]) --> L[Inspect alerts and unread state]
    L --> Q{Choose action}
    Q -->|Open related record| W[Open permitted group, event or Planned visits screen]
    W --> END
    Q -->|Read/unread or mark all read| U[Update notification read state]
    U --> L
    L --> END
    R([Analytics & Trends]) --> S[Choose period, scope and report section]
    S --> C{Data request succeeds?}
    C -->|No| ER[Show error; adjust filters or retry]
    ER --> S
    C -->|Yes| CH[Inspect trends, demographics and totals]
    CH --> PR[Print Report and review output]
    PR --> END
```

C may post only to an assigned ministry; A/P/IT can post church-wide notices. Both the Notifications page and top-bar bell are exposed only to A/P/IT in the current UI, even though notification APIs also have recipient-based access for other accounts. Following an alert still goes through tab availability. Invitation availability alerts are A/IT-only; planned-visit alerts include P. Reading either alert never performs Pull. Reports use the selected period and available scope; distinguish attendance metrics from unconfirmed invitation intentions.

## User Management, Settings, and Audit Logs

```mermaid
flowchart TD
    U([User Management]) --> L[Search accounts and inspect role/permission matrix]
    L --> A[Review create/edit, ministry assignment, reset or deletion]
    A --> Q{Actor and target permitted; verification valid?}
    Q -->|No| E[Show role, password or validation error]
    E --> L
    Q -->|Yes: confirm| DB[(Saved account change)]
    DB --> L
    L --> END([Return to navigation])
    S([Settings & Backups / Settings & Lookups]) --> T{Choose section}
    T -->|Church profile or reference lists| F[Review general settings, ministries or lookup entries]
    T -->|Notifications & Email| N[Review SMTP, sender and notification rules]
    F --> V{Save authorized and valid?}
    N --> V
    V -->|No| ER[Show error; correct settings or authority]
    ER --> S
    V -->|Yes| SD[(Saved configuration)]
    SD --> S
    T -->|Backup: Admin or IT Admin| B[Preview scope/file, restore mode or yearly affected records]
    B --> C{Required password and confirmation accepted?}
    C -->|No or cancel| S
    C -->|Yes| OP[Download backup, restore data or delete reviewed yearly records]
    OP --> RES[Verify operation result; report failure if any]
    RES --> S
    T -->|Online integration or Cloud Sync: Admin or IT Admin| CL[Review source, pairing and selected operation]
    CL --> CR[Execute explicit permitted action; inspect success/error]
    CR --> S
    S --> END
    AU([System Audit Logs]) --> FL[Filter timeframe, action, operator and sort]
    FL --> IN[Inspect transaction details or export filtered CSV]
    IN --> FL
    FL --> END
```

User role assignment and target restrictions are checked server-side. Pastor cannot create privileged accounts or edit existing privileged accounts; reset/reveal/delete also restrict privileged targets. IT Admin currently encounters Pastor-only guard failures on user operations and general/reference settings despite visible screens. Email/rules and audit use different guards that permit IT.

Backup/restore/yearly deletion require reviewed scope and authorization. Restore validates the file and selected Replace/Merge mode; errors must be inspected before assuming recovery succeeded. Full Local Master backups retain synchronization receipts; recovery reconciles revisions against local receipts. Broad Cloud Sync does not import planned visits or bypass invitation Pull. Pairing is a prerequisite for online discovery, not an automatic import command. Send test email is an explicit action after configuration review.

## Profile and Help Center

```mermaid
flowchart TD
    P([My Profile & Settings]) --> A{Choose section}
    A -->|Personal & Account Details| F[Edit own details and Save Profile Changes]
    A -->|Password & Security| C[Enter current/new password and confirmation]
    F --> V{Request valid and succeeds?}
    C --> V
    V -->|No| E[Show validation or current-password error]
    E --> P
    V -->|Yes| S[Verify updated account details]
    S --> P
    A -->|Role & Permissions or Church Engagement| R[Inspect own access and account history]
    R --> P
    P --> END([Return to navigation])
    H([Start Here / Help Center]) --> Q[Choose page tour or role-available task guide]
    Q --> G{Prerequisites available?}
    G -->|No| PR[Follow prerequisite guidance or sample demo if offered]
    PR --> Q
    G -->|Yes| W[Open permitted screen and highlighted step]
    W --> N[Read instructions and move to next step]
    N --> D{More steps?}
    D -->|Yes| W
    D -->|No: Finish guide| END
```

Guide Next/Finish does not save attendance, submit forms, broadcast messages, print, or execute data maintenance. Users perform those actions through the actual screen controls. Sample demos use the guide sandbox rather than normal live workflows. Missing group assignment, empty lists, or unopened dialogs lead to prerequisite instructions. Profile changes affect the current account, not another user's administrative record.

## Known differences and verification

### Current access inconsistencies

These are documented observations, not fixes or new permission policy:

| Observation | Evidence and consequence |
| --- | --- |
| Volunteer sees Attendance Log but cannot load/export its API | Sidebar and App allow the tab; `attendanceLog.ts` admits A/P/IT/C/L only. Expect access denied, not a working Volunteer history flow. |
| IT Admin sees administrative controls whose routes reject it | `users.ts`, `settings.ts` general/lookups and `ministries.ts` use Pastor-only guards. `requireRoles` adds A but not IT to those guards. Other A-inclusive routes do permit IT. |
| Leader log access and screen access differ | Log API permits group-scoped Leader reads; standalone Attendance Log tab is unavailable to Leader. Event attendance marking is reachable through Calendar, not Attendance Live. |
| Group facilitator UI is narrower than some API checks | Session attendance save/reset routes do not apply a general facilitator role gate; some Leader assignment checks exist, and progress updates require facilitator roles. Completion/reschedule and other operations do not all use the same ownership check. The personal group flow describes UI availability, not uniformly enforced backend assignment security. |
| Personal group bulletin reports success without delivery | `LeaderPortalPage.tsx` currently clears the form and shows a success toast without a sending API call. Its bulletin guide must not be treated as evidence that a message was delivered. |
| ADR Admin-only import wording includes a legacy-role compatibility detail | ADR-0001 specifies Admin-only invitation import/pairing. Current middleware and cloud authorization admit both Admin and IT Admin. This documentation records that implementation difference explicitly. ADR-0003 already allows IT Admin visit access. |
| ADR event privilege wording includes legacy compatibility | ADR-0002 names Admin/Pastor for all-ministry/guest handling. Current participation service treats IT Admin as privileged too. This is recorded as a compatibility difference, not a new ADR decision. |

### Source review and acceptance checks

- Navigation and default landings: `App.tsx`, `Sidebar.tsx`, `Navbar.tsx`, `AuthContext.tsx`, `LoginPage.tsx`, and the session-expiration handling in `api.ts`.
- Workspaces and action sequences: current pages/components plus `guideContent.ts` and `workflowGuides.ts`. Guides were cross-checked against routes for restricted actions; they are not authority for backend permissions.
- Permissions: `middleware/auth.ts`, routes for every module above, and event participation/date-window services. Online boundaries follow ADR-0001/0003; actual attendance follows ADR-0002, with compatibility differences disclosed above.
- Rendering check completed: all 15 Mermaid blocks parsed and rendered with Mermaid 11 in Chromium; rendered layouts were visually inspected and all 31 contents/source links resolved. Diagram validation did not start the database or change church records. This is documentation validation, not execution of the workflows against live data.
- Review scenarios: login success/failure and expired session; Member versus staff landing; blocked tab/operation; missing group assignment; failed save and cancel; Volunteer log rejection; IT guard differences; read/preview without Pull; failed import versus failed confirmation; revised responses; future Sunday preview; event date boundaries; scoped marking and closure; stale close preview; optional Sunday preservation; reopening without date bypass; reading-grid coverage versus personal completion.

External church website deployment, source availability, email delivery, and live backup/restore operations are not exercised by documentation verification. The repository's existing school-related document approval, waiting-list, QR scanning and certificate diagrams are not evidence that those flows exist in the current application.
