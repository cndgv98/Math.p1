// Supabase Edge Function. Service role chỉ có trên máy chủ, không đưa vào config.js.
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import {createStaffService,StaffError} from './service.mjs';
const allowed=new Set(['http://127.0.0.1:4173','http://localhost:4173','https://cndgv98.github.io']);
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get('origin');
 const cors={'Access-Control-Allow-Origin':origin&&allowed.has(origin)?origin:'https://cndgv98.github.io','Vary':'Origin','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'};
 const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
 if(origin&&!allowed.has(origin))return reply({error:'Origin không được phép.'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 const url=Deno.env.get('SUPABASE_URL'),secret=Deno.env.get('STAFF_ADMIN_SECRET')||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if(!url||!secret)return reply({error:'Chưa cấu hình dịch vụ cấp tài khoản.'},503);
 const server=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,debug:false}});
 const service=createStaffService(server);
 try{
  const token=req.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  await service.authorize(token);
  if(Number(req.headers.get('content-length')??0)>16000)return reply({error:'Yêu cầu quá lớn.'},413);
  const body=await req.text();if(body.length>16000)return reply({error:'Yêu cầu quá lớn.'},413);
  const input=JSON.parse(body);
  if(input.action==='list')return reply(await service.list(input.offset??0));
  if(input.action==='create')return reply(await service.create(input));
  if(input.action==='complete-profile')return reply(await service.complete(input));
  return reply({error:'Thao tác không hỗ trợ.'},400);
 }catch(error){if(error instanceof StaffError)return reply({error:error.message,code:error.code,uid:error.uid},error.status);return reply({error:'Không thực hiện được thao tác. Kiểm tra kết nối/cấu hình dịch vụ.'},400);}
});
