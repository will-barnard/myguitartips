// Transactional email through Resend: one sending-only key for the site,
// myguitartips.org verified in Resend. With no key outside production the
// email is printed to the log instead, so every flow works in dev.
import { config, isProd } from '../config.js';
import { misconfigured, HttpError } from '../lib/errors.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const emailConfigured = () => Boolean(config.email.resendKey);

export async function send({ to, subject, html, text }) {
  if (!config.email.resendKey) {
    if (isProd) throw misconfigured('RESEND_API_KEY is not set — emails (verification, password reset, course access) cannot be sent');
    console.log(`[email:dev] to=${to} subject="${subject}"\n${text || html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}\n`);
    return { id: 'dev' };
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.email.resendKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: config.email.from,
      to: Array.isArray(to) ? to : [to],
      subject,
      html,
      ...(text ? { text } : {}),
      ...(config.email.replyTo ? { reply_to: config.email.replyTo } : {}),
    }),
  });
  const data = await res.json().catch(() => ({}));
  // 429/5xx are Resend having a moment (retryable); anything else is our input or config.
  if (!res.ok) throw new HttpError(res.status === 429 || res.status >= 500 ? 503 : 502, `Email provider: ${data.message || res.statusText}`);
  return data;
}

// Brand colors from the style guide; inline because email clients ignore <style>.
function layout(bodyHtml) {
  return `<!doctype html><html><body style="margin:0;background:#e9e6e1;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#000">
<div style="max-width:560px;margin:0 auto;padding:24px">
<div style="background:#9fccd1;padding:14px 20px;font-size:22px;font-weight:600">My Guitar Tips</div>
<div style="background:#fff;padding:24px 20px;line-height:1.55;font-size:16px">${bodyHtml}</div>
<p style="color:#555;font-size:12px;padding:12px 4px">You're getting this because of an account at ${esc(config.publicUrl.replace(/^https?:\/\//, ''))}. Questions? Just reply.</p>
</div></body></html>`;
}

const button = (href, label) =>
  `<p style="margin:24px 0"><a href="${esc(href)}" style="background:#000;color:#fff;text-decoration:none;padding:12px 20px;display:inline-block;font-weight:600">${esc(label)}</a></p>
<p style="font-size:13px;color:#555">Or paste this link into your browser:<br>${esc(href)}</p>`;

const link = (path) => `${config.publicUrl}${path}`;

export function sendVerify(to, token) {
  const href = link(`/verify/${token}`);
  return send({
    to, subject: 'Confirm your email — My Guitar Tips',
    html: layout(`<p>Welcome! Confirm this is your email address to finish setting up your account.</p>${button(href, 'Confirm email')}<p style="font-size:13px;color:#555">The link works for 7 days.</p>`),
    text: `Confirm your email: ${href}`,
  });
}

export function sendReset(to, token) {
  const href = link(`/reset/${token}`);
  return send({
    to, subject: 'Reset your password — My Guitar Tips',
    html: layout(`<p>Someone (hopefully you) asked to reset the password for this account.</p>${button(href, 'Choose a new password')}<p style="font-size:13px;color:#555">The link works for 2 hours. If you didn't ask for this, ignore this email.</p>`),
    text: `Reset your password: ${href}`,
  });
}

export function sendStaffInvite(to, token, roles, inviterName) {
  const href = link(`/invite/${token}`);
  return send({
    to, subject: 'You’re invited to help run My Guitar Tips',
    html: layout(`<p>${esc(inviterName || 'An admin')} invited you to My Guitar Tips as <strong>${esc(roles.join(' + '))}</strong>.</p>${button(href, 'Accept invite')}<p style="font-size:13px;color:#555">The link works for 7 days.</p>`),
    text: `Accept your invite: ${href}`,
  });
}

// Access granted to an email whose inbox isn't proven yet: the claim link
// both proves it and lets them set a password.
export function sendGrantClaim(to, token, courseTitles, hasAccount) {
  const href = link(`/claim/${token}`);
  const list = courseTitles.map((t) => `<li>${esc(t)}</li>`).join('');
  return send({
    to, subject: `Your online lessons are ready — ${courseTitles[0]}${courseTitles.length > 1 ? ' and more' : ''}`,
    html: layout(`<p>You now have access to:</p><ul>${list}</ul><p>${hasAccount ? 'Confirm it’s you to add these to your account.' : 'Set a password to start watching.'}</p>${button(href, hasAccount ? 'Add to my account' : 'Set up my account')}<p style="font-size:13px;color:#555">This link works for 30 days. Lost it? Use “Forgot password” with this email address at any time.</p>`),
    text: `You now have access to: ${courseTitles.join(', ')}. ${href}`,
  });
}

// Access granted to an already-verified account: just tell them.
export function sendGrantNotice(to, courses) {
  const list = courses.map((c) => `<li><a href="${esc(link(`/lessons/${c.slug}`))}">${esc(c.title)}</a></li>`).join('');
  return send({
    to, subject: `New lessons added to your account — ${courses[0].title}${courses.length > 1 ? ' and more' : ''}`,
    html: layout(`<p>These lessons were just added to your account:</p><ul>${list}</ul>${button(link('/account'), 'Go to my lessons')}`),
    text: `New lessons in your account: ${courses.map((c) => c.title).join(', ')}. ${link('/account')}`,
  });
}
