import {b64,unb64,importKey,seal,open} from './crypto.mjs';
const url64=b=>b64(new Uint8Array(b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const bin=s=>unb64(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'='));
async function salt(id){return new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('SecureVault/v2/PRF/'+id)))}
function options(o){
  const p={...o,challenge:bin(o.challenge)};
  if(o.user)p.user={...o.user,id:bin(o.user.id)};
  for(const key of ['excludeCredentials','allowCredentials'])if(o[key])p[key]=o[key].map(c=>({...c,id:bin(c.id)}));
  return p;
}
export function serializeCredential(c){
  // Never call credential.toJSON(): extension results can contain the PRF secret.
  const r=c.response;
  const response={clientDataJSON:url64(r.clientDataJSON)};
  if(r.attestationObject)response.attestationObject=url64(r.attestationObject);
  else{response.authenticatorData=url64(r.authenticatorData);response.signature=url64(r.signature);response.userHandle=r.userHandle?url64(r.userHandle):null}
  return {id:c.id,rawId:url64(c.rawId),type:c.type,response,clientExtensionResults:{}};
}
async function prfKey(c){
  const first=c.getClientExtensionResults()?.prf?.results?.first;
  if(!first||first.byteLength!==32)throw Error('此通行金鑰不支援 PRF 解鎖，請使用主密碼');
  const raw=new Uint8Array(first);try{return await importKey(raw)}finally{raw.fill(0)}
}
function ensure(){if(!globalThis.isSecureContext||!navigator.credentials||!globalThis.PublicKeyCredential)throw Error('此裝置或連線不支援 WebAuthn')}
const route=(id,action)=>'/api/passkey/'+encodeURIComponent(id)+'/'+action;
export async function enrollPasskey(api,id,bundle,label){
  ensure();
  const req=await api(route(id,'register-begin'),'POST',{},bundle.sync);
  const p=options(req.options.publicKey);p.extensions={prf:{}};
  const created=await navigator.credentials.create({publicKey:p});
  if(!created)throw Error('已取消');
  // Registration may not evaluate PRF; require an actual subsequent verified assertion.
  const reg=await api(route(id,'register-finish'),'POST',{transaction:req.transaction,response:serializeCredential(created),label},bundle.sync);
  try{
    const e=await api(route(id,'enroll-begin'),'POST',{credential:reg.credential},bundle.sync);
    const q=options(e.options.publicKey);q.extensions={prf:{eval:{first:await salt(id)}}};
    const c=await navigator.credentials.get({publicKey:q});
    if(!c)throw Error('已取消');
    const key=await prfKey(c);
    const wrapped=await seal(key,bundle,'vault:'+id+':passkey:'+reg.credential);
    await api(route(id,'enroll-finish'),'POST',{transaction:e.transaction,response:serializeCredential(c),wrapped},bundle.sync);
    return reg.credential;
  }catch(err){
    // Remove unusable registration; master password remains unchanged.
    await api(route(id,'revoke'),'POST',{credential:reg.credential},bundle.sync).catch(()=>{});
    throw err;
  }
}
export async function unlockPasskey(api,id){
  ensure();
  const req=await api(route(id,'login-begin'),'POST',{});
  const p=options(req.options.publicKey);p.extensions={prf:{eval:{first:await salt(id)}}};
  const c=await navigator.credentials.get({publicKey:p});
  if(!c)throw Error('已取消');
  const key=await prfKey(c);
  const res=await api(route(id,'login-finish'),'POST',{transaction:req.transaction,response:serializeCredential(c)});
  if(res.credential!==c.id)throw Error('Credential mismatch');
  return open(key,res.wrapped,'vault:'+id+':passkey:'+c.id);
}
export async function listPasskeys(api,id,token){return api(route(id,'list'),'POST',{},token)}
export async function revokePasskey(api,id,token,credential){return api(route(id,'revoke'),'POST',{credential},token)}
