// Secure Vault v2: browser-side crypto; no plaintext is sent to the API.
const enc = new TextEncoder(), dec = new TextDecoder('utf-8', {fatal:true});
export const random = n => crypto.getRandomValues(new Uint8Array(n));
export const b64 = x => btoa(Array.from(x,b=>String.fromCharCode(b)).join(''));
export const unb64 = s => Uint8Array.from(atob(s),c=>c.charCodeAt(0));
export const KDF = Object.freeze({algorithm:'argon2id',memorySize:65536,iterations:3,parallelism:1,hashLength:32});
export async function masterKey(password,salt,argon2id){
  if(typeof password!=='string'||!password.length||salt.length!==16) throw Error('Invalid master key input');
  const key=await argon2id({...KDF,password,salt,outputType:'binary'});
  try{return await importKey(key)}finally{key.fill(0)}
}
export const importKey = raw => crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
export async function seal(key,value,context){
  const iv=random(12), raw=enc.encode(JSON.stringify(value));
  try { const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(context),tagLength:128},key,raw);return {v:2,iv:b64(iv),ct:b64(new Uint8Array(ct))}; } finally{raw.fill(0)}
}
export async function open(key,box,context){
  if(box?.v!==2||unb64(box.iv).length!==12)throw Error('Invalid envelope');
  const raw=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(box.iv),additionalData:enc.encode(context),tagLength:128},key,unb64(box.ct)));
  try{return JSON.parse(dec.decode(raw))}finally{raw.fill(0)}
}
export async function initialize(password,argon2id){
  const salt=random(16), recovery=random(32), dek=random(32), sync=random(32), id=crypto.randomUUID();
  try{
    const bundle={dek:b64(dek),sync:b64(sync)};
    const envelope={v:2,id,salt:b64(salt),master:await seal(await masterKey(password,salt,argon2id),bundle,`vault:${id}:master`),recovery:await seal(await importKey(recovery),bundle,`vault:${id}:recovery`)};
    return {envelope,recoveryCode:b64(recovery),bundle};
  }finally{recovery.fill(0);dek.fill(0);sync.fill(0)}
}
export async function unlock(envelope,password,argon2id){return open(await masterKey(password,unb64(envelope.salt),argon2id),envelope.master,`vault:${envelope.id}:master`)}
export async function recover(envelope,code){const k=unb64(code);try{if(k.length!==32)throw Error('Invalid recovery key');return await open(await importKey(k),envelope.recovery,`vault:${envelope.id}:recovery`)}finally{k.fill(0)}}
export async function encryptVault(bundle,id,version,data){return seal(await importKey(unb64(bundle.dek)),data,`vault:${id}:revision:${version}`)}
export async function decryptVault(bundle,id,version,box){return open(await importKey(unb64(bundle.dek)),box,`vault:${id}:revision:${version}`)}

// Rewrap existing bundle; no plaintext or new master password leaves the client.
export async function changeMaster(envelope,bundle,current,password,argon2id){
 if(typeof password!=='string'||password.length<14)throw Error('新主密碼至少 14 字元');
 const checked=await unlock(envelope,current,argon2id);
 if(checked.dek!==bundle.dek||checked.sync!==bundle.sync)throw Error('目前主密碼不正確');
 const salt=random(16);
 const master=await seal(await masterKey(password,salt,argon2id),bundle,`vault:${envelope.id}:master`);
 return {oldSalt:envelope.salt,oldMaster:envelope.master,salt:b64(salt),master};
}
