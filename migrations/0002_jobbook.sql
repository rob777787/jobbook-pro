-- Jobbook: one book per signed-in owner, plus a log of every email sent to the owner.
-- The book is stored whole (jsonb) so older saved books load with defaults filled in
-- by normalize() in src/lib/jobbook.ts. Customer email attempts live inside the book
-- (invoice.sends) and are written only by the server.

create table if not exists jobbook_books (
  user_id text primary key references "user" ("id") on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists jobbook_books_updated_idx on jobbook_books (updated_at);

create table if not exists jobbook_owner_notes (
  id text primary key,
  user_id text not null references "user" ("id") on delete cascade,
  kind text not null,           -- 'morning' (scheduled) or 'asked' (owner pressed the button)
  sent_at timestamptz not null default now(),
  to_addr text not null,
  status text not null,         -- 'accepted' or 'failed'
  error text,
  provider_id text,
  fingerprint text,             -- what the list looked like, to skip unchanged mornings
  flagged_ids jsonb not null default '[]'::jsonb  -- jobs already flagged as 30 days late
);

create index if not exists jobbook_owner_notes_user_idx on jobbook_owner_notes (user_id, sent_at desc);
