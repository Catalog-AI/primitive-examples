-- Optional. Keep this table in the same database as plan_sources.
-- Each row describes a request, never its input, output or authorization.
create table plan_outbox (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null,
  plan_id text not null,
  actor_id text not null,
  source_version integer not null check (source_version > 0),
  state text not null default 'pending'
    check (state in ('pending', 'queued', 'superseded', 'forbidden')),
  attempts integer not null default 0 check (attempts >= 0),
  due_at timestamptz not null default now(),
  job_id text,
  check ((state = 'queued') = (job_id is not null))
);

create index plan_outbox_due on plan_outbox (due_at, id)
  where state = 'pending' and attempts < 20;
