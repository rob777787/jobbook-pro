-- $29 plan, owner morning note bookkeeping.

alter table jobbook_books add column if not exists created_at timestamptz not null default now();

alter table jobbook_owner_notes add column if not exists paid_ids jsonb not null default '[]'::jsonb;  -- jobs marked paid as of this note
alter table jobbook_owner_notes add column if not exists local_day text;                              -- owner's calendar day for morning runs

create index if not exists jobbook_owner_notes_morning_idx on jobbook_owner_notes (user_id, kind, local_day);

create table if not exists jobbook_subscriptions (
  user_id text primary key references "user" ("id") on delete cascade,
  status text not null,                 -- Stripe subscription status: active, past_due, canceled, ...
  stripe_customer_id text,
  stripe_subscription_id text unique,
  updated_at timestamptz not null default now()
);
