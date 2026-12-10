-- Opt-in: also look for appointment confirmations/reminders in this mailbox.
alter table public.gmail_connections add column if not exists scan_appointments boolean not null default false;
