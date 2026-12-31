export const native=!!globalThis.Capacitor?.isNativePlatform?.();
let gateway='',gatewayUser='';
export function setGateway(value,user){gateway=String(value||'');gatewayUser=String(user||'')}
export function clearGateway(){gateway='';gatewayUser=''}
export const vaultKey=()=>globalThis.Capacitor?.Plugins?.VaultKey;
export async function nativeAvailable(id){if(!native||!vaultKey())return {available:false,enrolled:false};return vaultKey().available({id})}
export async function nativeProtect(id,bundle){if(!vaultKey())throw Error('未安裝生物辨識插件');return vaultKey().protect({id,bundle:JSON.stringify({...bundle,gateway,gatewayUser})})}
export async function nativeUnlock(id){if(!vaultKey())throw Error('未安裝生物辨識插件');const r=await vaultKey().unlock({id});const b=JSON.parse(r.bundle);if(typeof b.dek!=='string'||typeof b.sync!=='string')throw Error('金鑰格式錯誤');return {dek:b.dek,sync:b.sync,gateway:b.gateway,gatewayUser:b.gatewayUser}}
export async function nativeForget(id){if(!vaultKey())throw Error('未安裝生物辨識插件');return vaultKey().forget({id})}
export async function nativeRequest(path,method,body,headers){
  // Build-time fixed origin only; no user-entered remote destination for secrets.
  const cfg=await import('./native-config.mjs');
  if(!cfg.ORIGIN||!/^https:\/\/[a-zA-Z0-9.-]+(?::[0-9]+)?$/.test(cfg.ORIGIN))throw Error('尚未設定正式私人 HTTPS 伺服器');
  const plugin=globalThis.Capacitor?.Plugins?.CapacitorHttp;
  if(!plugin)throw Error('原生網路模組不可用');
  const requestHeaders={...headers};if(cfg.GATEWAY_USER){if(!gateway)throw Error('請使用主密碼登入並輸入網站通行密碼');requestHeaders.Authorization='Basic '+btoa((gatewayUser||cfg.GATEWAY_USER)+':'+gateway)}
  const r=await plugin.request({url:cfg.ORIGIN+path,method,headers:requestHeaders,data:body,connectTimeout:10000,readTimeout:15000,disableRedirects:true});
  if(r.status<200||r.status>=300){const e=Error('操作失敗 ('+r.status+')');e.status=r.status;throw e;}
  return typeof r.data==='string'?JSON.parse(r.data):r.data;
}

export async function nativePickJson(){if(!vaultKey())throw Error('新版檔案選擇插件未安裝');const r=await vaultKey().pickJson();return r.cancelled?null:r.text;}
