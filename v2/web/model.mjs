const str=(x,max)=>{if(typeof x!=='string'||x.length>max)throw Error('Invalid field');return x};
const list=(x,max)=>{if(!Array.isArray(x)||x.length>max)throw Error('Invalid list');return x};
export function importLegacy(input){
  if(!input||input.version!==1)throw Error('Unsupported legacy version');
  return {version:2,groups:list(input.groups,1000).map(g=>({id:crypto.randomUUID(),name:str(g.name,300),items:list(g.items,10000).map(i=>({id:crypto.randomUUID(),title:str(i.title,300),favorite:false,fields:list(i.fields,100).map(f=>({id:crypto.randomUUID(),label:str(f.label,300),value:str(f.value,200000),hidden:!!f.hidden}))}))}))};
}
export const emptyVault=()=>({version:2,groups:[]});
export function generatePassword(length=24,sets=['upper','lower','digits','symbols']){
  const pools={upper:'ABCDEFGHIJKLMNOPQRSTUVWXYZ',lower:'abcdefghijklmnopqrstuvwxyz',digits:'0123456789',symbols:'!@#$%^&*()-_=+[]{}:,.?'};
  const unique=[...new Set(sets)];
  if(!Number.isInteger(length)||length<12||length>128||!unique.length||unique.some(k=>!pools[k])||length<unique.length)throw Error('密碼長度 12–128，至少選擇一個字元類別');
  function pick(n){const a=new Uint32Array(1),max=Math.floor(2**32/n)*n;do{crypto.getRandomValues(a)}while(a[0]>=max);return a[0]%n}
  const all=unique.map(k=>pools[k]).join('');const chars=unique.map(k=>pools[k][pick(pools[k].length)]);
  while(chars.length<length)chars.push(all[pick(all.length)]);
  for(let i=chars.length-1;i>0;i--){const j=pick(i+1);[chars[i],chars[j]]=[chars[j],chars[i]]}
  return chars.join('');
}

// Templates are only editor defaults; stored items remain arbitrary label/value/hidden fields.
export const itemTemplates=Object.freeze([
 {id:'custom',name:'自訂欄位',fields:[['',false]]},
 {id:'login',name:'網站／App 帳密',fields:[['帳號',false],['密碼',true]]},
 {id:'pin',name:'PIN／單一密碼',fields:[['密碼',true]]},
 {id:'wifi',name:'Wi-Fi',fields:[['網路名稱（SSID）',false],['Wi-Fi 密碼',true]]},
 {id:'note',name:'安全筆記',fields:[['筆記',true,true]]},
 {id:'api',name:'API 金鑰',fields:[['服務名稱',false],['API 金鑰',true]]},
 {id:'card',name:'卡片／會員資料',fields:[['卡號／會員號',true],['備註',false,true]]}
].map(t=>Object.freeze({...t,fields:Object.freeze(t.fields.map(f=>Object.freeze(f)))})));
export function templateFields(id){
 const t=itemTemplates.find(t=>t.id===id);if(!t)throw Error('不支援的格式');
 return t.fields.map(([label,hidden,multiline=false])=>({label,value:'',hidden,multiline}));
}

// Preserve every existing record; callers must supply an exact permutation within one category.
export function reorderItems(vault,groupId,orderedIds){
 const group=vault.groups.find(g=>g.id===groupId);
 if(!group||!Array.isArray(orderedIds)||orderedIds.length!==group.items.length||new Set(orderedIds).size!==orderedIds.length)throw Error('排序資料已變更');
 const byId=new Map(group.items.map(i=>[i.id,i]));
 if(byId.size!==group.items.length||orderedIds.some(id=>!byId.has(id)))throw Error('排序資料已變更');
 return {...vault,groups:vault.groups.map(g=>g.id===groupId?{...g,items:orderedIds.map(id=>byId.get(id))}:g)};
}

export function reorderFields(vault,groupId,itemId,orderedIds){
 const group=vault.groups.find(g=>g.id===groupId),item=group?.items.find(i=>i.id===itemId);
 if(!item||!Array.isArray(orderedIds)||orderedIds.length!==item.fields.length||new Set(orderedIds).size!==orderedIds.length)throw Error('欄位排序資料已變更');
 const byId=new Map(item.fields.map(f=>[f.id,f]));
 if(byId.size!==item.fields.length||orderedIds.some(id=>!byId.has(id)))throw Error('欄位排序資料已變更');
 return {...vault,groups:vault.groups.map(g=>g.id===groupId?{...g,items:g.items.map(i=>i.id===itemId?{...i,fields:orderedIds.map(id=>byId.get(id))}:i)}:g)};
}
