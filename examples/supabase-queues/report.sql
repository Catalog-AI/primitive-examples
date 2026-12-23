-- Run the whole file in a fresh test database with PGMQ installed.
begin;
set local statement_timeout = '10s';

do $$
begin
  if to_regclass('pgmq.q_sales_report_demo') is not null
     or to_regclass('pgmq.a_sales_report_demo') is not null then
    raise exception 'Use a fresh database without the sales_report_demo queue';
  end if;
end $$;

select pgmq.create('sales_report_demo');
create schema report_demo;
create table report_demo.sales (batch text not null, cents integer not null);
insert into report_demo.sales values ('march', 125), ('march', 75), ('april', 40);
create table report_demo.results (
  request_id text primary key,
  batch text not null,
  total_cents bigint not null
);

-- The caller keeps r42. Only a reference to the closed batch enters the queue.
select pgmq.send('sales_report_demo', '{"request_id":"r42","batch":"march"}');
savepoint queued;

-- A. SQL worker. Removing the message and storing the answer succeed together.
insert into report_demo.results (request_id, batch, total_cents)
select message->>'request_id', message->>'batch',
       (select sum(cents) from report_demo.sales where batch = message->>'batch')
from pgmq.pop('sales_report_demo');

-- A later request can look up the answer after the worker commits.
select total_cents from report_demo.results where request_id = 'r42'; -- 200

do $$
begin
  if (select total_cents from report_demo.results where request_id = 'r42') is distinct from 200 then
    raise exception 'Expected the March total';
  end if;
end $$;

-- Undo the worker statement to try a different worker on the same message.
rollback to queued;

-- B. Simulate a slow worker losing its acknowledgement after saving a result.
do $$
declare
  first_read record;
  retry record;
begin
  -- Zero visibility timeout only for this immediate redelivery test.
  select * into strict first_read from pgmq.read('sales_report_demo', 0, 1);
  -- Stand-in for a checked external answer. No network call.
  insert into report_demo.results values
    (first_read.message->>'request_id', first_read.message->>'batch', 200);

  -- The first worker stopped before archiving. Recover without repeating work.
  select * into strict retry from pgmq.read('sales_report_demo', 60, 1);
  if retry.msg_id <> first_read.msg_id or retry.read_ct <> 2 then
    raise exception 'Expected the same message twice';
  end if;
  if not exists (
    select 1 from report_demo.results
    where request_id = retry.message->>'request_id' and batch = retry.message->>'batch'
  ) then
    raise exception 'No saved result for this request and batch';
  end if;
  if pgmq.archive('sales_report_demo', retry.msg_id) is not true then
    raise exception 'Expected to archive the recovered message';
  end if;
end $$;

select * from report_demo.results where request_id = 'r42'; -- r42 | march | 200
rollback;
