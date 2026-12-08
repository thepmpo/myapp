-- Fresh reel studio setup. If 0053 and 0054 are already applied, run only 0055.
-- This file combines the three migrations below for the Supabase SQL Editor.

begin;

-- 0053_reel_templates.sql
-- Private reference analyses and render jobs. The app verifies the caller before
-- invoking the service-only queue functions; clients cannot mutate job state.
create table public.reel_templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  source_id text not null check (source_id ~ '^[A-Za-z0-9_-]{5,32}$'),
  source_url text not null check (source_url = 'https://www.instagram.com/reel/' || source_id || '/'),
  status text not null default 'queued' check (status in ('queued', 'processing', 'ready', 'failed')),
  attributes jsonb,
  error_code text,
  claim_token uuid,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, source_id),
  unique (id, owner_id),
  check ((status = 'ready') = (attributes is not null)),
  check ((status = 'failed') = (error_code is not null)),
  check ((status = 'processing') = (claim_token is not null and lease_until is not null))
);

-- An analysis reservation, not a charge. Billing can settle against this row in
-- the future; the MVP does not hold a balance or charge users.
create table public.analysis_credits (
  template_id uuid primary key,
  owner_id uuid not null,
  units integer not null default 1 check (units > 0),
  status text not null default 'reserved' check (status in ('reserved', 'consumed', 'released')),
  model_started_at timestamptz,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  foreign key (template_id, owner_id) references public.reel_templates (id, owner_id) on delete cascade
);

create table public.render_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  template_id uuid not null,
  request_hash text not null check (request_hash ~ '^[a-f0-9]{64}$'),
  input jsonb not null,
  status text not null default 'queued' check (status in ('queued', 'processing', 'ready', 'failed')),
  output_path text,
  error_code text,
  claim_token uuid,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (template_id, owner_id) references public.reel_templates (id, owner_id) on delete cascade,
  unique (template_id, request_hash),
  check ((status = 'ready') = (output_path is not null)),
  check ((status = 'failed') = (error_code is not null)),
  check ((status = 'processing') = (claim_token is not null and lease_until is not null))
);

create index reel_templates_owner_recent on public.reel_templates (owner_id, created_at desc);
create index reel_templates_queue on public.reel_templates (created_at) where status = 'queued';
create index render_jobs_owner_recent on public.render_jobs (owner_id, created_at desc);
create index render_jobs_queue on public.render_jobs (created_at) where status = 'queued';

alter table public.reel_templates enable row level security;
alter table public.analysis_credits enable row level security;
alter table public.render_jobs enable row level security;
revoke all on public.reel_templates, public.analysis_credits, public.render_jobs from public, anon, authenticated;
grant select on public.reel_templates, public.analysis_credits, public.render_jobs to authenticated;
grant select, insert, update, delete on public.reel_templates, public.analysis_credits, public.render_jobs to service_role;
create policy reel_templates_owner_read on public.reel_templates for select to authenticated using ((select auth.uid()) = owner_id);
create policy analysis_credits_owner_read on public.analysis_credits for select to authenticated using ((select auth.uid()) = owner_id);
create policy render_jobs_owner_read on public.render_jobs for select to authenticated using ((select auth.uid()) = owner_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reel-template-media', 'reel-template-media', false, 26214400, array['image/jpeg','image/png','image/webp','video/mp4'])
on conflict (id) do nothing;

create function public.enqueue_reel_analysis(p_owner uuid, p_source_id text, p_url text)
returns public.reel_templates language plpgsql set search_path = '' as $$
declare
  result public.reel_templates;
begin
  perform pg_advisory_xact_lock(hashtextextended('reel-analysis:' || p_owner::text, 0));
  select * into result from public.reel_templates where owner_id = p_owner and source_id = p_source_id;
  if found then return result; end if;

  if (select count(*) from public.reel_templates where owner_id = p_owner
      and created_at >= now() - interval '24 hours') >= 3 then
    raise exception using message = 'analysis_limit', errcode = 'P0001';
  end if;

  insert into public.reel_templates (owner_id, source_id, source_url)
    values (p_owner, p_source_id, p_url) returning * into result;
  insert into public.analysis_credits (template_id, owner_id) values (result.id, p_owner);
  return result;
end;
$$;

create function public.enqueue_reel_render(p_owner uuid, p_template uuid, p_hash text, p_input jsonb)
returns public.render_jobs language plpgsql set search_path = '' as $$
declare
  result public.render_jobs;
begin
  perform pg_advisory_xact_lock(hashtextextended('reel-render:' || p_owner::text, 0));
  select * into result from public.render_jobs where template_id = p_template and owner_id = p_owner and request_hash = p_hash;
  if found then return result; end if;

  if not exists (select 1 from public.reel_templates where id = p_template and owner_id = p_owner and status = 'ready') then
    raise exception using message = 'template_not_ready', errcode = 'P0001';
  end if;
  if (select count(*) from public.render_jobs where owner_id = p_owner
      and created_at >= now() - interval '24 hours') >= 12 then
    raise exception using message = 'render_limit', errcode = 'P0001';
  end if;

  insert into public.render_jobs (owner_id, template_id, request_hash, input)
    values (p_owner, p_template, p_hash, p_input) returning * into result;
  return result;
end;
$$;

create function public.claim_reel_job(p_kind text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  result jsonb;
begin
  if p_kind = 'analysis' then
    -- A crashed analysis is not re-run. If the model call already started, a
    -- retry could repeat the charge even when no response was saved.
    with expired as (
      update public.reel_templates set status = 'failed', error_code = 'worker_timeout',
        claim_token = null, lease_until = null, updated_at = now()
      where status = 'processing' and lease_until <= now() returning id
    )
    update public.analysis_credits c set
      status = case when c.model_started_at is null then 'released' else 'consumed' end,
      settled_at = now()
    from expired where c.template_id = expired.id;

    with next_job as (
      select id from public.reel_templates where status = 'queued'
      order by created_at, id limit 1 for update skip locked
    )
    update public.reel_templates t set status = 'processing', claim_token = gen_random_uuid(),
      lease_until = now() + interval '12 minutes', updated_at = now()
    from next_job where t.id = next_job.id returning to_jsonb(t) into result;
  elsif p_kind = 'render' then
    update public.render_jobs set status = 'failed', error_code = 'worker_timeout',
      claim_token = null, lease_until = null, updated_at = now()
    where status = 'processing' and lease_until <= now();

    with next_job as (
      select id from public.render_jobs where status = 'queued'
      order by created_at, id limit 1 for update skip locked
    )
    update public.render_jobs j set status = 'processing', claim_token = gen_random_uuid(),
      lease_until = now() + interval '12 minutes', updated_at = now()
    from next_job where j.id = next_job.id returning to_jsonb(j) into result;
  else
    raise exception 'unknown reel job kind';
  end if;
  return result;
end;
$$;

create function public.start_reel_model_call(p_id uuid, p_claim uuid)
returns boolean language plpgsql set search_path = '' as $$
begin
  perform 1 from public.reel_templates where id = p_id and claim_token = p_claim
    and status = 'processing' and lease_until > now() for update;
  if not found then return false; end if;

  update public.analysis_credits set model_started_at = now()
    where template_id = p_id and status = 'reserved' and model_started_at is null;
  return found;
end;
$$;

create function public.finish_reel_analysis(p_id uuid, p_claim uuid, p_attributes jsonb, p_error text)
returns boolean language plpgsql set search_path = '' as $$
begin
  update public.reel_templates set status = case when p_error is null then 'ready' else 'failed' end,
    attributes = p_attributes, error_code = p_error, claim_token = null, lease_until = null, updated_at = now()
    where id = p_id and claim_token = p_claim and status = 'processing' and lease_until > now();
  if not found then return false; end if;

  update public.analysis_credits set
    status = case when model_started_at is not null then 'consumed' else 'released' end,
    settled_at = now() where template_id = p_id;
  return true;
end;
$$;

create function public.finish_reel_render(p_id uuid, p_claim uuid, p_path text, p_error text)
returns boolean language plpgsql set search_path = '' as $$
begin
  update public.render_jobs set status = case when p_error is null then 'ready' else 'failed' end,
    output_path = p_path, error_code = p_error, claim_token = null, lease_until = null, updated_at = now()
    where id = p_id and claim_token = p_claim and status = 'processing' and lease_until > now();
  return found;
end;
$$;

revoke execute on function
  public.enqueue_reel_analysis(uuid, text, text), public.enqueue_reel_render(uuid, uuid, text, jsonb),
  public.claim_reel_job(text), public.start_reel_model_call(uuid, uuid),
  public.finish_reel_analysis(uuid, uuid, jsonb, text), public.finish_reel_render(uuid, uuid, text, text)
from public, anon, authenticated;
grant execute on function
  public.enqueue_reel_analysis(uuid, text, text), public.enqueue_reel_render(uuid, uuid, text, jsonb),
  public.claim_reel_job(text), public.start_reel_model_call(uuid, uuid),
  public.finish_reel_analysis(uuid, uuid, jsonb, text), public.finish_reel_render(uuid, uuid, text, text)
to service_role;

create table public.reel_uploads (
  path text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (starts_with(path, owner_id::text || '/inputs/'))
);
create index reel_uploads_owner_recent on public.reel_uploads (owner_id, created_at desc);
alter table public.reel_uploads enable row level security;
revoke all on public.reel_uploads from public, anon, authenticated;
grant select, insert, update, delete on public.reel_uploads to service_role;

create function public.reserve_reel_upload(p_owner uuid, p_path text)
returns void language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('reel-upload:' || p_owner::text, 0));
  if (select count(*) from public.reel_uploads where owner_id = p_owner
      and created_at >= now() - interval '24 hours') >= 24 then
    raise exception using message = 'upload_limit', errcode = 'P0001';
  end if;
  insert into public.reel_uploads (owner_id, path) values (p_owner, p_path);
end;
$$;
revoke execute on function public.reserve_reel_upload(uuid, text) from public, anon, authenticated;
grant execute on function public.reserve_reel_upload(uuid, text) to service_role;

-- 0054_reel_publication.sql
alter table public.render_jobs
  add column publish_token uuid,
  add column publish_until timestamptz;

create function public.claim_reel_publication(p_owner uuid, p_job uuid)
returns uuid language sql set search_path = '' as $$
  update public.render_jobs
  set publish_token = gen_random_uuid(), publish_until = now() + interval '90 seconds'
  where owner_id = p_owner and id = p_job and status = 'ready'
    and (publish_until is null or publish_until < now())
  returning publish_token;
$$;

create function public.release_reel_publication(p_owner uuid, p_job uuid, p_token uuid)
returns void language sql set search_path = '' as $$
  update public.render_jobs
  set publish_token = null, publish_until = null
  where owner_id = p_owner and id = p_job and publish_token = p_token;
$$;

revoke execute on function public.claim_reel_publication(uuid, uuid), public.release_reel_publication(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_reel_publication(uuid, uuid), public.release_reel_publication(uuid, uuid, uuid) to service_role;

-- 0055_reel_worker_status_and_upload.sql
alter table public.reel_templates
  add column source_upload_path text,
  alter column source_url drop not null,
  drop constraint reel_templates_source_id_check,
  drop constraint reel_templates_check,
  add constraint reel_templates_source_check check (
    (source_upload_path is null and source_url is not null and source_id ~ '^[A-Za-z0-9_-]{5,32}$'
      and source_url = 'https://www.instagram.com/reel/' || source_id || '/')
    or
    (source_upload_path is not null and source_url is null
      and source_id ~ '^upload:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
      and source_upload_path = owner_id::text || '/inputs/sources/' || substr(source_id, 8) || '.mp4')
  );

create table public.reel_worker_heartbeats (
  kind text primary key check (kind in ('analysis', 'render')),
  last_seen_at timestamptz not null
);

alter table public.reel_worker_heartbeats enable row level security;
revoke all on public.reel_worker_heartbeats from public, anon, authenticated;
grant select, insert, update on public.reel_worker_heartbeats to service_role;

create function public.record_reel_worker_ping(p_kinds text[])
returns void language sql set search_path = '' as $$
  insert into public.reel_worker_heartbeats (kind, last_seen_at)
  select distinct kind, statement_timestamp() from unnest(p_kinds) as kind
  on conflict (kind) do update set last_seen_at = greatest(reel_worker_heartbeats.last_seen_at, excluded.last_seen_at);
$$;

create function public.get_reel_studio_status(p_owner uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'worker', jsonb_build_object(
      'analysis', exists (select 1 from public.reel_worker_heartbeats where kind = 'analysis' and last_seen_at >= now() - interval '1 minute'),
      'render', exists (select 1 from public.reel_worker_heartbeats where kind = 'render' and last_seen_at >= now() - interval '1 minute')
    ),
    'remaining', jsonb_build_object(
      'analysis', greatest(0, 3 - (select count(*) from public.reel_templates where owner_id = p_owner and created_at >= now() - interval '24 hours')),
      'render', greatest(0, 12 - (select count(*) from public.render_jobs where owner_id = p_owner and created_at >= now() - interval '24 hours')),
      'upload', greatest(0, 24 - (select count(*) from public.reel_uploads where owner_id = p_owner and created_at >= now() - interval '24 hours'))
    )
  );
$$;

create function public.enqueue_reel_source(p_owner uuid, p_source_id text, p_url text, p_path text)
returns public.reel_templates language plpgsql set search_path = '' as $$
declare
  result public.reel_templates;
begin
  perform pg_advisory_xact_lock(hashtextextended('reel-analysis:' || p_owner::text, 0));
  select * into result from public.reel_templates where owner_id = p_owner and source_id = p_source_id;
  if found then return result; end if;

  if p_path is not null and not exists (
    select 1 from public.reel_uploads where owner_id = p_owner and path = p_path
  ) then
    raise exception using message = 'invalid_source_upload', errcode = 'P0001';
  end if;
  if (select count(*) from public.reel_templates where owner_id = p_owner
      and created_at >= now() - interval '24 hours') >= 3 then
    raise exception using message = 'analysis_limit', errcode = 'P0001';
  end if;

  insert into public.reel_templates (owner_id, source_id, source_url, source_upload_path)
    values (p_owner, p_source_id, p_url, p_path) returning * into result;
  insert into public.analysis_credits (template_id, owner_id) values (result.id, p_owner);
  return result;
end;
$$;

create or replace function public.enqueue_reel_analysis(p_owner uuid, p_source_id text, p_url text)
returns public.reel_templates language sql set search_path = '' as $$
  select public.enqueue_reel_source(p_owner, p_source_id, p_url, null);
$$;

create function public.enqueue_reel_upload_analysis(p_owner uuid, p_path text)
returns public.reel_templates language sql set search_path = '' as $$
  select public.enqueue_reel_source(p_owner, 'upload:' || split_part(split_part(p_path, '/', 4), '.', 1), null, p_path);
$$;

revoke execute on function public.record_reel_worker_ping(text[]), public.get_reel_studio_status(uuid),
  public.enqueue_reel_source(uuid, text, text, text), public.enqueue_reel_upload_analysis(uuid, text) from public, anon, authenticated;
grant execute on function public.record_reel_worker_ping(text[]), public.get_reel_studio_status(uuid),
  public.enqueue_reel_source(uuid, text, text, text), public.enqueue_reel_upload_analysis(uuid, text) to service_role;

commit;
