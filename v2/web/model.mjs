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
