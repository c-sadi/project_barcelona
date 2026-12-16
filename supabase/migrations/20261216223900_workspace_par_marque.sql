-- One workspace per brand. The legacy open_access.sql is not executed here;
-- only its initial brand list is reused.
begin;

alter table public.brands
  add column if not exists workspace_id uuid;

do $$
begin
  if (select count(*) from public.agencies where lower(name) = 'capt') <> 1 then
    raise exception 'Expected exactly one Capt agency before migrating brands to workspaces';
  end if;
end;
$$;

-- Preserve the existing test pair without renaming either record.
update public.brands b
   set workspace_id = w.id
  from public.workspaces w
 where lower(b.name) = 'marque_test'
   and lower(w.name) = 'workspace principal'
   and b.agency_id = w.agency_id
   and b.workspace_id is null;

-- Brands seeded by the legacy project.
insert into public.brands (agency_id, name)
select a.id, seed.name
  from public.agencies a
 cross join (
   values
     ('Avi Bitton'),
     ('CGI'),
     ('Crit'),
     ('EDHEC'),
     ('Elije'),
     ('ESARC'),
     ('Forvis Mazars'),
     ('HETIC'),
     ('IFA')
 ) as seed(name)
 where lower(a.name) = 'capt'
   and not exists (
     select 1
       from public.brands b
      where b.agency_id = a.id
        and lower(b.name) = lower(seed.name)
   );

-- Create a matching workspace for every brand that has not already been linked.
insert into public.workspaces (agency_id, name)
select b.agency_id, b.name
  from public.brands b
 where b.workspace_id is null
   and not exists (
     select 1
       from public.workspaces w
      where w.agency_id = b.agency_id
        and lower(w.name) = lower(b.name)
   );

do $$
begin
  if exists (
    select b.id
      from public.brands b
      join public.workspaces w
        on w.agency_id = b.agency_id
       and lower(w.name) = lower(b.name)
     where b.workspace_id is null
     group by b.id
    having count(*) > 1
  ) then
    raise exception 'A brand matches multiple workspaces; resolve the ambiguity before retrying';
  end if;
end;
$$;

update public.brands b
   set workspace_id = w.id
  from public.workspaces w
 where b.workspace_id is null
   and w.agency_id = b.agency_id
   and lower(w.name) = lower(b.name);

do $$
begin
  if exists (select 1 from public.brands where workspace_id is null) then
    raise exception 'Every brand must be linked to a workspace before this migration can continue';
  end if;

  if exists (
    select 1
      from public.workspaces w
     where not exists (
       select 1 from public.brands b where b.workspace_id = w.id
     )
  ) then
    raise exception 'Unlinked workspaces exist; link them to brands before this migration can continue';
  end if;
end;
$$;

-- Keep existing videos within the single workspace of their brand.
update public.videos v
   set workspace_id = b.workspace_id
  from public.brands b
 where v.brand_id = b.id
   and v.agency_id = b.agency_id
   and v.workspace_id is distinct from b.workspace_id;

alter table public.brands
  alter column workspace_id set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.brands'::regclass
       and conname = 'brands_workspace_id_key'
  ) then
    alter table public.brands
      add constraint brands_workspace_id_key unique (workspace_id);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.brands'::regclass
       and conname = 'brands_workspace_agency_fkey'
  ) then
    alter table public.brands
      add constraint brands_workspace_agency_fkey
      foreign key (workspace_id, agency_id)
      references public.workspaces (id, agency_id)
      on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.brands'::regclass
       and conname = 'brands_id_workspace_agency_key'
  ) then
    alter table public.brands
      add constraint brands_id_workspace_agency_key
      unique (id, workspace_id, agency_id);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.videos'::regclass
       and conname = 'videos_brand_workspace_agency_fkey'
  ) then
    alter table public.videos
      add constraint videos_brand_workspace_agency_fkey
      foreign key (brand_id, workspace_id, agency_id)
      references public.brands (id, workspace_id, agency_id)
      on delete restrict;
  end if;
end;
$$;

grant select (workspace_id) on public.brands to authenticated;
grant insert (workspace_id) on public.brands to authenticated;

drop policy if exists workspaces_read on public.workspaces;
create policy workspaces_read on public.workspaces
for select to authenticated
using (
  private.can_access_workspace(id)
  or exists (
    select 1
      from public.brands b
      join public.brand_members bm on bm.brand_id = b.id
     where b.workspace_id = public.workspaces.id
       and bm.user_id = (select auth.uid())
  )
);

commit;
