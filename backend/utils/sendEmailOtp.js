import nodemailer from 'nodemailer';
import { generateOtpEmail } from './emailTemplates.js';

// Module-level in-memory lock: ensures no email address can receive > 1 email per 60 seconds
export const recentEmails = new Map();

/**
 * Sends a 6-digit OTP to the student's registered college email address.
 * Falls back to formatted console output in local development when SMTP credentials are not configured.
 *
 * @param {string} recipientEmail - Recipient student email (@rjit.ac.in)
 * @param {string} otp - 6-digit one-time password
 * @returns {Promise<{ success?: boolean, devFallback?: boolean, mocked?: boolean }>}
 */
export const sendEmailOtp = async (recipientEmail, otp) => {
  // Block real email dispatch during automated tests and AI verification runs
  if (process.env.NODE_ENV === 'test' || process.env.VITEST || process.env.JEST_WORKER_ID) {
    return { mocked: true };
  }

  const webhookUrl = (process.env.EMAIL_WEBHOOK_URL || '').trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();

  // Local development fallback if neither webhook nor SMTP credentials are configured
  if (!webhookUrl && (!smtpUser || !smtpPass)) {
    console.info(`
┌─────────────────────────────────────────────────────────────┐
│                [DEV EMAIL OTP FALLBACK]                     │
├─────────────────────────────────────────────────────────────┤
│ Recipient : ${recipientEmail.padEnd(46, ' ')}│
│ 6-Digit OTP : ${otp}                                      │
│ Validity  : 10 Minutes                                      │
│ Note      : Configure SMTP_USER and SMTP_PASS for live SMTP │
└─────────────────────────────────────────────────────────────┘
`);
    return { success: true, devFallback: true };
  }

  // In-memory rate-limit lock: check if toEmail received an email within the last 60 seconds
  const toEmail = recipientEmail ? String(recipientEmail).toLowerCase().trim() : '';
  const now = Date.now();
  if (recentEmails.has(toEmail)) {
    const lastSent = recentEmails.get(toEmail);
    if (now - lastSent < 60000) {
      const timeLeft = Math.ceil((60000 - (now - lastSent)) / 1000);
      const err = new Error(`Rate limit exceeded: Please wait ${timeLeft} seconds before requesting another OTP.`);
      err.statusCode = 429;
      throw err;
    }
  }

  const emailSubject = `Your ReuseCampus Password Reset Code: ${otp}`;
  const emailText = `Your 6-digit password reset verification code for ReuseCampus (RJIT Tekanpur) is: ${otp}\n\nThis code will expire in 10 minutes.\n\nSecurity Notice: Never share this code with anyone.\n\nIf you did not request a password reset, please ignore this email.`;
  const emailHtml = generateOtpEmail(otp, recipientEmail);

  // Use HTTPS webhook on Render Free Tier (outbound SMTP ports are blocked)
  if (webhookUrl) {
    recentEmails.set(toEmail, Date.now());
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'follow',
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          secret: (process.env.EMAIL_WEBHOOK_SECRET || '').trim(),
          to: recipientEmail,
          subject: emailSubject,
          text: emailText,
          html: emailHtml,
        }),
      });

      const rawBody = await res.text();
      let parsed;
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        throw new Error(`Invalid webhook response (HTTP ${res.status})`);
      }

      if (!res.ok || parsed?.success !== true) {
        throw new Error(parsed?.error || parsed?.message || `Webhook error (HTTP ${res.status})`);
      }

      return { success: true, devFallback: false };
    } catch (webhookError) {
      // Release lock so failed webhook delivery does not falsely rate-limit the student's retry
      recentEmails.delete(toEmail);
      console.error(
        `[SendEmailOtp Webhook Error] Failed to send OTP email to ${toEmail}:`,
        webhookError?.message || webhookError
      );
      const deliveryError = new Error(
        `Failed to send OTP email: ${webhookError?.message || 'Webhook delivery error'}`
      );
      deliveryError.statusCode = 500;
      deliveryError.cause = webhookError;
      throw deliveryError;
    }
  }

  // Create nodemailer transporter with configured SMTP settings
  const smtpPort = Number.parseInt(process.env.SMTP_PORT || '587', 10) || 587;
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: smtpPort,
    secure: smtpPort === 465,
    auth: {
      user: smtpUser,
      pass: smtpPass,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  const mailOptions = {
    from: `"ReuseCampus Security" <${smtpUser}>`,
    to: recipientEmail,
    subject: emailSubject,
    text: emailText,
    html: emailHtml,
  };

  // Record timestamp immediately before calling transporter.sendMail
  recentEmails.set(toEmail, Date.now());
  try {
    await transporter.sendMail(mailOptions);
    return { success: true, devFallback: false };
  } catch (smtpError) {
    // Release lock so failed SMTP delivery does not falsely rate-limit the student's retry
    recentEmails.delete(toEmail);
    console.error(
      `[SendEmailOtp SMTP Error] Failed to send OTP email to ${toEmail}:`,
      smtpError?.message || smtpError
    );
    const deliveryError = new Error(
      `Failed to send OTP email: ${smtpError?.message || 'SMTP delivery error'}`
    );
    deliveryError.statusCode = 500;
    deliveryError.cause = smtpError;
    throw deliveryError;
  }
};

export default sendEmailOtp;
