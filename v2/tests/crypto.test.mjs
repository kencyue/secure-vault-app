import assert from 'node:assert/strict';
import {test} from 'node:test';
import {argon2Sync} from 'node:crypto';
import {initialize,unlock,recover,encryptVault,decryptVault,changeMaster} from '../web/crypto.mjs';
import {importLegacy} from '../web/model.mjs';
const argon=async({password,salt,memorySize,iterations,parallelism,hashLength})=>new Uint8Array(argon2Sync('argon2id',{message:Buffer.from(password),nonce:salt,memory:memorySize,passes:iterations,parallelism,tagLength:hashLength}));
test('master and recovery unlock same random key; tampering and revision mismatch fail',async()=>{
 const {envelope,recoveryCode,bundle}=await initialize('test-only long master phrase',argon);
 assert.deepEqual(await unlock(envelope,'test-only long master phrase',argon),bundle);
 await assert.rejects(unlock(envelope,'wrong passphrase',argon));
 assert.deepEqual(await recover(envelope,recoveryCode),bundle);
 const changed=await changeMaster(envelope,bundle,'test-only long master phrase','new synthetic phrase 123',argon);
 const rotated={...envelope,salt:changed.salt,master:changed.master};
 assert.deepEqual(await unlock(rotated,'new synthetic phrase 123',argon),bundle);
 await assert.rejects(unlock(rotated,'test-only long master phrase',argon));
 assert.deepEqual(await recover(rotated,recoveryCode),bundle);

 const data=importLegacy({version:1,groups:[{name:'Test',items:[{title:'Example',fields:[{label:'Password',value:'FAKE-secret-123',hidden:true}]}]}]});
 const box=await encryptVault(bundle,envelope.id,1,data);
 assert(!JSON.stringify(box).includes('FAKE-secret-123'));
 assert.deepEqual(await decryptVault(bundle,envelope.id,1,box),data);
 await assert.rejects(decryptVault(bundle,envelope.id,2,box));
 const tampered={...box,ct:(box.ct[0]==='A'?'B':'A')+box.ct.slice(1)};
 await assert.rejects(decryptVault(bundle,envelope.id,1,tampered));
 assert.notEqual((await encryptVault(bundle,envelope.id,1,data)).iv,box.iv);
});
test('reject invalid backup',()=>assert.throws(()=>importLegacy({version:1,groups:[{name:'x',items:null}]})));
