-- Giai đoạn chỉ xác thực Admin. CHỈ chạy trong dự án Supabase tương ứng.
-- Không chạy schema.sql cũ và không tạo/chuyển bất kỳ bảng học sinh/điểm nào.
-- Yêu cầu bảng public.profiles có id UUID và role, id = auth.users.id.
begin;
alter table public.profiles enable row level security;
grant select on public.profiles to authenticated;
revoke insert,update,delete on public.profiles from anon,authenticated;
revoke all on public.profiles from anon;
drop policy if exists auth_phase1_read_own_profile on public.profiles;
create policy auth_phase1_read_own_profile on public.profiles
for select to authenticated using(id=auth.uid());

-- Bảo vệ cả trường hợp một RPC SECURITY DEFINER đã có quyền ghi profiles.
-- Không tin role gửi từ trình duyệt. Chủ dự án vẫn sửa bằng SQL Editor/server.
create or replace function public.auth_phase1_block_profile_writes()
returns trigger language plpgsql security definer set search_path=public,pg_temp
as $$begin
 if coalesce(auth.role(),'') in ('authenticated','anon') then
  raise exception 'Website auth phase 1 cannot create, delete or change profiles/roles';
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end$$;
revoke execute on function public.auth_phase1_block_profile_writes() from public,anon,authenticated;
drop trigger if exists auth_phase1_profiles_read_only on public.profiles;
create trigger auth_phase1_profiles_read_only before insert or update or delete
on public.profiles for each row execute function public.auth_phase1_block_profile_writes();
commit;
