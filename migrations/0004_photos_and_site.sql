-- Public page per business, and before/after job photos.

alter table jobbook_books add column if not exists slug text unique;  -- the business's public page: /s/<slug>

create table if not exists jobbook_photos (
  id text primary key,
  user_id text not null references "user" ("id") on delete cascade,
  invoice_id text not null,               -- the job in the owner's book
  kind text not null check (kind in ('before', 'after')),
  mime text not null,
  data bytea not null,                    -- full photo, resized on the phone (max 1600px)
  thumb bytea not null,                   -- small copy for the owner's list
  public boolean not null default true,   -- shown on the public page
  created_at timestamptz not null default now()
);

create index if not exists jobbook_photos_user_idx on jobbook_photos (user_id, invoice_id);
