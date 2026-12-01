-- Customer reviews, one per paid job, left from the link the owner sends.

create table if not exists jobbook_reviews (
  id text primary key,
  user_id text not null references "user" ("id") on delete cascade,
  invoice_id text not null,
  stars int not null check (stars between 1 and 5),
  body text not null default '',
  name text not null default '',
  public boolean not null default true,     -- shown on the public page
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, invoice_id)
);
