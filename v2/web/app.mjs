import {initialize,unlock,recover,encryptVault,decryptVault,changeMaster} from './crypto.mjs';
import {importLegacy,emptyVault,generatePassword,itemTemplates,templateFields,reorderItems,reorderFields} from './model.mjs';
import {enrollPasskey,unlockPasskey,listPasskeys,revokePasskey} from './passkey.mjs';
import {readCache,storeCache,dropCache,queueDraft,cachedData,backupObject,restoreBackup} from './cache.mjs';
import {native,nativeAvailable,nativeProtect,nativeUnlock,nativeForget,nativeRequest,setGateway,clearGateway,nativePickJson} from './native.mjs';
const root=document.querySelector('#root');const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const button=(title,fn,cls)=>{const b=el('button',title,cls);b.type='button';b.onclick=()=>Promise.resolve().then(fn).catch(err=>notice(err.message));return b};
const input=(label,type='text',value='')=>{const l=el('label',label),i=el('input');i.type=type;i.value=value;i.autocomplete='off';l.append(i);return [l,i]};
const themeChoices=[['system','跟隨系統'],['light','亮色'],['dark','暗色']];
const systemTheme=matchMedia('(prefers-color-scheme: dark)');
let themePreference='system';
try{const saved=localStorage.getItem('vault-theme');if(themeChoices.some(([k])=>k===saved))themePreference=saved}catch{}
function applyTheme(){
 const resolved=themePreference==='system'?(systemTheme.matches?'dark':'light'):themePreference;
 document.documentElement.dataset.theme=resolved;
 document.querySelector('meta[name="theme-color"]')?.setAttribute('content',resolved==='dark'?'#111a29':'#f7f9fc');
}
function setTheme(value){
 if(!themeChoices.some(([k])=>k===value))return;
 themePreference=value;try{localStorage.setItem('vault-theme',value)}catch{}
 applyTheme();for(const control of document.querySelectorAll('.theme-select'))control.value=value;
}
function themeControl(){
 const sel=el('select',undefined,'theme-select');sel.setAttribute('aria-label','外觀主題');
 for(const [id,name] of themeChoices){const option=el('option',name);option.value=id;sel.append(option)}
 sel.value=themePreference;sel.onchange=()=>setTheme(sel.value);return sel;
}
systemTheme.addEventListener('change',()=>{if(themePreference==='system')applyTheme()});applyTheme();
let cache,offline=false,envelope,bundle,data,revision,selected,filter='all',query='',revealed=new Set(),busy=false,epoch=0,timer,external,appActive=true;
function notice(msg){const n=document.querySelector('#notice');n.textContent=msg;n.className='show';setTimeout(()=>n.className='',3500)}
function argon(opts){if(!globalThis.hashwasm?.argon2id)throw Error('Argon2id 模組未載入');return globalThis.hashwasm.argon2id(opts)}
async function api(path,method='GET',body,token){const headers={...(body?{'Content-Type':'application/json'}:{}),...(token?{'X-Vault-Authorization':'Bearer '+token}:{})};if(native)return nativeRequest(path,method,body,headers);const r=await fetch(path,{method,cache:'no-store',headers,...(body?{body:JSON.stringify(body)}:{})});if(!r.ok){const e=Error(r.status===409?'同步衝突：保留本機草稿，不會覆蓋其他裝置':`操作失敗 (${r.status})`);e.status=r.status;throw e;}return r.json()}
function lock(){destroySortables();if(external){clearTimeout(external.deadline);external=undefined}document.body.classList.remove('system-ui');clearGateway();epoch++;bundle=data=envelope=cache=undefined;offline=false;selected=undefined;revision=undefined;revealed.clear();clearTimeout(timer);login()}
function touch(){clearTimeout(timer);if(bundle)timer=setTimeout(lock,300000)}
document.addEventListener('pointerdown',touch);document.addEventListener('keydown',touch);function background(){if(!external)lock()}
document.addEventListener('visibilitychange',()=>{if(document.hidden)background()});
if(native)globalThis.Capacitor?.Plugins?.App?.addListener('appStateChange',({isActive})=>{appActive=isActive;if(!isActive)background()});
// Only a directly initiated, expected native system UI can defer background lock.
// Hide vault contents while it is open, enforce a finite deadline and invalidate stale results.
async function systemUI(action){
 if(!native)return action();
 if(external)throw Error('已有系統操作進行中');
 const generation=epoch,scope={expires:Date.now()+90000};external=scope;document.body.classList.add('system-ui');clearTimeout(timer);
 let timeout;const expired=new Promise((_,reject)=>{timeout=scope.deadline=setTimeout(()=>{if(external===scope)lock();reject(Error('系統操作逾時，請重新解鎖'))},90000)});
 try{
  const result=await Promise.race([action(),expired]);
  for(let i=0;(document.hidden||!appActive)&&i<20;i++)await new Promise(r=>setTimeout(r,100));
  if(epoch!==generation||external!==scope||document.hidden||!appActive||Date.now()>=scope.expires){if(external===scope)lock();throw Error('操作已取消，請重新解鎖')}
  return result;
 }finally{clearTimeout(timeout);if(external===scope){external=undefined;document.body.classList.remove('system-ui');if(document.hidden||!appActive)lock();else touch()}}
}

function brand(){const n=el('div',undefined,'brand');n.append(el('span','S','mark'),el('span','Secure Vault'));return n}
function login(mode=(!native&&localStorage.getItem('vault-trusted')==='yes'&&localStorage.getItem('vault-passkey')==='yes'?'passkey':'unlock')){root.replaceChildren();const panel=el('section',undefined,'login');const head=el('div',undefined,'login-head');head.append(brand(),themeControl());panel.append(head,el('h2',mode==='setup'?'建立私人密碼庫':mode==='recover'?'復原密碼庫':mode==='biometric'?'指紋解鎖':mode==='passkey'?'通行金鑰解鎖':'解鎖密碼庫'),el('small','以主密碼或受信任的裝置解鎖','login-subtitle'));const tabs=el('div',undefined,'tabs');for(const [name,m] of [['解鎖','unlock'],['初始化','setup'],['復原','recover'],[native?'指紋解鎖':'通行金鑰',native?'biometric':'passkey']])tabs.append(button(name,()=>login(m),m===mode?'active-tab':''));panel.append(tabs);const form=el('form');const [idL,id]=input(mode==='setup'?'初始化權杖':'密碼庫 ID',mode==='setup'?'password':'text',mode==='setup'?'':localStorage.getItem('vault-id')||'');const [passL,pass]=input(mode==='recover'?'離線復原金鑰':'主密碼','password');pass.autocomplete=mode==='setup'?'new-password':'current-password';const submit=el('button',mode==='setup'?'建立': '解鎖','primary');submit.type='submit';form.append(idL);if(mode!=='passkey'&&mode!=='biometric')form.append(passL);const [gateL,gate]=input('網站通行密碼（首次或主密碼解鎖）','password');const [userL,user]=input('網站登入帳號','text',localStorage.getItem('gateway-user')||'ken');if(native&&mode!=='biometric')form.append(userL,gateL);const remember=el('input');remember.type='checkbox';const rememberLabel=el('label','記住此瀏覽器 30 天（僅限私人裝置）','check remember-device');rememberLabel.prepend(remember);const rememberStatus=el('small','正在確認此瀏覽器的信任狀態…','remember-status muted');let rememberChanged=false;
 if(!native&&mode!=='setup'){
  form.append(rememberLabel,rememberStatus);remember.disabled=true;
  remember.onchange=()=>{rememberChanged=true;rememberStatus.textContent=remember.checked?'解鎖後將信任此瀏覽器 30 天。':'解鎖後將取消信任此瀏覽器。'};
  void api('/api/trusted-device/status').then(s=>{
   if(!panel.isConnected)return;
   remember.checked=s.remembered===true;
   if(remember.checked){localStorage.setItem('vault-trusted','yes');const days=Math.max(1,Math.ceil((s.expiresAt*1000-Date.now())/86400000));rememberStatus.textContent='已信任此瀏覽器 · 剩餘 '+days+' 天'}
   else{localStorage.removeItem('vault-trusted');rememberStatus.textContent='尚未信任此瀏覽器'}
  }).catch(()=>{if(panel.isConnected)rememberStatus.textContent='目前無法確認信任狀態；仍可使用主密碼解鎖。'}).finally(()=>{remember.disabled=false});
 }
 form.append(submit);form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;const generation=++epoch;try{if(native&&mode!=='biometric')setGateway(gate.value,user.value.trim());if(mode==='setup'){if(pass.value.length<14)throw Error('主密碼至少 14 字元');const init=await initialize(pass.value,argon);const p=await encryptVault(init.bundle,init.envelope.id,1,emptyVault());await api('/api/setup','POST',{envelope:init.envelope,sync:init.bundle.sync,payload:p},id.value);if(generation!==epoch)return;envelope=init.envelope;bundle=init.bundle;data=emptyVault();revision=1;cache={format:2,envelope,revision,payload:p};storeCache(envelope,revision,p);localStorage.setItem('vault-id',envelope.id);panel.replaceChildren(brand(),el('h2','離線復原金鑰'),el('p','請離線保存此金鑰及密碼庫 ID，離開後不再顯示。'),el('p',envelope.id),el('p',init.recoveryCode),button('已離線保存，進入密碼庫',()=>{render();touch()},'primary'));touch();return}const vid=id.value.trim();let env,stored,c=readCache(vid);offline=false;const nativeBundle=mode==='biometric'?await systemUI(()=>nativeUnlock(vid)):null;if(generation!==epoch)return;if(nativeBundle){setGateway(nativeBundle.gateway,nativeBundle.gatewayUser);delete nativeBundle.gateway;delete nativeBundle.gatewayUser}
try{env=await api('/api/envelope/'+encodeURIComponent(vid))}catch(e){if(e.status||!c||mode==='passkey')throw e;env=c.envelope;offline=true}
const b=mode==='biometric'?nativeBundle:mode==='passkey'?await unlockPasskey(api,vid):mode==='recover'?await recover(env,pass.value):await unlock(env,pass.value,argon);
if(!offline){try{stored=await api('/api/vault/'+env.id,'GET',undefined,b.sync)}catch(e){if(e.status||!c)throw e;offline=true}}
if(!c?.pending&&stored)c={format:2,envelope:env,revision:stored.revision,payload:stored.payload};
if(!c)throw Error('沒有可用的離線資料');c={...c,envelope:env};
const decoded=await cachedData(c,b);if(generation!==epoch)return;envelope=env;bundle=b;data=decoded;revision=c.revision;cache=c;persistCache();localStorage.setItem('vault-id',env.id);if(native&&mode!=='biometric')localStorage.setItem('gateway-user',user.value.trim());pass.value='';if(!native&&mode==='passkey')localStorage.setItem('vault-passkey','yes');let rememberMessage='';if(!native&&rememberChanged){if(offline)rememberMessage='離線解鎖成功，信任狀態未變更';else{try{await api('/api/trusted-device/'+env.id,'POST',{action:remember.checked?'remember':'forget'},b.sync);const status=await api('/api/trusted-device/status');if(status.remembered)localStorage.setItem('vault-trusted','yes');else localStorage.removeItem('vault-trusted');rememberMessage=status.remembered===remember.checked?(remember.checked?'已記住此瀏覽器，密碼庫仍需解鎖':'已取消信任此瀏覽器'):'信任狀態未成功變更，請至設定重試'}catch{rememberMessage='已解鎖，但無法變更信任狀態，請至設定重試'}}}if(generation!==epoch)return;render();touch();if(rememberMessage)notice(rememberMessage)}catch(e){if(!bundle)clearGateway();notice(e.message==='The operation failed for an operation-specific reason'?'無法解鎖':e.message)}finally{pass.value='';gate.value='';submit.disabled=false}};panel.append(form,el('small','尚未完成正式安全審查，請使用測試資料。','release-note'));root.append(panel)}
function persistCache(){storeCache(cache.envelope,cache.revision,cache.payload,cache.pending)}
async function syncNow(){
 if(busy||!bundle)throw Error('請稍候');busy=true;const generation=epoch,b=bundle,id=envelope.id,c=cache;
 try{
  const remote=await api('/api/vault/'+id,'GET',undefined,b.sync),freshEnvelope=await api('/api/envelope/'+id);
  if(epoch!==generation)return;envelope=freshEnvelope;cache={...cache,envelope};
  if(c.pending){
   if(remote.revision===c.revision+1&&remote.payload.iv===c.pending.payload.iv&&remote.payload.ct===c.pending.payload.ct){
    cache={format:2,envelope,revision:remote.revision,payload:remote.payload};
   }else if(remote.revision!==c.revision){offline=false;persistCache();notice('同步衝突：本機草稿保留，請先匯出加密備份再處理');return}
   else{
    const result=await api('/api/vault/'+id,'PUT',{revision:c.revision,payload:c.pending.payload},b.sync);
    if(epoch!==generation)return;
    cache={format:2,envelope,revision:result.revision,payload:c.pending.payload};
   }
  }else cache={format:2,envelope,revision:remote.revision,payload:remote.payload};
  const decoded=await cachedData(cache,b);if(epoch!==generation)return;
  data=decoded;revision=cache.revision;persistCache();offline=false;render();notice('已同步');
 }catch(e){if(epoch===generation){if(!e.status){offline=true;render();notice('離線：加密草稿保留在本機')}else notice(e.message)}}
 finally{busy=false}
}
async function save(next){
 if(busy||!bundle)throw Error('請稍候');busy=true;const generation=epoch;
 try{
  const pending=await queueDraft(cache,bundle,next);if(epoch!==generation)return;
  const previous=cache;cache={...cache,pending};
  try{persistCache()}catch(e){cache=previous;throw Error('加密快取空間不足，未儲存')}
  data=next;render();notice('已儲存加密草稿');
 }finally{busy=false}
 if(epoch===generation)await syncNow();
}
function downloadBackup(){
 const blob=new Blob([JSON.stringify(backupObject(cache))],{type:'application/json'});
 const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download='secure-vault-encrypted.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function browserPickJson(){
 return new Promise((resolve,reject)=>{
  const f=el('input');f.type='file';f.accept='.json,application/json';f.hidden=true;document.body.append(f);
  const finish=(value,error)=>{f.remove();error?reject(error):resolve(value)};
  f.oncancel=()=>finish(null);
  f.onchange=async()=>{try{const file=f.files[0];if(!file)return finish(null);if(file.size>4*1024*1024)throw Error('備份檔不可超過 4 MB');finish(await file.text())}catch(e){finish(null,e)}};
  f.click();
 });
}
async function restoreFile(){
 const generation=epoch;
 const raw=await (native?systemUI(nativePickJson):browserPickJson());
 if(raw===null||!bundle||generation!==epoch)return;
 let obj;try{obj=JSON.parse(raw.replace(/^\uFEFF/,''))}catch{throw Error('不是有效的 JSON 備份檔')}
 if(obj?.version===1){
  const incoming=importLegacy(obj),count=incoming.groups.reduce((n,g)=>n+g.items.length,0);
  if(!confirm('偵測到舊版備份：'+incoming.groups.length+' 個分類、'+count+' 個項目。合併匯入？現有資料不會被覆蓋。'))return;
  if(!bundle||epoch!==generation)return;
  const n=structuredClone(data);n.groups.push(...incoming.groups);await save(n);
 }else{
  const n=await restoreBackup(obj,bundle,envelope.id);
  if(epoch!==generation||!bundle)return;
  if(confirm('還原此密碼庫的加密備份？將取代目前資料。')&&epoch===generation)await save(n);
 }
}
async function fingerprintSettings(){
 const generation=epoch,id=envelope.id,status=await nativeAvailable(id);
 if(epoch!==generation||!bundle)return;
 if(!status.available)throw Error('此裝置沒有可用的強生物辨識，請確認 Android 設定已註冊指紋');
 if(status.enrolled){if(confirm('停用此手機的指紋解鎖？')){await nativeForget(id);notice('已停用指紋解鎖')}}
 else{await systemUI(()=>nativeProtect(id,bundle));if(epoch===generation)notice('已啟用指紋解鎖')}
}
async function deviceSettings(){
 const generation=epoch,id=envelope.id,token=bundle.sync;const devices=await listPasskeys(api,id,token);if(generation!==epoch)return;
 const d=root.querySelector('.detail');root.querySelector('.layout').classList.add('selected');d.replaceChildren(button('‹ 返回',render),el('h2','通行金鑰管理'),el('p','僅支援 PRF 的通行金鑰可直接解鎖。移除後不會刪除密碼庫。','muted'));
 for(const device of devices){const r=el('div',undefined,'fieldrow');r.append(el('span',device.label+(device.ready?'':'（未完成）'),'fieldvalue'),button('移除',async()=>{if(confirm('停止使用此通行金鑰登入？')){await revokePasskey(api,id,token,device.credential);if(generation===epoch)await deviceSettings()}},'danger'));d.append(r)}
 d.append(button('註冊通行金鑰',async()=>{const label=prompt('裝置名稱','我的裝置');if(!label?.trim())return;await enrollPasskey(api,id,bundle,label.trim().slice(0,80));if(generation===epoch){localStorage.setItem('vault-passkey','yes');notice('通行金鑰已註冊');await deviceSettings()}},'primary'));
}
async function resolveConflict(){
 if(!cache.pending)return;
 if(!confirm('確定捨棄本機尚未同步的草稿？請先匯出加密備份。'))return;
 const generation=epoch,b=bundle,id=envelope.id,r=await api('/api/vault/'+id,'GET',undefined,b.sync);const decoded=await decryptVault(b,id,r.revision,r.payload);if(generation!==epoch)return;
 cache={format:2,envelope,revision:r.revision,payload:r.payload};data=decoded;revision=r.revision;persistCache();render();notice('已載入伺服器版本');
}
function categories(){
 const d=root.querySelector('.detail');root.querySelector('.layout').classList.add('selected');d.replaceChildren(button('‹ 返回',render),el('h2','分類管理'),button('＋ 新增分類',()=>{const name=prompt('分類名稱');if(name?.trim()){const n=structuredClone(data);n.groups.push({id:crypto.randomUUID(),name:name.trim(),items:[]});return save(n)}},'primary'));
 for(let i=0;i<data.groups.length;i++){
  const g=data.groups[i],r=el('div',undefined,'fieldrow');
  r.append(el('span',g.name+' · '+g.items.length+' 項','fieldvalue'),button('重新命名',async()=>{const name=prompt('分類名稱',g.name);if(!name?.trim())return;const n=structuredClone(data);n.groups[i].name=name.trim().slice(0,300);await save(n)}));
  if(i>0)r.append(button('↑',async()=>{const n=structuredClone(data);[n.groups[i-1],n.groups[i]]=[n.groups[i],n.groups[i-1]];await save(n)}));
  if(i<data.groups.length-1)r.append(button('↓',async()=>{const n=structuredClone(data);[n.groups[i+1],n.groups[i]]=[n.groups[i],n.groups[i+1]];await save(n)}));
  if(!g.items.length)r.append(button('刪除空分類',async()=>{if(!confirm('刪除此空分類？'))return;const n=structuredClone(data);n.groups.splice(i,1);filter='all';await save(n)},'danger'));
  const box=el('div',undefined,'field');box.append(r);d.append(box);
 }
}
function securityForm(title,description,fields,action){
 const d=root.querySelector('.detail');root.querySelector('.layout').classList.add('selected');
 d.replaceChildren(button('‹ 返回',settings,'back'),el('h2',title),el('p',description,'muted'));
 const f=el('form',undefined,'securityform'),values={};
 for(const [key,label,type,initial] of fields){const [l,v]=input(label,type,initial||'');v.required=true;if(type==='password')v.autocomplete='off';f.append(l);values[key]=v}
 const submit=el('button','儲存變更','primary');submit.type='submit';f.append(submit);
 f.onsubmit=async e=>{e.preventDefault();if(busy||!bundle)return;busy=true;submit.disabled=true;const generation=epoch;
  try{await action(Object.fromEntries(Object.entries(values).map(([k,v])=>[k,v.value])),generation)}
  catch(e){notice(e.name==='OperationError'?'目前主密碼不正確':e.status===403?'目前帳密不正確或驗證失敗':e.status===409?'其他裝置已變更設定，請重新登入':e.message)}
  finally{busy=false;submit.disabled=false;for(const v of Object.values(values))if(v.type==='password')v.value=''}
 };d.append(f);
}
function masterSettings(){
 securityForm('變更主密碼','主密碼只在本機用於解密金鑰。復原金鑰與密碼項目不變。已存在的舊離線備份無法遠端撤銷。',[['current','目前主密碼','password'],['password','新主密碼（至少 14 字元）','password'],['confirm','再次輸入新主密碼','password']],async(v,generation)=>{
  if(v.password!==v.confirm)throw Error('兩次輸入的新主密碼不一致');
  if(offline)throw Error('變更主密碼需要連線');
  const id=envelope.id,b=bundle,env=await api('/api/envelope/'+id);
  if(epoch!==generation)return;
  const change=await changeMaster(env,b,v.current,v.password,argon);
  if(epoch!==generation)return;
  const next=await api('/api/master/'+id,'POST',change,b.sync);
  if(epoch!==generation)return;
  envelope=next;cache={...cache,envelope:next};persistCache();lock();notice('主密碼已更新，請使用新主密碼登入');
 });
}
function gatewaySettings(){
 securityForm('變更網站登入帳密','網頁與 Android 共用此帳密。變更後所有裝置需使用新帳密；手機指紋可能需要重新註冊。',[['oldUser','目前網站帳號','text',localStorage.getItem('gateway-user')||'ken'],['oldPassword','目前網站通行密碼','password'],['newUser','新網站帳號','text',localStorage.getItem('gateway-user')||'ken'],['newPassword','新網站通行密碼（至少 16 字元）','password'],['confirm','再次輸入新通行密碼','password'],['master','目前主密碼','password']],async(v,generation)=>{
  if(!/^[A-Za-z0-9_.@-]{1,64}$/.test(v.newUser)||!/^[!-~]{16,128}$/.test(v.newPassword))throw Error('帳號限英數、._@-；密碼 16–128 個非空白 ASCII 字元');
  if(v.newPassword!==v.confirm)throw Error('兩次輸入的新通行密碼不一致');
  if(offline)throw Error('變更網站帳密需要連線');
  const id=envelope.id,b=bundle,env=await api('/api/envelope/'+id),verified=await unlock(env,v.master,argon);
  if(verified.dek!==b.dek||verified.sync!==b.sync)throw Error('主密碼不正確');
  if(epoch!==generation)return;
  await api('/api/gateway/'+id,'POST',{oldUser:v.oldUser,oldPassword:v.oldPassword,newUser:v.newUser,newPassword:v.newPassword},b.sync);
  if(epoch!==generation)return;
  localStorage.setItem('gateway-user',v.newUser);
  if(native){try{await nativeForget(id)}catch{}}
  if(!native)localStorage.removeItem('vault-trusted');
  lock();notice('網站帳密已更新，請使用新帳密登入');
  if(!native)setTimeout(()=>location.reload(),500);
 });
}
async function trustedSettings(){
 const generation=epoch,id=envelope.id,token=bundle.sync;
 const status=await api('/api/trusted-device/'+id,'POST',{action:'status'},token);
 if(generation!==epoch)return;
 const d=root.querySelector('.detail');root.querySelector('.layout').classList.add('selected');
 d.replaceChildren(button('‹ 返回',settings,'back'),el('h2','信任此瀏覽器'),el('p',status.remembered?'目前瀏覽器已受信任':'目前瀏覽器未受信任','muted'),el('p','記住網站通行驗證 30 天，不儲存主密碼。請搭配通行金鑰快速解鎖；共用電腦不建議啟用。','muted'));
 const action=async(a)=>{if(a==='forget-all'&&!confirm('撤銷所有瀏覽器的信任狀態？'))return;await api('/api/trusted-device/'+id,'POST',{action:a},token);if(a==='remember')localStorage.setItem('vault-trusted','yes');else localStorage.removeItem('vault-trusted');if(generation===epoch){notice(a==='remember'?'此瀏覽器已受信任':'已撤銷信任');await trustedSettings()}};
 d.append(button('信任此瀏覽器 30 天',()=>action('remember'),'primary'),button('取消信任此瀏覽器',()=>action('forget')),button('取消信任所有瀏覽器',()=>action('forget-all'),'danger'));
}
function settings(){
 const d=root.querySelector('.detail');root.querySelector('.layout').classList.add('selected');d.replaceChildren(button('‹ 返回',()=>{selected=undefined;render()},'back'),el('h2','設定'));
 const group=(title,rows)=>{const box=el('section',undefined,'settingsgroup');box.append(el('h3',title));for(const [name,desc,action] of rows){const row=button('',action,'settingsrow');const words=el('span',undefined,'settingswords');words.append(el('strong',name),el('small',desc));row.append(words,el('span','›','chevron'));box.append(row)}d.append(box)};
 const appearance=el('section',undefined,'settingsgroup appearance-group');appearance.append(el('h3','外觀'));
 const themeRow=el('div',undefined,'appearance-row');const words=el('div',undefined,'settingswords');words.append(el('strong','顯示主題'),el('small','亮色、暗色或跟隨系統'));themeRow.append(words,themeControl());appearance.append(themeRow);d.append(appearance);
 group('登入與安全性',[['變更網站登入帳密','修改網頁與 App 共用的通行帳密',gatewaySettings],['變更主密碼','重新加密主密碼金鑰，不改動資料',masterSettings],[native?'指紋設定':'通行金鑰',native?'使用 Android 生物辨識解鎖':'管理裝置的通行金鑰',native?fingerprintSettings:deviceSettings],...(!native?[['信任此瀏覽器','記住網站通行驗證 30 天',trustedSettings]]:[]),['鎖定密碼庫','立即清除解鎖狀態',lock]]);
 group('資料管理',[['分類管理','新增、重新命名與排序',categories],['加密備份','匯出加密 JSON',downloadBackup],['還原備份／匯入舊版','合併舊版或還原加密備份',restoreFile],...(cache?.pending?[['處理同步草稿','解決同步衝突',resolveConflict]]:[])]);
 const about=el('small','Secure Vault 2.1.5 · 尚未完成正式安全審查','about-version');d.append(about);
}
let sortables=[],disposingSorts=false;
function destroySortables(listOnly=false){disposingSorts=true;const current=sortables;sortables=[];for(const sortable of current){if(listOnly&&!sortable.el?.classList.contains('sort-list')){sortables.push(sortable);continue}try{sortable.destroy()}catch{}}disposingSorts=false}
async function commitOrder(groupId,ids,generation){
 if(generation!==epoch||!bundle)return;
 try{
  if(busy||query||filter==='fav')throw Error('請先完成同步或清除篩選');
  const group=data.groups.find(g=>g.id===groupId);
  if(group?.items.every((item,i)=>item.id===ids[i]))return;
  await save(reorderItems(data,groupId,ids));
 }catch(e){if(epoch===generation){render();notice(e.message)}}
}
function installSortable(container,groupId){
 if(!globalThis.Sortable)return;
 const generation=epoch;
 const sortable=new globalThis.Sortable(container,{
  animation:150,handle:'.drag-handle',draggable:'.sortable-row',dataIdAttr:'data-id',
  forceFallback:true,fallbackOnBody:true,fallbackTolerance:4,touchStartThreshold:4,
  ghostClass:'sort-ghost',chosenClass:'sort-chosen',dragClass:'sort-drag',
  onMove:()=>!busy&&epoch===generation&&!query&&filter!=='fav',
  onEnd:()=>{if(disposingSorts)return;const ids=sortable.toArray();void commitOrder(groupId,ids,generation)}
 });
 sortables.push(sortable);
}
function fieldHandle(label,onKey){
 const h=button('⠿',()=>{},'drag-handle field-handle');h.setAttribute('aria-label','拖曳欄位：'+label);h.title='拖曳欄位，或用方向鍵上下移動';
 h.addEventListener('keydown',e=>{if(!['ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();e.stopPropagation();onKey(e.key==='ArrowUp'?-1:1)});return h;
}
function moveField(container,node,delta){
 const nodes=[...container.children],from=nodes.indexOf(node),to=from+delta;if(to<0||to>=nodes.length)return false;
 if(delta<0)container.insertBefore(node,nodes[to]);else container.insertBefore(nodes[to],node);
 return true;
}
function installFieldSortable(container,onEnd){
 if(!globalThis.Sortable)return;
 const generation=epoch;
 const sortable=new globalThis.Sortable(container,{animation:150,handle:'.field-handle',draggable:'.sort-field',dataIdAttr:'data-id',forceFallback:true,fallbackOnBody:true,fallbackTolerance:4,touchStartThreshold:4,ghostClass:'sort-ghost',chosenClass:'sort-chosen',dragClass:'sort-drag',onMove:()=>!busy&&epoch===generation,onEnd:()=>{if(!disposingSorts&&epoch===generation)onEnd?.()}});
 sortables.push(sortable);
}
async function commitFieldOrder(g,i,container,generation){
 if(epoch!==generation||!bundle)return;
 try{if(busy)throw Error('請先完成同步');const ids=[...container.children].map(n=>n.dataset.id);if(i.fields.every((f,k)=>f.id===ids[k]))return;await save(reorderFields(data,g.id,i.id,ids))}
 catch(e){if(epoch===generation){render();notice(e.message)}}
}
function current(){for(const g of data.groups){const i=g.items.find(i=>i.id===selected);if(i)return{g,i}}return{}}
function render(){if(!bundle)return;destroySortables();root.replaceChildren();const layout=el('div',undefined,'layout'+(selected?' selected':''));const side=el('aside',undefined,'sidebar');side.append(brand());const nav=(title,id)=>button(title,()=>{filter=id;selected=undefined;query='';render()},'nav '+(filter===id?'active':''));side.append(el('p','密碼庫','sidehead'),nav('所有項目','all'),nav('我的收藏','fav'),el('p','分類','sidehead'));for(const g of data.groups)side.append(nav(g.name,g.id));side.append(button('＋ 新增分類',()=>{const name=prompt('分類名稱');if(name?.trim()){let n=structuredClone(data);n.groups.push({id:crypto.randomUUID(),name:name.trim(),items:[]});return save(n)}}),el('div',undefined,'spacer'));const tools=el('div',undefined,'toolbar');tools.append(button('同步',syncNow,'quiet'),button('鎖定',lock,'quiet'),button('設定',settings,'settingsbtn'));const state=el('small',cache?.pending?'有未同步的加密草稿':offline?'離線模式':'已同步','syncstate'+(cache?.pending||offline?' pending':''));side.append(state,tools);const listing=el('section',undefined,'listing');const top=el('div',undefined,'top');const headings=el('div',undefined,'listheading');headings.append(el('h2','密碼項目'),el('small',data.groups.reduce((n,g)=>n+g.items.filter(i=>filter==='all'||(filter==='fav'&&i.favorite)||filter===g.id).length,0)+' 個項目'));top.append(headings,button('＋ 新增',()=>edit(), 'primary'));listing.append(top);const mobile=el('select',undefined,'mobile');for(const [id,name] of [['all','所有項目'],['fav','收藏'],...data.groups.map(g=>[g.id,g.name])]){const o=el('option',name);o.value=id;mobile.append(o)}mobile.value=filter;mobile.onchange=()=>{filter=mobile.value;selected=undefined;render()};listing.append(mobile);let search=el('input',undefined,'search');search.placeholder='搜尋標題或欄位名稱';search.value=query;const list=el('div',undefined,'items');const sortHint=el('small','拖曳右側把手可調整分類內的順序','sort-hint');
 function fill(){
  destroySortables(true);list.replaceChildren();let count=0,canSort=false;
  const sortableView=!query&&filter!=='fav'&&!!globalThis.Sortable;
  for(const g of data.groups){
   if(filter!=='all'&&filter!=='fav'&&filter!==g.id)continue;
   const visible=g.items.filter(i=>(filter!=='fav'||i.favorite)&&(!query||[i.title,...i.fields.map(f=>f.label)].join(' ').toLowerCase().includes(query.toLowerCase())));
   if(!visible.length)continue;
   const section=el('section',undefined,'item-section'),rows=el('div',undefined,'sort-list');
   const reorder=sortableView&&visible.length===g.items.length&&visible.length>1;
   if(filter==='all'&&data.groups.length>1)section.append(el('h3',g.name,'item-group-heading'));
   for(const i of visible){
    const row=el('div',undefined,'sortable-row');row.dataset.id=i.id;
    const b=button('',()=>{selected=i.id;revealed.clear();render()},'item '+(selected===i.id?'active':''));
    const t=el('span',undefined,'itemtxt');t.append(el('strong',i.title),el('small',g.name));b.append(el('span',i.title[0]||'•','avatar'),t);row.append(b);
    if(reorder){
     const generation=epoch;
     const handle=button('⠿',()=>{},'drag-handle');handle.setAttribute('aria-label','拖曳排序：'+i.title);handle.title='拖曳排序，或用方向鍵上下移動';
     handle.addEventListener('keydown',e=>{
      if(!['ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();e.stopPropagation();
      if(epoch!==generation||busy||!bundle)return;
      const ids=g.items.map(x=>x.id),from=ids.indexOf(i.id),to=from+(e.key==='ArrowUp'?-1:1);
      if(to<0||to>=ids.length)return;[ids[from],ids[to]]=[ids[to],ids[from]];void commitOrder(g.id,ids,generation);
     });
     row.append(handle);canSort=true;
    }
    rows.append(row);count++;
   }
   section.append(rows);list.append(section);if(reorder)installSortable(rows,g.id);
  }
  sortHint.hidden=!canSort;if(!count)list.append(el('p','沒有符合項目','muted'));
 }
 search.oninput=()=>{query=search.value;fill()};
 listing.append(search,sortHint,list);fill();const detail=el('section',undefined,'detail');const {g,i}=current();if(!i){const empty=el('div',undefined,'empty');empty.append(el('h2','選擇一個項目'),el('p','從左側清單選取一筆資料。'));detail.append(empty)}else{detail.append(button('‹ 返回',()=>{selected=undefined;revealed.clear();render()},'mobile'));const h=el('div',undefined,'detailhead');const t=el('div');t.append(el('h2',i.title),el('small',g.name));h.append(el('span',i.title[0]||'•','avatar'),t,button(i.favorite?'★':'☆',()=>{let n=structuredClone(data);n.groups.find(x=>x.id===g.id).items.find(x=>x.id===i.id).favorite=!i.favorite;return save(n)}));const actions=el('div',undefined,'detailactions');actions.append(button('編輯項目',()=>edit(g,i),'primary'));detail.append(h,actions);const fieldList=el('div',undefined,'field-sort-list');const generation=epoch;if(i.fields.length>1)detail.append(el('small','拖曳把手調整欄位順序，將自動同步','sort-hint'));for(const f of i.fields){const field=el('div',undefined,'field sort-field'),row=el('div',undefined,'fieldrow');field.dataset.id=f.id;const heading=el('div',undefined,'field-heading');heading.append(el('label',f.label));if(i.fields.length>1)heading.append(fieldHandle(f.label,delta=>{if(!busy&&moveField(fieldList,field,delta))void commitFieldOrder(g,i,fieldList,generation)}));field.append(heading);row.append(el('span',f.hidden&&!revealed.has(f.id)?'••••••••••':f.value,'fieldvalue'));if(f.hidden)row.append(button(revealed.has(f.id)?'隱藏':'顯示',()=>{revealed.has(f.id)?revealed.delete(f.id):revealed.add(f.id);render()}));row.append(button('複製',async()=>{await navigator.clipboard.writeText(f.value);notice('已複製')}));field.append(row);fieldList.append(field)}detail.append(fieldList);if(i.fields.length>1)installFieldSortable(fieldList,()=>void commitFieldOrder(g,i,fieldList,generation));detail.append(button('刪除',()=>{if(!confirm('刪除此項目？'))return;const n=structuredClone(data);n.groups.find(x=>x.id===g.id).items=n.groups.find(x=>x.id===g.id).items.filter(x=>x.id!==i.id);selected=undefined;return save(n)},'danger'))}layout.append(side,listing,detail);root.append(layout)}
function edit(group,item){
 if(!data.groups.length){notice('請先新增分類');return}
 const d=root.querySelector('.detail');root.querySelector('.layout').classList.add('selected');
 for(const sorter of [...sortables])if(d.contains(sorter.el)){try{sorter.destroy()}catch{}sortables=sortables.filter(x=>x!==sorter)}
 const header=el('div',undefined,'editorhead');header.append(button('‹ 取消',render,'back'),el('h2',item?'編輯項目':'新增項目'));d.replaceChildren(header);
 const form=el('form',undefined,'editform compact-editor');
 const summary=el('section',undefined,'edit-summary'),[l,title]=input('標題','text',item?.title||'');
 title.placeholder='例如：家庭 Wi-Fi';title.required=true;
 const category=el('label','分類'),select=el('select');select.setAttribute('aria-label','分類');for(const g of data.groups){const o=el('option',g.name);o.value=g.id;select.append(o)}
 select.value=group?.id||(data.groups.some(g=>g.id===filter)?filter:data.groups[0].id);category.append(select);summary.append(l,category);
 const fields=el('section',undefined,'edit-fields'),edits=[];
 let template='custom';
 const info=el('div',undefined,'edit-section-title');info.append(el('h3','資料欄位'),el('small','可拖曳排序、新增、隱藏或刪除'));
 function add(f={label:'',value:'',hidden:false}){
  const wrap=el('div',undefined,'editor compact-field sort-field'),[ll,lab]=input('欄位名稱','text',f.label);
  lab.placeholder='例如：驗證碼';lab.required=true;
  const multiline=!!f.multiline||/\r|\n/.test(f.value)||/筆記|備註|note/i.test(f.label);
  const vl=el('label','內容'),val=el(multiline?'textarea':'input');val.autocomplete='off';val.placeholder='輸入內容';
  if(!multiline)val.type=f.hidden?'password':'text';else val.rows=3;
  let value=f.value||'',visible=!f.hidden||(multiline&&!f.value);
  const check=el('label','預設隱藏','check'),c=el('input');c.type='checkbox';c.checked=f.hidden;check.prepend(c);
  const row=el('div',undefined,'compact-value');vl.append(val);
  function read(){return multiline&&!visible?value:val.value}
  function display(){
   if(multiline){val.value=visible?value:'';val.readOnly=!visible;val.placeholder=visible?'輸入內容':'已隱藏，點顯示後編輯'}
   else{val.type=visible?'text':'password';val.value=value}
   reveal.textContent=visible?'隱藏':'顯示';reveal.setAttribute('aria-label',visible?'隱藏內容':'顯示內容');
   reveal.setAttribute('aria-pressed',String(visible));gen.hidden=!c.checked;
  }
  const reveal=button('',()=>{value=read();visible=!visible;display()},'quiet reveal-btn');
  const gen=button('產生',()=>{const len=prompt('密碼長度（12–128）','24');if(len===null)return;value=generatePassword(Number(len));c.checked=true;visible=false;display()},'quiet generate-btn');
  const controls=el('div',undefined,'inline-controls');controls.append(reveal,gen);
  row.append(vl,controls);
  const r={wrap,lab,val,c,id:f.id||crypto.randomUUID(),read,originalLabel:f.label||''};edits.push(r);wrap.dataset.id=r.id;
  const remove=button('移除',()=>{edits.splice(edits.indexOf(r),1);wrap.remove()},'danger remove-field');
  remove.setAttribute('aria-label','移除欄位');
  const bottom=el('div',undefined,'compact-field-footer');bottom.append(check,remove,fieldHandle(f.label||'自訂欄位',delta=>moveField(fields,wrap,delta)));
  c.onchange=()=>{value=read();visible=!c.checked;display()};
  wrap.append(ll,row,bottom);fields.append(wrap);display();
 }
 if(!item){
  const tl=el('label','格式'),ts=el('select');ts.setAttribute('aria-label','格式');for(const t of itemTemplates){const o=el('option',t.name);o.value=t.id;ts.append(o)}
  ts.value=template;tl.append(ts);summary.append(tl);
  ts.onchange=()=>{
   const changed=edits.some(r=>r.read()!==''||r.lab.value!==r.originalLabel)||edits.length!==templateFields(template).length;
   if(changed&&!confirm('切換格式會重設尚未儲存的欄位，確定切換？')){ts.value=template;return}
   template=ts.value;edits.splice(0);fields.replaceChildren();for(const f of templateFields(template))add(f);
  }
 }
 for(const f of item?.fields||templateFields(template))add(f);
 const more=button('＋ 自訂欄位',()=>add(),'add-field');
 const submit=el('button','儲存並同步','primary');submit.type='submit';
 const footer=el('div',undefined,'editorfooter');footer.append(button('取消',render,'quiet'),submit);
 form.append(summary,info,fields,more,footer);
 form.onsubmit=async e=>{
  e.preventDefault();if(submit.disabled)return;
  try{
   if(!title.value.trim()||edits.some(f=>!f.lab.value.trim()))throw Error('請輸入標題及欄位名稱');
   if(!edits.length)throw Error('請至少新增一個資料欄位');
   submit.disabled=true;
   const n=structuredClone(data),dest=n.groups.find(x=>x.id===select.value);
   if(!dest)throw Error('所選分類不存在，請重新選擇');
   const id=item?.id||crypto.randomUUID(),record={id,title:title.value.trim(),favorite:item?.favorite||false,fields:[...fields.children].map(node=>edits.find(f=>f.wrap===node)).map(f=>({id:f.id,label:f.lab.value.trim(),value:f.read(),hidden:f.c.checked}))};
   if(item&&group.id===dest.id){const index=dest.items.findIndex(x=>x.id===item.id);if(index<0)throw Error('資料已變更，請重新開啟');dest.items[index]=record}
   else{if(item){const old=n.groups.find(x=>x.id===group.id);old.items=old.items.filter(x=>x.id!==item.id)}dest.items.push(record)}
   selected=id;if(filter!=='all'&&filter!==dest.id&&(filter!=='fav'||!record.favorite))filter=dest.id;query='';
   await save(n)
  }catch(e){notice(e.message)}finally{submit.disabled=false}
 };
 d.append(form);installFieldSortable(fields);
}

login();
if(!native&&'serviceWorker' in navigator&&isSecureContext)navigator.serviceWorker.register('/sw.js').catch(()=>{});
