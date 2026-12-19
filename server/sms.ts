export function isSmsConfigured(): boolean {
  const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const token = process.env.TWILIO_AUTH_TOKEN?.trim();
  const from = process.env.TWILIO_FROM_NUMBER?.trim();
  return Boolean(sid && token && from);
}

export async function sendOtpSms(phone: string, code: string): Promise<void> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
  const fromNumber = process.env.TWILIO_FROM_NUMBER?.trim();

  if (!accountSid || !authToken || !fromNumber) {
    throw new Error(
      'SMS delivery is not configured yet. Please add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER in server environment secrets so OTP codes can be sent directly to your phone number.',
    );
  }

  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
  const basicAuth = Buffer.from(`${accountSid}:${authToken}`, 'utf8').toString('base64');

  const body = new URLSearchParams({
    To: phone,
    From: fromNumber,
    Body: `Your HM Chat verification code is ${code}. It expires in 5 minutes. Do not share this code with anyone.`,
  });

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });

  if (!res.ok) {
    let detail = 'Unable to deliver SMS verification code.';
    try {
      const errJson = (await res.json()) as { message?: string };
      if (errJson?.message) {
        detail = errJson.message;
      }
    } catch {
      // ignore non-JSON error
    }
    throw new Error(detail);
  }
}
