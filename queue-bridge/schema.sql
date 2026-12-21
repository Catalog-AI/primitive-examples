-- Disposable stand-ins for the application's own tables. Increment the version
-- in the same transaction as every plan edit. Never reuse a deleted version.
create table plan_sources (
  tenant_id text not null,
  plan_id text not null,
  source_version integer not null check (source_version > 0),
  plan jsonb not null,
  primary key (tenant_id, plan_id)
);
create table plan_members (
  tenant_id text not null,
  actor_id text not null,
  primary key (tenant_id, actor_id)
);

-- New durable state. The key is stable across deployments, users and modes.
create table plan_operations (
  tenant_id text not null,
  plan_id text not null,
  source_version integer not null check (source_version > 0),
  operation_key text not null unique check (operation_key ~ '^qb-v1-[0-9a-f]{48}$'),
  input_json text not null,
  input_digest text not null check (input_digest ~ '^[0-9a-f]{64}$'),
  mode text not null check (mode in ('inline', 'thread', 'hosted')),
  state text not null default 'pending'
    check (state in ('pending', 'written', 'superseded', 'failed', 'conflict', 'blocked')),
  lease_id uuid,
  lease_until timestamptz,
  hosted_target text,
  compare boolean,
  submit_attempts integer not null default 0 check (submit_attempts >= 0),
  submit_limit integer check (submit_limit between 1 and 20 and submit_attempts <= submit_limit),
  remote_run_id text unique,
  remote_version_id text,
  expected_version_id text,
  staged_output jsonb,
  output_digest text check (output_digest ~ '^[0-9a-f]{64}$'),
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, plan_id, source_version),
  unique (tenant_id, plan_id, source_version, operation_key),
  check ((lease_id is null) = (lease_until is null)),
  check ((remote_run_id is null) = (remote_version_id is null)),
  check (remote_run_id is null or hosted_target is not null),
  check (hosted_target is null or (mode = 'hosted' and compare is not null)),
  check (staged_output is null or output_digest is not null)
);

-- In an existing application use its own report table and unique constraint.
create table allocation_reports (
  tenant_id text not null,
  plan_id text not null,
  source_version integer not null,
  operation_key text not null,
  mode text not null,
  output jsonb not null,
  written_at timestamptz not null default now(),
  primary key (tenant_id, plan_id, source_version),
  foreign key (tenant_id, plan_id, source_version, operation_key)
    references plan_operations (tenant_id, plan_id, source_version, operation_key)
);
