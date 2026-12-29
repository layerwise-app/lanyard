import { eq, sql } from 'drizzle-orm';
import { emailDay } from '~/db/schema';
import { config } from '~/lanyard.config';
import type { ProjectEmailRpc } from '~/lib/email';
import { sayDay } from '~/org/dates';
import { cleanText, escapeHtml } from '~/org/text';
import type { Db } from './store';

/** Takes 1 of today's emails, or says that there are none left. The database
 * counts, so 2 servers can't both send the last one. */
export async function takeEmail(db: Db, now = new Date()): Promise<boolean> {
  const day = now.toISOString().slice(0, 10);
  const rows = await db
    .insert(emailDay)
    .values({ day, count: 1 })
    .onConflictDoUpdate({
      target: emailDay.day,
      set: { count: sql`${emailDay.count} + 1` },
      setWhere: sql`${emailDay.count} < ${config.limits.emailsPerDay}`
    })
    .returning({ count: emailDay.count });
  return rows.length > 0;
}

export async function emailsLeft(db: Db, now = new Date()): Promise<boolean> {
  const [row] = await db.select().from(emailDay).where(eq(emailDay.day, now.toISOString().slice(0, 10)));
  return (row?.count ?? 0) < config.limits.emailsPerDay;
}

/** What the page says about an email. The action itself is already saved. */
export type Sent = { sent: boolean; why: string };

export type Mail = { to: string; subject: string; heading: string; lines: string[]; button: { label: string; url: string }; small: string };

const { colors } = config;

/** 1 flat navy, yellow, and white design for every email. Text is escaped
 * here and nowhere else, so nothing reaches the HTML unescaped. */
export function mailHtml(mail: Mail): string {
  const e = escapeHtml;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${e(mail.subject)}</title></head>
<body style="margin:0;background:${colors.fog};font-family:Arial,Helvetica,sans-serif;color:${colors.navy}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:${colors.white}">
<tr><td style="background:${colors.navy};color:${colors.white};padding:18px 28px;font-size:18px;font-weight:bold">${e(config.name)}</td></tr>
<tr><td style="background:${colors.yellow};padding:28px;font-size:26px;line-height:1.2;font-weight:bold">${e(mail.heading)}</td></tr>
<tr><td style="padding:28px;font-size:16px;line-height:1.5">
${mail.lines.map((line) => `<p style="margin:0 0 16px">${e(line)}</p>`).join('\n')}
<p style="margin:24px 0"><a href="${e(mail.button.url)}" style="display:inline-block;background:${colors.navy};color:${colors.white};padding:14px 22px;font-weight:bold;text-decoration:none">${e(mail.button.label)}</a></p>
<p style="margin:0;font-size:13px;color:${colors.slate}">${e(mail.small)}</p>
</td></tr></table></td></tr></table></body></html>`;
}

export const mailText = (mail: Mail): string =>
  [mail.heading, '', ...mail.lines, '', `${mail.button.label}: ${mail.button.url}`, '', mail.small].join('\n');

/** Sends 1 email and never throws: the caller has already saved its work. */
export async function sendMail(db: Db, email: Pick<ProjectEmailRpc, 'send'>, mail: Mail, now = new Date()): Promise<Sent> {
  try {
    if (!(await takeEmail(db, now)))
      return { sent: false, why: `Today’s ${config.limits.emailsPerDay} emails are used up. Copy the link and send it yourself.` };
    const { error } = await email.send({
      to: mail.to,
      subject: cleanText(mail.subject, 200),
      html: mailHtml(mail),
      text: mailText(mail)
    });
    if (!error) return { sent: true, why: '' };
    console.warn(`[email] ${error.code}`);
    return {
      sent: false,
      why:
        error.code === 'unsubscribed' || error.code === 'suppressed'
          ? 'This address doesn’t accept our emails. Copy the link and send it yourself.'
          : 'The email couldn’t be sent. Copy the link and send it yourself.'
    };
  } catch (error) {
    console.warn('[email]', error instanceof Error ? error.message : error);
    return { sent: false, why: 'The email couldn’t be sent. Copy the link and send it yourself.' };
  }
}

export const invitationMail = (input: { to: string; company: string; by: string; url: string; expires: string }): Mail => ({
  to: input.to,
  subject: `${input.by} invited you to ${input.company}`,
  heading: `See who does what at ${input.company}`,
  lines: [
    `${input.by} invited you to the ${input.company} org chart in ${config.name}.`,
    'You can look up anyone, see who to ask, and write your own page so that others can find you.'
  ],
  button: { label: 'Accept the invitation', url: input.url },
  small: `The invitation works 1 time, for ${input.to}, until ${sayDay(input.expires)}. If you didn’t expect it, you can ignore this email.`
});

export const sheetMail = (input: { to: string; company: string; by: string; sheet: string; moves: string; url: string }): Mail => ({
  to: input.to,
  subject: `${input.by} shared the sheet “${input.sheet}”`,
  heading: `A what-if sheet for ${input.company}`,
  lines: [
    `${input.by} shared “${input.sheet}” with you. It has ${input.moves}.`,
    'It is only an idea so far. The real chart hasn’t changed.'
  ],
  button: { label: 'Open the sheet', url: input.url },
  small: `Only people it is shared with can open it. You get this email because you belong to ${input.company} in ${config.name}.`
});
