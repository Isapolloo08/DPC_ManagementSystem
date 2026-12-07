import type { PoolClient } from 'pg';
import { manilaToday, validateVisit } from './plannedVisits';

type VisitDetails = ReturnType<typeof validateVisit>['data'];
export interface VisitReceiptRow { receipt_id: string; payload_hash: string; created_at: Date | string; management_token?:string; }
export function visitManagementUrl(token?:string) {
  if(!token||!/^[a-f0-9]{64}$/.test(token))return null;
  const origin=new URL(process.env.PUBLIC_VISIT_WEBSITE_URL||'https://daetpresbyterianchurch.vercel.app');
  if(origin.protocol!=='https:'||origin.username||origin.password||origin.search||origin.hash)throw new Error('Configure a public HTTPS visit website URL.');
  return origin.origin+'/#/visit/'+token;
}

export function visitFollowUp(visitDate: string, submittedAt: Date | string) {
  const saturday = new Date(`${visitDate}T00:00:00Z`);
  saturday.setUTCDate(saturday.getUTCDate() - 1);
  const date = saturday.toISOString().slice(0, 10);
  if (date < manilaToday(new Date(submittedAt))) {
    return { date: null, message: 'Our welcome team will get in touch as soon as possible. You are welcome to come even if you haven’t heard from us yet.' };
  }
  const label = formatVisitDate(date);
  return { date, message: `Our welcome team usually follows up with new visitors on ${label}, before your Sunday visit. You are welcome to come even if you haven’t heard from us yet.` };
}

export function formatVisitDate(date: string) {
  return new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

export function visitConfirmationEmail(data: VisitDetails, receipt: VisitReceiptRow) {
  const followUp = visitFollowUp(data.visit_date, receipt.created_at);
  const managementUrl = visitManagementUrl(receipt.management_token);
  const formattedDate = formatVisitDate(data.visit_date);
  const childrenNote = data.bringing_children
    ? (data.child_age_groups.length ? ` · Children: ${escapeHtml(data.child_age_groups.join(', '))}` : ' · Bringing children')
    : '';
  return {
    subject: `Your Sunday visit to DPC · ${formattedDate}`,
    html: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Your Sunday visit to Daet Presbyterian Church</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f6f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1d2939;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f6f9;padding:28px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#ffffff;border:1px solid #e4e7ec;border-radius:12px;overflow:hidden;">
          <!-- Header -->
          <tr>
            <td style="background-color:#1b2a4a;padding:28px 32px 24px 32px;border-bottom:3px solid #c99738;">
              <p style="margin:0 0 8px 0;font-size:11px;font-weight:600;letter-spacing:1.8px;text-transform:uppercase;color:#e5c17b;">
                Daet Presbyterian Church &middot; Your First Sunday
              </p>
              <h1 style="margin:0;font-size:24px;line-height:1.3;font-weight:700;color:#ffffff;">
                We look forward to welcoming you.
              </h1>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:28px 32px 24px 32px;">
              <p style="margin:0 0 12px 0;font-size:15px;line-height:1.65;color:#1d2939;">
                Hello <strong>${escapeHtml(data.full_name)}</strong>,
              </p>
              <p style="margin:0 0 24px 0;font-size:15px;line-height:1.65;color:#475467;">
                We’ve received your visit plan for Daet Presbyterian Church. Here are the details to help you prepare for Sunday.
              </p>

              <!-- Visit Details Card -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f8fafc;border:1px solid #e4e7ec;border-left:3px solid #c99738;border-radius:8px;margin-bottom:24px;">
                <tr>
                  <td style="padding:18px 20px;">
                    <p style="margin:0 0 14px 0;font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#1b2a4a;">
                      Your Sunday Visit
                    </p>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:14px;line-height:1.6;color:#344054;">
                      <tr>
                        <td valign="top" style="width:96px;padding:0 12px 10px 0;font-weight:600;color:#667085;">Date</td>
                        <td valign="top" style="padding:0 0 10px 0;font-weight:700;color:#101828;">${formattedDate}</td>
                      </tr>
                      <tr>
                        <td valign="top" style="width:96px;padding:0 12px 10px 0;font-weight:600;color:#667085;">Worship</td>
                        <td valign="top" style="padding:0 0 10px 0;color:#1d2939;">
                          10:00 AM–11:30 AM (Philippine time)<br>
                          <span style="font-size:13px;color:#475467;">Arrive around 9:30 AM so our greeters can help you settle in.</span>
                        </td>
                      </tr>
                      <tr>
                        <td valign="top" style="width:96px;padding:0 12px 10px 0;font-weight:600;color:#667085;">Guests</td>
                        <td valign="top" style="padding:0 0 10px 0;color:#1d2939;">${escapeHtml(data.party)}${childrenNote}</td>
                      </tr>
                      <tr>
                        <td valign="top" style="width:96px;padding:0 12px 0 0;font-weight:600;color:#667085;">Location</td>
                        <td valign="top" style="padding:0;color:#1d2939;">
                          Purok 2, Brgy. Cobangbang, Daet, Camarines Norte<br>
                          <span style="font-size:13px;color:#475467;">In front of Bicol CATV, near Mary’s Bright Montessori.</span><br>
                          <a href="https://maps.google.com/?q=14.108300,122.959450" style="display:inline-block;margin-top:6px;font-size:13px;font-weight:600;color:#1b2a4a;text-decoration:underline;">Open directions to DPC</a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              ${managementUrl ? `<!-- Manage Visit Section -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;">
                <tr>
                  <td>
                    <h2 style="margin:0 0 8px 0;font-size:16px;font-weight:700;color:#101828;">
                      Confirm or update your visit
                    </h2>
                    <p style="margin:0 0 16px 0;font-size:14px;line-height:1.6;color:#475467;">
                      Use your personal visit link anytime to confirm your attendance, cancel your visit, or choose another Sunday.
                    </p>
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:16px;">
                      <tr>
                        <td style="border-radius:8px;background-color:#1b2a4a;">
                          <a href="${escapeHtml(managementUrl)}" style="display:inline-block;padding:13px 22px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">
                            Confirm, cancel or reschedule your visit
                          </a>
                        </td>
                      </tr>
                    </table>
                    <div style="background-color:#f8fafc;border:1px solid #eaecf0;border-radius:8px;padding:12px 14px;">
                      <p style="margin:0 0 6px 0;font-size:12px;color:#667085;">
                        If the button does not open, copy and paste this link into your browser:
                      </p>
                      <p style="margin:0 0 8px 0;font-size:12px;line-height:1.5;word-break:break-all;overflow-wrap:anywhere;">
                        <a href="${escapeHtml(managementUrl)}" style="color:#1b2a4a;text-decoration:underline;">${escapeHtml(managementUrl)}</a>
                      </p>
                      <p style="margin:0;font-size:11px;color:#667085;">
                        Keep this personal link private; anyone with it can update your visit.
                      </p>
                    </div>
                  </td>
                </tr>
              </table>` : ''}

              <!-- Follow-up Section -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #eaecf0;padding-top:20px;">
                <tr>
                  <td style="padding-top:20px;">
                    <h2 style="margin:0 0 8px 0;font-size:15px;font-weight:700;color:#101828;">
                      When to expect a follow-up
                    </h2>
                    <p style="margin:0 0 12px 0;font-size:14px;line-height:1.65;color:#475467;">
                      ${escapeHtml(followUp.message)}
                    </p>
                    <p style="margin:0;font-size:14px;line-height:1.65;color:#344054;font-weight:500;">
                      No registration is needed to attend. Come as you are; there’s a seat for you.
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#f8fafc;border-top:1px solid #eaecf0;padding:18px 32px;">
              <p style="margin:0 0 4px 0;font-size:13px;font-weight:600;color:#1b2a4a;">
                Daet Presbyterian Church
              </p>
              <p style="margin:0;font-size:12px;color:#667085;">
                Reference: ${escapeHtml(receipt.receipt_id)}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`,
  };
}

// Called in the visit transaction: a receipt and its email are committed together.
// The existing notification log prevents duplicate messages on concurrent retries.
export async function queueVisitConfirmation(client: PoolClient, data: VisitDetails, receipt: VisitReceiptRow) {
  if (!data.email) return 'not_requested' as const;
  const log = await client.query<{ id: number }>(`
    INSERT INTO notification_log (event_type, event_key, channel, recipient, status)
    VALUES ('planned_visit_confirmation', $1, 'email', $2, 'queued')
    ON CONFLICT (event_type, event_key, channel, recipient) DO NOTHING RETURNING id
  `, [receipt.receipt_id, data.email]);
  if (log.rows.length) {
    const email = visitConfirmationEmail(data, receipt);
    await client.query(`INSERT INTO email_outbox (notification_log_id, to_email, subject, body_html) VALUES ($1,$2,$3,$4)`, [log.rows[0].id, data.email, email.subject, email.html]);
  }
  const result = await client.query<{ status: 'pending' | 'sent' | 'failed' }>(`
    SELECT eo.status FROM email_outbox eo JOIN notification_log nl ON nl.id = eo.notification_log_id
    WHERE nl.event_type = 'planned_visit_confirmation' AND nl.event_key = $1 AND nl.channel = 'email' AND nl.recipient = $2
  `, [receipt.receipt_id, data.email]);
  if (!result.rows.length) throw new Error('Visit confirmation queue entry missing');
  return result.rows[0].status === 'pending' ? 'queued' as const : result.rows[0].status;
}
