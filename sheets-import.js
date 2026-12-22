export function sheetDocumentId(link){
  let url;
  try{url=new URL(link.trim())}catch{}
  const match=url?.origin==='https://docs.google.com' && url.pathname.match(/^\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]+)(?:\/|$)/);
  if(!match||match[1]==='e')throw Error('Hãy dán liên kết mở bảng tính từ docs.google.com/spreadsheets/d/.');
  return match[1];
}

export function sheetScoreRows(matrix){
  const [first=[],...body]=matrix;
  const headers=first.map(v=>String(v??'').trim());
  for(const key of ['MaHS','Diem','TrangThai','NhanXet']){
    const count=headers.filter(h=>h===key).length;
    if(count>1 || (['MaHS','Diem'].includes(key)&&count!==1))throw Error('Dòng đầu phải có MaHS và Diem, mỗi tên cột chỉ xuất hiện một lần.');
  }
  const rows=[];
  for(const cells of body){
    const get=key=>String(cells[headers.indexOf(key)]??'').trim();
    const row={MaHS:get('MaHS'),Diem:get('Diem'),TrangThai:get('TrangThai'),NhanXet:get('NhanXet')};
    if(row.Diem!==''||row.TrangThai!=='')rows.push(row);
  }
  if(!rows.length)throw Error('Tab này chưa có điểm hoặc trạng thái để nhập.');
  return rows;
}

export async function openSheetSource(id,xlsx,token){
  if(token){
    const base='https://sheets.googleapis.com/v4/spreadsheets/'+id;
    const read=async url=>{
      const res=await fetch(url,{headers:{Authorization:'Bearer '+token},credentials:'omit',redirect:'error',cache:'no-store'});
      if(!res.ok)throw Error('Google không đọc được bảng tính. Kiểm tra quyền xem của tài khoản, Sheets API và thử kết nối lại.');
      return res.json();
    };
    const metadata=await read(base+'?fields=sheets(properties(title,sheetType))');
    return {
      names:metadata.sheets.map(s=>s.properties).filter(p=>p.sheetType==='GRID').map(p=>p.title),
      async rows(name){
        const range="'"+name.replaceAll("'","''")+"'";
        const data=await read(base+'/values/'+encodeURIComponent(range)+'?valueRenderOption=FORMATTED_VALUE');
        return sheetScoreRows(data.values||[]);
      }
    };
  }
  const res=await fetch('https://docs.google.com/spreadsheets/d/'+id+'/export?format=xlsx',{credentials:'omit',cache:'no-store'});
  if(!res.ok)throw Error('Không tải được bảng qua liên kết.');
  const buffer=await res.arrayBuffer();
  if(buffer.byteLength>10*1024*1024)throw Error('Bảng tính vượt quá 10 MB.');
  if(new Uint8Array(buffer)[0]!==0x50)throw Error('Google yêu cầu đăng nhập để đọc bảng này.');
  const X=await xlsx();
  const book=X.read(buffer,{type:'array'});
  return {names:book.SheetNames,rows:name=>sheetScoreRows(X.utils.sheet_to_json(book.Sheets[name],{header:1,raw:false,defval:''}))};
}

export async function loadGoogleIdentity(){
  if(window.google?.accounts?.oauth2)return;
  await new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://accounts.google.com/gsi/client';
    script.onload=resolve;
    script.onerror=()=>reject(Error('Không tải được phần đăng nhập Google.'));
    document.head.append(script);
  });
}
export function authorizeSheet(clientId){
  return new Promise((resolve,reject)=>{
    const fail=()=>reject(Error('Chưa cấp quyền đọc bảng tính Google.'));
    window.google.accounts.oauth2.initTokenClient({client_id:clientId,
      scope:'https://www.googleapis.com/auth/spreadsheets.readonly',
      callback:r=>r.access_token?resolve(r.access_token):fail(),error_callback:fail
    }).requestAccessToken();
  });
}
