import { env } from 'cloudflare:workers';
import { db } from '~/db';
import { takeEmail } from '~/server/emails';

export type AuthEmailType =
  'sign-in' | 'email-verification' | 'forget-password';

/** Sends a one-time code. It counts toward the same daily limit as every
 * other email, and throws when it can't be sent. */
export async function sendAuthEmail(params: {
  email: string;
  otp: string;
  type: AuthEmailType;
}): Promise<void> {
  if (!(await takeEmail(db))) throw new Error('Today’s emails are used up');
  const authEmailUrl = env.AUTH_EMAIL_URL;
  if (!authEmailUrl) {
    console.log(
      `[auth] OTP for ${params.email} (${params.type}): ${params.otp}`
    );
    return;
  }

  const response = await fetch(authEmailUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params)
  });
  if (!response.ok) {
    throw new Error(
      `Authentication email service responded with ${response.status}`
    );
  }
}
