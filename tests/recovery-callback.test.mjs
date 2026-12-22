import {test} from 'node:test';import assert from 'node:assert/strict';
import {createPasswordRecovery,passwordResetRedirect} from '../auth.js';
function fixture({url='http://127.0.0.1:4173/',storage=new Map(),invalid=false,uid='test-uid',now=1000}={}){
 const calls=[],session={access_token:'MOCK_ACCESS',user:{id:uid}};
 const client={auth:{
  async setSession(value){calls.push('setSession');assert.deepEqual(Object.keys(value).sort(),['access_token','refresh_token']);return {data:{session},error:invalid?{}:null}},
  async exchangeCodeForSession(){calls.push('exchangeCode');return {data:{session,redirectType:'PASSWORD_RECOVERY'},error:invalid?{}:null}},
  async verifyOtp(value){calls.push('verifyOtp');assert.equal(value.type,'recovery');return {data:{session},error:invalid?{}:null}},
  async getUser(){calls.push('getUser');return {data:{user:{id:uid}},error:invalid?{}:null}},
  async getSession(){calls.push('getSession');return {data:{session},error:null}},
  async resetPasswordForEmail(){return {error:null}},
  async signOut(){return {error:null}}
 },from(){throw Error('Callback must not read/write profiles')}};
 let cleaned='';const r=createPasswordRecovery(client,{url,now:()=>now,storage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},cleanUrl:value=>{calls.push('clean');cleaned=value}});
 return {r,calls,storage,get cleaned(){return cleaned}};
}
test('Implicit fragment verifies via SDK before removing token URL',async()=>{
 const f=fixture({url:'http://127.0.0.1:4173/#access_token=MOCK_ACCESS&refresh_token=MOCK_REFRESH&type=recovery'});
 assert.equal(await f.r.initialize(),true);assert.equal(f.r.active(),true);assert.deepEqual(f.calls,['setSession','getUser','clean']);assert.equal(f.cleaned,'http://127.0.0.1:4173/');
 const saved=[...f.storage.values()].join('');assert(!saved.includes('MOCK_ACCESS'));assert(!saved.includes('MOCK_REFRESH'));
});
test('PKCE code exchanged exactly once, independent of SDK auto-detection',async()=>{
 const f=fixture({url:'http://127.0.0.1:4173/?code=MOCK_CODE'});
 await Promise.all([f.r.initialize(),f.r.initialize()]);assert.deepEqual(f.calls,['exchangeCode','getUser','clean']);assert.equal(f.r.active(),true);
});
test('Recovery survives reload with marker bound to verified user',async()=>{
 const first=fixture({url:'http://127.0.0.1:4173/?code=MOCK_CODE'});await first.r.initialize();
 const reloaded=fixture({storage:first.storage});assert.equal(await reloaded.r.initialize(),true);assert.equal(reloaded.r.active(),true);assert.deepEqual(reloaded.calls,['getSession','getUser']);
});
test('Expired callback is consumed before cleanup and cannot open reset form',async()=>{
 const f=fixture({url:'http://127.0.0.1:4173/?code=EXPIRED_MOCK_CODE',invalid:true});await assert.rejects(()=>f.r.initialize(),/hết hạn/);assert.equal(f.r.active(),false);assert.deepEqual(f.calls,['exchangeCode','clean']);
});
test('Provider errors and malformed fragments are rejected without token exchange',async()=>{
 for(const url of ['http://127.0.0.1:4173/#error=access_denied&error_code=otp_expired','http://127.0.0.1:4173/#access_token=MOCK_ACCESS&type=recovery']){const f=fixture({url});await assert.rejects(()=>f.r.initialize());assert.deepEqual(f.calls,['clean']);}
});
test('Expired or mismatched reload markers do not unlock recovery',async()=>{
 const first=fixture({url:'http://127.0.0.1:4173/?code=MOCK_CODE'});await first.r.initialize();
 await assert.rejects(()=>fixture({storage:new Map(first.storage),now:2000000}).r.initialize());
 await assert.rejects(()=>fixture({storage:new Map(first.storage),uid:'different-user'}).r.initialize());
});
test('Normal login URL or fake recovery flag cannot create recovery state',async()=>{
 const f=fixture({url:'http://127.0.0.1:4173/?recovery=1'});assert.equal(await f.r.initialize(),false);assert.equal(f.r.active(),false);assert.deepEqual(f.calls,[]);
});
test('Redirect follows deployment origin and keeps repository base path',()=>{
 assert.equal(passwordResetRedirect('http://127.0.0.1:4173/'),'http://127.0.0.1:4173/');
 assert.equal(passwordResetRedirect('https://cndgv98.github.io/Math.p1/'),'https://cndgv98.github.io/Math.p1/');
 assert.throws(()=>passwordResetRedirect('https://untrusted.example/'));
});
test('Custom token_hash recovery template is verified before cleanup',async()=>{
 const f=fixture({url:'http://127.0.0.1:4173/?token_hash=MOCK_HASH&type=recovery'});assert.equal(await f.r.initialize(),true);assert.deepEqual(f.calls,['verifyOtp','getUser','clean']);
});
