import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';

let transporter = null;

function getTransporter() {
  if (!env.smtpConfigured) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: env.SMTP_USER
        ? {
            user: env.SMTP_USER,
            pass: env.SMTP_PASS,
          }
        : undefined,
    });
  }
  return transporter;
}

export async function sendMail({ to, subject, text, html }) {
  const transport = getTransporter();
  if (!transport) {
    logger.warn({ to, subject }, 'SMTP is not configured; email was not sent');
    return { sent: false, reason: 'SMTP_NOT_CONFIGURED' };
  }
  try {
    const info = await transport.sendMail({
      from: env.SMTP_FROM,
      to,
      subject,
      text,
      html,
    });
    return { sent: true, messageId: info.messageId };
  } catch (error) {
    logger.error({ error: error.message, to, subject }, 'Email delivery failed');
    return { sent: false, reason: 'DELIVERY_FAILED' };
  }
}

export async function sendPasswordResetEmail(user, token) {
  const resetUrl = `${env.clientOrigins[0]}/reset-password?token=${encodeURIComponent(token)}`;
  const result = await sendMail({
    to: user.email,
    subject: 'Reset your NexusFlow password',
    text: `Use this link to reset your NexusFlow password (valid for 30 minutes): ${resetUrl}`,
    html: `<div style="font-family:sans-serif;max-width:560px"><h2>Reset your NexusFlow password</h2><p>This link is valid for 30 minutes and can only be used once.</p><p><a href="${resetUrl}">Choose a new password</a></p><p>If you did not request this, you can ignore this email.</p></div>`,
  });
  if (!result.sent && !env.isProduction) {
    logger.info({ resetUrl }, 'Development password reset link');
  }
  return { ...result, resetUrl: env.isProduction ? undefined : resetUrl };
}

export async function sendInviteEmail(user, token) {
  const inviteUrl = `${env.clientOrigins[0]}/accept-invite?token=${encodeURIComponent(token)}`;
  const result = await sendMail({
    to: user.email,
    subject: 'You are invited to NexusFlow',
    text: `You have been invited to NexusFlow. Accept your invitation (valid for 7 days): ${inviteUrl}`,
    html: `<div style="font-family:sans-serif;max-width:560px"><h2>Welcome to NexusFlow</h2><p>You have been invited to the ${user.role.replaceAll('_', ' ')} role.</p><p><a href="${inviteUrl}">Accept your invitation</a></p><p>This link is valid for 7 days.</p></div>`,
  });
  if (!result.sent && !env.isProduction) {
    logger.info({ inviteUrl }, 'Development invitation link');
  }
  return { ...result, inviteUrl: env.isProduction ? undefined : inviteUrl };
}

export async function sendAlertEmail(user, alert) {
  if (!env.smtpConfigured) return { sent: false, reason: 'SMTP_NOT_CONFIGURED' };
  return sendMail({
    to: user.email,
    subject: `[${alert.severity.toUpperCase()}] ${alert.title}`,
    text: `${alert.message}\nDevice: ${alert.deviceName}\nTriggered: ${alert.triggeredAt}`,
    html: `<div style="font-family:sans-serif"><h2>${alert.title}</h2><p>${alert.message}</p><p><strong>Device:</strong> ${alert.deviceName}</p><p><strong>Severity:</strong> ${alert.severity}</p></div>`,
  });
}
