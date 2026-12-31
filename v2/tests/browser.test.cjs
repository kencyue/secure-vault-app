// Optional browser smoke test. Requires Playwright & Chromium; runs only synthetic data.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawn,spawnSync}=require('node:child_process');const {chromium}=require('playwright');
(async()=>{
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sv-browser-')),db=path.join(dir,'test.sqlite'),port=18877,base='http://localhost:'+port;
const python=process.env.PYTHON||'python3';
const p=spawnSync(python,['server.py','--db',db,'--provision'],{encoding:'utf8'});assert.equal(p.status,0);const token=p.stdout.trim();
const server=spawn(python,['server.py','--db',db,'--port',String(port),'--origin',base],{stdio:'ignore'});
let browser;
try{
 for(let i=0;i<50;i++){try{if((await fetch(base+'/health')).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
 const context=await browser.newContext({viewport:{width:1280,height:800}}),page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);
 await page.getByLabel('外觀主題',{exact:true}).selectOption('light');
 assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
 if(process.env.THEME_SCREENSHOTS)await page.screenshot({path:process.env.THEME_SCREENSHOTS+'/light-login.png'});
 await page.getByLabel('外觀主題',{exact:true}).selectOption('dark');
 assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
 if(process.env.THEME_SCREENSHOTS)await page.screenshot({path:process.env.THEME_SCREENSHOTS+'/dark-login.png'});
 await page.reload();assert.equal(await page.getByLabel('外觀主題',{exact:true}).inputValue(),'dark');
 await page.getByLabel('外觀主題',{exact:true}).selectOption('system');
 await page.emulateMedia({colorScheme:'dark'});await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
 await page.emulateMedia({colorScheme:'light'});await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');
 await page.getByRole('button',{name:'初始化',exact:true}).click();
 await page.getByLabel('初始化權杖').fill(token);await page.getByLabel('主密碼').fill('fake browser integration passphrase');await page.getByRole('button',{name:'建立',exact:true}).click();
 await page.getByRole('button',{name:'已離線保存，進入密碼庫'}).click({timeout:30000});
 const id=await page.evaluate(()=>localStorage.getItem('vault-id'));
 // Build fake account via UI.
 page.once('dialog',d=>d.accept('Mock group'));
 await page.getByRole('button',{name:'＋ 新增分類',exact:true}).click();await page.getByRole('button',{name:'Mock group',exact:true}).waitFor();
 await page.getByRole('button',{name:'＋ 新增',exact:true}).click();
 assert.equal(await page.getByLabel('欄位名稱').count(),1);
 await page.getByLabel('格式',{exact:true}).selectOption('pin');assert.equal(await page.getByLabel('欄位名稱').count(),1);
 assert.equal(await page.getByLabel('欄位名稱').inputValue(),'密碼');
 await page.getByLabel('格式',{exact:true}).selectOption('wifi');assert.equal(await page.getByLabel('欄位名稱').count(),2);
 await page.getByLabel('格式',{exact:true}).selectOption('note');assert.equal(await page.locator('textarea').count(),1);
 await page.getByLabel('內容',{exact:true}).fill('Synthetic multiline note');
 page.once('dialog',d=>d.dismiss());await page.getByLabel('格式',{exact:true}).selectOption('login');
 assert.equal(await page.getByLabel('格式',{exact:true}).inputValue(),'note');
 assert.equal(await page.getByLabel('內容',{exact:true}).inputValue(),'Synthetic multiline note');
 page.once('dialog',d=>d.accept());await page.getByLabel('格式',{exact:true}).selectOption('login');if(process.env.EDITOR_SCREENSHOT){await page.screenshot({path:process.env.EDITOR_SCREENSHOT});}await page.getByLabel('標題').fill('Fake login');
 await page.getByLabel('內容',{exact:true}).nth(0).fill('test@example.invalid');await page.getByLabel('內容',{exact:true}).nth(1).fill('FAKE_BROWSER_SECRET');
 await page.getByRole('button',{name:'儲存並同步'}).click();await page.getByRole('heading',{name:'Fake login',exact:true}).waitFor();
 await page.getByText('已同步',{exact:true}).first().waitFor();
 assert(!(await page.locator('body').innerText()).includes('FAKE_BROWSER_SECRET'));
 // Small-screen layout.
 await page.setViewportSize({width:390,height:844});assert(await page.getByRole('button',{name:'‹ 返回',exact:true}).isVisible());
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.getByRole('button',{name:'‹ 返回',exact:true}).click();await page.getByRole('button',{name:/Fake login/}).click();
 // Master password unlock using cache while offline.
 await page.getByRole('button',{name:'‹ 返回',exact:true}).click();await page.getByRole('button',{name:'鎖定',exact:true}).click();
 await context.setOffline(true);await page.getByLabel('密碼庫 ID').fill(id);await page.getByLabel('主密碼').fill('fake browser integration passphrase');
 await page.getByRole('button',{name:'解鎖',exact:true}).last().click();await page.getByRole('button',{name:/Fake login/}).waitFor({timeout:30000});
 assert(await page.getByText('離線模式',{exact:true}).isVisible());
 await page.getByRole('button',{name:/Fake login/}).click();
 await page.getByRole('button',{name:'編輯項目',exact:true}).click();
 await page.getByLabel('標題').fill('Fake login offline edit');await page.getByRole('button',{name:'儲存並同步'}).click();
 await page.getByRole('heading',{name:'Fake login offline edit',exact:true}).waitFor();
 await page.getByRole('button',{name:'‹ 返回',exact:true}).click();
 await page.getByText('有未同步的加密草稿',{exact:true}).waitFor();
 await context.setOffline(false);
 await page.getByRole('button',{name:'同步',exact:true}).click();await page.getByText('已同步',{exact:true}).first().waitFor();
 if(process.env.TEST_PRF==='1'){
  await page.setViewportSize({width:1280,height:800});
  const cdp=await context.newCDPSession(page);await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',ctap2Version:'ctap2_1',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true,hasPrf:true}});
  await page.getByRole('button',{name:'設定',exact:true}).click();await page.getByRole('button',{name:/通行金鑰.*管理裝置/}).click();
  page.once('dialog',d=>d.accept('Virtual test key'));
  await page.getByRole('button',{name:'註冊通行金鑰'}).click();await page.getByText('Virtual test key',{exact:true}).waitFor({timeout:10000});
  await page.getByRole('button',{name:'‹ 返回',exact:true}).click();
  await page.getByRole('button',{name:'鎖定',exact:true}).click();
  await page.getByRole('button',{name:'通行金鑰',exact:true}).click();await page.getByLabel('密碼庫 ID').fill(id);
  await page.locator('form').getByRole('button',{name:'解鎖',exact:true}).click();
  await page.getByRole('button',{name:/Fake login/}).waitFor({timeout:20000});
  console.log('PASS: virtual authenticator registration, PRF wrapping, server-verified assertion and unlock');
 }
 // Mock the Android plugin boundary; no biometric hardware or actual passwords used.
 const mobile=await browser.newContext({viewport:{width:390,height:844}});
 await mobile.addInitScript(()=>{
  let background=false,listener,saved,mode='import';
  Object.defineProperty(document,'hidden',{get:()=>background,configurable:true});
  function state(active){background=!active;document.dispatchEvent(new Event('visibilitychange'));listener?.({isActive:active})}
  async function system(value){state(false);await new Promise(r=>setTimeout(r,120));state(true);return value}
  window.mockBackground=()=>state(false);window.mockMode=x=>mode=x;
  window.Capacitor={isNativePlatform:()=>true,Plugins:{
   App:{addListener:(n,cb)=>{listener=cb}},
   VaultKey:{available:async()=>({available:true,enrolled:!!saved}),
    protect:async({bundle})=>{await system(null);saved=bundle;return {protected:true}},
    unlock:async()=>system({bundle:saved}),
    forget:async()=>{saved=null},
    pickJson:async()=>system(mode==='cancel'?{cancelled:true}:{text:JSON.stringify({version:1,groups:[{name:'Legacy test group',items:[{title:'Legacy test entry',fields:[{label:'Password',value:'FAKE_LEGACY_ONLY',hidden:true}]}]}]})})},
   CapacitorHttp:{request:async()=>({status:500,data:{}})}
  }};
 });
 // Replace the native adapter at the module boundary; keep actual API/crypto implementation.
 await mobile.route('**/native.mjs',async route=>{
  const original=fs.readFileSync('web/native.mjs','utf8');
  const patched=original.slice(0,original.indexOf('export async function nativeRequest'))+
    `export async function nativeRequest(path,method,body,headers){const r=await fetch(path,{method,headers,...(body?{body:JSON.stringify(body)}:{})});if(!r.ok){const e=Error('HTTP '+r.status);e.status=r.status;throw e}return r.json()}
export async function nativePickJson(){const r=await vaultKey().pickJson();return r.cancelled?null:r.text;}`;
  await route.fulfill({contentType:'text/javascript',body:patched});
 });
 const mp=await mobile.newPage();mp.on('pageerror',e=>errors.push(e.message));
 await mp.goto(base);await mp.getByLabel('密碼庫 ID').fill(id);await mp.getByLabel('主密碼',{exact:true}).fill('fake browser integration passphrase');await mp.getByRole('button',{name:'解鎖',exact:true}).last().click();
 await mp.getByRole('button',{name:'設定',exact:true}).click();
 await mp.getByLabel('外觀主題',{exact:true}).selectOption('dark');assert.equal(await mp.locator('html').getAttribute('data-theme'),'dark');
 if(process.env.THEME_SCREENSHOTS)await mp.screenshot({path:process.env.THEME_SCREENSHOTS+'/dark-mobile-settings.png'});
 await mp.getByLabel('外觀主題',{exact:true}).selectOption('light');assert.equal(await mp.locator('html').getAttribute('data-theme'),'light');
 if(process.env.THEME_SCREENSHOTS)await mp.screenshot({path:process.env.THEME_SCREENSHOTS+'/light-mobile-settings.png'});
 assert(await mp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await mp.getByRole('button',{name:/指紋設定/}).click();await mp.getByText('已啟用指紋解鎖',{exact:true}).waitFor();
 await mp.getByRole('button',{name:'‹ 返回',exact:true}).click();await mp.getByRole('button',{name:'鎖定',exact:true}).click();await mp.getByRole('button',{name:'指紋解鎖',exact:true}).click();await mp.locator('form').getByRole('button',{name:'解鎖',exact:true}).click();
 await mp.getByRole('button',{name:'設定',exact:true}).click();
 await mp.evaluate(()=>mockMode('cancel'));await mp.getByRole('button',{name:/還原備份／匯入舊版/}).click();await mp.getByRole('button',{name:/指紋設定/}).waitFor();
 await mp.evaluate(()=>mockMode('import'));mp.once('dialog',d=>d.accept());await mp.getByRole('button',{name:/還原備份／匯入舊版/}).click();await mp.getByRole('button',{name:/Legacy test entry/}).waitFor({timeout:10000});
 await mp.getByText('已同步',{exact:true}).first().waitFor();
 assert(!(await mp.locator('body').innerText()).includes('FAKE_LEGACY_ONLY'));
 await mp.evaluate(()=>mockBackground());await mp.getByRole('heading',{name:'解鎖密碼庫'}).waitFor();await mobile.close();
 console.log('PASS: simulated native picker cancel and legacy merge, biometric enrollment/unlock, normal background lock');
 if(process.env.VAULT_SCREENSHOT){await page.screenshot({path:process.env.VAULT_SCREENSHOT});}
 await page.getByRole('button',{name:'設定',exact:true}).click();await page.getByRole('button',{name:/變更主密碼/}).click();
 await page.getByLabel('目前主密碼',{exact:true}).fill('fake browser integration passphrase');
 await page.getByLabel('新主密碼（至少 14 字元）',{exact:true}).fill('fake modified browser passphrase');
 await page.getByLabel('再次輸入新主密碼',{exact:true}).fill('fake modified browser passphrase');
 await page.getByRole('button',{name:'儲存變更',exact:true}).click();
 await page.getByRole('heading',{name:'解鎖密碼庫'}).waitFor();
 await page.getByLabel('主密碼',{exact:true}).fill('fake modified browser passphrase');await page.getByRole('button',{name:'解鎖',exact:true}).last().click();
 await page.getByRole('button',{name:/Legacy test entry/}).waitFor();
 console.log('PASS: settings master password change and new login preserve synced data');
 assert.deepEqual(errors,[]);
 const raw=await page.evaluate(()=>JSON.stringify(localStorage));assert(!raw.includes('FAKE_BROWSER_SECRET'));
 console.log('PASS: theme persistence, system preference and mobile settings');
 console.log('PASS: templates, guarded format switching and flexible fields');
 console.log('PASS: Chromium desktop/mobile UI, encrypted setup and save, masked secret, offline master unlock, resync');
}finally{if(browser)await browser.close();server.kill();await new Promise(r=>server.once('exit',r));fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
