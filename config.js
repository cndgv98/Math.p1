// Chỉ dùng URL và publishable/anon key. Không đặt secret/service_role key ở đây.
window.APP_CONFIG = {
  googleSheetsClientId: '', // OAuth client ID công khai cho bảng tính riêng
  supabaseUrl: 'https://pwypopkscmewfxkwjkhp.supabase.co',
  // Dán Publishable Key bắt đầu bằng sb_publishable_ vào giữa hai dấu nháy.
  // Không điền secret key, service_role, mật khẩu hoặc access token.
  supabaseKey: 'sb_publishable_4IE7PFAqQ-WceTgKtfi2vw_cWarSAmH'
};
