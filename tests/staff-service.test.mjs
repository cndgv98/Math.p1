import {test} from 'node:test';import assert from 'node:assert/strict';
import {createStaffService} from '../backend/functions/manage-users/service.mjs';
import {createAdminAuth} from '../auth.js';
const row={name:'GV kiểm thử',email:'gv@example.test',password:'MOCK_ONLY_PASSWORD',role:'teacher'};
function fixture({callerRole='admin',active=true,authError=false,setupError=false,profileError=false,existing=false,wrongEmail=false}={}){
 const calls=[];const id='00000000-0000-4000-8000-000000000002';
 const server={auth:{async getUser(jwt){calls.push('verifyJwt');return {data:{user:jwt==='VALID_MOCK_JWT'?{id:'caller'}:null},error:null}},admin:{
  async createUser(fields){calls.push({method:'createUser',keys:Object.keys(fields),role:fields.role});return {data:{user:{id}},error:authError?{code:'email_exists',message:'DO NOT ECHO PRIVATE DETAILS'}:null}},
  async getUserById(){calls.push('getUserById');return {data:{user:{id,email:wrongEmail?'wrong@example.test':row.email}},error:null}}
 }},async rpc(name,fields){calls.push({method:name,fields});return {data:true,error:(name==='staff_accounts_ready'?setupError:profileError)?{}:null}},
 from(table){
  assert.equal(table,'profiles');
  const query={
   select(){return query},
   eq(column,uid){query.uid=uid;return query},
   async maybeSingle(){return query.uid==='caller'?{data:{id:'caller',role:callerRole,active},error:null}:{data:existing?{id}:null,error:null}},
   in(){return query},order(){return query},
   async range(){return {data:[{id,role:'teacher',name:row.name,email:row.email,active:true}],error:null}}
  };
  return query;
 }};
 return {server,calls,id};
}
test('Server authorizes verified Admin only, never role from request metadata',async()=>{
 for(const args of [{callerRole:'teacher'},{callerRole:'student'},{active:false}]){const f=fixture(args);await assert.rejects(()=>createStaffService(f.server).authorize('VALID_MOCK_JWT'));assert.equal(f.calls.some(c=>c?.method==='createUser'),false)}
 const f=fixture();await assert.rejects(()=>createStaffService(f.server).authorize('INVALID'));assert.equal(await createStaffService(f.server).authorize('VALID_MOCK_JWT'),'caller');
});
test('Creates staff Auth identity and profile, with no role in user metadata',async()=>{
 const f=fixture();const result=await createStaffService(f.server).create(row);assert.equal(result.uid,f.id);
 assert.deepEqual(f.calls.map(c=>c.method),['staff_accounts_ready','createUser','staff_account_profile_create']);
 assert.deepEqual(f.calls[1].keys,['email','password','email_confirm']);assert.equal(f.calls[1].role,undefined);
 assert.equal(f.calls[2].fields.p_role,'teacher');assert(!Object.hasOwn(f.calls[2].fields,'password'));
});
test('Preflight failure prevents Auth creation; invalid roles and weak passwords rejected',async()=>{
 const f=fixture({setupError:true});await assert.rejects(()=>createStaffService(f.server).create(row));assert.equal(f.calls.length,1);
 for(const patch of [{role:'student'},{role:'service_role'},{password:'short'},{email:'bad'}]){const x=fixture();await assert.rejects(()=>createStaffService(x.server).create({...row,...patch}));assert.equal(x.calls.length,0)}
});
test('Existing email never overwritten; profile failure preserves new Auth and reports UID',async()=>{
 const f=fixture({authError:true});await assert.rejects(()=>createStaffService(f.server).create(row),e=>e.code==='EMAIL_EXISTS'&&!e.message.includes('PRIVATE'));
 const p=fixture({profileError:true});await assert.rejects(()=>createStaffService(p.server).create({...row,role:'admin'}),e=>e.code==='PROFILE_PENDING'&&e.uid===p.id);
 assert.deepEqual(p.calls.map(c=>c.method),['staff_accounts_ready','createUser','staff_account_profile_create']);
});
test('Repair verifies UID/email and refuses existing profiles without resetting password',async()=>{
 const f=fixture();assert.equal((await createStaffService(f.server).complete({...row,uid:f.id})).uid,f.id);assert.equal(f.calls.some(c=>c?.method==='createUser'),false);
 for(const args of [{existing:true},{wrongEmail:true}]){const x=fixture(args);await assert.rejects(()=>createStaffService(x.server).complete({...row,uid:x.id}));assert.equal(x.calls.some(c=>c?.method==='staff_account_profile_create'),false)}
});
test('List returns profile fields only, no passwords',async()=>{
 const f=fixture(),result=await createStaffService(f.server).list();assert.equal(result.profiles[0].role,'teacher');assert(!Object.hasOwn(result.profiles[0],'password'));await assert.rejects(()=>createStaffService(f.server).list(-1));
});
test('Staff authentication accepts teacher only when enabled and still checks profiles',async()=>{
 const client={auth:{async signInWithPassword(){return {error:null}},async getUser(){return {data:{user:{id:'x',email:'x@example.test',user_metadata:{role:'admin'}}},error:null}},async signOut(){return {error:null}}},from(){return {select(){return {eq(){return {async maybeSingle(){return {data:{id:'x',role:'teacher',active:true},error:null}}}}}}}}};
 assert.equal((await createAdminAuth(client,{allowedRoles:['admin','teacher']}).login('x@example.test','MOCK_ONLY')).role,'teacher');
 await assert.rejects(()=>createAdminAuth(client).login('x@example.test','MOCK_ONLY'));
});
