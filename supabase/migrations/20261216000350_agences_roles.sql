-- Authorization helpers shared by the RLS policies.
-- SECURITY DEFINER functions use an empty search_path and fully qualified names.

create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.platform_admins p
     where p.user_id = (select auth.uid())
  );
$$;

create or replace function private.can_access_agency(p_agency_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_platform_admin()
      or exists (
        select 1
          from public.agency_members m
         where m.agency_id = p_agency_id
           and m.user_id = (select auth.uid())
      );
$$;

create or replace function private.is_agency_admin(p_agency_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_platform_admin()
      or exists (
        select 1
          from public.agency_members m
         where m.agency_id = p_agency_id
           and m.user_id = (select auth.uid())
           and m.role = 'admin'
      );
$$;

create or replace function private.can_access_workspace(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_platform_admin()
      or exists (
        select 1
          from public.workspaces w
          join public.agency_members m on m.agency_id = w.agency_id
         where w.id = p_workspace_id
           and m.user_id = (select auth.uid())
           and m.role in ('admin', 'monteur')
      );
$$;

create or replace function private.can_manage_workspace(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.workspaces w
     where w.id = p_workspace_id
       and private.is_agency_admin(w.agency_id)
  );
$$;

create or replace function private.can_access_brand(p_brand_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.brands b
     where b.id = p_brand_id
       and (
         private.can_access_agency(b.agency_id)
         or exists (
           select 1
             from public.brand_members bm
            where bm.brand_id = b.id
              and bm.user_id = (select auth.uid())
         )
       )
  );
$$;

create or replace function private.can_manage_brand(p_brand_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.brands b
     where b.id = p_brand_id
       and private.can_access_agency(b.agency_id)
  );
$$;

create or replace function private.can_access_video(p_video_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.videos v
     where v.id = p_video_id
       and (
         private.can_access_workspace(v.workspace_id)
         or exists (
           select 1
             from public.brand_members bm
            where bm.brand_id = v.brand_id
              and bm.user_id = (select auth.uid())
         )
       )
  );
$$;

create or replace function private.can_manage_video(p_video_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.videos v
     where v.id = p_video_id
       and private.can_access_workspace(v.workspace_id)
  );
$$;

create or replace function private.can_admin_video(p_video_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.videos v
     where v.id = p_video_id
       and private.is_agency_admin(v.agency_id)
  );
$$;

create or replace function private.can_view_profile(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id = (select auth.uid())
      or private.is_platform_admin()
      or exists (
        select 1
          from public.agency_members mine
          join public.agency_members other on other.agency_id = mine.agency_id
         where mine.user_id = (select auth.uid())
           and other.user_id = p_user_id
      )
      or exists (
        select 1
          from public.brand_members mine
          join public.brand_members other on other.brand_id = mine.brand_id
         where mine.user_id = (select auth.uid())
           and other.user_id = p_user_id
      )
      or exists (
        select 1
          from public.agency_members team
          join public.brand_members client on client.agency_id = team.agency_id
         where team.user_id = (select auth.uid())
           and client.user_id = p_user_id
      )
      or exists (
        select 1
          from public.brand_members client
          join public.agency_members team on team.agency_id = client.agency_id
         where client.user_id = (select auth.uid())
           and team.user_id = p_user_id
      );
$$;

create or replace function private.can_read_video_object(p_bucket_id text, p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.video_versions vv
     where (
       (p_bucket_id = 'videos' and vv.storage_path = p_object_name)
       or (p_bucket_id = 'thumbnails' and vv.thumb_path = p_object_name)
     )
       and private.can_access_video(vv.video_id)
  );
$$;

create or replace function private.can_upload_video_object(p_bucket_id text, p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.video_versions vv
     where (
       (p_bucket_id = 'videos' and vv.storage_path = p_object_name)
       or (p_bucket_id = 'thumbnails' and vv.thumb_path = p_object_name)
     )
       and private.can_manage_video(vv.video_id)
  );
$$;

create or replace function private.can_delete_video_object(p_bucket_id text, p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.video_versions vv
     where (
       (p_bucket_id = 'videos' and vv.storage_path = p_object_name)
       or (p_bucket_id = 'thumbnails' and vv.thumb_path = p_object_name)
     )
       and private.can_admin_video(vv.video_id)
  );
$$;

revoke all on all functions in schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.is_platform_admin() to authenticated;
grant execute on function private.can_access_agency(uuid) to authenticated;
grant execute on function private.is_agency_admin(uuid) to authenticated;
grant execute on function private.can_access_workspace(uuid) to authenticated;
grant execute on function private.can_manage_workspace(uuid) to authenticated;
grant execute on function private.can_access_brand(uuid) to authenticated;
grant execute on function private.can_manage_brand(uuid) to authenticated;
grant execute on function private.can_access_video(uuid) to authenticated;
grant execute on function private.can_manage_video(uuid) to authenticated;
grant execute on function private.can_admin_video(uuid) to authenticated;
grant execute on function private.can_view_profile(uuid) to authenticated;
grant execute on function private.can_read_video_object(text, text) to authenticated;
grant execute on function private.can_upload_video_object(text, text) to authenticated;
grant execute on function private.can_delete_video_object(text, text) to authenticated;
