-- Grants and RLS for the four application roles.
-- Do not add broad "using (true)" policies: PostgreSQL combines permissive
-- policies with OR, so one legacy open policy would bypass these restrictions.

revoke all on all functions in schema private from public, anon;
grant usage on schema public to authenticated;
grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;

-- Remove policies from the legacy open-access schema if this script is ever
-- applied to a database where the old baseline was installed.
drop policy if exists "visitors read profiles" on public.profiles;
drop policy if exists "own profile insert" on public.profiles;
drop policy if exists "own profile update" on public.profiles;
drop policy if exists "visitors read brands" on public.brands;
drop policy if exists "visitors add brands" on public.brands;
drop policy if exists "visitors rename brands" on public.brands;
drop policy if exists "visitors read videos" on public.videos;
drop policy if exists "visitors add videos" on public.videos;
drop policy if exists "visitors update videos" on public.videos;
drop policy if exists "visitors delete videos" on public.videos;
drop policy if exists "visitors read versions" on public.video_versions;
drop policy if exists "visitors add versions" on public.video_versions;
drop policy if exists "visitors update versions" on public.video_versions;
drop policy if exists "visitors delete versions" on public.video_versions;
drop policy if exists "visitors read comments" on public.comments;
drop policy if exists "visitors write own comments" on public.comments;
drop policy if exists "visitors update comments" on public.comments;
drop policy if exists "visitors delete comments" on public.comments;
drop policy if exists "visitors read approvals" on public.approvals;
drop policy if exists "own approval" on public.approvals;
drop policy if exists "remove own approval" on public.approvals;
drop policy if exists "visitors remove approvals" on public.approvals;
drop policy if exists "visitors read media" on storage.objects;
drop policy if exists "visitors upload media" on storage.objects;
drop policy if exists "visitors update media" on storage.objects;
drop policy if exists "visitors delete media" on storage.objects;

-- API privileges. RLS below supplies the row-level boundary.
grant select, delete on public.agencies to authenticated;
grant insert (name), update (name) on public.agencies to authenticated;
grant select, delete on public.workspaces to authenticated;
grant insert (agency_id, name), update (name) on public.workspaces to authenticated;
grant select, insert (id, full_name, avatar_url), update (full_name, avatar_url)
  on public.profiles to authenticated;
grant select, delete on public.platform_admins to authenticated;
grant insert (user_id) on public.platform_admins to authenticated;
grant select, delete on public.agency_members to authenticated;
grant insert (agency_id, user_id, role) on public.agency_members to authenticated;
grant update (role) on public.agency_members to authenticated;
grant select (id, agency_id, name, created_by, created_at, updated_at)
  on public.brands to authenticated;
grant insert (agency_id, name, created_by) on public.brands to authenticated;
grant update (name) on public.brands to authenticated;
grant delete on public.brands to authenticated;
grant select, delete on public.brand_members to authenticated;
grant insert (agency_id, brand_id, user_id) on public.brand_members to authenticated;
grant select, delete on public.videos to authenticated;
grant insert (agency_id, brand_id, workspace_id, campaign, title, status, aspect, due_at, regen_state, created_by)
  on public.videos to authenticated;
grant update (brand_id, workspace_id, campaign, title, status, aspect, due_at, regen_state)
  on public.videos to authenticated;
grant select, delete on public.video_versions to authenticated;
grant insert (video_id, number, storage_path, thumb_path, duration, width, height, size_bytes, note, subtitle_state, uploaded_by)
  on public.video_versions to authenticated;
grant update (resolved) on public.comments to authenticated;
grant select, insert, delete on public.comments to authenticated;
grant select, delete on public.approvals to authenticated;
grant insert (video_id, version, user_id) on public.approvals to authenticated;
grant select (brand_id, style, updated_by, created_at, updated_at) on public.brand_styles to authenticated;
grant insert (brand_id, style) on public.brand_styles to authenticated;
grant update (style) on public.brand_styles to authenticated;
grant delete on public.brand_styles to authenticated;
grant select on public.brand_style_versions to authenticated;
grant select, insert, update, delete on public.glossary_terms to authenticated;
grant select, insert, update, delete on public.corrections to authenticated;
grant select, insert, update, delete on public.prompt_rules to authenticated;
grant select on public.prompt_rule_versions to authenticated;
grant select on public.pipeline_runs to authenticated;
grant select on public.llm_calls to authenticated;
grant select on public.llm_quota_du_jour, public.commentaires_par_video to authenticated;
grant usage, select on all sequences in schema public to authenticated;

revoke all on storage.objects from anon;
grant select, insert, update, delete on storage.objects to authenticated;
grant usage on schema storage to authenticated, service_role;
grant select on storage.buckets to authenticated;
grant all privileges on storage.objects, storage.buckets to service_role;
revoke all on storage.buckets from anon;

grant execute on function public.restore_brand_style(uuid, integer) to authenticated;
grant execute on function public.restore_prompt_rule(bigint, integer) to authenticated;

-- Platform scope.
create policy platform_admins_read on public.platform_admins
for select to authenticated using (private.is_platform_admin());
create policy platform_admins_add on public.platform_admins
for insert to authenticated with check (private.is_platform_admin());
create policy platform_admins_remove on public.platform_admins
for delete to authenticated using (private.is_platform_admin());

create policy agencies_read on public.agencies
for select to authenticated using (private.can_access_agency(id));
create policy agencies_manage on public.agencies
for all to authenticated
using (private.is_platform_admin())
with check (private.is_platform_admin());

-- Workspaces are internal scopes, not client/brand records.
create policy workspaces_read on public.workspaces
for select to authenticated using (private.can_access_workspace(id));
create policy workspaces_add on public.workspaces
for insert to authenticated with check (private.is_agency_admin(agency_id));
create policy workspaces_update on public.workspaces
for update to authenticated
using (private.can_manage_workspace(id))
with check (private.can_manage_workspace(id));
create policy workspaces_remove on public.workspaces
for delete to authenticated using (private.can_manage_workspace(id));

-- Profiles contain display data only; no role is stored in user-editable metadata.
create policy profiles_read on public.profiles
for select to authenticated using (private.can_view_profile(id));
create policy profiles_add_self on public.profiles
for insert to authenticated with check (id = (select auth.uid()));
create policy profiles_update on public.profiles
for update to authenticated
using (id = (select auth.uid()) or private.is_platform_admin())
with check (id = (select auth.uid()) or private.is_platform_admin());

-- Agency admins manage their own editors. Only a platform admin can grant the
-- agency-admin role, preventing an agency admin from promoting a teammate.
create policy agency_members_read on public.agency_members
for select to authenticated
using (user_id = (select auth.uid()) or private.is_agency_admin(agency_id));
create policy agency_members_add on public.agency_members
for insert to authenticated
with check (
  private.is_platform_admin()
  or (private.is_agency_admin(agency_id) and role = 'monteur')
);
create policy agency_members_update on public.agency_members
for update to authenticated
using (
  private.is_platform_admin()
  or (role = 'monteur' and private.is_agency_admin(agency_id))
)
with check (
  private.is_platform_admin()
  or (role = 'monteur' and private.is_agency_admin(agency_id))
);
create policy agency_members_remove on public.agency_members
for delete to authenticated
using (
  private.is_platform_admin()
  or (role = 'monteur' and private.is_agency_admin(agency_id))
);

-- A client can see its own brand record but not its private style columns.
create policy brands_read on public.brands
for select to authenticated using (private.can_access_brand(id));
create policy brands_add on public.brands
for insert to authenticated
with check (
  private.can_access_agency(agency_id)
  and created_by = (select auth.uid())
);
create policy brands_update on public.brands
for update to authenticated
using (private.can_manage_brand(id))
with check (private.can_manage_brand(id));
create policy brands_remove on public.brands
for delete to authenticated
using (private.is_agency_admin(agency_id));

create policy brand_members_read on public.brand_members
for select to authenticated
using (
  user_id = (select auth.uid())
  or private.is_agency_admin(agency_id)
);
create policy brand_members_add on public.brand_members
for insert to authenticated
with check (private.is_agency_admin(agency_id));
create policy brand_members_remove on public.brand_members
for delete to authenticated
using (private.is_agency_admin(agency_id));

create policy brand_styles_read on public.brand_styles
for select to authenticated
using (private.can_manage_brand(brand_id));
create policy brand_styles_add on public.brand_styles
for insert to authenticated
with check (
  private.can_manage_brand(brand_id)
  and (updated_by is null or updated_by = (select auth.uid()))
);
create policy brand_styles_update on public.brand_styles
for update to authenticated
using (private.can_manage_brand(brand_id))
with check (private.can_manage_brand(brand_id));
create policy brand_styles_remove on public.brand_styles
for delete to authenticated
using (
  exists (
    select 1
      from public.brands b
     where b.id = public.brand_styles.brand_id
       and private.is_agency_admin(b.agency_id)
  )
);
create policy brand_style_versions_team_read on public.brand_style_versions
for select to authenticated
using (private.can_manage_brand(brand_id));
create policy glossary_terms_team on public.glossary_terms
for all to authenticated
using (private.can_manage_brand(brand_id))
with check (private.can_manage_brand(brand_id));

-- Team members can process videos within their agency/workspace. Client users
-- can only read videos whose brand they belong to.
create policy videos_read on public.videos
for select to authenticated using (private.can_access_video(id));
create policy videos_add on public.videos
for insert to authenticated
with check (
  private.can_access_workspace(workspace_id)
  and private.can_manage_brand(brand_id)
  and created_by = (select auth.uid())
);
create policy videos_update on public.videos
for update to authenticated
using (private.can_manage_video(id))
with check (
  private.can_access_workspace(workspace_id)
  and private.can_manage_brand(brand_id)
);
create policy videos_remove on public.videos
for delete to authenticated using (private.can_admin_video(id));

create policy video_versions_read on public.video_versions
for select to authenticated
using (private.can_access_video(video_id));
create policy video_versions_add on public.video_versions
for insert to authenticated
with check (
  private.can_manage_video(video_id)
  and uploaded_by = (select auth.uid())
);
create policy video_versions_remove on public.video_versions
for delete to authenticated
using (private.can_admin_video(video_id));

create policy comments_read on public.comments
for select to authenticated using (private.can_access_video(video_id));
create policy comments_add on public.comments
for insert to authenticated
with check (
  private.can_access_video(video_id)
  and author_id = (select auth.uid())
);
create policy comments_resolve on public.comments
for update to authenticated
using (private.can_manage_video(video_id))
with check (private.can_manage_video(video_id));
create policy comments_remove on public.comments
for delete to authenticated
using (private.can_admin_video(video_id));

-- Client users cannot view or create final approvals.
create policy approvals_team_read on public.approvals
for select to authenticated using (private.can_manage_video(video_id));
create policy approvals_team_add on public.approvals
for insert to authenticated
with check (
  private.can_manage_video(video_id)
  and user_id = (select auth.uid())
);
create policy approvals_team_remove on public.approvals
for delete to authenticated
using (
  private.can_manage_video(video_id)
  and (user_id = (select auth.uid()) or private.can_admin_video(video_id))
);

create policy corrections_team on public.corrections
for all to authenticated
using (private.can_manage_brand(brand_id))
with check (
  private.can_manage_brand(brand_id)
  and (author_id is null or author_id = (select auth.uid()))
  and (video_id is null or private.can_manage_video(video_id))
);
create policy prompt_rules_team on public.prompt_rules
for all to authenticated
using (private.can_manage_brand(brand_id))
with check (private.can_manage_brand(brand_id));
create policy prompt_rule_versions_team_read on public.prompt_rule_versions
for select to authenticated
using (
  exists (
    select 1
      from public.prompt_rules r
     where r.id = rule_id and private.can_manage_brand(r.brand_id)
  )
);
create policy pipeline_runs_team_read on public.pipeline_runs
for select to authenticated
using (private.can_manage_video(video_id));
create policy llm_calls_admin_read on public.llm_calls
for select to authenticated
using (
  (video_id is null and private.is_platform_admin())
  or (video_id is not null and private.can_admin_video(video_id))
);

-- Storage paths must exactly match a registered video version before upload.
-- Create the video_versions row first; clients can read media for their brand,
-- while only agency staff can upload and only agency admins can delete.
create policy video_media_read on storage.objects
for select to authenticated
using (private.can_read_video_object(bucket_id, name));
create policy video_media_add on storage.objects
for insert to authenticated
with check (private.can_upload_video_object(bucket_id, name));
create policy video_media_update on storage.objects
for update to authenticated
using (private.can_upload_video_object(bucket_id, name))
with check (private.can_upload_video_object(bucket_id, name));
create policy video_media_remove on storage.objects
for delete to authenticated
using (private.can_delete_video_object(bucket_id, name));
