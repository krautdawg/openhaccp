import { fill, SYSTEM_TEMPLATES, type PlaceholderValues, type SystemTemplateKey } from '../../shared/mail.ts';
import type { UiLang } from '../../shared/lang.ts';
import type { Db } from '../db.ts';
import { msg } from '../lang/index.ts';
import { appUrlOf } from '../tenant.ts';
import { mailHtml } from './frame.ts';
import { mailer, senderOf } from './transport.ts';

/**
 * Sends one transactional mail right away (invitation, password reset) with the organisation's text for `key`, else
 * the built-in text in the recipient's language.
 * Returns false when the relay refuses; callers decide whether that matters (the admin can hand out a code instead).
 */
export async function sendSystemMail(db: Db, organizationId: string, key: SystemTemplateKey, to: string, values: PlaceholderValues, attachments: { filename: string; content: Buffer; contentType: string }[] = [], lang: UiLang = 'de') {
  const org = await db.selectFrom('organization').selectAll().where('id', '=', organizationId).executeTakeFirstOrThrow();
  const own = await db.selectFrom('mail_template').select(['subject', 'body']).where('organization_id', '=', organizationId).where('key', '=', key).executeTakeFirst();
  // An organisation's own text is used as written; the built-in one comes from the catalog (German = SYSTEM_TEMPLATES).
  const t = own ?? (lang === 'de' ? SYSTEM_TEMPLATES[key] : { subject: msg(lang, `mail.${key}.subject`), body: msg(lang, `mail.${key}.body`) });
  const v = { organisation: org.name, ...values };
  const sender = senderOf(org);
  const subject = fill(t.subject, v);
  const text = fill(t.body, v);
  try {
    await mailer().sendMail({ from: { name: sender.name, address: sender.address }, replyTo: sender.replyTo ?? undefined, to, subject, text, html: mailHtml({ lang, subject, text, base: appUrlOf(org), organisation: org.name }), attachments });
    return true;
  } catch {
    return false;
  }
}
