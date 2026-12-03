import type { TenantContext } from './context.js';
import { platformFromEmail, sendEmail, type MailTransport, type WorkspaceEmailSender } from './mail.js';

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
      character
    ]!,
  );
}

function agencySender(
  context: TenantContext,
  agencyName: string,
  supportEmail: string | null,
): WorkspaceEmailSender {
  return {
    sending_mode: 'shared',
    sender_name: agencyName,
    from_email: platformFromEmail(context),
    reply_to_email: supportEmail,
    domain_status: 'shared',
    active_domain_id: null,
    active_domain: context.config.shared_email_domain,
  };
}

function expiryLabel(expiresAt: Date) {
  return `${expiresAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export async function sendAgencyVerificationEmail(
  context: TenantContext,
  input: {
    to: string;
    agencyName: string;
    supportEmail: string | null;
    url: string;
    expiresAt: Date;
  },
  options: MailTransport = {},
): Promise<boolean> {
  if (!context.config.resend_api_key && !context.config.local_mailpit_url) return false;
  const name = escapeHtml(input.agencyName);
  const url = escapeHtml(input.url);
  const text = `Verify your email to finish setting up ${input.agencyName}.

Open the link below to confirm this address and sign in.

Verify link:
${input.url}

This link expires on ${expiryLabel(input.expiresAt)}.
`;
  const html = `<p><strong>Verify your email to finish setting up ${name}.</strong></p><p>Open the link below to confirm this address and sign in.</p><p><a href="${url}">Verify email</a></p><p>This link expires on ${expiryLabel(input.expiresAt)}.</p>`;
  await sendEmail(
    context,
    agencySender(context, input.agencyName, input.supportEmail),
    [input.to],
    `Verify your email for ${input.agencyName}`,
    text,
    html,
    options,
  );
  return true;
}

export async function sendAgencyMagicLinkEmail(
  context: TenantContext,
  input: {
    to: string;
    agencyName: string;
    supportEmail: string | null;
    url: string;
    expiresAt: Date;
  },
  options: MailTransport = {},
): Promise<boolean> {
  if (!context.config.resend_api_key && !context.config.local_mailpit_url) return false;
  const name = escapeHtml(input.agencyName);
  const url = escapeHtml(input.url);
  const text = `Sign in to ${input.agencyName}.

Open the link below to sign in. The link can be used once.

Sign-in link:
${input.url}

This link expires on ${expiryLabel(input.expiresAt)}.
`;
  const html = `<p><strong>Sign in to ${name}.</strong></p><p>Open the link below to sign in. The link can be used once.</p><p><a href="${url}">Sign in</a></p><p>This link expires on ${expiryLabel(input.expiresAt)}.</p>`;
  await sendEmail(
    context,
    agencySender(context, input.agencyName, input.supportEmail),
    [input.to],
    `Sign in to ${input.agencyName}`,
    text,
    html,
    options,
  );
  return true;
}

export async function sendAgencyInviteEmail(
  context: TenantContext,
  input: {
    to: string;
    agencyName: string;
    supportEmail: string | null;
    inviterName: string | null;
    role: string;
    url: string;
    expiresAt: Date;
  },
  options: MailTransport = {},
): Promise<boolean> {
  if (!context.config.resend_api_key && !context.config.local_mailpit_url) return false;
  const name = escapeHtml(input.agencyName);
  const inviter = input.inviterName
    ? `${escapeHtml(input.inviterName)} invited you`
    : 'You have been invited';
  const role = escapeHtml(input.role);
  const url = escapeHtml(input.url);
  const text = `${input.inviterName ?? 'An agency owner'} invited you to join ${input.agencyName} as ${input.role}.

Open the link below to create your password and join.

Invite link:
${input.url}

This link expires on ${expiryLabel(input.expiresAt)}.
`;
  const html = `<p><strong>${inviter} to join ${name} as ${role}.</strong></p><p>Open the link below to create your password and join.</p><p><a href="${url}">Accept invite</a></p><p>This link expires on ${expiryLabel(input.expiresAt)}.</p>`;
  await sendEmail(
    context,
    agencySender(context, input.agencyName, input.supportEmail),
    [input.to],
    `Join ${input.agencyName}`,
    text,
    html,
    options,
  );
  return true;
}
