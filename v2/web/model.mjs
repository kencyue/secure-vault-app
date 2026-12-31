const str=(x,max)=>{if(typeof x!=='string'||x.length>max)throw Error('Invalid field');return x};
const list=(x,max)=>{if(!Array.isArray(x)||x.length>max)throw Error('Invalid list');return x};
export function importLegacy(input){
  if(!input||input.version!==1)throw Error('Unsupported legacy version');
  return {version:2,groups:list(input.groups,1000).map(g=>({id:crypto.randomUUID(),name:str(g.name,300),items:list(g.items,10000).map(i=>({id:crypto.randomUUID(),title:str(i.title,300),favorite:false,fields:list(i.fields,100).map(f=>({id:crypto.randomUUID(),label:str(f.label,300),value:str(f.value,200000),hidden:!!f.hidden}))}))}))};
}
export const emptyVault=()=>({version:2,groups:[]});
