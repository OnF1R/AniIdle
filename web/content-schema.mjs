const idOk = v => typeof v === 'string' && /^[a-z0-9][a-z0-9._-]{1,63}$/.test(v);
const safe = v => typeof v === 'string' && !/^(?:[a-z]:[\\/]|\/|\\\\)/i.test(v) && !v.split(/[\\/]/).includes('..');
export const materialReferences = c => {
 const m=c?.materials??{};
 return [['materials.portrait',m.portrait],['materials.sprite',m.sprite],['materials.thumbnail',m.thumbnail],
  ...Object.entries(m.emotions??{}).map(([id,path])=>[`materials.emotions.${id}`,path]),
  ...(m.costumes??[]).map((x,i)=>[`materials.costumes[${i}].texture`,x.texture])]
  .filter(([,path])=>path).map(([field,path])=>({field,path}));
};

export function validateBundle(bundle, { assetExists, world } = {}) {
 const errors=[];
 const err=(entity,field,message)=>errors.push({file:entity+'.json',entity,field,message});
 if(!bundle||bundle.manifest?.schemaVersion!==1||!Array.isArray(bundle.characters)) return [{file:'manifest.json',entity:'manifest',field:'schemaVersion',message:'Ожидается пакет схемы 1 с массивом characters.'}];
 const seen=new Set();
 const buildingIds=new Set((world?.buildings??['camp','sawmill','garden','cafe']).map(x=>typeof x==='string'?x:x.id));
 const itemIds=new Set((world?.items??['gear.rusty_sword','gift.moon_tea','mat.road_scrap']).map(x=>typeof x==='string'?x:x.id));
 const abilityIds=new Set((world?.abilities??[...(world?.characters??[]).map(x=>x.ability),'basic_attack','guard','heal','quick_strike']).filter(Boolean).map(x=>typeof x==='string'?x:x.id));
 const roleIds=new Set(world?.roles??[...(world?.characters??[]).map(x=>x.role),'damage','defense','support'].filter(Boolean));
 const jobIds=new Set(world?.jobs??[...(world?.characters??[]).map(x=>x.job),'gatherer','craftsman','cook','herbalist'].filter(Boolean));
 for(const c of bundle.characters){
  const entity=c?.id??'(без ID)';
  if(!idOk(c?.id))err(entity,'id','ID: 2–64 символа, латиница, цифры, точка, дефис или подчёркивание.');
  if(seen.has(c?.id))err(entity,'id','Повторяющийся ID в пакете.');seen.add(c?.id);
  if(c?.schemaVersion!==1)err(entity,'schemaVersion','Ожидается версия схемы 1.');
  if(!Number.isInteger(c?.version)||c.version<1)err(entity,'version','Версия персонажа должна быть целым числом от 1.');
  if(!c?.name||typeof c.name!=='string')err(entity,'name','Укажите имя персонажа.');
  for(const field of ['portrait','sprite']){
   const file=c?.materials?.[field];
   if(!safe(file)||!file.startsWith('content/assets/'))err(entity,'materials.'+field,'Укажите путь к материалу внутри content/assets/.');
   else if(!(c.materials.sources??[]).some(x=>x.path===file))err(entity,'materials.'+field,'Добавьте файл в реестр материалов.');
   else if(assetExists&&!assetExists(file))err(entity,'materials.'+field,'Файл не найден: '+file);
  }
  if(!roleIds.has(c?.combat?.role))err(entity,'combat.role','Неизвестная боевая роль.');
  if(!jobIds.has(c?.settlement?.job))err(entity,'settlement.job','Неизвестная работа в поселении.');
  for(const [i,v] of (c?.settlement?.venues??[]).entries())if(buildingIds.size&&!buildingIds.has(v))err(entity,'settlement.venues['+i+']','Неизвестное здание: '+v);
  for(const [i,v] of (c?.combat?.abilities??[]).entries())if(abilityIds.size&&!abilityIds.has(v))err(entity,'combat.abilities['+i+']','Неизвестная способность: '+v);
  for(const [i,v] of (c?.gifts??[]).entries())if(itemIds.size&&!itemIds.has(v))err(entity,'gifts['+i+']','Неизвестный предмет: '+v);
  for(const {field,file} of materialReferences(c).map(({field,path})=>({field,file:path}))){
   if(!safe(file)||!file.startsWith('content/assets/'))err(entity,field,'Путь материала должен находиться в content/assets/.');
   else if(!(c.materials.sources??[]).some(x=>x.path===file))err(entity,field,'Добавьте файл в реестр материалов.');
   else if(assetExists&&!assetExists(file))err(entity,field,'Файл не найден: '+file);
  }
  for(const [si,scene] of (c?.scenes??[]).entries()){
   const nodes=Array.isArray(scene.nodes)?scene.nodes:[],byId=new Map(nodes.map(n=>[n.id,n])),prefix='scenes['+si+']';
   if(!idOk(scene.id))err(entity,prefix+'.id','Укажите ID сцены.');
   if(c.scenes.slice(0,si).some(x=>x.id===scene.id))err(entity,prefix+'.id','Повторяющийся ID сцены.');
   if(!Array.isArray(scene.nodes))err(entity,prefix+'.nodes','У сцены должен быть список узлов.');
   if(!byId.has(scene.entry))err(entity,prefix+'.entry','Начальный узел сцены не найден.');
   const targets=n=>n.type==='choice'?(n.options??[]).map(o=>o.next):n.type==='condition'?[n.then,n.else]:['say','effect'].includes(n.type)?[n.next]:[];
   for(const [i,n] of nodes.entries())if(nodes.slice(0,i).some(x=>x.id===n.id))err(entity,prefix+'.'+n.id,'Повторяющийся ID узла.');
   for(const n of nodes){
    if(!idOk(n.id))err(entity,prefix+'.'+n.id,'У узла должен быть ID.');
    if(!['say','choice','condition','effect','end'].includes(n.type))err(entity,prefix+'.'+n.id+'.type','Неизвестный тип узла.');
    if(n.type==='say'&&!n.text)err(entity,prefix+'.'+n.id+'.text','Добавьте реплику.');
    if(n.type==='choice'&&!n.options?.length)err(entity,prefix+'.'+n.id+'.options','У выбора должен быть хотя бы один вариант.');
    if(n.type==='condition'&&!['flag','friendship','romance','item','building','all','any','not'].includes(n.when?.type))err(entity,prefix+'.'+n.id+'.when','Неизвестный тип условия.');
    const effects=[...(n.effects??[]),...(n.options??[]).flatMap(o=>o.effects??[])];
    for(const effect of effects)if(!['friendship','romance','flag','resource','item'].includes(effect.type))err(entity,prefix+'.'+n.id+'.effects','Неизвестный эффект: '+effect.type);
    for(const [i,target] of targets(n).entries())if(!byId.has(target))err(entity,prefix+'.'+n.id+'.next['+i+']','Узел перехода не найден: '+target);
   }
   const visited=new Set(),queue=byId.has(scene.entry)?[scene.entry]:[];
   while(queue.length){const id=queue.shift();if(visited.has(id))continue;visited.add(id);for(const n of targets(byId.get(id)))if(byId.has(n))queue.push(n);}
   for(const n of nodes)if(!visited.has(n.id))err(entity,prefix+'.'+n.id,'Узел недостижим из начала сцены.');
  }
 }
 if(bundle.manifest.characters&&new Set(bundle.manifest.characters).size!==bundle.manifest.characters.length)err('manifest','characters','В manifest есть повторяющиеся ID.');
 return errors;
}
