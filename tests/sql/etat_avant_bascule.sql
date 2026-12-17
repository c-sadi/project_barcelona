-- Reproduit en local l'état de la base en ligne juste avant la bascule (mêmes rôles, mêmes marques,
-- une vidéo avec ses fichiers), sans aucune donnée personnelle réelle. Lancé par rejouer.sh.
\set ON_ERROR_STOP on
insert into auth.users (id, email) values
  ('0c25a45b-0000-4000-8000-000000000001', 'admin@test.com'),
  ('110c57fd-0000-4000-8000-000000000002', 'monteur@test.com'),
  ('ac36b782-0000-4000-8000-000000000003', 'client@test.com'),
  ('f075aca1-0000-4000-8000-000000000004', 'oncue@test.com');
update public.profiles set full_name = 'Brou' where id = '0c25a45b-0000-4000-8000-000000000001';
update public.profiles set full_name = 'Ange' where id = 'f075aca1-0000-4000-8000-000000000004';
insert into public.platform_admins (user_id) values ('f075aca1-0000-4000-8000-000000000004');
insert into public.agency_members (agency_id, user_id, role)
select id, '0c25a45b-0000-4000-8000-000000000001', 'admin' from public.agencies where lower(name) = 'capt';
insert into public.agency_members (agency_id, user_id, role)
select id, '110c57fd-0000-4000-8000-000000000002', 'monteur' from public.agencies where lower(name) = 'capt';
insert into public.workspaces (agency_id, name) select id, 'Workspace principal' from public.agencies where lower(name) = 'capt';
insert into public.brands (id, agency_id, workspace_id, name)
select '91083df3-0000-4000-8000-000000000005', w.agency_id, w.id, 'Marque_test'
  from public.workspaces w where w.name = 'Workspace principal';
insert into public.brand_members (agency_id, brand_id, user_id)
select agency_id, id, 'ac36b782-0000-4000-8000-000000000003' from public.brands where name = 'Marque_test';
insert into public.videos (id, agency_id, brand_id, workspace_id, title, status, created_by)
select '77e8bf2f-0000-4000-8000-000000000006', agency_id, id, workspace_id, 'Video Usecase', 'to_subtitle',
       'f075aca1-0000-4000-8000-000000000004'
  from public.brands where name = 'Marque_test';
insert into public.video_versions (id, video_id, number, storage_path, thumb_path)
values ('77e8bf2f-0000-4000-8000-000000000007', '77e8bf2f-0000-4000-8000-000000000006', 1,
        '77e8bf2f-0000-4000-8000-000000000006/v1-1797513584374.mp4',
        '77e8bf2f-0000-4000-8000-000000000006/v1-1797513584374.jpg');
insert into storage.objects (bucket_id, name, metadata) values
  ('videos', '77e8bf2f-0000-4000-8000-000000000006/v1-1797513584374.mp4', '{"size": 1000000}'),
  ('thumbnails', '77e8bf2f-0000-4000-8000-000000000006/v1-1797513584374.jpg', '{"size": 20000}');
