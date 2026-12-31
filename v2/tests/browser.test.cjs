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
 await page.goto(base);await page.getByRole('button',{name:'初始化',exact:true}).click();
 await page.getByLabel('初始化權杖').fill(token);await page.getByLabel('主密碼').fill('fake browser integration passphrase');await page.getByRole('button',{name:'建立',exact:true}).click();
 await page.getByRole('button',{name:'已離線保存，進入密碼庫'}).click({timeout:30000});
 const id=await page.evaluate(()=>localStorage.getItem('vault-id'));
 // Build fake account via UI.
 page.once('dialog',d=>d.accept('Mock group'));
 await page.getByRole('button',{name:'＋ 新增分類',exact:true}).click();await page.getByRole('button',{name:'Mock group',exact:true}).waitFor();
 await page.getByRole('button',{name:'＋ 新增',exact:true}).click();await page.getByLabel('標題').fill('Fake login');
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
  await page.getByRole('button',{name:'通行金鑰',exact:true}).click();
  page.once('dialog',d=>d.accept('Virtual test key'));
  await page.getByRole('button',{name:'註冊通行金鑰'}).click();await page.getByText('Virtual test key',{exact:true}).waitFor({timeout:10000});
  await page.getByRole('button',{name:'‹ 返回',exact:true}).click();
  await page.getByRole('button',{name:'鎖定',exact:true}).click();
  await page.getByRole('button',{name:'通行金鑰',exact:true}).click();await page.getByLabel('密碼庫 ID').fill(id);
  await page.locator('form').getByRole('button',{name:'解鎖',exact:true}).click();
  await page.getByRole('button',{name:/Fake login/}).waitFor({timeout:20000});
  console.log('PASS: virtual authenticator registration, PRF wrapping, server-verified assertion and unlock');
 }
 assert.deepEqual(errors,[]);
 const raw=await page.evaluate(()=>JSON.stringify(localStorage));assert(!raw.includes('FAKE_BROWSER_SECRET'));
 console.log('PASS: Chromium desktop/mobile UI, encrypted setup and save, masked secret, offline master unlock, resync');
}finally{if(browser)await browser.close();server.kill();await new Promise(r=>server.once('exit',r));fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
