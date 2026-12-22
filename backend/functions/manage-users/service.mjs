export class StaffError extends Error {
 constructor(code,message,status=400,uid=null){super(message);this.code=code;this.status=status;this.uid=uid;}
}
export function validateStaff(record,{repair=false}={}){
 if(!record||!['admin','teacher'].includes(record.role))throw new StaffError('ROLE','Chỉ hỗ trợ vai trò Admin hoặc GVBM.');
 if(typeof record.name!=='string'||!record.name.trim()||record.name.length>150)throw new StaffError('NAME','Nhập họ tên tối đa 150 ký tự.');
 if(typeof record.email!=='string'||record.email.length>254||!/^\S+@\S+\.\S+$/.test(record.email.trim()))throw new StaffError('EMAIL','Email không hợp lệ.');
 if(repair){if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(record.uid??''))throw new StaffError('UID','Cần UID Auth hợp lệ.');}
 else if(typeof record.password!=='string'||record.password.length<10||record.password.length>128)throw new StaffError('PASSWORD','Mật khẩu cần từ 10 đến 128 ký tự.');
 return {name:record.name.trim(),email:record.email.trim().toLowerCase(),role:record.role,...(repair?{uid:record.uid}:{password:record.password})};
}
export function createStaffService(server){
 async function preflight(){const {data,error}=await server.rpc('staff_accounts_ready');if(error||data!==true)throw new StaffError('SETUP_REQUIRED','Chưa cài SQL quản lý tài khoản. Chạy backend/staff-accounts.sql trước khi cấp tài khoản.',503);}
 async function insertProfile(r,uid){
  let result;try{result=await server.rpc('staff_account_profile_create',{p_uid:uid,p_email:r.email,p_name:r.name,p_role:r.role})}catch{throw new StaffError('PROFILE_PENDING','Auth đã tạo; kết nối ghi hồ sơ chưa được xác nhận. Không xóa/tạo lại tài khoản. Dùng UID bên dưới để kiểm tra hoặc hoàn tất hồ sơ.',503,uid);}
  const {error}=result;
  if(error)throw new StaffError('PROFILE_PENDING','Tài khoản Auth đã có nhưng chưa hoàn tất hồ sơ. Giữ nguyên UID bên dưới và dùng Hoàn tất hồ sơ; không tạo lại hoặc xóa tài khoản.',409,uid);
  return {uid,role:r.role,email:r.email};
 }
 return {
  ready:preflight,
  async authorize(jwt){
   if(!jwt)throw new StaffError('UNAUTHENTICATED','Cần đăng nhập Admin.',401);
   const {data,error}=await server.auth.getUser(jwt);
   if(error||!data?.user)throw new StaffError('UNAUTHENTICATED','Phiên đăng nhập không hợp lệ hoặc hết hạn.',401);
   const {data:profile,error:pe}=await server.from('profiles').select('*').eq('id',data.user.id).maybeSingle();
   if(pe||profile?.id!==data.user.id||profile.role!=='admin'||profile.active===false)throw new StaffError('FORBIDDEN','Chỉ Admin đang hoạt động được quản lý tài khoản.',403);
   return data.user.id;
  },
  async list(offset=0){
   if(!Number.isInteger(offset)||offset<0||offset>100000)throw new StaffError('PAGE','Trang dữ liệu không hợp lệ.');
   const {data,error}=await server.from('profiles').select('id,name,email,role,active').in('role',['admin','teacher']).order('id').range(offset,offset+199);
   if(error)throw new StaffError('LIST_SETUP','Không đọc được danh sách. Kiểm tra SQL quản lý tài khoản.',503);
   return {profiles:data,nextOffset:data.length===200?offset+200:null};
  },
  async create(record){
   const r=validateStaff(record);await preflight();
   // Không dùng signUp ở trình duyệt; chỉ API quản trị trên máy chủ.
   let response;
   try{response=await server.auth.admin.createUser({email:r.email,password:r.password,email_confirm:true})}
   catch{throw new StaffError('AUTH_UNCERTAIN','Mất kết nối lúc tạo tài khoản. Kiểm tra email trong Supabase Auth trước khi thử lại; không xóa hoặc tạo lại mù.',503)}
   finally{r.password='';}
   const {data,error}=response;
   if(error){if(['email_exists','user_already_exists'].includes(error.code))throw new StaffError('EMAIL_EXISTS','Email đã có tài khoản. Không thay đổi tài khoản cũ; kiểm tra hồ sơ hoặc dùng Hoàn tất hồ sơ.',409);throw new StaffError('AUTH_CREATE','Không tạo được tài khoản Auth. Kiểm tra email, chính sách mật khẩu và dịch vụ Supabase.');}
   if(!data?.user?.id)throw new StaffError('AUTH_RESPONSE','Không xác nhận được UID mới. Kiểm tra Auth trước khi thử lại.',503);
   return insertProfile(r,data.user.id);
  },
  async complete(record){
   const r=validateStaff(record,{repair:true});await preflight();
   const {data,error}=await server.auth.admin.getUserById(r.uid);
   if(error||data?.user?.id!==r.uid||data.user.email?.toLowerCase()!==r.email)throw new StaffError('IDENTITY_MISMATCH','UID và email không khớp tài khoản Auth. Không thay đổi gì.',409);
   const {data:existing,error:pe}=await server.from('profiles').select('id').eq('id',r.uid).maybeSingle();
   if(pe)throw new StaffError('PROFILE_READ','Không kiểm tra được hồ sơ.',503);
   if(existing)throw new StaffError('PROFILE_EXISTS','Hồ sơ đã tồn tại. Công cụ không ghi đè hoặc thay đổi vai trò.',409);
   return insertProfile(r,r.uid);
  }
 };
}
