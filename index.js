const MAX_DEFAULT = 100 * 1024 * 1024;
const json = (data, status=200, extra={}) => new Response(JSON.stringify(data), {
  status, headers: {"content-type":"application/json; charset=utf-8", ...extra}
});
const cors = (request, env) => {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGIN || "*").split(",").map(x=>x.trim());
  const allow = allowed.includes("*") ? origin : (allowed.includes(origin) ? origin : "");
  return {
    "access-control-allow-origin": allow || "null",
    "access-control-allow-credentials":"true",
    "access-control-allow-methods":"GET,POST,DELETE,OPTIONS",
    "access-control-allow-headers":"Content-Type",
    "vary":"Origin"
  };
};
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const fromB64url = s => Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"===".slice((s.length+3)%4)),c=>c.charCodeAt(0));
async function hmac(secret, data) {
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return b64url(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(data)));
}
async function makeToken(env) {
  const payload=b64url(new TextEncoder().encode(JSON.stringify({exp:Math.floor(Date.now()/1000)+Number(env.SESSION_TTL_SECONDS||604800),v:1})));
  return payload+"."+await hmac(env.SESSION_SECRET,payload);
}
async function validSession(request,env) {
  const cookie=request.headers.get("Cookie")||"";
  const token=cookie.split(";").map(x=>x.trim()).find(x=>x.startsWith("fvrp_session="))?.slice(13);
  if(!token||!env.SESSION_SECRET)return false;
  const [p,s]=token.split(".");
  if(!p||!s||s!==await hmac(env.SESSION_SECRET,p))return false;
  try{return JSON.parse(new TextDecoder().decode(fromB64url(p))).exp>Date.now()/1000}catch{return false}
}
const cookie=(value,maxAge)=>`fvrp_session=${value}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${maxAge}`;
const id=()=>crypto.randomUUID();
const safeName=s=>String(s||"").replace(/[\\/\0]/g,"_").trim().slice(0,180);
async function bodyJson(req){try{return await req.json()}catch{return {}}}
async function handle(request,env){
  const url=new URL(request.url), path=url.pathname, method=request.method;
  if(method==="OPTIONS")return new Response(null,{status:204,headers:cors(request,env)});
  const headers=cors(request,env);
  const reply=(data,status=200,extra={})=>json(data,status,{...headers,...extra});
  if(path==="/api/health")return reply({ok:true,service:"FILE VIEWER REMOTE PRO API",storage:"Cloudflare R2"});
  if(path==="/api/login"&&method==="POST"){
    if(!env.ACCESS_PASSWORD||!env.SESSION_SECRET)return reply({error:"Worker secrets ACCESS_PASSWORD dan SESSION_SECRET belum diatur"},500);
    const data=await bodyJson(request);
    if(typeof data.password!=="string"||data.password!==env.ACCESS_PASSWORD)return reply({error:"Password akses salah"},401);
    const token=await makeToken(env);
    return new Response(JSON.stringify({ok:true}),{headers:{"content-type":"application/json",...headers,"set-cookie":cookie(token,Number(env.SESSION_TTL_SECONDS||604800))}});
  }
  if(path==="/api/logout"&&method==="POST")return new Response(JSON.stringify({ok:true}),{headers:{"content-type":"application/json",...headers,"set-cookie":cookie("",0)}});
  if(path==="/api/me"&&method==="GET")return (await validSession(request,env))?reply({ok:true}):reply({error:"Belum login"},401);
  if(!(await validSession(request,env)))return reply({error:"Sesi tidak valid. Silakan login kembali."},401);

  if(path==="/api/files"&&method==="GET"){
    const parent=url.searchParams.get("parent")||null;
    const result=await env.DB.prepare("SELECT id,parent_id,name,kind,mime_type,size,created_at,updated_at FROM entries WHERE parent_id IS ? ORDER BY kind DESC,name COLLATE NOCASE").bind(parent).all();
    const crumbs=[];let p=parent,guard=0;
    while(p&&guard++<30){const row=await env.DB.prepare("SELECT id,parent_id,name FROM entries WHERE id=? AND kind='folder'").bind(p).first();if(!row)break;crumbs.unshift({id:row.id,name:row.name});p=row.parent_id}
    return reply({items:result.results||[],breadcrumbs:crumbs});
  }
  if(path==="/api/folders"&&method==="POST"){
    const d=await bodyJson(request),name=safeName(d.name);
    if(!name)return reply({error:"Nama folder wajib diisi"},400);
    if(d.parent_id){const p=await env.DB.prepare("SELECT id FROM entries WHERE id=? AND kind='folder'").bind(d.parent_id).first();if(!p)return reply({error:"Folder induk tidak ditemukan"},404)}
    const now=new Date().toISOString(),newId=id();
    await env.DB.prepare("INSERT INTO entries(id,parent_id,name,kind,created_at,updated_at) VALUES(?,?,?,'folder',?,?)").bind(newId,d.parent_id||null,name,now,now).run();
    return reply({ok:true,id:newId});
  }
  if(path==="/api/upload"&&method==="POST"){
    const form=await request.formData(),file=form.get("file"),parent=form.get("parent_id")||null;
    if(!file||typeof file.arrayBuffer!=="function")return reply({error:"File tidak ditemukan"},400);
    const max=Number(env.MAX_UPLOAD_BYTES||MAX_DEFAULT);
    if(file.size>max)return reply({error:`Ukuran file melebihi batas ${Math.round(max/1024/1024)} MB`},413);
    if(parent){const p=await env.DB.prepare("SELECT id FROM entries WHERE id=? AND kind='folder'").bind(parent).first();if(!p)return reply({error:"Folder tujuan tidak ditemukan"},404)}
    const fileId=id(),name=safeName(file.name)||"file",key=`objects/${fileId}`;
    await env.FILES.put(key,file.stream(),{httpMetadata:{contentType:file.type||"application/octet-stream"}});
    const now=new Date().toISOString();
    try{await env.DB.prepare("INSERT INTO entries(id,parent_id,name,kind,object_key,mime_type,size,created_at,updated_at) VALUES(?,?,?,'file',?,?,?,?,?)").bind(fileId,parent,name,key,file.type||"application/octet-stream",file.size,now,now).run()}
    catch(e){await env.FILES.delete(key);throw e}
    return reply({ok:true,id:fileId,name,size:file.size});
  }
  const contentMatch=path.match(/^\/api\/files\/([0-9a-f-]+)\/content$/i);
  if(contentMatch&&method==="GET"){
    const row=await env.DB.prepare("SELECT * FROM entries WHERE id=? AND kind='file'").bind(contentMatch[1]).first();
    if(!row)return reply({error:"File tidak ditemukan"},404);
    const object=await env.FILES.get(row.object_key);if(!object)return reply({error:"Objek file tidak ditemukan di R2"},404);
    const disposition=url.searchParams.get("download")==="1"?"attachment":"inline";
    const headers2={...headers,"content-type":row.mime_type||"application/octet-stream","content-length":String(row.size),"content-disposition":`${disposition}; filename*=UTF-8''${encodeURIComponent(row.name)}`,"x-file-name":encodeURIComponent(row.name),"cache-control":"private, no-store"};
    return new Response(object.body,{headers:headers2});
  }
  const itemMatch=path.match(/^\/api\/files\/([0-9a-f-]+)$/i);
  if(itemMatch&&method==="DELETE"){
    const row=await env.DB.prepare("SELECT * FROM entries WHERE id=?").bind(itemMatch[1]).first();
    if(!row)return reply({error:"Item tidak ditemukan"},404);
    if(row.kind==="folder"){
      const descendants=await env.DB.prepare("SELECT id,kind,object_key FROM entries WHERE parent_id=?").bind(row.id).all();
      if((descendants.results||[]).length)return reply({error:"Folder tidak kosong. Hapus isi folder terlebih dahulu."},409);
    }else if(row.object_key){await env.FILES.delete(row.object_key)}
    await env.DB.prepare("DELETE FROM entries WHERE id=?").bind(row.id).run();
    return reply({ok:true});
  }
  return reply({error:"Endpoint tidak ditemukan"},404);
}
export default {async fetch(request,env){try{return await handle(request,env)}catch(e){return json({error:"Kesalahan server: "+(e?.message||"unknown")},500)}}};
