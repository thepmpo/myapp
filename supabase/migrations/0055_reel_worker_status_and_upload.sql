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
