// End-to-end protocol exercise, using the actual shipped Argon2 WASM dependency.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {initialize,unlock,recover,encryptVault,decryptVault} from '../web/crypto.mjs';
const require=createRequire(import.meta.url), {argon2id}=require('../web/argon2.umd.min.js');
const dir=mkdtempSync(join(tmpdir(),'vault-v2-integration-')), db=join(dir,'test.sqlite');
const python=process.env.PYTHON||'python3';const port=Number(process.env.VAULT_TEST_PORT||18876);
const setup=spawnSync(python,['server.py','--db',db,'--provision'],{encoding:'utf8'});assert.equal(setup.status,0);const token=setup.stdout.trim();
const server=spawn(python,['server.py','--db',db,'--port',String(port)],{stdio:'ignore'});
const base=`http://127.0.0.1:${port}`;
const req=(path,method='GET',body,auth)=>fetch(base+path,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(auth?{Authorization:'Bearer '+auth}:{})},...(body?{body:JSON.stringify(body)}:{})});
try{
 let ready=false;for(let i=0;i<40;i++){try{if((await req('/health')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,100))}assert(ready);
 const init=await initialize('fictional integration master phrase',argon2id);const {envelope,bundle}=init;
 const fake={version:2,groups:[{id:'test',name:'Mock',items:[{id:'item',title:'Fake account',favorite:false,fields:[{id:'f',label:'Password',value:'FAKE_INTEGRATION_ONLY_918273',hidden:true}]}]}]};
 const payload=await encryptVault(bundle,envelope.id,1,fake);
 assert.equal((await req('/api/setup','POST',{envelope,sync:bundle.sync,payload},'wrong')).status,403);
 assert.equal((await req('/api/setup','POST',{envelope,sync:bundle.sync,payload},token)).status,201);
 const env=await (await req('/api/envelope/'+envelope.id)).json();const second=await unlock(env,'fictional integration master phrase',argon2id);
 assert.deepEqual(await recover(env,init.recoveryCode),second);
 assert.equal((await req('/api/vault/'+env.id)).status,403);
 const first=await (await req('/api/vault/'+env.id,'GET',undefined,second.sync)).json();assert.deepEqual(await decryptVault(second,env.id,first.revision,first.payload),fake);
 const changed=structuredClone(fake);changed.groups[0].items[0].favorite=true;
 const box=await encryptVault(second,env.id,2,changed);
 assert.equal((await req('/api/vault/'+env.id,'PUT',{revision:1,payload:box},second.sync)).status,200);
 assert.equal((await req('/api/vault/'+env.id,'PUT',{revision:1,payload:box},bundle.sync)).status,409);
 const last=await (await req('/api/vault/'+env.id,'GET',undefined,bundle.sync)).json();assert.equal(last.revision,2);assert.deepEqual(await decryptVault(bundle,env.id,2,last.payload),changed);
 const bytes=readFileSync(db);assert(!bytes.includes(Buffer.from('FAKE_INTEGRATION_ONLY_918273')));assert(!bytes.includes(Buffer.from(bundle.sync)));
 console.log('PASS: real WASM Argon2id, setup, two-client unlock, encrypted SQLite, recovery, CAS conflict, unauthorized rejection');
}finally{server.kill();await new Promise(resolve=>server.once('exit',resolve));rmSync(dir,{recursive:true,force:true})}
