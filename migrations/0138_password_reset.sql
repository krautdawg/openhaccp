-- Password reset by mail: only a hash of the single-use token is stored, like invitations.
alter table app_user
  add column reset_token_hash text unique,
  add column reset_expires_at timestamptz,
  -- Sign-in tickets issued before this moment prove a password that no longer counts.
  add column password_changed_at timestamptz;

alter table mail_template drop constraint mail_template_key_check;
alter table mail_template add constraint mail_template_key_check check (key in ('invoice', 'dunning', 'invitation', 'login_code', 'change_decided', 'resignation_received', 'application_received', 'application_accepted', 'application_rejected', 'expense_decided', 'donation_receipt', 'birthday', 'anniversary', 'mandate_request', 'mandate_notice', 'prenotification', 'password_reset'));
