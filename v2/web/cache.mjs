import {encryptVault,decryptVault} from './crypto.mjs';
const prefix='secure-vault:v2:';
const key=id=>prefix+id;
export function readCache(id,storage=localStorage){
  const raw=storage.getItem(key(id));if(!raw)return null;
  const c=JSON.parse(raw);
  if(c?.format!==2||c.envelope?.id!==id||!Number.isSafeInteger(c.revision)||c.revision<1||!c.payload)return null;
  return c;
}
export function storeCache(envelope,revision,payload,pending=null,storage=localStorage){
  // Envelope and payload are AES-GCM ciphertext; never store the decrypted bundle or records.
  const value={format:2,envelope,revision,payload,...(pending?{pending}: {})};
  storage.setItem(key(envelope.id),JSON.stringify(value));
}
export function dropCache(id,storage=localStorage){storage.removeItem(key(id))}
export async function queueDraft(cache,bundle,data){
  if(cache.revision>=Number.MAX_SAFE_INTEGER-1)throw Error('Revision overflow');
  return {baseRevision:cache.revision,payload:await encryptVault(bundle,cache.envelope.id,cache.revision+1,data)};
}
export async function cachedData(cache,bundle){
  const {envelope,revision,payload,pending}=cache;
  if(pending&&pending.baseRevision!==revision)throw Error('Invalid pending revision');
  return decryptVault(bundle,envelope.id,pending?revision+1:revision,pending?.payload||payload);
}
export function backupObject(cache){
  // Backup carries only encrypted envelopes and payload. Pending draft is included if present.
  return {format:'secure-vault-encrypted-v2',envelope:cache.envelope,revision:cache.pending?cache.revision+1:cache.revision,payload:cache.pending?.payload||cache.payload};
}
export async function restoreBackup(backup,bundle,id){
  if(backup?.format!=='secure-vault-encrypted-v2'||backup.envelope?.id!==id||!Number.isSafeInteger(backup.revision)||backup.revision<1)throw Error('備份不是此密碼庫的有效加密備份');
  const result=await decryptVault(bundle,id,backup.revision,backup.payload);
  if(result?.version!==2||!Array.isArray(result.groups))throw Error('備份格式錯誤');
  return result;
}
