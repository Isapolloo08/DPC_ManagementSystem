import nodemailer from 'nodemailer';
import type SMTPPool from 'nodemailer/lib/smtp-pool';
import { createHash } from 'node:crypto';
import type { NotificationEmailSettings } from './notificationSettings';

export interface QueuedEmail {
  id: number;
  to_email: string;
  subject: string;
  body_html: string;
  created_at: Date | string;
}

let transport: nodemailer.Transporter<SMTPPool.SentMessageInfo> | undefined;
let signature = '';
export const emailProvider = () =>
  process.env.EMAIL_PROVIDER ||
  (process.env.BREVO_API_KEY ? 'brevo' : process.env.RESEND_API_KEY ? 'resend' : 'smtp');

export function emailConfigurationError(settings: NotificationEmailSettings) {
  if (emailProvider() === 'brevo') {
    return process.env.BREVO_API_KEY && (process.env.BREVO_FROM_EMAIL || settings.fromEmail)
      ? null
      : 'Brevo API key or verified sender email is missing';
  }
  if (emailProvider() === 'resend') {
    return process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL ? null : 'Resend API key or verified sender is missing';
  }
  if (emailProvider() !== 'smtp') return 'Unsupported email provider';
  return settings.smtpHost && settings.smtpUser && settings.smtpPassword && settings.fromEmail ? null : 'SMTP settings are incomplete';
}

export function closeEmailTransport() {
  transport?.close();
  transport = undefined;
  signature = '';
}

export async function sendQueuedEmail(message: QueuedEmail, settings: NotificationEmailSettings) {
  const configurationError = emailConfigurationError(settings);
  if (configurationError) throw new Error(configurationError);
  if (emailProvider() === 'brevo') {
    // HTTPS works on Render Free, and Brevo supports verified single-sender Gmail addresses without a custom domain.
    const senderEmail = (process.env.BREVO_FROM_EMAIL || settings.fromEmail || '').trim();
    const senderName = (settings.fromName || 'Daet Presbyterian Church').replace(/["\r\n]/g, '');
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': process.env.BREVO_API_KEY!,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: message.to_email }],
        subject: message.subject,
        htmlContent: message.body_html,
      }),
      signal: AbortSignal.timeout(15000),
    });
    const result = await response.json().catch(() => null) as { messageId?: string; message?: string } | null;
    if (!response.ok || !result?.messageId) {
      throw new Error(`Brevo did not accept email (HTTP ${response.status}${result?.message ? `: ${result.message}` : ''})`);
    }
    return;
  }
  if (emailProvider() === 'resend') {
    // HTTPS works on Render Free, where outbound SMTP ports are blocked.
    const idempotencyKey = createHash('sha256').update(`${message.id}:${new Date(message.created_at).toISOString()}:${message.to_email}`).digest('hex');
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `dpc-${idempotencyKey}` },
      body: JSON.stringify({
        from: `"${settings.fromName.replace(/["\r\n]/g, '')}" <${process.env.RESEND_FROM_EMAIL}>`,
        to: [message.to_email], subject: message.subject, html: message.body_html,
      }),
      signal: AbortSignal.timeout(15000),
    });
    const result = await response.json().catch(() => null) as { id?: string } | null;
    if (!response.ok || !result?.id) throw new Error(`Resend did not accept email (HTTP ${response.status})`);
    return;
  }

  const nextSignature = JSON.stringify([settings.smtpHost, settings.smtpPort, settings.smtpSecure, settings.smtpUser, settings.smtpPassword]);
  if (!transport || signature !== nextSignature) {
    closeEmailTransport();
    signature = nextSignature;
    transport = nodemailer.createTransport({
      pool: true, maxConnections: 3, maxMessages: 100,
      host: settings.smtpHost, port: settings.smtpPort, secure: settings.smtpSecure,
      auth: { user: settings.smtpUser, pass: settings.smtpPassword },
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000, dnsTimeout: 8000,
    });
  }
  const info = await transport.sendMail({ from: { name: settings.fromName, address: settings.fromEmail }, to: message.to_email, subject: message.subject, html: message.body_html });
  if (!info.accepted?.length) throw new Error('SMTP did not accept the recipient');
}
