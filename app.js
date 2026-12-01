(() => {
  const API = (window.FILE_VIEWER_CONFIG?.API_BASE || "").replace(/\/$/, "");
  const $ = id => document.getElementById(id);
  let currentFolder = null, items = [], allFolders = [];
  const human = n => { if(!n) return "0 B"; const u=["B","KB","MB","GB","TB"]; let i=0; while(n>=1024&&i<u.length-1){n/=1024;i++} return `${n.toFixed(i?1:0)} ${u[i]}`; };
  const esc = s => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const toast = msg => { $("toast").textContent=msg; $("toast").classList.add("show"); setTimeout(()=>$("toast").classList.remove("show"),2600); };
  async function api(path, opts={}) {
    if(!API || API.includes("GANTI-DENGAN")) throw new Error("URL API Worker belum diatur di public/config.js");
    const res = await fetch(API+path,{credentials:"include",...opts});
    const type=res.headers.get("content-type")||"";
    if(!res.ok){let msg="Permintaan gagal";try{msg=(type.includes("json")?(await res.json()).error:await res.text())||msg}catch{};throw new Error(msg)}
    return type.includes("json")?res.json():res;
  }
  function showApp(){ $("loginView").classList.add("hidden"); $("appView").classList.remove("hidden"); }
  function showLogin(){ $("appView").classList.add("hidden"); $("loginView").classList.remove("hidden"); }
  async function boot(){try{await api("/api/me");showApp();await load()}catch{showLogin()}}
  $("loginForm").addEventListener("submit",async e=>{e.preventDefault();$("loginError").textContent="";try{await api("/api/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({password:$("password").value})});$("password").value="";showApp();await load()}catch(err){$("loginError").textContent=err.message}});
  $("logoutBtn").onclick=async()=>{try{await api("/api/logout",{method:"POST"})}catch{}showLogin()};
  async function load(){try{const data=await api("/api/files?parent="+encodeURIComponent(currentFolder||""));items=data.items;allFolders=data.breadcrumbs||[];render()}catch(e){toast(e.message)}}
  function render(){
    const crumbs=[{id:null,name:"Cloud Drive"},...allFolders];$("breadcrumbs").innerHTML=crumbs.map((x,i)=>`${i?" / ":""}<span class="crumb" data-id="${esc(x.id||"")}">${esc(x.name)}</span>`).join("");
    $("breadcrumbs").querySelectorAll(".crumb").forEach(el=>el.onclick=()=>{currentFolder=el.dataset.id||null;load()});
    const q=$("searchInput").value.toLowerCase();const shown=items.filter(x=>x.name.toLowerCase().includes(q));
    $("fileCount").textContent=items.filter(x=>x.kind==="file").length;
    $("totalSize").textContent=human(items.reduce((a,x)=>a+(x.size||0),0));
    $("itemSummary").textContent=`${shown.length} item di folder ini`;
    $("fileGrid").innerHTML=shown.map(x=>{const folder=x.kind==="folder";const ext=x.name.split(".").pop().toLowerCase();const icon=folder?"📁":({pdf:"📕",png:"🖼️",jpg:"🖼️",jpeg:"🖼️",gif:"🖼️",webp:"🖼️",mp4:"🎬",mp3:"🎵",zip:"🗜️",doc:"📘",docx:"📘",xls:"📗",xlsx:"📗",txt:"📄"}[ext]||"📄");return `<article class="file-card"><div class="file-top"><span class="file-icon">${icon}</span><span class="file-meta">${folder?"FOLDER":human(x.size||0)}</span></div><div class="file-name" title="${esc(x.name)}">${esc(x.name)}</div><div class="file-meta">${folder?"Folder bersama":new Date(x.updated_at).toLocaleString("id-ID")}</div><div class="file-actions">${folder?`<button data-open="${esc(x.id)}">Buka</button>`:`<button data-download="${esc(x.id)}">Unduh</button><button data-preview="${esc(x.id)}">Preview</button>`}<button data-delete="${esc(x.id)}">Hapus</button></div></article>`}).join("");
    $("emptyState").classList.toggle("hidden",shown.length!==0);
    $("fileGrid").querySelectorAll("[data-open]").forEach(b=>b.onclick=()=>{currentFolder=b.dataset.open;load()});
    $("fileGrid").querySelectorAll("[data-download]").forEach(b=>b.onclick=()=>download(b.dataset.download,false));
    $("fileGrid").querySelectorAll("[data-preview]").forEach(b=>b.onclick=()=>download(b.dataset.preview,true));
    $("fileGrid").querySelectorAll("[data-delete]").forEach(b=>b.onclick=async()=>{if(confirm("Hapus item ini?"))try{await api("/api/files/"+b.dataset.delete,{method:"DELETE"});toast("Item dihapus");load()}catch(e){toast(e.message)}});
  }
  async function download(id,preview){try{const r=await api(`/api/files/${id}/content`);const blob=await r.blob();const url=URL.createObjectURL(blob);if(preview){window.open(url,"_blank","noopener");setTimeout(()=>URL.revokeObjectURL(url),60000)}else{const a=document.createElement("a");a.href=url;a.download=r.headers.get("x-file-name")||"download";a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)}}catch(e){toast(e.message)}}
  async function upload(files){if(!files.length)return;for(const f of files){const wrap=$("progressWrap");wrap.classList.remove("hidden");$("progressText").textContent="Mengunggah "+f.name;$("progressPct").textContent="0%";$("progressBar").style.width="0%";try{const form=new FormData();form.append("file",f);form.append("parent_id",currentFolder||"");await api("/api/upload",{method:"POST",body:form});$("progressPct").textContent="100%";$("progressBar").style.width="100%"}catch(e){toast(f.name+": "+e.message)}}setTimeout(()=>$("progressWrap").classList.add("hidden"),900);toast("Proses upload selesai");load()}
  $("fileInput").addEventListener("change",e=>{upload([...e.target.files]);e.target.value=""});
  $("newFolderBtn").onclick=async()=>{const name=prompt("Nama folder baru:");if(!name?.trim())return;try{await api("/api/folders",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:name.trim(),parent_id:currentFolder})});toast("Folder dibuat");load()}catch(e){toast(e.message)}};
  $("refreshBtn").onclick=load;$("searchInput").oninput=render;
  const dz=$("dropZone");["dragenter","dragover"].forEach(n=>dz.addEventListener(n,e=>{e.preventDefault();dz.classList.add("drag")}));["dragleave","drop"].forEach(n=>dz.addEventListener(n,e=>{e.preventDefault();dz.classList.remove("drag")}));dz.addEventListener("drop",e=>upload([...e.dataTransfer.files]));
  boot();
})();
