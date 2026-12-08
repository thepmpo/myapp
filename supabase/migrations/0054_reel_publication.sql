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
