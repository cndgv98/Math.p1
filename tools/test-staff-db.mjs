import fs from 'node:fs';import assert from 'node:assert/strict';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const pg=new PGlite();const admin='cee8bf04-fe94-451e-a908-3a0ca2ad4900',teacher='00000000-0000-4000-8000-000000000002';
try{
 await pg.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;
 create table auth.users(id uuid primary key,email text);
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create function auth.role() returns text language sql as $$select current_setting('request.jwt.claim.role',true)$$;
 grant usage on schema public,auth to anon,authenticated,service_role;
 insert into auth.users values('${admin}','admin@example.test'),('${teacher}','teacher@example.test');
 create table public.profiles(id uuid primary key references auth.users(id),role text not null);
 insert into public.profiles values('${admin}','admin');`);
 await pg.exec(fs.readFileSync(new URL('../backend/auth-only-profiles.sql',import.meta.url),'utf8'));
 // Reproduce existing table grants before applying the account migration.
 await pg.exec('grant all on public.profiles to authenticated');
 const migration=fs.readFileSync(new URL('../backend/staff-accounts.sql',import.meta.url),'utf8');
 await pg.exec(migration);
 await pg.exec(migration);
 const before=(await pg.query('select * from profiles where id=$1',[admin])).rows[0];
 await pg.exec(`select set_config('request.jwt.claim.role','authenticated',false);select set_config('request.jwt.claim.sub','${admin}',false);set role authenticated;`);
 assert.equal((await pg.query('select * from profiles')).rows.length,1);
 assert.equal((await pg.query("select has_table_privilege(current_user,'public.profiles','truncate') as allowed")).rows[0].allowed,false);
 for(const sql of ["update profiles set role='teacher'",`select staff_account_profile_create('${teacher}','teacher@example.test','GV','teacher')`]){let denied=false;try{await pg.exec(sql)}catch{denied=true}assert(denied)}
 await pg.exec("reset role;select set_config('request.jwt.claim.role','service_role',false);select set_config('request.jwt.claim.sub','',false);set role service_role;");
 assert.equal((await pg.query('select staff_accounts_ready() ready')).rows[0].ready,true);
 await pg.query('select staff_account_profile_create($1,$2,$3,$4)',[teacher,'teacher@example.test','GV thử','teacher']);
 assert.equal((await pg.query('select role from profiles where id=$1',[teacher])).rows[0].role,'teacher');
 const secondAdmin='00000000-0000-4000-8000-000000000003';
 await pg.exec('reset role');
 await pg.query('insert into auth.users values($1,$2)',[secondAdmin,'second@example.test']);
 await pg.exec('set role service_role');
 await pg.query('select staff_account_profile_create($1,$2,$3,$4)',[secondAdmin,'second@example.test','Admin bổ sung','admin']);
 assert.equal((await pg.query('select role from profiles where id=$1',[secondAdmin])).rows[0].role,'admin');
 let overwrite=false;try{await pg.query('select staff_account_profile_create($1,$2,$3,$4)',[admin,'admin@example.test','Different','teacher'])}catch{overwrite=true}assert(overwrite);
 assert.deepEqual((await pg.query('select * from profiles where id=$1',[admin])).rows[0],before);
 await pg.exec(`reset role;select set_config('request.jwt.claim.role','authenticated',false);select set_config('request.jwt.claim.sub','${teacher}',false);set role authenticated;`);
 assert.equal((await pg.query('select role from profiles')).rows[0].role,'teacher');
 console.log('PASS staff migration: preserves Admin, permits server creation, rejects browser writes/RPC and existing profile overwrite; teacher reads own profile.');
}finally{await pg.close()}
