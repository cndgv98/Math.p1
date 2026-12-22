// Giai đoạn 1: Supabase Auth + chỉ đọc hồ sơ của tài khoản hiện tại.
// Không dùng user_metadata để quyết định quyền, không ghi vào profiles.
export function validAuthConfig(config) {
  return config?.supabaseUrl === 'https://pwypopkscmewfxkwjkhp.supabase.co'
    && /^sb_publishable_[A-Za-z0-9_-]+$/.test(config?.supabaseKey ?? '');
}
export function passwordResetRedirect(href = globalThis.location?.href || 'http://127.0.0.1:4173/') {
 const url=new URL(href);
 if(url.origin==='http://127.0.0.1:4173')return url.origin+'/';
 if(url.origin==='https://cndgv98.github.io')return url.origin+'/Math.p1/';
 throw Error('Hãy gửi yêu cầu từ localhost cổng 4173 hoặc website GitHub Pages của tổ.');
}
export function createPasswordRecovery(client,options={}) {
 const storage=options.storage??globalThis.sessionStorage;
 const now=options.now??(()=>Date.now());
 const markerKey='dtd-math-recovery-state-v1';
 let recoveryUserId=null,initialization=null;
 const clear=()=>{recoveryUserId=null;try{storage?.removeItem(markerKey)}catch{}};
 const mark=session=>{recoveryUserId=session.user.id;try{storage?.setItem(markerKey,JSON.stringify({uid:recoveryUserId,until:now()+30*60*1000}))}catch{}};
 const fail=()=>Object.assign(Error('Liên kết khôi phục không hợp lệ, đã hết hạn hoặc thiếu bộ xác minh PKCE. Hãy yêu cầu email mới trong cùng trình duyệt.'),{code:'RECOVERY_INVALID'});
 const tidy=url=>{for(const key of ['code','type','token_hash','error','error_code','error_description'])url.searchParams.delete(key);const hash=new URLSearchParams(url.hash.slice(1));if(['access_token','refresh_token','type','error','error_code','error_description'].some(k=>hash.has(k)))url.hash='';if(options.cleanUrl)options.cleanUrl(url.toString());else globalThis.history?.replaceState(null,'',url.pathname+url.search+url.hash);};
 async function verify(session){const {data,error}=await client.auth.getUser();if(error||!session?.user?.id||data?.user?.id!==session.user.id)throw fail();mark(session);}
 async function initialize(){
  const url=new URL(options.url??globalThis.location?.href??'http://127.0.0.1:4173/');
  const hash=new URLSearchParams(url.hash.slice(1)),query=url.searchParams;
  const type=hash.get('type')||query.get('type');
  const callback=['access_token','refresh_token','error','error_code','error_description'].some(k=>hash.has(k))||['code','token_hash','error','error_code','error_description'].some(k=>query.has(k));
  try{
   if(callback){
    if(['error','error_code','error_description'].some(k=>hash.has(k)||query.has(k)))throw fail();
    let result;
    if(hash.has('access_token')||hash.has('refresh_token')){
     if(type!=='recovery'||!hash.get('access_token')||!hash.get('refresh_token'))throw fail();
     result=await client.auth.setSession({access_token:hash.get('access_token'),refresh_token:hash.get('refresh_token')});
    }else if(query.get('code')){
     result=await client.auth.exchangeCodeForSession(query.get('code'));
     if(result.error)throw fail();
     if(type!=='recovery'&&!['recovery','password_recovery'].includes(String(result.data?.redirectType??'').toLowerCase())&&!recoveryUserId)throw fail();
    }else if(query.get('token_hash')&&type==='recovery'){
     result=await client.auth.verifyOtp({token_hash:query.get('token_hash'),type:'recovery'});
    }else throw fail();
    if(result.error||!result.data?.session)throw fail();
    await verify(result.data.session);
    return true;
   }
   let saved;try{saved=JSON.parse(storage?.getItem(markerKey)??'null')}catch{clear();return false}
   if(!saved)return recoveryUserId!==null;
   if(!saved.uid||!Number.isFinite(saved.until)||saved.until<=now()){clear();throw fail()}
   const {data,error}=await client.auth.getSession();
   if(error||data?.session?.user?.id!==saved.uid){clear();throw fail()}
   const {data:identity,error:identityError}=await client.auth.getUser();
   if(identityError||identity?.user?.id!==saved.uid){clear();throw fail()}
   recoveryUserId=saved.uid;
   return true;
  }catch{clear();throw fail()}
  finally{if(callback)tidy(url)}
 }
 return {
  active:()=>recoveryUserId!==null,
  initialize(){return initialization??=(initialize());},
  handleAuthEvent(event,session){if(event==='PASSWORD_RECOVERY'&&session?.access_token&&session?.user?.id)mark(session);if(event==='SIGNED_OUT')clear();},
  async request(email){
   if(typeof email!=='string'||!email.trim())throw Error('Nhập email của tài khoản cần khôi phục.');
   const {error}=await client.auth.resetPasswordForEmail(email.trim(),{redirectTo:passwordResetRedirect(options.url)});
   if(error)throw Error(error.status===429||error.code==='over_email_send_rate_limit'?'Bạn gửi yêu cầu quá nhanh. Vui lòng đợi rồi thử lại.':'Chưa gửi được email khôi phục. Kiểm tra mạng, cấu hình email và Redirect URLs trong Supabase.');
  },
  async update(password,confirmation){
   if(!recoveryUserId)throw Error('Cần mở liên kết khôi phục hợp lệ trong email trước khi đặt mật khẩu.');
   if(typeof password!=='string'||password.length<10)throw Error('Mật khẩu mới cần ít nhất 10 ký tự.');
   if(password!==confirmation)throw Error('Hai mật khẩu chưa trùng nhau.');
   const {data:identity,error:identityError}=await client.auth.getUser();
   if(identityError||identity?.user?.id!==recoveryUserId){clear();throw fail()}
   const {data,error}=await client.auth.updateUser({password});
   if(error)throw Error(error.code==='same_password'?'Mật khẩu mới phải khác mật khẩu cũ.':error.code==='weak_password'?'Mật khẩu chưa đáp ứng chính sách bảo mật của Supabase.':'Không cập nhật được mật khẩu. Kiểm tra phiên hoặc yêu cầu email mới.');
   if(data?.user?.id!==recoveryUserId){clear();throw fail()}
   clear();const {error:logoutError}=await client.auth.signOut({scope:'local'});return {signedOut:!logoutError};
  },
  async cancel(){const {error}=await client.auth.signOut({scope:'local'});if(error)throw Error('Không kết thúc được phiên khôi phục. Kiểm tra mạng rồi thử lại.');clear();}
 };
}
export function createAdminAuth(client,{allowedRoles=['admin']}={}) {
  async function readAdmin() {
    const {data, error} = await client.auth.getUser();
    if (error || !data?.user) throw Error('Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
    const authUser = data.user;
    const {data: profile, error: profileError} = await client.from('profiles')
      .select('*').eq('id', authUser.id).maybeSingle();
    if (profileError) throw Error('Không đọc được profiles. Kiểm tra RLS và quyền SELECT hồ sơ của chính tài khoản.');
    if (!profile || profile.id !== authUser.id) throw Error('Chưa tìm thấy hồ sơ tài khoản trong profiles.');
    if (profile.active === false) throw Error('Tài khoản đã bị khóa.');
    if (!allowedRoles.includes(profile.role)) throw Error('Tài khoản chưa được cấp vai trò Admin/GVBM phù hợp trong profiles.');
    return {...profile, role: profile.role, name: profile.name || profile.full_name || authUser.email || 'Admin', email: authUser.email || '', active: true};
  }
  async function discardDeniedSession() { await client.auth.signOut({scope:'local'}); }
  return {
    async login(email,password) {
      const {error} = await client.auth.signInWithPassword({email:email.trim(),password});
      if (error) throw Error('Đăng nhập thất bại. Kiểm tra email, mật khẩu, trạng thái xác nhận email và kết nối mạng.');
      try { return await readAdmin(); }
      catch (error) { await discardDeniedSession(); throw error; }
    },
    async resume(skipProfile = () => false) {
      const {data,error} = await client.auth.getSession();
      if (error) throw Error('Không khôi phục được phiên Supabase.');
      if (!data?.session) return null;
      if (skipProfile()) return null;
      try { return await readAdmin(); }
      catch (error) { await discardDeniedSession(); throw error; }
    },
    verify: readAdmin,
    async logout() {
      const {error} = await client.auth.signOut({scope:'local'});
      if (error) throw Error('Chưa đăng xuất được. Kiểm tra mạng và thử lại.');
    }
  };
}
