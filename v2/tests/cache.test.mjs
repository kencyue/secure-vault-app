import assert from 'node:assert/strict';
import {test} from 'node:test';
import {initialize,encryptVault} from '../web/crypto.mjs';
import {readCache,storeCache,queueDraft,cachedData,backupObject,restoreBackup} from '../web/cache.mjs';
import {argon2Sync} from 'node:crypto';
const argon=async({password,salt,memorySize,iterations,parallelism,hashLength})=>new Uint8Array(argon2Sync('argon2id',{message:Buffer.from(password),nonce:salt,memory:memorySize,passes:iterations,parallelism,tagLength:hashLength}));
test('encrypted offline drafts and backups never store plaintext or bundle, wrong-vault restore denied',async()=>{
 const m=new Map(),storage={getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v)};
 const {envelope,bundle}=await initialize('fictional test master password',argon);
 const original={version:2,groups:[]};const payload=await encryptVault(bundle,envelope.id,1,original);
 storeCache(envelope,1,payload,null,storage);
 let c=readCache(envelope.id,storage);const changed={version:2,groups:[{name:'FAKE-secret-7788'}]};
 const draft=await queueDraft(c,bundle,changed);storeCache(envelope,1,payload,draft,storage);
 c=readCache(envelope.id,storage);
 const raw=[...m.values()].join('');assert(!raw.includes('FAKE-secret-7788'));assert(!raw.includes(bundle.dek));assert(!raw.includes(bundle.sync));
 assert.deepEqual(await cachedData(c,bundle),changed);
 const backup=backupObject(c);assert.deepEqual(await restoreBackup(backup,bundle,envelope.id),changed);
 await assert.rejects(restoreBackup(backup,bundle,'wrong-id'));
});
test('password generator uses requested groups and validates limits',async()=>{
 const {generatePassword}=await import('../web/model.mjs');
 for(let i=0;i<20;i++){const p=generatePassword(24);assert.equal(p.length,24);assert(/[A-Z]/.test(p)&&/[a-z]/.test(p)&&/[0-9]/.test(p)&&/[^A-Za-z0-9]/.test(p))}
 assert.throws(()=>generatePassword(5));assert.throws(()=>generatePassword(20,[]));
});
