import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPasswordRecovery,createAdminAuth} from '../auth.js';
function mock({userId='same-uid',getUserError=null,updateError=null,sendError=null,logoutError=null}={}){
 const calls=[];return {calls,client:{auth:{
  async resetPasswordForEmail(email,options){calls.push({method:'reset',email,options});return {error:sendError}},
  async getUser(){calls.push({method:'getUser'});return {data:{user:{id:userId}},error:getUserError}},
  async updateUser(fields){calls.push({method:'update',fields});return {data:{user:{id:userId}},error:updateError}},
  async signOut(options){calls.push({method:'logout',options});return {error:logoutError}},
  async getSession(){return {data:{session:{user:{id:userId}}},error:null}}
 },from(){throw Error('Recovery must not access profiles or business tables')}}};
}
const session={access_token:'MOCK_SESSION_NOT_A_REAL_TOKEN',user:{id:'same-uid'}};
test('Recovery email uses resetPasswordForEmail with exact localhost redirect',async()=>{
 const m=mock(),r=createPasswordRecovery(m.client);await r.request(' admin@example.test ');
 assert.deepEqual(m.calls,[{method:'reset',email:'admin@example.test',options:{redirectTo:'http://127.0.0.1:4173/'}}]);
});
test('Ordinary signed-in session and forged URL flag cannot unlock password form',async()=>{
 const m=mock(),r=createPasswordRecovery(m.client);r.handleAuthEvent('SIGNED_IN',session);
 await assert.rejects(()=>r.update('MOCK_NEW_PASSWORD','MOCK_NEW_PASSWORD'));assert.equal(m.calls.length,0);
 r.handleAuthEvent('PASSWORD_RECOVERY',null);assert.equal(r.active(),false);
});
test('Password validation rejects short/mismatched input before network call',async()=>{
 const m=mock(),r=createPasswordRecovery(m.client);r.handleAuthEvent('PASSWORD_RECOVERY',session);
 await assert.rejects(()=>r.update('short','short'));await assert.rejects(()=>r.update('MOCK_NEW_PASSWORD','DIFFERENT'));assert.equal(m.calls.length,0);
});
test('Verified recovery changes password only and retains UID, without profiles writes',async()=>{
 const m=mock(),r=createPasswordRecovery(m.client);r.handleAuthEvent('PASSWORD_RECOVERY',session);
 assert.deepEqual(await r.update('MOCK_NEW_PASSWORD','MOCK_NEW_PASSWORD'),{signedOut:true});
 assert.deepEqual(m.calls.map(c=>c.method),['getUser','update','logout']);assert.deepEqual(Object.keys(m.calls[1].fields),['password']);assert.equal(r.active(),false);
 await assert.rejects(()=>r.update('MOCK_NEW_PASSWORD','MOCK_NEW_PASSWORD'));
});
test('Expired or changed user session blocks updateUser',async()=>{
 for(const args of [{userId:'another-uid'},{getUserError:Error('Expired')}]){const m=mock(args),r=createPasswordRecovery(m.client);r.handleAuthEvent('PASSWORD_RECOVERY',session);await assert.rejects(()=>r.update('MOCK_NEW_PASSWORD','MOCK_NEW_PASSWORD'));assert.equal(m.calls.some(c=>c.method==='update'),false);assert.equal(r.active(),false)}
});
test('Errors surface safely and failed update does not claim success',async()=>{
 const m=mock({updateError:{code:'weak_password'}}),r=createPasswordRecovery(m.client);r.handleAuthEvent('PASSWORD_RECOVERY',session);
 await assert.rejects(()=>r.update('MOCK_NEW_PASSWORD','MOCK_NEW_PASSWORD'),/chính sách/);assert.equal(m.calls.some(c=>c.method==='logout'),false);
 await assert.rejects(()=>createPasswordRecovery(mock({sendError:{status:429}}).client).request('x@example.test'),/quá nhanh/);
});
test('Update success remains distinguished from logout failure',async()=>{
 const m=mock({logoutError:Error('Network')}),r=createPasswordRecovery(m.client);r.handleAuthEvent('PASSWORD_RECOVERY',session);assert.deepEqual(await r.update('MOCK_NEW_PASSWORD','MOCK_NEW_PASSWORD'),{signedOut:false});
});
test('Recovery boot skips normal Admin profile loading',async()=>{
 const m=mock();assert.equal(await createAdminAuth(m.client).resume(()=>true),null);assert.equal(m.calls.length,0);
});
