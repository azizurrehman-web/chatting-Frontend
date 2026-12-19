import nodemailer from 'nodemailer';

function getSmtpConfig() {
  const user = process.env.SMTP_USER?.trim() || '';
  const pass = process.env.SMTP_PASS?.trim() || '';
  const rawHost = process.env.SMTP_HOST?.trim() || '';
  const host = rawHost || (user.toLowerCase().endsWith('@gmail.com') ? 'smtp.gmail.com' : '');
  const port = Number(process.env.SMTP_PORT || '465');
  const from = process.env.SMTP_FROM?.trim() || user;
  return { user, pass, host, port: Number.isFinite(port) ? port : 465, from };
}

export function isEmailConfigured(): boolean {
  const cfg = getSmtpConfig();
  return Boolean(cfg.user && cfg.pass && cfg.host);
}

export async function sendOtpEmail(email: string, code: string): Promise<void> {
  const cfg = getSmtpConfig();
  if (!cfg.user || !cfg.pass || !cfg.host) {
    throw new Error(
      'Gmail/Email delivery is not configured yet. Add SMTP_USER and SMTP_PASS (Gmail App Password) in server secrets so OTP codes are sent only to your Gmail inbox.',
    );
  }

  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
  });

  await transporter.sendMail({
    from: `HM Chat <${cfg.from}>`,
    to: email,
    subject: 'Your HM Chat verification code',
    text: `Your HM Chat verification code is ${code}. It expires in 5 minutes. Do not share this code with anyone.`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 480px; margin: 0 auto; padding: 28px; border: 1px solid #e5e7eb; border-radius: 12px;">
        <h2 style="margin: 0 0 8px; color: #008069; font-size: 20px;">HM Chat</h2>
        <p style="margin: 0 0 20px; color: #374151; font-size: 14px; line-height: 1.5;">
          Use this 6-digit verification code to sign in with your Google account:
        </p>
        <div style="background: #f0f2f5; border-radius: 10px; padding: 16px; text-align: center; font-size: 30px; font-weight: 700; letter-spacing: 0.35em; color: #111b21;">
          ${code}
        </div>
        <p style="margin: 18px 0 0; color: #6b7280; font-size: 12px;">
          This code expires in 5 minutes. If you did not request this, you can safely ignore this email.
        </p>
      </div>
    `,
  });
}
