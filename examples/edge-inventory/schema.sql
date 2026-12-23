-- For a new table in a Supabase project. Only the trusted approval service
-- creates rows, revokes them or grants another attempt after reconciliation.
create table public.inventory_exports (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  inputs jsonb not null check (jsonb_typeof(inputs) = 'array' and jsonb_array_length(inputs) between 1 and 120),
  workspace_id text not null,
  project_id text not null,
  version_id text not null,
  bundle_sha256 text not null,
  ceiling_micro_usd integer not null check (ceiling_micro_usd > 0),
  approved_until timestamptz not null,
  permit_id uuid,
  attempt_id uuid,
  request_sha256 text,
  run_id text unique,
  revoked boolean not null default false,
  check ((attempt_id is null) = (request_sha256 is null)),
  check (run_id is null or (attempt_id is not null and permit_id is null))
);

alter table public.inventory_exports enable row level security;
revoke all on public.inventory_exports from public, anon, authenticated, service_role;
grant select on public.inventory_exports to service_role;
grant update (permit_id, attempt_id, request_sha256, run_id)
  on public.inventory_exports to service_role;
