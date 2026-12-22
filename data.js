import {makeDemo} from './demo.js';
import {createAdminAuth,validAuthConfig,createPasswordRecovery} from './auth.js';
const KEY='dtd-math-demo-v1';
let client=null,mode='demo',user=null,db=null,adminAuth=null,passwordRecovery=null,authInitialization=null;
const sessionListeners=new Set(),recoveryListeners=new Set();
export function onPasswordRecovery(callback){recoveryListeners.add(callback);return ()=>recoveryListeners.delete(callback);}
export const isPasswordRecovery=()=>passwordRecovery?.active()??false;
export async function requestPasswordReset(email){try{await getClient()}catch{if(!passwordRecovery)throw Error('Chưa khởi tạo được Supabase.');}return passwordRecovery.request(email);}
export async function setNewPassword(password,confirmation){await getClient();return passwordRecovery.update(password,confirmation);}
export async function cancelPasswordRecovery(){try{await getClient()}catch{if(!passwordRecovery)throw Error('Chưa khởi tạo được Supabase.');}await passwordRecovery.cancel();user=null;db=null;mode='demo';}
export function onSessionEnded(callback){sessionListeners.add(callback);return ()=>sessionListeners.delete(callback);}
function emptyWorkspace(profile){return {years:[{id:'2026-2027',status:'active'}],profiles:[profile],classes:[],students:[],enrollments:[],assignments:[],assessments:[],scores:[],thresholds:[],supports:[],audit:[]};}
function assertBusinessWritesAllowed(){if(mode==='auth'||mode==='recovery')throw Error('Chưa tải xong dữ liệu Supabase. Hãy tải lại trước khi ghi.');}
export const getMode=()=>mode;
export const getUser=()=>user;
export const getDB=()=>db;
export const configured=()=>validAuthConfig(window.APP_CONFIG);
export async function getClient(){if(!configured())throw Error('Điền đúng Publishable Key trong config.js; không dùng secret/service_role key.');if(!client){const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.1');client=createClient(window.APP_CONFIG.supabaseUrl,window.APP_CONFIG.supabaseKey,{auth:{storageKey:'dtd-math-supabase-auth-v1',persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,flowType:'pkce'}});adminAuth=createAdminAuth(client,{allowedRoles:['admin','teacher']});passwordRecovery=createPasswordRecovery(client);client.auth.onAuthStateChange((event,session)=>{passwordRecovery.handleAuthEvent(event,session);if(event==='PASSWORD_RECOVERY'&&isPasswordRecovery()){mode='recovery';user=null;db=null;for(const fn of recoveryListeners)fn();}if(event==='SIGNED_OUT'&&['auth','live','recovery'].includes(mode)){user=null;db=null;mode='demo';for(const fn of sessionListeners)fn();}});}if(!authInitialization)authInitialization=(async()=>{if(typeof client.auth.initialize==='function'){const {error}=await client.auth.initialize();if(error)throw Error('Không khởi tạo được phiên Supabase. Hãy yêu cầu email khôi phục mới.');}if(await passwordRecovery.initialize()){mode='recovery';user=null;db=null;for(const fn of recoveryListeners)fn();}})();await authInitialization;return client;}
export function persist(){if(mode==='demo')localStorage.setItem(KEY,JSON.stringify(db));}
export function demoLogin(role='admin') {mode='demo';db=null;try{db=JSON.parse(localStorage.getItem(KEY))}catch{}if(!db?.years)db=makeDemo();user=db.profiles.find(p=>p.role===role&&p.active);if(!user)throw Error('Không còn tài khoản mẫu cho vai trò này. Hãy khôi phục dữ liệu mẫu.');return db;}
export function resetDemo(){db=makeDemo();persist();return db;}
export async function login(email,password){await getClient();user=await adminAuth.login(email,password);mode='auth';db=emptyWorkspace(user);return db;}
export async function resume(){if(!configured())return false;await getClient();if(isPasswordRecovery())return false;const profile=await adminAuth.resume(isPasswordRecovery);if(isPasswordRecovery()||!profile)return false;user=profile;mode='auth';db=emptyWorkspace(profile);return true;}
async function all(table){let rows=[],from=0;for(;;){const {data,error}=await client.from(table).select('*').order('id').range(from,from+999);if(error)throw error;rows.push(...data);if(data.length<1000)return rows;from+=1000;}}
export async function reload(){
 if(mode==='demo')return db;
 if(!['auth','live'].includes(mode))throw Error('Cần đăng nhập.');
 let profile;
 try{profile=await adminAuth.verify()}catch(error){
   user=null;db=null;mode='demo';
   for(const listener of sessionListeners)listener();
   throw error;
 }
 const tables=['classes','assignments','enrollments','students','assessments','scores','thresholds','supports','audit'];
 let years;
 try{years=await all('years')}catch(error){
   if(mode==='auth' && ['PGRST205','42P01'].includes(error.code)){throw Error('Supabase chưa cung cấp bảng năm học. Hãy tải lại hoặc báo tổ trưởng kiểm tra kết nối.');}
   throw error;
 }
 const rows=await Promise.all(tables.map(all));
 if(user?.id!==profile.id || !['auth','live'].includes(mode))throw Error('Phiên đã thay đổi.');
 db={...Object.fromEntries(tables.map((name,i)=>[name,rows[i]])),years,profiles:profile.role==='admin'&&db?.profiles?.length?db.profiles:[profile]};
 user=profile;mode='live';
 return db;
}
export async function logout(){if(client&&['auth','live','recovery'].includes(mode))await adminAuth.logout();user=null;db=null;mode='demo';}
export async function metrics(year,semester){if(mode==='demo'||mode==='auth')return null;const {data,error}=await client.rpc('class_metrics',{p_year:year,p_semester:Number(semester)});if(error)throw error;return data;}
export function canClass(classId){return user?.role==='admin'||db.assignments.some(a=>a.class_id===classId&&a.teacher_id===user?.id&&a.active!==false);}
export function allowedStudents(){if(user?.role==='admin')return db.students;if(user?.role==='student')return db.students.filter(s=>s.id===user.student_id);const ids=new Set(db.enrollments.filter(e=>canClass(e.class_id)).map(e=>e.student_id));return db.students.filter(s=>ids.has(s.id));}
export async function saveScores(exam,changes){assertBusinessWritesAllowed();if(exam.locked)throw Error('Bài đã khóa. Tổ trưởng cần mở khóa trước khi sửa.');if(user.role!=='admin'&&(exam.kind==='common'||!canClass(exam.class_id)))throw Error('Không có quyền ghi điểm cho bài này.');
 if(mode==='live'){const {error}=await client.rpc('save_scores',{p_assessment:exam.id,p_rows:changes.map(r=>({student_id:r.student_id,value:r.value,status:r.status,note:r.note??'',version:r.version??0}))});if(error)throw error;await reload();return;}
 for(const r of changes){const old=db.scores.find(s=>s.assessment_id===exam.id&&s.student_id===r.student_id);if((old?.version??0)!==r.version)throw Error('Bảng điểm đã thay đổi. Tải lại trước khi lưu.');const en=db.enrollments.find(e=>e.student_id===r.student_id&&db.classes.some(c=>c.id===e.class_id&&c.year_id===exam.year_id&&c.grade===exam.grade&&(!exam.class_id||c.id===exam.class_id)));if(!en)throw Error('Học sinh ngoài phạm vi bài kiểm tra.');}
 for(const r of changes){const old=db.scores.find(s=>s.assessment_id===exam.id&&s.student_id===r.student_id);if(old&&old.value===r.value&&old.status===r.status&&old.note===r.note)continue;db.audit.unshift({id:crypto.randomUUID(),operation:old?'update':'insert',actor_id:user.id,actor_name:user.name,at:new Date().toISOString(),assessment_id:exam.id,student_id:r.student_id,old_value:old?.value??null,new_value:r.value,old_status:old?.status??'missing',new_status:r.status,old_note:old?.note??'',new_note:r.note??''});if(old)Object.assign(old,r,{version:old.version+1,updated_at:new Date().toISOString()});else db.scores.push({...r,assessment_id:exam.id,version:1,updated_at:new Date().toISOString()});}persist();}
export async function saveEntity(table,record){assertBusinessWritesAllowed();if(!['assessments','thresholds','supports','classes','students','enrollments','assignments','profiles','years'].includes(table))throw Error('Không hỗ trợ thao tác này.');if(mode==='live'){const {error}=await client.from(table).upsert(record);if(error)throw error;await reload();return;}const old=db[table].find(r=>r.id===record.id);if(old)Object.assign(old,record);else db[table].push(record);persist();}
export async function importRoster(rows){assertBusinessWritesAllowed();if(user.role!=='admin')throw Error('Chỉ tổ trưởng được nhập danh sách.');if(mode==='live'){const {error}=await client.rpc('import_roster',{p_rows:rows});if(error)throw error;await reload();return;}for(const r of rows){let s=db.students.find(s=>s.code===r.code);if(!s){s={id:crypto.randomUUID(),code:r.code,name:r.name};db.students.push(s)}else s.name=r.name;const cl=db.classes.find(c=>c.id===r.class_id);if(!cl)throw Error('Lớp không tồn tại');const old=db.enrollments.find(e=>e.student_id===s.id&&db.classes.find(c=>c.id===e.class_id)?.year_id===cl.year_id);if(old)old.class_id=cl.id;else db.enrollments.push({id:crypto.randomUUID(),class_id:cl.id,student_id:s.id});}persist();}
async function staffCall(action,record={}){
 if(!['auth','live'].includes(mode)||user?.role!=='admin')throw Error('Chỉ Admin đã đăng nhập mới được cấp tài khoản.');
 await getClient();const {data,error}=await client.functions.invoke('manage-users',{body:{...record,action}});
 if(error){let detail;try{detail=await error.context?.json()}catch{}const issue=Error(detail?.error||'Không kết nối được hàm manage-users. Kiểm tra triển khai Edge Function và SQL cấp tài khoản.');issue.uid=detail?.uid;issue.code=detail?.code;throw issue;}
 if(data?.error){const issue=Error(data.error);issue.uid=data.uid;issue.code=data.code;throw issue;}return data;
}
export async function loadStaffAccounts(){
 if(!['auth','live'].includes(mode)||user?.role!=='admin')throw Error('Không có quyền xem danh sách tài khoản.');
 const rows=[];let offset=0;
 try{for(;;){const data=await staffCall('list',{offset});rows.push(...data.profiles);if(data.nextOffset===null)break;offset=data.nextOffset;}db.profiles=rows;db.staffError='';return rows;}
 catch(error){db.staffError=error.message;throw error;}
}
export async function provision(record){
 if(['auth','live'].includes(mode)){const result=await staffCall('create',record);await loadStaffAccounts().catch(()=>{});return result;}
 assertBusinessWritesAllowed();
 if(db.profiles.some(p=>p.email===record.email))throw Error('Email đã có trong hệ thống');db.profiles.push({id:crypto.randomUUID(),name:record.name,email:record.email,role:record.role,student_id:record.student_id||null,active:true});persist();
}
export async function completeStaffProfile(record){const result=await staffCall('complete-profile',record);await loadStaffAccounts().catch(()=>{});return result;}
export async function rollover(oldYear,newYear){assertBusinessWritesAllowed();if(user.role!=='admin')throw Error('Không có quyền');if(mode==='live'){const {error}=await client.rpc('rollover_year',{p_old:oldYear,p_new:newYear});if(error)throw error;await reload();return;}if(db.years.some(y=>y.id===newYear))throw Error('Năm học đích đã tồn tại');db.years.push({id:newYear,status:'active'});db.years.find(y=>y.id===oldYear).status='archived';for(const c of db.classes.filter(c=>c.year_id===oldYear&&c.grade<12)){const next={...c,id:crypto.randomUUID(),year_id:newYear,grade:c.grade+1,name:String(c.grade+1)+c.name.replace(/^\d+/,'')};db.classes.push(next);for(const en of db.enrollments.filter(e=>e.class_id===c.id))db.enrollments.push({...en,id:crypto.randomUUID(),class_id:next.id});}persist();}
export async function backup(){assertBusinessWritesAllowed();if(mode==='live'&&user?.role==='admin'){await reload();await loadStaffAccounts();}if(user.role!=='admin')throw Error('Chỉ tổ trưởng được sao lưu toàn bộ');return {format:'dtd-math-backup-v1',created_at:new Date().toISOString(),data:db};}
export async function restore(payload){assertBusinessWritesAllowed();if(payload?.format!=='dtd-math-backup-v1'||!payload.data?.years)throw Error('Tệp sao lưu không đúng định dạng');if(user.role!=='admin')throw Error('Không có quyền');if(mode==='live'){const {error}=await client.rpc('restore_backup',{p_backup:payload.data});if(error)throw error;await reload();return;}db=payload.data;persist();}
