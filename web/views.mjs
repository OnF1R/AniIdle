import {evaluateCondition,buildingProduction} from './engine.mjs';
export const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const e = escape;
const a = 'content/assets/';
export const names = {coin:'Монеты',wood:'Древесина',herb:'Травы',stone:'Камень',ore:'Руда',cloth:'Ткань',weapon:'Оружие',armor:'Защита',accessory:'Аксессуар',talisman:'Талисман',damage:'Урон',defense:'Защита',support:'Поддержка'};
export const buttons = [['town','⌂','Поселение'],['map','✧','Экспедиции'],['people','♧','Герои'],['stories','▤','Истории']];
const siteInfo={home:['Дом у дороги','Внешность и снаряжение героя'],garden:['Тихий сад','Травы для зелий и подарков'],cafe:['Кафе у дороги','Блюда для гостей и выручка'],smithy:['Кузница','Оружие и защитное снаряжение'],herbalist:['Лавка травницы','Лунный чай и дорожные сборы'],atelier:['Ателье','Костюмы для праздника фонарей'],expedition_post:['Пост дозора','Маршруты и сбор отряда']};
const siteOrder=['expedition_post','atelier','smithy','garden','home','cafe','herbalist'];
export const btn=(text,action,value='',cls='',disabled=false)=>'<button type="button" class="'+cls+'" data-act="'+e(action)+'" data-id="'+e(value)+'" '+(disabled?'disabled':'')+'>'+e(text)+'</button>';
const heading=(label,title,desc='')=>'<div class="section-title"><div class="eyebrow">'+e(label)+'</div><h2>'+e(title)+'</h2>'+(desc?'<small>'+e(desc)+'</small>':'')+'</div>';
const badges=arr=>'<div class="stats">'+arr.map(x=>'<span class="badge">'+e(x)+'</span>').join('')+'</div>';
const list=arr=>'<div class="list">'+arr.join('')+'</div>';
const actions=arr=>'<div class="actions">'+arr.join('')+'</div>';
const find=(list,id)=>list.find(x=>x.id===id);
export function quantity(w,obj){if(obj?.first||obj?.repeat)return quantity(w,obj.first||obj.repeat);if(obj?.resources||obj?.items)return quantity(w,{...obj.resources,...obj.items});return Object.entries(obj||{}).filter(([,n])=>typeof n==='number'&&n).map(([id,n])=>(names[id]||find(w.items,id)?.name||id)+' × '+n).join(' · ')}
export function time(n){return n<60?n+' с':n<3600?Math.ceil(n/60)+' мин':Math.round(n/360)/10+' ч'}
const openScene=(s,p,x)=>p.unlocked&&p.friendship>=(x.minFriendship||0)&&(x.conditions||[]).every(k=>evaluateCondition(s,k));
const nextScene=(s,c)=>{const p=s.characters[c.id];return c.scenes.find(x=>!p.readScenes.includes(x.id)&&openScene(s,p,x))};
const costOk=(s,c)=>Object.entries(c||{}).every(([k,n])=>(s.resources[k]||0)>=n);
export function sprite(s,cls='heroart'){
 const look=s.hero.appearance||{},key=look.hair==='long'?'weaver':'traveler';
 const weapon=s.equipment.weapon||'',acc=s.equipment.accessory||'';
 const weaponArt=weapon.includes('bow')?'bow':weapon.includes('spear')?'spear':weapon.includes('key')?'key':weapon.includes('dagger')?'dagger':'blade';
 return '<span class="'+cls+'"><img alt="Облик героя" style="filter:hue-rotate('+({moss:34,dusk:-26,amber:0}[look.color]||0)+'deg)" src="'+a+key+'-'+(look.costume==='festival'?'festival':'walk')+'.webp">'+(weapon?'<img class="held" alt="Оружие" src="'+a+'gear-'+weaponArt+'.webp">':'')+(acc?'<img class="worn" alt="Аксессуар" src="'+a+'gear-'+(acc.includes('scarf')?'scarf':'brooch')+'.webp">':'')+'</span>';
}
export function nav(tab){
 return '<nav class="nav" aria-label="Разделы игры">'+buttons.map(([id,,name])=>'<button data-act="nav" data-id="'+id+'" '+(id===tab?'aria-current="page" class="active"':'')+'><img alt="" src="'+a+'nav-'+id+'.webp"><span>'+name+'</span></button>').join('')+'</nav>';
}
export function header({s,u}){
 if(u.view==='dialog')return '';
 const avatar=s.hero.appearance?.hair==='long'?'weaver':'traveler';
 return '<header class="player-hud"><button class="player" data-act="'+(s.created?'gear':'appearance')+'" aria-label="Снаряжение героя"><img src="'+a+avatar+'-face.webp" alt=""><span><strong>'+e(s.created?s.hero.name:'Посёлок за туманом')+'</strong><small>'+(s.created?'Уровень '+s.hero.level:'Начало путешествия')+'</small></span></button><div class="hud-right"><span class="coins" aria-label="Монеты"><i>◈</i> <b id="coins">'+e(s.resources.coin||0)+'</b></span><button class="hud-setting" data-act="settings" aria-label="Настройки">⚙</button></div></header>';
}
function panorama({s,w,u}){
 const away=s.expedition&&!s.expedition.ready?s.expedition.party:[];
 const residents=w.characters.filter(c=>s.characters[c.id]?.unlocked&&!away.includes(c.id));
const areas=[0,12,25,38,49,71,86,100];
 const daylight=siteOrder.map((id,i)=>{
   if(!s.buildings[id]?.built)return '';
   const left=areas[i],right=areas[i+1];
   const mask='linear-gradient(to right,transparent '+(left-1)+'%,black '+(left+1)+'%,black '+(right-1)+'%,transparent '+(right+1)+'%)';
   return '<i class="lit-facade" style="-webkit-mask-image:'+mask+';mask-image:'+mask+'"></i>';
 }).join('');
 const markers=siteOrder.map((id,i)=>'<button class="site '+(u.inspected?.id===id?'selected ':'')+(s.buildings[id]?.level>1?'glowing':'')+'" data-act="site" data-id="'+id+'" style="left:'+areas[i]+'%;width:'+(areas[i+1]-areas[i])+'%" aria-label="'+e(siteInfo[id][0])+'"><span>'+(s.buildings[id]?.built?'⌂':'+')+'</span></button>').join('');
 const walkers=residents.map((c,i)=>{const sc=nextScene(s,c),p=s.characters[c.id],site=siteOrder.indexOf(p.job);
 const position=site>=0?(areas[site]+areas[site+1])/2:i<6?53+(i%2?-1:1)*i*7:5+(i*17)%90;
 return '<button class="walker" data-act="resident" data-id="'+e(c.id)+'" style="left:'+position+'%;animation-delay:-'+i*3+'s" aria-label="'+e(sc?'Поговорить · '+c.name:c.name)+'">'+(sc?'<span class="speech-sign">···</span>':'')+'<img alt="" src="'+e(c.materials.costumes.find(x=>x.id===p.costume)?.texture||c.materials.sprite)+'"><span class="name-sign">'+e(c.name)+'</span></button>'}).join('');
 return '<section class="scenehead"><div class="pan" id="street" aria-label="Улица поселения, прокрутка по горизонтали"><div class="land">'+daylight+markers+walkers+(away.includes('hero')?'':'<button class="walker hero-walker" style="left:57%;animation-delay:-5s" data-act="gear" aria-label="Главный герой">'+sprite(s,'streetHero')+'</button>')+'<div class="lights"></div></div></div>'+ (s.created?'<div class="camera-controls">'+btn('‹','pan',-1,'camera-arrow')+btn('›','pan',1,'camera-arrow')+'</div>':'')+'</section>';
}
const storyTile=(s,c,x,p)=>{const seen=p.readScenes.includes(x.id),available=openScene(s,p,x);
return '<button class="tile" data-act="scene" data-id="'+e(x.id)+'" '+(!available?'disabled':'')+'><img class="pic" loading="lazy" src="'+e(c.materials.thumbnail||c.materials.portrait)+'" alt=""><span class="grow"><small>'+e(c.name)+' · '+(seen?'Прочитано':available?'Доступна история':(p.friendship<(x.minFriendship||0)?'Дружба '+x.minFriendship:'После восстановления заведения'))+'</small><strong>'+e(x.title||x.id)+'</strong></span><span class="arrow">›</span></button>'};
function form(s,editing=false){
 const look=s.hero.appearance||{};
 const selector=(key,title,values,current)=>'<label>'+title+'<select name="'+key+'">'+values.map(([id,n])=>'<option value="'+id+'" '+(id===current?'selected':'')+'>'+n+'</option>').join('')+'</select></label>';
 return '<form id="create" class="arrival-card"><div class="row"><label><strong>'+ (editing?'Облик героя':'Имя героя')+'</strong><input name="name" aria-label="Имя героя" type="text" required maxlength="32" autocomplete="off" placeholder="Как тебя зовут?" value="'+e(editing?s.hero.name:'')+'"></label>'+sprite(s)+'</div><details><summary>Настроить внешность</summary><div class="formline">'+selector('gender','Обращение',[['unspecified','По имени'],['female','Путница'],['male','Путник']],s.hero.gender)+selector('hair','Волосы',[['short','Короткие'],['long','Длинные']],look.hair)+selector('color','Цвет',[['amber','Янтарь'],['moss','Мох'],['dusk','Сумерки']],look.color)+'</div></details><button class="primary">'+(editing?'Сохранить':'Войти в деревню')+'</button></form>';
}
function goal(s){
 if(s.expedition)return ['map','К экспедиции'];
 if(!s.flags['chapter.1.road_cleared'])return ['map','Исследовать дорогу'];
 if(!s.buildings.garden?.built)return ['garden','Открыть сад'];
 if(s.chapter==='chapter.1.complete')return ['stories','К историям'];
 return ['map','Открыть карту'];
}
function building(ctx){
 const {s,w,u}=ctx,b=find(w.buildings,u.site)||w.buildings[0],p=s.buildings[b.id]||{},status=p.built?'Уровень '+p.level:'Нужно восстановить';
 const rates=buildingProduction(s,w,b.id),prod={...rates.outputs.resources,...rates.outputs.items},req=rates.inputs;
 const statusLabel={'storage-full':'Склад заполнен','waiting-for-input':'Не хватает сырья','upgrading':'До улучшения '+time(p.upgrade?.remainingSeconds||0),'working':'Работает'}[rates.status]||'';
 const worker=w.characters.find(c=>s.characters[c.id]?.job===b.id);
 const recipes=w.recipes.filter(r=>(r.building||r.venue||((r.itemId||'').includes('gift')?'herbalist':'smithy'))===b.id);
 const upgradeCost=Object.fromEntries(Object.entries(b.upgradeCost||b.cost||{}).map(([k,n])=>[k,n*(p.level||1)]));
 return '<section class="panel" id="building"><div class="eyebrow">Здания поселения</div><div class="rail">'+siteOrder.map(k=>btn(siteInfo[k][0],'site',k,'pill '+(k===b.id?'on':''))).join('')+'</div><div class="row"><h3>'+e(b.name)+'</h3><span class="badge">'+status+'</span></div><p class="subtle">'+e(siteInfo[b.id]?.[1])+'</p>'+
 (p.built?'<p>'+e(statusLabel)+'</p><small>'+e(quantity(w,prod))+(Object.keys(prod).length?' / ч':'')+(Object.keys(req).length?' · Расход '+e(quantity(w,req))+' / ч':'')+(rates.outputs.incomePerHour?' · Выручка до '+rates.outputs.incomePerHour+' монет/ч':'')+'</small><p>'+e(worker?'Работает '+worker.name+(s.expedition?.party.includes(worker.id)?' · в походе, бонус временно снят':''):'Дежурят помощники')+'</p>':'<p>Материалы · '+e(quantity(w,b.cost))+'</p>')+
 actions([...(p.built?[]:[btn('Восстановить','build',b.id,'primary',!costOk(s,b.cost))]),...(p.built&&ctx.canUpgrade?[btn(p.upgrade?'Идёт улучшение':p.level>=(b.maxLevel||3)?'Высший уровень':'Улучшить'+(quantity(w,upgradeCost)?' · '+quantity(w,upgradeCost):''),'upgrade',b.id,'',!!p.upgrade||p.level>=(b.maxLevel||3)||!costOk(s,upgradeCost))]:[]),...(b.id==='home'?[btn('Облик','appearance'),btn('Снаряжение','gear')]:[]),...(b.id==='expedition_post'?[btn('Карта маршрутов','nav','map')]:[]),...(b.id==='atelier'&&p.built?[btn('Сменить костюм','costume')]:[])])+
 (p.built&&recipes.length?'<div class="list">'+recipes.map(r=>btn('Изготовить · '+(find(w.items,r.itemId)?.name||r.itemId)+' · '+quantity(w,r.cost),'craft',r.id,'',!costOk(s,r.cost))).join('')+'</div>':'')+'</section>';
}
function worldSheet(ctx){
 const {s,w,u}=ctx,sel=u.inspected,b=sel.type==='site'&&find(w.buildings,sel.id),c=!b&&find(w.characters,sel.id);
 if(!b&&!c)return '';
 let title,body;
 if(c){const p=s.characters[c.id],story=nextScene(s,c)||c.scenes.find(sc=>p.readScenes.includes(sc.id));title=c.name;
 const gift=w.items.find(i=>c.gifts.includes(i.id)&&s.inventory[i.id]>0)||w.items.find(i=>i.kind==='gift'&&s.inventory[i.id]>0);
 const lines=c.profile.greetings||[];
 const greeting=lines[(u.visit||0)%lines.length]||c.profile.profession||c.tags[0]||'';
 body='<p class="resident-line">'+e(greeting)+'</p>'+actions([story?btn('Поговорить','scene',story.id,'primary'):'',gift?btn('Подарить · '+gift.name,'streetGift',gift.id):'',btn('Профиль','person',c.id)]);
 }else{title=b.name;const p=s.buildings[b.id],rates=buildingProduction(s,w,b.id);
 const description=p.built?(p.upgrade?'Улучшение · '+time(p.upgrade.remainingSeconds):'Ур. '+p.level+' · '+({'working':'Работает','waiting-for-input':'Нужно сырьё','storage-full':'Склад полон'}[rates.status]||'Открыто')):quantity(w,b.cost);
 body='<small>'+e(description)+'</small>'+actions(!p.built?[btn('Восстановить','build',b.id,'primary',!costOk(s,b.cost)),btn('Подробнее','manage')]:
 [b.id==='home'?btn('Облик','appearance','','primary'):b.id==='expedition_post'?btn('Маршруты','nav','map','primary'):btn('Производство','manage','','primary'),btn(b.id==='home'?'Снаряжение':'Управление',b.id==='home'?'gear':'manage')].filter((x,i,arr)=>!(i===1&&b.id!=='home'&&b.id!=='expedition_post')));
 }
 return '<section class="world-sheet" role="region" aria-label="'+e(title)+'"><div class="row"><h3>'+e(title)+'</h3>'+btn('×','closeWorld','','sheet-close')+'</div>'+body+'</section>';
}
export function town(ctx){
 const {s,u}=ctx,g=goal(s);
 return '<div class="world-stage">'+panorama(ctx)+(!s.created||u.edit?'<div class="world-dock">'+form(s,!!s.created)+'</div>':
 u.inspected?'<div class="world-dock '+(u.inspected.type==='resident'?'resident-dock':'')+'">'+worldSheet(ctx)+'</div>':'<div class="world-dock quest-dock"><button class="quest-pin" data-act="goal" data-id="'+e(g[0])+'"><img alt="" src="'+a+'nav-map.webp"><span>'+e(g[1])+'</span><b>›</b></button></div>')+'</div>';
}
export function management(ctx){return '<div class="main stack">'+btn('‹ На улицу','nav','town','back')+building(ctx)+'<section class="panel"><div class="eyebrow">Запасы поселения</div>'+badges(Object.entries(ctx.s.resources).map(([id,n])=>(names[id]||id)+' '+n))+'</section></div>'}
export function field(s,w,r,run=null,round=null){
 const area=Math.max(0,w.areas.findIndex(v=>v.id===r.area)),enemy=r.enemy?.name||(r.boss?r.name:['Страж тропы','Туманный олень','Страж квартала'][area]);
 const live=run?.battle,party=run?.party||s.party;
 const hpBar=(hp,max)=>'<meter min="0" max="'+Math.max(1,max)+'" value="'+hp+'" aria-label="Здоровье"></meter>';
 const effect=id=>{const events=(round?.signals||[]).filter(v=>v.target===id&&(v.kind!=='heal'||v.amount>0));
 const signal=events.find(v=>v.kind==='reaction')||events.find(v=>v.kind==='guard'||v.kind==='heal')||events[0];if(!signal)return '';
 const fx=signal.kind==='reaction'?'reaction':signal.kind==='guard'?'guard':signal.element==='ember'?'ember':'dew';
 return '<span class="spell fx-'+fx+'"><img alt="" src="'+a+'vfx-'+fx+'.webp"><b>'+e(signal.name)+(signal.kind==='heal'?' +'+signal.amount:'')+'</b></span>'};
 const allies=party.map((id,i)=>{const c=find(w.characters,id),name=c?.name||s.hero.name;
 const src=c?(c.materials.costumes?.find(x=>x.id===s.characters[id]?.costume)?.texture||c.materials.sprite):'';
 const max=live?.party.find(f=>f.id===id)?.maxHp||c?.combat?.stats?.hp||s.hero.maxHp||36;
 const hp=round?.partyHp?.find(f=>f.id===id)?.hp??max;
 return '<div class="unit ally unit-'+i+(hp<=0?' down':'')+'">'+(c?'<img src="'+e(src)+'" alt="">':sprite(s,'streetHero'))+'<strong>'+e(name)+'</strong>'+hpBar(hp,max)+effect(id)+'</div>'}).join('');
 const enemyMax=live?.enemyMaxHp||r.enemy?.hp||1,remaining=round?.enemyHp??enemyMax;
 const damage=round?.attacks?.reduce((a,v)=>a+v.damage,0)||0;
 return '<div class="field" style="background-image:url('+a+'field-'+area+'.webp)"><div class="field-heading"><div class="eyebrow">'+e(run?'Автобой · Раунд '+(round?.round||1):w.areas[area]?.name===r.name?'Подготовка отряда':w.areas[area]?.name)+'</div><h2>'+e(r.name)+'</h2></div><div class="unit enemy"><img src="'+a+'enemy-'+area+'.webp" alt=""><strong>'+e(enemy)+'</strong>'+hpBar(remaining,enemyMax)+effect('enemy')+(damage?'<span class="hit">−'+damage+'</span>':'')+'</div>'+allies+'</div>';
}
export function mapView({s,w,u}){
 const run=s.expedition,active=run&&find(w.routes,run.routeId);
 const r=active||find(w.routes,u.route)||w.routes.find(x=>x.firstFlag&&!s.flags[x.firstFlag]&&(x.requires||[]).every(k=>s.flags[k]))||w.routes[0];
 const district=w.areas.findIndex(v=>v.id===r.area),locked=(r.requires||[]).find(k=>!s.flags[k]),cleared=s.flags[r.firstFlag]||s.flags['route.clear.'+r.id];
 const banner=field(s,w,r);
 const fight=run?'<section class="encounter"><div id="combat"></div><div class="travel-progress"><div class="progress"><i id="progress"></i></div><b id="clock"></b></div>'+actions([(run.ready||run.bankedRuns)?btn(run.bankedRuns?'Собрать · '+run.bankedRuns+' походов':'Разобрать находки','claim','','primary'):'',run.autoRepeat?btn('Остановить повтор','stopRepeat'):''])+'</section>':'';
 const reward=cleared?r.repeatRewards||r.rewards:r.rewards;
 const block=locked?'После «'+(w.routes.find(v=>v.firstFlag===locked)?.name||'предыдущий маршрут')+'»':'';
 const provision='<section class="provisions"><details><summary>Находки · '+time(r.durationSeconds)+'</summary><p>'+e(quantity(w,reward))+'</p></details>'+actions([btn(block||'Отправить отряд','start',r.id,'primary',!!block),cleared?btn('Повторять маршрут','repeat',r.id):''])+'</section>';
 const people=w.characters.filter(c=>s.characters[c.id]?.unlocked);
 const slots=[0,1,2].map(n=>{const id=s.party[n],c=find(w.characters,id),hero=n===0,role=hero?'Путник':names[c?.combat.role],name=hero?s.hero.name:c?.name;
 const face=hero?a+(s.hero.appearance?.hair==='long'?'weaver':'traveler')+'-face.webp':c?.materials.portrait;
 const emblem=hero?'✦':c?.combat.role==='defense'?'⬡':c?.combat.role==='support'?'✿':'✧';
 return '<button class="formation-card '+(name?'filled':'empty')+'" data-act="'+(hero?'gear':'pickSlot')+'" data-id="'+n+'" '+(run?'disabled':'')+' aria-label="'+e(name?'Место '+(n+1)+' · '+name:'Выбрать спутника')+'">'+(name?'<img src="'+e(face)+'" alt=""><b class="class-mark">'+emblem+'</b><span><small>'+e(role)+'</small><strong>'+e(name)+'</strong></span>':'<b>＋</b><span>Спутник</span>')+'</button>'}).join('');
 const selected=s.party[u.picking], available=people.map(c=>'<button class="tile" data-act="party" data-id="'+e(c.id)+'" '+(s.party.includes(c.id)&&selected!==c.id?'disabled':'')+'><img class="pic" src="'+e(c.materials.thumbnail||c.materials.portrait)+'" alt=""><span><strong>'+e(c.name)+'</strong><small>'+e(names[c.combat.role])+' · '+e(c.combat.skillName||c.profile.profession||c.tags[0])+'</small></span></button>').join('');
 const picker=u.picking?'<dialog id="pick" aria-label="Выбрать спутника"><h2>Выбрать спутника</h2><div class="list">'+available+'</div><div class="actions">'+(selected?btn('Освободить место','party',''):'')+btn('Назад','closePicker')+'</div></dialog>':'';
 const routes=w.areas.map(area=>'<section class="route-group"><div class="eyebrow">'+e(area.name)+'</div>'+w.routes.filter(x=>x.area===area.id).map(x=>'<button class="route-row '+(x.id===r.id?'chosen':'')+'" data-act="route" data-id="'+e(x.id)+'" '+(run?'disabled':'')+'><span class="route-mark">'+(s.flags[x.firstFlag]?'✓':x.boss?'✦':'◇')+'</span><span>'+e(x.name)+'</span><small>'+time(x.durationSeconds)+'</small></button>').join('')+'</section>').join('');
 return '<div class="main stack expedition">'+(fight||banner)+'<section class="party-sheet"><div class="row"><h3>Отряд</h3><span>'+s.party.length+' / '+(w.expedition?.partySize||3)+'</span></div><div class="formation">'+slots+'</div>'+((s.party.length>1)?'<small>'+e(s.party.slice(1).map(id=>find(w.characters,id)?.combat?.skillName||find(w.characters,id)?.name).join(' · '))+'</small>':'')+'</section>'+picker+(run?'':provision)+'<div class="route-list"><h3>Карта маршрутов</h3>'+routes+'</div></div>';
}
export function people(ctx){const {w,s,u}=ctx;const words=(u.query||'').toLocaleLowerCase();const pool=w.characters.filter(c=>(c.name+' '+c.tags.join(' ')).toLocaleLowerCase().includes(words)&&(u.filter!=='open'||s.characters[c.id]?.unlocked)&&(u.filter!=='fav'||(s.favorites||[]).includes(c.id)));
return '<div class="main stack">'+'<div class="roster-title"><div><div class="eyebrow">Коллекция жителей</div><h1>Герои долины</h1></div><small>'+w.characters.filter(c=>s.characters[c.id]?.unlocked).length+' / '+w.characters.length+'</small></div><input id="query" aria-label="Поиск по имени или профессии" placeholder="Имя или профессия" value="'+e(u.query)+'"><div class="rail">'+[['all','Все'],['open','В поселении'],['fav','Избранное']].map(([k,v])=>btn(v,'filter',k,'pill '+(u.filter===k?'on':''))).join('')+'</div><div class="grid">'+pool.slice(u.page*18,u.page*18+18).map(c=>{const p=s.characters[c.id]||{};return '<button class="tile '+(p.unlocked?'':'locked')+'" data-act="person" data-id="'+e(c.id)+'"><img class="pic" alt="" src="'+e(c.materials.portrait)+'" loading="lazy"><span class="grow"><small>'+e(c.profile.profession||c.tags[0])+'</small><strong>'+e(c.name)+'</strong><small>'+(p.unlocked?(nextScene(s,c)?'◇ Новая история':'Дружба '+p.friendship):'Предстоит встреча')+'</small></span></button>'}).join('')+'</div>'+(!pool.length?'<p>Никого не найдено</p>':'')+(pool.length>18?actions([btn('←','page',-1,'',u.page===0),btn('→','page',1,'',(u.page+1)*18>=pool.length)]):'')+'</div>'}
export function person({s,w,u}){const c=find(w.characters,u.person),p=s.characters[c.id];const cond=(c.unlock?.conditions||[]).map(k=>k.type==='building'?find(w.buildings,k.id)?.name:w.routes.find(r=>r.firstFlag===k.id)?.name).filter(Boolean);
return '<div class="main stack">'+btn('‹ Герои','nav','people','back')+'<div class="panel personhead"><img src="'+e(c.materials.portrait)+'" alt="'+e(c.name)+'"><div><div class="eyebrow">'+e(c.profile.profession||c.tags[0])+'</div><h1>'+e(c.name)+'</h1><p>'+e(c.profile.description)+'</p>'+badges([names[c.combat.role],p.unlocked?'Дружба '+p.friendship:'Предстоит встреча',...(p.romance?['♥ '+p.romance]:[])])+'</div></div>'+actions([btn((s.favorites||[]).includes(c.id)?'★ В избранном':'☆ В избранное','fav',c.id)])+(p.unlocked?'<div class="panel"><h3>В поселении</h3>'+actions([...w.items.filter(i=>i.kind==='gift'&&s.inventory[i.id]>0).map(i=>btn('Подарить · '+i.name,'gift',i.id)),...c.settlement.venues.map(id=>btn((p.job===id?'✓ ':'Назначить · ')+(find(w.buildings,id)?.name||id),'job',id,'',!s.buildings[id]?.built)),btn('Сменить костюм','charCostume',c.id,'',!s.buildings.atelier?.built)])+'<small>Любимый подарок · '+e(c.gifts.map(id=>find(w.items,id)?.name||id).join(', '))+'</small></div>'+list(c.scenes.map(x=>storyTile(s,c,x,p))):'<div class="panel">Для приглашения · '+e(cond.join(' и ')||'встретьте в пути')+'</div>')+'</div>'}
export function stories({s,w}){return '<div class="main stack">'+heading('Архив долины','Истории','Разговоры, которые жители доверили вам.')+w.characters.filter(c=>s.characters[c.id]?.unlocked).map(c=>'<div class="panel"><h3>'+e(c.name)+'</h3>'+list(c.scenes.map(x=>storyTile(s,c,x,s.characters[c.id])))+'</div>').join('')+'</div>'}
export function gear({s,w,u}){const selected=u.item&&find(w.items,u.item);const slot=u.slot||'weapon';const equipped=find(w.items,s.equipment[slot]);let items=w.items.filter(i=>i.kind==='gear'&&i.slot===slot&&((s.inventory[i.id]||0)>0||s.equipment[slot]===i.id));if(u.gearFilter==='fav')items=items.filter(i=>(s.itemFav||[]).includes(i.id));items.sort((a,b)=>u.sort==='power'?(b.attack||b.defense||0)-(a.attack||a.defense||0):a.name.localeCompare(b.name,'ru'));
const slots=Object.keys(s.equipment).map(k=>{const it=find(w.items,s.equipment[k]);const art=k==='accessory'?'brooch':k==='talisman'?'compass':k==='armor'?'scarf':it?.id.includes('bow')?'bow':'blade';
 return '<button class="gear-slot '+(k===slot?'chosen':'')+'" data-act="slot" data-id="'+k+'">'+(it?'<img alt="" src="'+a+'gear-'+art+'.webp">':'<span>◇</span>')+'<small>'+names[k]+'</small></button>'}).join('');
 return '<div class="main stack equipment">'+btn('‹ Герои','nav','people','back')+'<section class="wardrobe"><div class="wardrobe-title"><div class="eyebrow">Снаряжение · Уровень '+s.hero.level+'</div><h1>'+e(s.hero.name)+'</h1></div><div class="dressing">'+sprite(s)+'<div class="loadout">'+slots+'</div></div>'+badges(['Атака '+s.hero.attack,'Защита '+(s.hero.defense||0),'Опыт '+(s.hero.experience||0)])+actions([...(s.hero.developmentPoints?w.hero.developmentChoices.map(x=>btn('+ '+x.name,'develop',x.id,'primary')):[]),btn('Изменить облик','appearance'),btn('Сменить костюм','costume','','',!s.buildings.atelier?.built)])+'</section><div class="panel"><div class="row"><div><small>Надето</small><h3>'+e(equipped?.name||'Свободно')+'</h3></div>'+btn('Снять','unequip',slot,'',!equipped)+'</div></div><div class="formline">'+btn(u.sort==='power'?'По силе ↓':'По имени','sort')+btn(u.gearFilter==='fav'?'★ Избранные':'Все предметы','gearFilter')+'</div>'+list(items.map(i=>btn(i.name+' · '+((i.attack||i.defense||0))+' '+(i.attack?'атаки':'защиты'),'item',i.id)))+(!items.length?'<p class="subtle">Предметы этого типа можно найти в экспедициях или изготовить в кузнице.</p>':'')+(selected?'<div class="panel"><h3>'+e(selected.name)+'</h3><p>Атака '+(selected.attack||0)+' ('+((selected.attack||0)-(equipped?.attack||0))+') · Защита '+(selected.defense||0)+' ('+((selected.defense||0)-(equipped?.defense||0))+')</p>'+actions([btn('Надеть','equip',selected.id,'primary',selected.id===equipped?.id),btn((s.itemFav||[]).includes(selected.id)?'★ В избранном':'☆ В избранное','itemFav',selected.id),btn((s.protectedItems||[]).includes(selected.id)?'◆ Защищён':'Защитить','protect',selected.id)])+'</div>':'')+'</div>'}

