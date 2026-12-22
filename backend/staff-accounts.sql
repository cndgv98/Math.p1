-- Chạy trên Supabase sau khi xem xét. Chỉ mở rộng profiles và API cấp tài khoản.
-- Không tạo/chuyển bảng lớp, học sinh, điểm; không đổi Admin/UID đang có.
begin;
alter table public.profiles add column if not exists name text not null default '';
alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists active boolean not null default true;
alter table public.profiles enable row level security;
revoke all privileges on public.profiles from public, anon, authenticated;
grant select on public.profiles to authenticated, service_role;
drop policy if exists staff_read_own_profile on public.profiles;
create policy staff_read_own_profile on public.profiles for select to authenticated using(id=auth.uid());
drop policy if exists staff_profile_scope on public.profiles;
create policy staff_profile_scope on public.profiles as restrictive for select to authenticated using(id=auth.uid());

create or replace function public.staff_accounts_ready() returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Server only';end if;
 perform id,name,email,role,active from public.profiles limit 0;
 return true;
end$$;

create or replace function public.staff_account_profile_create(p_uid uuid,p_email text,p_name text,p_role text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare verified_email text;v_role public.profiles.role%type;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Server only';end if;
 if p_role not in ('admin','teacher') or length(trim(p_name))=0 or length(p_name)>150 then raise exception 'Invalid staff data';end if;
 select email into verified_email from auth.users where id=p_uid;
 if verified_email is null or lower(verified_email)<>lower(trim(p_email)) then raise exception 'UID/email mismatch';end if;
 if exists(select 1 from public.profiles where id=p_uid) then raise exception 'Profile exists; never overwrite';end if;
 v_role:=p_role;
 insert into public.profiles(id,name,email,role,active) values(p_uid,trim(p_name),lower(trim(p_email)),v_role,true);
end$$;
revoke execute on function public.staff_accounts_ready(),public.staff_account_profile_create(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.staff_accounts_ready(),public.staff_account_profile_create(uuid,text,text,text) to service_role;
-- Giữ chặn ghi trực tiếp từ JWT người dùng, kể cả qua RPC cũ.
create or replace function public.staff_profiles_no_browser_writes() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$begin
 if coalesce(auth.role(),'') in ('authenticated','anon') then raise exception 'Staff profiles can only be created by trusted server';end if;
 if tg_op='DELETE' then return old;end if;return new;
end$$;
revoke execute on function public.staff_profiles_no_browser_writes() from public,anon,authenticated;
drop trigger if exists staff_no_browser_writes on public.profiles;
create trigger staff_no_browser_writes before insert or update or delete on public.profiles for each row execute function public.staff_profiles_no_browser_writes();
commit;
