-- Read only. $1 is one authorized tenant. $2 is a JSON array frozen before
-- dispatch, with one plan_id, source_version and reference output per promise.
-- The example schema enforces one operation and report per tenant and revision.
with due as (
  select *, count(*) over (partition by plan_id, source_version) as copies
  from jsonb_to_recordset($2::jsonb)
    as d(plan_id text, source_version integer, expected jsonb)
), results as (
  select case
    when d.copies <> 1 or nullif(d.plan_id, '') is null
      or coalesce(d.source_version, 0) <= 0
      or jsonb_typeof(d.expected) is distinct from 'object'
      then 'invalid'
    when o.operation_key is null then 'no_operation'
    when r.operation_key is null then 'no_report'
    when o.state <> 'written' or r.operation_key <> o.operation_key
      or r.output is distinct from d.expected then 'mismatch'
    else 'matched'
  end as outcome
  from due d
  left join plan_operations o
    on o.tenant_id = $1 and o.plan_id = d.plan_id and o.source_version = d.source_version
  left join allocation_reports r
    on r.tenant_id = $1 and r.plan_id = d.plan_id and r.source_version = d.source_version
)
select count(*)::int as due,
       coalesce(bool_and(outcome = 'matched'), false) as complete,
       count(*) filter (where outcome = 'invalid')::int as invalid,
       count(*) filter (where outcome = 'no_operation')::int as no_operation,
       count(*) filter (where outcome = 'no_report')::int as no_report,
       count(*) filter (where outcome = 'mismatch')::int as mismatch,
       count(*) filter (where outcome = 'matched')::int as matched
from results;
