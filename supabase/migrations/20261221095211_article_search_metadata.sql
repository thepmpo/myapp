alter table public.articles
  add column slug text,
  add column updated_at timestamptz;

create function public.article_slug_from_title(p_title text)
returns text
language sql immutable strict set search_path = ''
as $$
  select trim(both '-' from regexp_replace(
    regexp_replace(regexp_replace(lower(normalize(p_title)), '[^[:alnum:][:space:]-]', '', 'g'),
      '[[:space:]]+', '-', 'g'), '-+', '-', 'g'));
$$;

revoke execute on function public.article_slug_from_title(text) from public, anon;
grant execute on function public.article_slug_from_title(text) to authenticated, service_role;

-- Freeze existing URLs and leave unknown historical revision dates unset.
update public.articles
set slug = id::text || coalesce('-' || nullif(public.article_slug_from_title(title), ''), '');

alter table public.articles
  alter column slug set not null,
  add constraint articles_slug_key unique (slug);

create function public.set_article_search_fields()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  base_slug text;
  suffix integer := 1;
begin
  if tg_op = 'UPDATE' then
    new.slug := old.slug;
    if row(new.title, new.content, new.category, new.image_url, new.subcategory_id, new.author, new.author_id)
       is distinct from row(old.title, old.content, old.category, old.image_url, old.subcategory_id, old.author, old.author_id) then
      new.updated_at := statement_timestamp();
    else
      new.updated_at := old.updated_at;
    end if;
    return new;
  end if;

  base_slug := coalesce(nullif(rtrim(left(public.article_slug_from_title(new.title), 100), '-'), ''), 'insight');
  if base_slug in ('ai', 'product', 'trend') or base_slug ~ '^[0-9]+(-|$)' then
    base_slug := 'insight-' || base_slug;
  end if;

  -- Route segments are unique even when two editors publish like-titled articles together.
  perform pg_advisory_xact_lock(72145, 1);
  new.slug := base_slug;
  while exists (select 1 from public.articles where slug = new.slug) loop
    suffix := suffix + 1;
    new.slug := base_slug || '-' || suffix;
  end loop;
  new.updated_at := new.created_at;
  return new;
end;
$$;

create trigger set_article_search_fields
before insert or update on public.articles
for each row execute function public.set_article_search_fields();
