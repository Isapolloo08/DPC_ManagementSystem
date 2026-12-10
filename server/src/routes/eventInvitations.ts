import { randomBytes, randomUUID } from "crypto";
import { Router, Response } from "express";
import rateLimit from "express-rate-limit";
import { db } from "../db/schema";
import { authMiddleware, AuthRequest, requireRoles, logAuditAction } from "../middleware/auth";
import { emitRealtimeEvent } from "../socket";
import { eventMinistryIdsSql, memberFitsEvent } from '../utils/eventMinistries';
import { processEmailOutbox } from "../services/emailOutboxWorker";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function answerDisplayLabel(answer: string): string {
  if (answer === "yes") return "Oo, dadalo ako (I will attend)";
  if (answer === "no") return "Hindi ako makakadalo (I cannot attend)";
  return "Hindi pa sigurado (Not yet sure)";
}

async function queueInvitationConfirmationEmail(params: {
  toEmail: string;
  name: string;
  eventTitle: string;
  startTime: string;
  location: string | null;
  answer: string;
  reason: string;
  editUrl: string;
  isUpdate: boolean;
}): Promise<boolean> {
  try {
    const formattedDate = new Date(params.startTime).toLocaleString("en-PH", {
      timeZone: "Asia/Manila",
      dateStyle: "medium",
      timeStyle: "short",
    });
    const subject = params.isUpdate
      ? `Updated RSVP: ${params.eventTitle} — Daet Presbyterian Church`
      : `RSVP Confirmation: ${params.eventTitle} — Daet Presbyterian Church`;
    const reasonBlock = params.reason
      ? `<p style="margin:8px 0 0;color:#475569;font-size:13px;"><strong>Reason / Dahilan:</strong> ${escapeHtml(params.reason)}</p>`
      : "";
    const html = `
      <div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#f8fafc;color:#1e293b;">
        <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;">
          <p style="margin:0;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#64748b;font-weight:700;">Daet Presbyterian Church</p>
          <h2 style="margin:8px 0 12px;color:#1e1b4b;font-size:20px;">${escapeHtml(params.eventTitle)}</h2>
          <p style="margin:0 0 12px;font-size:14px;">Hi <strong>${escapeHtml(params.name)}</strong>,</p>
          <p style="margin:0 0 14px;font-size:14px;">${params.isUpdate ? "Your updated RSVP has been saved." : "Thank you for responding to our event invitation."}</p>
          <div style="background:#f1f5f9;border-radius:12px;padding:14px 16px;margin-bottom:16px;font-size:13px;">
            <p style="margin:0 0 6px;"><strong>Date &amp; Time:</strong> ${escapeHtml(formattedDate)} (Philippine time)</p>
            ${params.location ? `<p style="margin:0 0 6px;"><strong>Location:</strong> ${escapeHtml(params.location)}</p>` : ""}
            <p style="margin:0;"><strong>Your Answer:</strong> ${escapeHtml(answerDisplayLabel(params.answer))}</p>
            ${reasonBlock}
          </div>
          <p style="margin:0 0 14px;font-size:13px;color:#475569;">
            Kung gusto mong baguhin ang iyong sagot bago magsimula ang event, pindutin lang ang button sa ibaba:
          </p>
          <p style="margin:0 0 18px;">
            <a href="${escapeHtml(params.editUrl)}" style="display:inline-block;background:#d97706;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:10px;">
              Change My Answer / Baguhin ang Sagot
            </a>
          </p>
          <p style="margin:0;font-size:12px;color:#94a3b8;word-break:break-all;">
            Or copy this link: ${escapeHtml(params.editUrl)}
          </p>
        </div>
      </div>
    `;
    const log = await db.get<{ id: number }>(
      `INSERT INTO notification_log (event_type, event_key, channel, recipient, status)
       VALUES ('event_invitation_rsvp', $1, 'email', $2, 'queued')
       RETURNING id`,
      [randomUUID(), params.toEmail]
    );
    await db.run(
      `INSERT INTO email_outbox (notification_log_id, to_email, subject, body_html)
       VALUES ($1, $2, $3, $4)`,
      [log?.id || null, params.toEmail, subject, html]
    );
    void processEmailOutbox(true).catch(() => {});
    return true;
  } catch (err: any) {
    console.warn("[event-invitations] Confirmation email skipped:", err?.message || err);
    return false;
  }
}

const router = Router();
const organizer = [authMiddleware, requireRoles("Admin", "Pastor", "Coordinator")];
const tokenPattern = /^[a-f0-9]{64}$/;
const receiptPattern = /^[a-f0-9-]{36}$/;
const publicLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: "Please wait a minute before trying again." } });

export function canManageInvitation(user: AuthRequest["user"], event: { ministry_id: number | null; ministry_ids?: number[]; created_by: number | null }) {
  return Boolean(user && (["Admin", "IT Admin", "Pastor"].includes(user.role_name) ||
    (user.role_name === "Coordinator" && (event.created_by === user.id ||
      (event.ministry_ids?.length ? event.ministry_ids : event.ministry_id ? [event.ministry_id] : []).some(id => user.ministry_ids.includes(id))))));
}

async function managedEvent(req: AuthRequest, res: Response) {
  const id = Number(req.params.eventId);
  if (!Number.isSafeInteger(id) || id < 1) { res.status(400).json({ error: "Choose a valid event." }); return null; }
  const event = await db.get(`SELECT id, title, ministry_id, created_by, start_time, ${eventMinistryIdsSql()} AS ministry_ids FROM events e WHERE id = $1`, [id]);
  if (!event) { res.status(404).json({ error: "Event not found." }); return null; }
  if (!canManageInvitation(req.user, event)) { res.status(403).json({ error: "You cannot manage invitations for this event." }); return null; }
  return event;
}

router.get("/events/:eventId", ...organizer, async (req: AuthRequest, res) => {
  try {
    const event = await managedEvent(req, res); if (!event) return;
    const links = await db.all(`SELECT i.*, concat_ws(' ', m.first_name, m.last_name) AS member_name,
      (i.enabled AND NOT i.archived AND i.deadline > CURRENT_TIMESTAMP AND e.start_time > CURRENT_TIMESTAMP) AS accepting
      FROM event_invitation_links i JOIN events e ON e.id = i.event_id LEFT JOIN members m ON m.id = i.member_id
      WHERE i.event_id = $1 AND NOT i.archived ORDER BY i.created_at DESC, i.id DESC`, [event.id]);
    const responses = await db.all(`SELECT r.id, r.invitation_id, r.member_id, r.name, r.contact, r.answer, r.reason, r.updated_at,
      (r.updated_at > i.deadline) AS updated_after_deadline
      FROM event_invitation_responses r JOIN event_invitation_links i ON i.id = r.invitation_id
      WHERE i.event_id = $1 ORDER BY r.updated_at DESC, r.id DESC LIMIT 1000`, [event.id]);
    const counts = await db.get(`SELECT COUNT(*) FILTER (WHERE r.answer = 'yes')::int AS yes,
      COUNT(*) FILTER (WHERE r.answer = 'no')::int AS no, COUNT(*) FILTER (WHERE r.answer = 'maybe')::int AS maybe,
      COUNT(*) FILTER (WHERE i.member_id IS NOT NULL AND r.id IS NULL AND NOT EXISTS
        (SELECT 1 FROM event_invitation_responses other WHERE other.event_id = i.event_id AND other.member_id = i.member_id))::int AS pending
      FROM event_invitation_links i LEFT JOIN event_invitation_responses r ON r.invitation_id = i.id WHERE i.event_id = $1 AND (NOT i.archived OR r.id IS NOT NULL)`, [event.id]);
    res.json({ links, responses, counts, limit: 1000 });
  } catch { res.status(500).json({ error: "Unable to load invitations. Please try again." }); }
});

router.get('/events/:eventId/members', ...organizer, async (req: AuthRequest, res) => {
  try {
    const event = await managedEvent(req, res); if (!event) return;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (!search || search.length > 120) return res.json([]);
    const ids = event.ministry_ids?.length ? event.ministry_ids : event.ministry_id ? [event.ministry_id] : [];
    res.json(await db.all(`SELECT id, first_name, last_name FROM members WHERE status='active'
      AND (cardinality($1::integer[])=0 OR ministry_id=ANY($1))
      AND strpos(lower(concat_ws(' ',first_name,last_name)),lower($2))>0 ORDER BY last_name, first_name, id LIMIT 20`, [ids, search]));
  } catch { res.status(500).json({ error: 'Unable to search event members.' }); }
});

router.post("/events/:eventId", ...organizer, async (req: AuthRequest, res) => {
  try {
    const event = await managedEvent(req, res); if (!event) return;
    const deadline = req.body.deadline == null ? new Date(event.start_time) : new Date(req.body.deadline);
    if ((req.body.deadline != null && typeof req.body.deadline !== 'string') || !Number.isFinite(deadline.getTime()) || deadline.getTime() <= Date.now() || deadline.getTime() > new Date(event.start_time).getTime())
      return res.status(400).json({ error: "Set a future response deadline on or before the event starts." });
    const memberId = req.body.member_id == null ? null : Number(req.body.member_id);
    if (memberId != null) {
      if (!Number.isSafeInteger(memberId) || memberId < 1) return res.status(400).json({ error: "Choose a valid member." });
      const member = await db.get("SELECT id, ministry_id FROM members WHERE id = $1", [memberId]);
      if (!member) return res.status(404).json({ error: "Member not found." });
      if (!memberFitsEvent(member.ministry_id, event)) return res.status(400).json({ error: "Choose a member from the event's ministries." });
    }
    const link = await db.get(`INSERT INTO event_invitation_links (event_id, member_id, token, deadline, created_by)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (event_id, member_id) WHERE member_id IS NOT NULL DO UPDATE SET enabled = TRUE, archived = FALSE, deadline = EXCLUDED.deadline
      RETURNING *`, [event.id, memberId, randomBytes(32).toString("hex"), deadline.toISOString(), req.user!.id]);
    await logAuditAction(req.user!.id, "CREATE", "events", event.id, "Generated an event invitation link");
    res.status(201).json(link);
  } catch { res.status(500).json({ error: "Unable to generate the invitation link." }); }
});

router.patch("/events/:eventId/links/:linkId", ...organizer, async (req: AuthRequest, res) => {
  try {
    const event = await managedEvent(req, res); if (!event) return;
    const id = Number(req.params.linkId);
    if (!Number.isSafeInteger(id) || id < 1 || typeof req.body.enabled !== 'boolean') return res.status(400).json({ error: "Choose a valid link status." });
    const result = await db.run("UPDATE event_invitation_links SET enabled = $1 WHERE id = $2 AND event_id = $3 AND NOT archived", [req.body.enabled, id, event.id]);
    if (!result.changes) return res.status(404).json({ error: "Invitation link not found." });
    await logAuditAction(req.user!.id, "UPDATE", "events", event.id, req.body.enabled ? "Activated an invitation link" : "Deactivated an invitation link");
    res.json({ enabled: req.body.enabled });
  } catch { res.status(500).json({ error: "Unable to change the invitation link." }); }
});

router.delete('/events/:eventId/links/:linkId', ...organizer, async (req:AuthRequest,res) => {
  try {
    const event=await managedEvent(req,res);if(!event)return;
    const id=Number(req.params.linkId);
    if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Choose a valid invitation link.'});
    const result=await db.transaction(async client=>{
      await client.query('SELECT pg_advisory_xact_lock(237024)');
      const current=(await client.query(`SELECT e.id,e.created_by,e.ministry_id,${eventMinistryIdsSql('e')} AS ministry_ids FROM events e WHERE e.id=$1 FOR SHARE`,[event.id])).rows[0];
      const staff=(await client.query('SELECT u.id,r.name AS role_name FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=$1',[req.user!.id])).rows[0];
      const ministry_ids=(await client.query('SELECT ministry_id FROM user_ministries WHERE user_id=$1',[req.user!.id])).rows.map(row=>row.ministry_id);
      if(!current||!staff||!canManageInvitation({...req.user!,...staff,ministry_ids},current))return {status:403,error:'You cannot manage invitations for this event.'};
      const link=(await client.query('SELECT id,archived FROM event_invitation_links WHERE id=$1 AND event_id=$2 FOR UPDATE',[id,event.id])).rows[0];
      if(!link)return {status:404,error:'Invitation link not found.'};
      if(!link.archived) {
        await client.query('UPDATE event_invitation_links SET archived=TRUE,enabled=FALSE WHERE id=$1',[id]);
        await client.query("INSERT INTO audit_logs(user_id,action,target_table,target_id,details) VALUES($1,'DELETE_INVITATION_LINK','event_invitation_links',$2,'Removed link from list; existing responses retained')",[req.user!.id,id]);
      }
      return {status:200};
    });
    if(result.error)return res.status(result.status).json({error:result.error});
    res.json({message:'Invitation link deleted. Existing responses were preserved.'});
  } catch {res.status(503).json({error:'Unable to delete the invitation link. Please retry.'});}
});

router.use("/public", publicLimiter, (_req, res, next) => { res.set("Cache-Control", "no-store"); res.set("Referrer-Policy", "no-referrer"); next(); });
router.get("/public/:token", async (req, res) => {
  try {
    if (!tokenPattern.test(req.params.token)) return res.status(404).json({ error: "Invitation not found." });
    const invitation = await db.get(`SELECT i.id AS invitation_id, i.event_id, e.title, e.description, e.start_time, e.end_time, e.location,
      COALESCE((SELECT string_agg(mn.name, ' + ' ORDER BY mn.id) FROM event_ministries em JOIN ministries mn ON mn.id=em.ministry_id WHERE em.event_id=e.id AND em.enabled), min.name, 'All-Church') AS ministry_name,
      i.deadline, i.enabled, i.archived, i.member_id IS NOT NULL AS personal, concat_ws(' ', m.first_name, m.last_name) AS member_name,
      (i.enabled AND NOT i.archived AND i.deadline > CURRENT_TIMESTAMP AND e.start_time > CURRENT_TIMESTAMP) AS accepting,
      (e.start_time <= CURRENT_TIMESTAMP) AS event_started,
      (i.deadline <= CURRENT_TIMESTAMP) AS deadline_passed
      FROM event_invitation_links i JOIN events e ON e.id = i.event_id LEFT JOIN members m ON m.id = i.member_id
      LEFT JOIN ministries min ON min.id = e.ministry_id WHERE i.token = $1`, [req.params.token]);
    if (!invitation) return res.status(404).json({ error: "Invitation not found." });

    let existingResponse: any = null;
    let invalidEditToken = false;
    const editToken = typeof req.query.edit === "string" ? req.query.edit.trim() : "";
    if (editToken) {
      if (tokenPattern.test(editToken)) {
        const row = await db.get(
          `SELECT name, contact, answer, reason, member_id
           FROM event_invitation_responses
           WHERE event_id = $1 AND edit_token = $2`,
          [invitation.event_id, editToken]
        );
        if (row) {
          existingResponse = {
            name: row.name,
            contact: row.contact,
            answer: row.answer,
            reason: row.reason || "",
            member_id: row.member_id,
            attendeeType: row.member_id ? "member" : "guest",
          };
        } else {
          invalidEditToken = true;
        }
      } else {
        invalidEditToken = true;
      }
    }

    const { invitation_id: _invId, event_id: _evId, enabled, archived, event_started, deadline_passed, ...publicData } = invitation;
    // Soft deadline: already-registered guests/members with a valid edit link can update/cancel up until event start_time.
    const acceptingForRequest = existingResponse
      ? Boolean(enabled && !archived && !event_started)
      : Boolean(publicData.accepting);
    res.json({
      ...publicData,
      accepting: acceptingForRequest,
      eventStarted: Boolean(event_started),
      deadlinePassed: Boolean(deadline_passed),
      existingResponse,
      invalidEditToken,
    });
  } catch { res.status(500).json({ error: "Unable to open this invitation. Please try again." }); }
});

// A valid open invitation exposes only matching names of members who haven't responded yet.
router.get("/public/:token/members", async (req, res) => {
  try {
    if (!tokenPattern.test(req.params.token)) return res.status(404).json({ error: "Invitation not found." });
    const invitation = await db.get(`SELECT i.event_id, i.member_id, e.ministry_id, ${eventMinistryIdsSql()} AS ministry_ids,
      (i.enabled AND NOT i.archived AND i.deadline > CURRENT_TIMESTAMP AND e.start_time > CURRENT_TIMESTAMP) AS accepting
      FROM event_invitation_links i JOIN events e ON e.id = i.event_id WHERE i.token = $1`, [req.params.token]);
    if (!invitation) return res.status(404).json({ error: "Invitation not found." });
    if (!invitation.accepting) return res.status(410).json({ error: "Responses are closed for this invitation." });
    if (invitation.member_id) return res.json({ members: [] });
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (!search.length || search.length > 120) return res.json({ members: [] });
    const members = await db.all(`SELECT id, concat_ws(' ', first_name, last_name) AS name FROM members
      WHERE status = 'active' AND (cardinality($1::integer[])=0 OR ministry_id = ANY($1))
      AND strpos(lower(concat_ws(' ', first_name, last_name)), lower($2)) > 0
      AND NOT EXISTS (
        SELECT 1 FROM event_invitation_responses r
        WHERE r.event_id = $3 AND r.member_id = members.id
      )
      ORDER BY lower(last_name), lower(first_name), id LIMIT 10`, [invitation.ministry_ids?.length ? invitation.ministry_ids : invitation.ministry_id ? [invitation.ministry_id] : [], search, invitation.event_id]);
    res.json({ members });
  } catch { res.status(500).json({ error: "Unable to search members. Please try again." }); }
});

export function validateInvitationResponse(body: any): string | null {
  if (!body || !['yes', 'no', 'maybe'].includes(body.answer)) return "Choose whether you can attend.";
  if (body.reason != null && (typeof body.reason !== 'string' || body.reason.length > 1000)) {
    return "Reason must be up to 1,000 characters.";
  }
  if (body.answer === 'no' && (typeof body.reason !== 'string' || !body.reason.trim())) {
    return "Please provide a reason if you cannot attend (up to 1,000 characters).";
  }
  if (body.answer === 'maybe' && (typeof body.reason !== 'string' || !body.reason.trim())) {
    return "Please provide a reason if you are not yet sure (up to 1,000 characters).";
  }
  if (body.responseKey != null && (typeof body.responseKey !== 'string' || !receiptPattern.test(body.responseKey))) return "Your response reference is invalid. Reopen the invitation.";
  if (body.editToken != null && body.editToken !== '' && (typeof body.editToken !== 'string' || !tokenPattern.test(body.editToken))) return "Invalid edit link. Please reopen the link from your email.";
  if (body.attendeeType != null && !['member', 'guest'].includes(body.attendeeType)) return "Choose Regular Member or Guest.";
  if (body.attendeeType === 'member' && (!Number.isSafeInteger(body.member_id) || body.member_id < 1)) return "Select your member name.";
  return null;
}

router.post("/public/:token", async (req, res) => {
  try {
    if (!tokenPattern.test(req.params.token)) return res.status(404).json({ error: "Invitation not found." });
    const error = validateInvitationResponse(req.body); if (error) return res.status(400).json({ error });
    const providedEditToken = typeof req.body.editToken === 'string' && tokenPattern.test(req.body.editToken) ? req.body.editToken : null;
    const result = await db.transaction(async client => {
      // Lock the link so deactivation and submissions cannot race.
      const { rows } = await client.query(`SELECT i.*, e.title AS event_title, e.start_time, e.location AS event_location, e.ministry_id, ${eventMinistryIdsSql()} AS ministry_ids, concat_ws(' ', m.first_name, m.last_name) AS member_name
        FROM event_invitation_links i JOIN events e ON e.id = i.event_id LEFT JOIN members m ON m.id = i.member_id
        WHERE i.token = $1 FOR UPDATE OF i`, [req.params.token]);
      const invitation = rows[0];
      if (!invitation) return { status: 404, error: "Invitation not found." };
      if (invitation.archived || !invitation.enabled || new Date(invitation.start_time).getTime() <= Date.now()) {
        return { status: 410, error: new Date(invitation.start_time).getTime() <= Date.now() ? "This event has already started." : "Responses are closed for this invitation." };
      }

      // Check if updating an existing response via emailed editToken (allowed until start_time even after soft RSVP deadline)
      let existingByEdit: any = null;
      if (providedEditToken) {
        const found = await client.query(
          `SELECT * FROM event_invitation_responses WHERE event_id = $1 AND edit_token = $2 FOR UPDATE`,
          [invitation.event_id, providedEditToken]
        );
        if (!found.rows[0]) {
          return { status: 404, error: "This edit link is no longer valid. Please contact the event organizer." };
        }
        existingByEdit = found.rows[0];
      } else if (new Date(invitation.deadline).getTime() <= Date.now()) {
        return { status: 410, error: "Online RSVP has closed for this event." };
      }

      const memberId = existingByEdit ? existingByEdit.member_id : (invitation.member_id || (req.body.attendeeType === 'member' ? req.body.member_id : null));
      let name = existingByEdit ? existingByEdit.name : (invitation.member_id ? invitation.member_name : req.body.name);
      if (memberId && !invitation.member_id && !existingByEdit) {
        const member = await client.query(`SELECT concat_ws(' ', first_name, last_name) AS name FROM members
          WHERE id = $1 AND status = 'active' AND (cardinality($2::integer[])=0 OR ministry_id = ANY($2)) FOR SHARE`, [memberId, invitation.ministry_ids?.length ? invitation.ministry_ids : invitation.ministry_id ? [invitation.ministry_id] : []]);
        if (!member.rows[0]) return { status: 400, error: "Choose an active member from the event's ministry." };
        name = member.rows[0].name;

        // Block duplicate submissions for a member who already decided (must use emailed edit link)
        const alreadyResponded = await client.query(
          `SELECT id FROM event_invitation_responses WHERE event_id = $1 AND member_id = $2`,
          [invitation.event_id, memberId]
        );
        if (alreadyResponded.rows.length > 0) {
          return { status: 409, error: "You have already submitted a response for this event. Please use the link sent to your email if you want to change your answer." };
        }
      }

      const rawContact = typeof req.body.contact === 'string' ? req.body.contact.trim() : '';
      const contact = existingByEdit ? (rawContact || existingByEdit.contact || '') : rawContact;
      if (typeof name !== 'string' || !name.trim() || name.trim().length > 120 || contact.length > 160) {
        return { status: 400, error: "Enter a valid name and email address." };
      }
      if (!memberId && !contact) {
        return { status: 400, error: "Enter your name and email or mobile number." };
      }
      if (memberId && !invitation.member_id && !existingByEdit && !emailPattern.test(contact)) {
        return { status: 400, error: "Enter a valid email address so we can send you a link to change your answer if needed." };
      }

      const reasonToSave = (req.body.answer === 'no' || req.body.answer === 'maybe') ? req.body.reason.trim() : '';
      let savedEditToken: string;

      if (existingByEdit) {
        savedEditToken = existingByEdit.edit_token;
        await client.query(
          `UPDATE event_invitation_responses
           SET answer = $1, reason = $2, contact = $3, updated_at = CURRENT_TIMESTAMP
           WHERE id = $4`,
          [req.body.answer, reasonToSave, contact, existingByEdit.id]
        );
      } else {
        savedEditToken = randomBytes(32).toString("hex");
        const key = memberId ? (invitation.member_id ? 'member' : `member:${memberId}`) : req.body.responseKey || randomUUID();
        const conflict = memberId ? '(event_id, member_id) WHERE member_id IS NOT NULL' : '(invitation_id, response_key)';
        await client.query(`INSERT INTO event_invitation_responses (invitation_id, response_key, name, contact, answer, reason, event_id, member_id, edit_token)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT ${conflict}
          DO UPDATE SET name = EXCLUDED.name, contact = EXCLUDED.contact, answer = EXCLUDED.answer, reason = EXCLUDED.reason,
            edit_token = COALESCE(event_invitation_responses.edit_token, EXCLUDED.edit_token), updated_at = CURRENT_TIMESTAMP`,
          [invitation.id, key, name.trim(), contact, req.body.answer, reasonToSave, invitation.event_id, memberId, savedEditToken]);
      }

      if (memberId) await client.query(`INSERT INTO event_registrations (event_id, member_id, status)
        VALUES ($1, $2, $3) ON CONFLICT (event_id, member_id) DO UPDATE SET status = EXCLUDED.status
        WHERE event_registrations.status NOT IN ('attended', 'checked_in', 'absent', 'excused')`,
        [invitation.event_id, memberId, req.body.answer === 'yes' ? 'registered' : req.body.answer === 'no' ? 'cancelled' : 'pending']);

      return {
        status: 200,
        eventId: invitation.event_id,
        eventTitle: invitation.event_title,
        startTime: invitation.start_time,
        eventLocation: invitation.event_location,
        name: name.trim(),
        contact,
        reason: reasonToSave,
        editToken: savedEditToken,
        isUpdate: Boolean(existingByEdit),
        responseKey: memberId ? undefined : (req.body.responseKey || undefined),
      };
    });
    if (result.error) return res.status(result.status).json({ error: result.error });
    emitRealtimeEvent("events:changed", { action: "invitation_response", id: result.eventId });

    // Queue confirmation email with the unique Change Answer link when a valid email is provided
    let emailQueued = false;
    if (result.contact && emailPattern.test(result.contact) && result.editToken) {
      const rawOrigin = typeof req.body.originUrl === 'string' && /^https?:\/\/[^/\s]+/i.test(req.body.originUrl.trim())
        ? req.body.originUrl.trim().replace(/\/?$/, '/')
        : (process.env.INVITATION_WEB_URL || 'https://dpc-management-system-phi.vercel.app/').replace(/\/?$/, '/');
      const editUrl = `${rawOrigin}#/invite/${req.params.token}?edit=${result.editToken}`;
      emailQueued = await queueInvitationConfirmationEmail({
        toEmail: result.contact,
        name: result.name,
        eventTitle: result.eventTitle,
        startTime: result.startTime,
        location: result.eventLocation,
        answer: req.body.answer,
        reason: result.reason,
        editUrl,
        isUpdate: result.isUpdate,
      });
    }

    res.json({
      message: result.isUpdate ? "Your response has been updated." : "Your response has been saved.",
      responseKey: result.responseKey,
      emailQueued,
    });
  } catch { res.status(500).json({ error: "Unable to save your response. Please try again." }); }
});

// Public Landing Page RSVP endpoint: saves directly into event_invitation_responses
// under the event's general invitation link (auto-created if none exists) and sends
// a confirmation email with the Change My Answer link.
router.post("/public/by-event/:eventId", async (req, res) => {
  try {
    const eventId = Number(req.params.eventId);
    if (!Number.isSafeInteger(eventId) || eventId < 1) {
      return res.status(400).json({ error: "Invalid event ID." });
    }
    const rawName = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const rawEmail = typeof req.body?.email === "string" ? req.body.email.trim() : "";
    const rawPhone = typeof req.body?.phone === "string" ? req.body.phone.trim() : "";
    const rawAnswer = typeof req.body?.answer === "string" ? req.body.answer.trim().toLowerCase() : "yes";
    const answer: "yes" | "no" | "maybe" = ["yes", "no", "maybe"].includes(rawAnswer) ? (rawAnswer as any) : "yes";
    const rawReason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
    const attendeesCount = Math.min(20, Math.max(1, Number.isFinite(Number(req.body?.attendees_count)) ? Math.floor(Number(req.body.attendees_count)) : 1));

    if (!rawName || rawName.length > 120) {
      return res.status(400).json({ error: "Please enter your full name (max 120 characters)." });
    }
    if (!rawEmail && !rawPhone) {
      return res.status(400).json({ error: "Please enter your email address or mobile number." });
    }
    if (rawEmail && !emailPattern.test(rawEmail)) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }

    const contact = (rawEmail || rawPhone).slice(0, 160);
    const noteParts: string[] = [];
    if (rawReason) noteParts.push(rawReason);
    if (attendeesCount > 1) noteParts.push(`Attendees: ${attendeesCount}`);
    if (rawEmail && rawPhone) noteParts.push(`Mobile: ${rawPhone}`);
    const reasonToSave = noteParts.join(" · ").slice(0, 1000);

    const result = await db.transaction(async (client) => {
      const evRes = await client.query(
        `SELECT id, title, start_time, location FROM events WHERE id = $1 FOR SHARE`,
        [eventId]
      );
      const event = evRes.rows[0];
      if (!event) return { status: 404, error: "Event not found." };
      if (new Date(event.start_time).getTime() <= Date.now()) {
        return { status: 410, error: "Online RSVP has closed for this event." };
      }

      // Reuse existing active general invitation link, or create one automatically
      const linkRes = await client.query(
        `SELECT id, token, deadline FROM event_invitation_links
         WHERE event_id = $1 AND member_id IS NULL AND enabled = TRUE AND NOT archived
         ORDER BY id DESC LIMIT 1`,
        [eventId]
      );
      let link = linkRes.rows[0];
      if (link && new Date(link.deadline).getTime() <= Date.now()) {
        return { status: 410, error: "Online RSVP has closed for this event." };
      }
      if (!link) {
        const created = await client.query(
          `INSERT INTO event_invitation_links (event_id, member_id, token, deadline, enabled, archived)
           VALUES ($1, NULL, $2, $3, TRUE, FALSE)
           RETURNING id, token, deadline`,
          [eventId, randomBytes(32).toString("hex"), event.start_time]
        );
        link = created.rows[0];
      }

      const editToken = randomBytes(32).toString("hex");
      const responseKey = randomUUID();
      await client.query(
        `INSERT INTO event_invitation_responses
           (invitation_id, response_key, name, contact, answer, reason, event_id, member_id, edit_token)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, $8)`,
        [link.id, responseKey, rawName, contact, answer, reasonToSave, eventId, editToken]
      );

      return {
        status: 201,
        eventId: event.id,
        eventTitle: event.title,
        startTime: event.start_time,
        eventLocation: event.location,
        invitationToken: link.token,
        editToken,
      };
    });

    if (result.error) return res.status(result.status).json({ error: result.error });
    emitRealtimeEvent("events:changed", { action: "invitation_response", id: result.eventId });

    let emailQueued = false;
    if (rawEmail && emailPattern.test(rawEmail) && result.editToken && result.invitationToken) {
      const inviteSiteBase = (process.env.INVITATION_WEB_URL || "https://dpc-management-system-phi.vercel.app/").replace(/\/?$/, "/");
      const editUrl = `${inviteSiteBase}#/invite/${result.invitationToken}?edit=${result.editToken}`;
      emailQueued = await queueInvitationConfirmationEmail({
        toEmail: rawEmail,
        name: rawName,
        eventTitle: result.eventTitle,
        startTime: result.startTime,
        location: result.eventLocation,
        answer,
        reason: reasonToSave,
        editUrl,
        isUpdate: false,
      });
    }

    return res.status(201).json({
      message: emailQueued
        ? "Registration confirmed! We sent a confirmation email with a link to update your response anytime."
        : "Registration confirmed! We look forward to seeing you.",
      invitationToken: result.invitationToken,
      emailQueued,
    });
  } catch {
    return res.status(500).json({ error: "Unable to complete event registration. Please try again." });
  }
});

export default router;
