import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAdminAuth,validAuthConfig,createPasswordRecovery} from '../auth.js';
import {makeDemo} from '../demo.js';
import fs from 'node:fs';
import vm from 'node:vm';

function mock({role='admin',profileError=null,missing=false,inactive=false,authError=false,getUserError=false,session=true,logoutError=false}={}){
 const calls=[],authUser={id:'auth-user-1',email:'admin@example.test',user_metadata:{role:'admin'}};
 const profile=missing?null:{id:authUser.id,role,...(inactive?{active:false}:{})};let onChange;
 const client={auth:{
  async signInWithPassword(){calls.push('signIn');return {error:authError?Error('Invalid credentials'):null}},
  async getUser(){calls.push('getUser');return {data:{user:authUser},error:getUserError?Error('Expired'):null}},
  async getSession(){return {data:{session:session?{}:null},error:null}},
  async signOut(){calls.push('signOut');if(!logoutError)onChange?.('SIGNED_OUT');return {error:logoutError?Error('Network'):null}},
  onAuthStateChange(fn){onChange=fn;return {data:{subscription:{unsubscribe(){}}}}}
 },from(table){calls.push(table);assert.equal(table,'profiles');return {select(){return {eq(column,id){assert.equal(column,'id');assert.equal(id,authUser.id);return {async maybeSingle(){return {data:profile,error:profileError}}}}}}}}};
 return {client,calls};
}
test('Config accepts only correct project and publishable keys',()=>{
 const base={supabaseUrl:'https://pwypopkscmewfxkwjkhp.supabase.co'};
 assert.equal(validAuthConfig({...base,supabaseKey:'sb_publishable_TEST_ONLY'}),true);
 for(const key of ['', 'sb_secret_TEST', 'eyJ.service_role.token','PASTE_KEY_HERE'])assert.equal(validAuthConfig({...base,supabaseKey:key}),false);
 assert.equal(validAuthConfig({...base,supabaseUrl:'https://other.supabase.co',supabaseKey:'sb_publishable_TEST'}),false);
});
test('Admin login verifies Auth user then reads only own profiles row',async()=>{
 const m=mock();const profile=await createAdminAuth(m.client).login(' admin@example.test ','NOT_A_REAL_PASSWORD');
 assert.equal(profile.role,'admin');assert.equal(profile.name,'admin@example.test');assert.deepEqual(m.calls,['signIn','getUser','profiles']);
});
test('Non-admin, missing, inactive and RLS errors fail closed and sign out',async()=>{
 for(const setup of [{role:'teacher'},{role:'student'},{missing:true},{inactive:true},{profileError:Error('RLS recursion')},{getUserError:true}]){
  const m=mock(setup);await assert.rejects(()=>createAdminAuth(m.client).login('x','TEST_ONLY'));assert.equal(m.calls.at(-1),'signOut');
 }
});
test('Invalid password never queries profiles',async()=>{
 const m=mock({authError:true});await assert.rejects(()=>createAdminAuth(m.client).login('x','TEST_ONLY'));assert.deepEqual(m.calls,['signIn']);
});
test('Resume checks server identity and database role, not session metadata',async()=>{
 const m=mock();assert.equal((await createAdminAuth(m.client).resume()).role,'admin');assert.deepEqual(m.calls,['getUser','profiles']);
 assert.equal(await createAdminAuth(mock({session:false}).client).resume(),null);
 await assert.rejects(()=>createAdminAuth(mock({role:'teacher'}).client).resume());
});
test('Logout surfaces failure rather than reporting false success',async()=>{
 await assert.rejects(()=>createAdminAuth(mock({logoutError:true}).client).logout());
});
function adapter(m){
 const existing=JSON.stringify(makeDemo()),storage=new Map([['dtd-math-demo-v1',existing]]);
 const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
 let source=fs.readFileSync(new URL('../data.js',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace(/\bexport\s+/g,'');
 source=source.replace("await import('https://esm.sh/@supabase/supabase-js@2.49.1')",'TEST_SDK');
 const context={window:{APP_CONFIG:{supabaseUrl:'https://pwypopkscmewfxkwjkhp.supabase.co',supabaseKey:'sb_publishable_TEST_ONLY'}},localStorage,makeDemo,createAdminAuth,validAuthConfig,createPasswordRecovery,TEST_SDK:{createClient:()=>m.client},crypto:globalThis.crypto};
 const api=vm.runInNewContext(`(()=>{${source}\nreturn {login,resume,reload,logout,getMode,getDB,getUser,saveScores,saveEntity,importRoster,provision,rollover,restore,backup,metrics,demoLogin};})()`,context);
 return {api,storage,existing};
}
test('Authenticated adapter never touches student tables/RPC or demo storage',async()=>{
 const m=mock(),{api,storage,existing}=adapter(m);
 await api.login('admin@example.test','TEST_ONLY');assert.equal(api.getMode(),'auth');assert.equal(api.getDB().students.length,0);assert.equal(api.getDB().scores.length,0);
 for(const operation of [()=>api.saveScores({},[]),()=>api.saveEntity('profiles',{role:'admin'}),()=>api.importRoster([]),()=>api.provision({}),()=>api.rollover('x','y'),()=>api.restore({}),()=>api.backup()])await assert.rejects(operation);
 assert.equal(await api.metrics('2026-2027',1),null);
 assert.equal(storage.get('dtd-math-demo-v1'),existing);
 assert.deepEqual(m.calls.filter(c=>!['signIn','getUser'].includes(c)),['profiles']);
 await api.logout();assert.equal(api.getUser(),null);assert.equal(storage.get('dtd-math-demo-v1'),existing);
 api.demoLogin('admin');assert.equal(api.getDB().students.length,216);assert.equal(storage.get('dtd-math-demo-v1'),existing);
});

test('Authenticated workspace loads academic data and writes scores through the transactional RPC',async()=>{
 const m=mock({role:'teacher'});
 const profileQuery=m.client.from.bind(m.client);
 const years=[{id:'2026-2027',status:'active'}];
 const assignments=[{id:'assignment',class_id:'class',teacher_id:'auth-user-1',active:true}];
 m.client.from=table=>{
   if(table==='profiles')return profileQuery(table);
   const query={select(){return query},order(){return query},async range(){
     return {data:table==='years'?years:table==='assignments'?assignments:[],error:null};
   }};
   return query;
 };
 const rpc=[];
 m.client.rpc=async(name,args)=>{rpc.push({name,args});return {data:name==='class_metrics'?[]:null,error:null}};
 const {api,storage,existing}=adapter(m);
 await api.login('teacher@example.test','TEST_ONLY');
 await api.reload();assert.equal(api.getMode(),'live');assert.equal(api.getDB().assignments.length,1);
 await api.saveScores({id:'exam',kind:'regular',class_id:'class'},[{student_id:'student',status:'scored',value:0,version:0}]);
 await assert.rejects(()=>api.saveScores({id:'common',kind:'common'},[]));
 await api.metrics(years[0].id,1);
 assert.deepEqual(rpc.map(r=>r.name),['save_scores','class_metrics']);
 assert.equal(storage.get('dtd-math-demo-v1'),existing);
 await api.logout();assert.equal(api.getUser(),null);
});
