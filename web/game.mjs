import * as E from './engine.mjs';
import {validateBundle} from './content-schema.mjs';
import * as V from './views.mjs';
import {awaken,audioSettings,chime} from './sound.mjs';
const $=q=>document.querySelector(q),app=$('#app'),e=V.escape,btn=V.btn;
const storage={get:k=>localStorage.getItem(k),set:(k,v)=>localStorage.setItem(k,v)};
const utc=()=>Math.floor(Date.now()/1000),read=async path=>{const r=await fetch(path,{cache:'no-store'});if(!r.ok)throw Error('Файл недоступен: '+path);return r.json()};
const u={tab:'town',view:'',person:null,site:'home',filter:'all',page:0,query:'',slot:'weapon',item:null,scroll:0};
let w,s,last=performance.now(),saveQueue=Promise.resolve(),timer,typing,toastTimer,writing=false;
function toast(message){$('#toast').textContent=message;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').textContent='',3200)}
function persist(){const snapshot=s;saveQueue=saveQueue.then(()=>E.saveGame(storage,snapshot)).catch(err=>toast('Не удалось записать прогресс: '+err.message));return saveQueue}
const change=(key,value)=>{s={...s,[key]:value}};
function update(action,...args){s=action(s,w,...args);persist()}
function toggle(key,id){const old=s[key]||[];change(key,old.includes(id)?old.filter(x=>x!==id):old.concat(id));persist()}
const character=id=>w.characters.find(c=>c.id===id);
const sceneOwner=id=>w.characters.find(c=>c.scenes.some(x=>x.id===id));
const scenes=id=>sceneOwner(id).scenes.find(x=>x.id===id);
const options=()=>Object.assign({music:24,effects:45,speed:30,fps:60,textSize:100,reduced:false},s.settings);
const trail=[];
let focusTarget='',keyboard=false,initialStreet=true;
function move(tab,view=''){
 if(u.tab!==tab||u.view!==view){if(!view)trail.length=0;else trail.push({tab:u.tab,view:u.view,person:u.person,inspected:u.inspected,focus:focusTarget,scroll:window.scrollY});}
 u.tab=tab;u.view=view;u.edit=false;u.history=false;u.picking=0;u.inspected=null;$('#toast').textContent='';window.scrollTo(0,0);
}
function inspectWorld(type,id){
 if(u.tab!=='town'||u.view)move('town');if(type==='site')u.site=id;else u.visit=(u.visit??-1)+1;u.inspected={type,id};render();
 const street=$('#street'),target=street?.querySelector('[data-act="'+(type==='site'?'site':'resident')+'"][data-id="'+CSS.escape(id)+'"]');
 if(street&&target)street.scrollTo({left:target.offsetLeft+target.offsetWidth/2-street.clientWidth/2,behavior:options().reduced?'auto':'smooth'});
}
function cameraInput(street){
 let drag=null,ignore=false;
 street.addEventListener('pointerdown',ev=>{ignore=false;if(ev.pointerType==='mouse'&&ev.button===0)drag={id:ev.pointerId,x:ev.clientX,at:street.scrollLeft,moved:false}});
 street.addEventListener('pointermove',ev=>{if(!drag||ev.pointerId!==drag.id)return;const dx=ev.clientX-drag.x;if(!drag.moved&&Math.abs(dx)<6)return;if(!drag.moved){drag.moved=true;street.setPointerCapture(ev.pointerId)}street.scrollLeft=drag.at-dx;ev.preventDefault()});
 street.addEventListener('pointerup',()=>{ignore=!!drag?.moved;drag=null;if(ignore)setTimeout(()=>{ignore=false},50)});
 street.addEventListener('pointercancel',()=>{drag=null});street.addEventListener('click',ev=>{if(ignore&&ev.isTrusted){ev.preventDefault();ev.stopPropagation();ignore=false}},true);
 street.addEventListener('dragstart',ev=>ev.preventDefault());
 street.addEventListener('wheel',ev=>{if(Math.abs(ev.deltaY)>Math.abs(ev.deltaX)){ev.preventDefault();street.scrollLeft+=ev.deltaY}},{passive:false});
 street.addEventListener('scroll',()=>{u.scroll=street.scrollLeft},{passive:true});
}
function back(){
 if(u.inspected&&!u.view){u.inspected=null;render();return true}
 if(u.picking){u.picking=0;render();return true}
 if(document.activeElement?.matches('input,select,textarea')){document.activeElement.blur();return true}
 if(u.history){u.history=false;render();return true}
 if(u.view==='dialog'){change('activeStory',null);persist()}
 if(trail.length){const prev=trail.pop();Object.assign(u,{tab:prev.tab,view:prev.view,person:prev.person,inspected:prev.inspected,edit:false});render();window.scrollTo(0,prev.scroll);if(keyboard&&prev.focus)app.querySelector(prev.focus)?.focus();return true}
 if(u.view||u.tab!=='town'||u.edit){move('town');render();return true}return false
}
window.aniBack=back;
const substitute=t=>String(t||'').replace(/\{name\}/g,s.hero.name).replace(/\{address\}/g,s.hero.gender==='female'?'путница':s.hero.gender==='male'?'путник':s.hero.name);
function scenePage(){
 const id=u.scene,owner=sceneOwner(id),sc=scenes(id),session=s.sceneProgress[id],n=E.getSceneNode(w,id,session?.nodeId);
 if(!n)return '<div class="main">'+btn('К историям','nav','stories')+'</div>';
 const c=character(n.speaker)||owner, portrait=c.materials.emotions?.[n.emotion]||c.materials.portrait;
 const hist=s.dialogLog?.[id]||[], options=n.options||[];
 const text=u.history?'<h3>История реплик</h3>'+(hist.length?'<ol class="history">'+hist.map(x=>'<li>'+e(x)+'</li>').join('')+'</ol>':'<p>Это первая реплика.</p>'):n.type==='choice'?'<div class="eyebrow">Ваш ответ</div><div class="stack dialogOpts">'+options.map(o=>btn(substitute(o.text),'step',o.id,'choice')).join('')+'</div>':'<p class="speech" id="speech">'+e(substitute(n.text))+'</p>'+btn('Дальше　›','step','','vn-next');
 return '<section class="vn"><img class="vn-art" src="'+e(portrait)+'" alt="'+e(c.name)+'"><div class="vn-top">'+btn('‹ Назад','back','','vn-control')+btn(u.history?'К разговору':'Реплики','history','','vn-control')+'</div><div class="vn-bottom"><div class="vn-title"><span>Личная история</span><h2>'+e(sc.title||sc.id)+'</h2></div><div class="vn-paper"><div class="speaker">'+e(c.name)+'</div>'+text+(s.characters[owner.id].readScenes.includes(id)?btn('Пропустить прочитанное','skip','','back'):'')+'</div></div></section>';
}
function settings(){const o=options();return '<div class="main stack">'+btn('‹ В поселение','nav','town','back')+'<div><div class="eyebrow">Посёлок за туманом</div><h2>Настройки</h2></div><div class="panel settings">'+[['music','Музыка'],['effects','Звуки'],['speed','Скорость текста']].map(([key,title])=>'<label>'+title+'<input data-setting="'+key+'" type="range" min="0" max="100" value="'+o[key]+'"></label>').join('')+'<label>Анимация <select data-setting="fps"><option value="30" '+(o.fps===30?'selected':'')+'>30 кадров/с</option><option value="60" '+(o.fps===60?'selected':'')+'>60 кадров/с</option></select></label><label><input data-setting="reduced" type="checkbox" '+(o.reduced?'checked':'')+'> Уменьшить движение</label><label>Размер текста <select data-setting="textSize">'+[100,125,150,200].map(v=>'<option value="'+v+'" '+(o.textSize===v?'selected':'')+'>'+v+' %</option>').join('')+'</select></label></div><div class="panel"><h3>Сохранение</h3><div class="actions">'+btn('Экспорт в файл','export')+'<label class="pill"><input id="importSave" type="file" accept=".json,application/json" aria-label="Импорт сохранения"></label></div></div></div>'}
function report(){
 const r=s.returnReport||{}, run=s.expedition,scene=w.characters.flatMap(c=>s.characters[c.id]?.unlocked?c.scenes.filter(x=>!s.characters[c.id].readScenes.includes(x.id)&&s.characters[c.id].friendship>=(x.minFriendship||0)&&(x.conditions||[]).every(k=>E.evaluateCondition(s,k))):[])[0];
 const lines=Object.entries(r.resources||{}).filter(([,n])=>n!==0).map(([k,n])=>'<li><span>'+e(V.names[k]||k)+'</span><b>'+(n>0?'+':'')+n+'</b></li>').join('');
 return '<div class="main stack"><section class="return-banner"><div class="eyebrow">Дневник поселения</div><h1>С возвращением</h1></section><section class="letter"><img src="content/assets/nav-stories.webp" alt=""><div class="eyebrow">Вас не было '+V.time(r.seconds||0)+'</div><h2>Пока горели фонари</h2><ul>'+ (lines||'<li>Запасы остались прежними.</li>')+'</ul>'+(r.completed||[]).map(t=>'<p>✓ Улучшено · '+e(t)+'</p>').join('')+(run?.ready?'<p>Отряд вернулся с маршрута.</p>':'')+(run?.bankedRuns?'<p>Освоенный маршрут пройден ещё '+run.bankedRuns+' раз.</p>':'')+(scene?'<p>Доступна история «'+e(scene.title||scene.id)+'».</p>':'')+btn('Вернуться в поселение','dismiss','town','primary')+'<div class="actions">'+btn('К экспедиции','dismiss','map')+btn('К историям','dismiss','stories')+'</div></section></div>';
}
function typeLine(){
 const el=$('#speech');if(!el||u.history)return;
 const full=el.textContent,v=options().speed;if(v>=98||options().reduced)return;
 let index=0;el.textContent='';el.dataset.full=full;typing=setInterval(()=>{index+=2;el.textContent=full.slice(0,index);if(index>=full.length){clearInterval(typing);delete el.dataset.full}},Math.max(8,56-v/2));
}
function render(){
 if(!s)return;clearInterval(typing);
 const previousStreet=$('#street'),left=previousStreet?.scrollLeft??u.scroll??0, ctx={s,w,u,canUpgrade:!!E.upgradeBuilding},o=options();
 document.body.style.setProperty('--reading-scale',o.textSize/100);document.body.classList.toggle('reduced',o.reduced);document.body.classList.toggle('lowfps',o.fps===30);
 const pages={town:V.town,map:V.mapView,people:V.people,stories:V.stories,person:V.person,gear:V.gear,dialog:scenePage,settings,report,result:resultPage,manage:V.management};
 app.className=(u.view||u.tab)+'-screen'+(!s.created?' new-game':'');app.innerHTML=V.header(ctx)+(pages[u.view||u.tab]||V.town)(ctx)+(s.created&&u.view!=='dialog'?V.nav(u.tab):'');
 const fileInput=$('#importSave');
 if(fileInput)fileInput.onchange=importSaveFile;
 if($('#street')){const pan=$('#street');pan.scrollLeft=initialStreet?pan.scrollWidth*.555-pan.clientWidth*.50:left;initialStreet=false;cameraInput(pan)}
 if($('#pick')){$('#pick').showModal();$('#pick').addEventListener('cancel',ev=>{ev.preventDefault();back()})}if(u.view==='dialog')typeLine();battle();if(keyboard&&!app.contains(document.activeElement))(app.querySelector('.primary:not(:disabled),.choice,.vn-control')||app.querySelector('button:not(:disabled)'))?.focus({preventScroll:true});
}
function battle(){
 const el=$('#combat'),run=s.expedition;if(!el||!run)return;
 const r=w.routes.find(x=>x.id===run.routeId);
 if(!r)return;
 $('#clock').textContent=run.ready?'Отряд у ворот':V.time(run.remainingSeconds);
 $('#progress').style.width=Math.min(100,(1-run.remainingSeconds/r.durationSeconds)*100)+'%';
 const fight=run.battle,log=fight?.log||[];if(!log.length)return;
 const count=Math.max(1,Math.min(log.length,Math.ceil((1-run.remainingSeconds/r.durationSeconds)*log.length)));
 const stamp=count+'-'+run.ready;if(el.dataset.frame===stamp)return;el.dataset.frame=stamp;
 const frame=log[count-1],label=id=>id==='hero'?s.hero.name:character(id)?.name||id;
 const enemy=r.enemy?.name||(r.boss?r.name:'Страж'),hit=frame.attacks.map(h=>label(h.actor)+' −'+h.damage).join(' · ');
 const incoming=frame.incoming?'Ответ · '+label(frame.incoming.target)+' −'+frame.incoming.damage:'';
 const heal=frame.healing?'Лечение · '+label(frame.healing.target)+' +'+frame.healing.amount:'';
 el.innerHTML=V.field(s,w,r,run,frame)+'<div class="combat-note"><strong>'+e(run.ready?(fight.won?'Победа':'Отступление'):'Цель · '+enemy)+'</strong><span>'+e([hit,incoming,heal].filter(Boolean).join('　'))+'</span></div>';
}
function resultPage(){const x=s.lastResult;if(!x)return V.mapView({s,w,u});const r=w.routes.find(b=>b.id===x.routeId),note=w.journal?.[r.id];
 return '<div class="main stack"><div class="tabhead"><p class="eyebrow">Дневник экспедиции</p><h1>'+e(x.won?'Возвращение':'Отступление')+'</h1></div><div class="mapcard" style="background-image:url(content/assets/region-'+Math.max(0,w.areas.findIndex(q=>q.id===r.area))+'.webp)"><h2>'+e(r.name)+'</h2></div><div class="panel"><h3>'+e(x.won&&x.first&&note?note.title:'Отчёт отряда')+'</h3><p>'+e(x.won?(x.first&&note?note.text:'Дорога пройдена. Отряд вернулся домой.'):'Не удалось удержать позицию. Вылечите отряд в пути с помощью травницы или выберите защитное снаряжение.')+'</p><div class="eyebrow">Находки</div><p>'+e(V.quantity(w,x.rewards))+'</p>'+btn('В поселение','nav','town','primary')+'</div></div>'}
function tick(){
 if(!s?.created||document.hidden){last=performance.now();return}
 const now=performance.now(),seconds=Math.floor((now-last)/1000);if(seconds<1)return;
 last+=seconds*1000;const old=s;s=E.advance(s,w,seconds);
 const changed=old.expedition?.ready!==s.expedition?.ready||!!old.expedition?.bankedRuns!==!!s.expedition?.bankedRuns||Object.keys(s.buildings).some(k=>old.buildings[k]?.level!==s.buildings[k].level);
 if(changed||Math.floor(old.lastUtc/15)!==Math.floor(s.lastUtc/15))persist();
 if($('#coins')&&s.resources.coin!==old.resources.coin)$('#coins').textContent=s.resources.coin;
 if(changed&&!document.activeElement?.matches('input')&&u.view!=='dialog'){render();if(s.expedition?.ready)toast('Отряд вернулся в поселение')}
 else if(u.tab==='map')battle();

}
function catchReturn(){
 const now=utc(),old=s,seconds=Math.max(0,Math.min(w.storage.offlineCapSeconds,now-old.lastUtc));s=E.catchUp(s,w,now);last=performance.now();
 if(seconds>=60&&s.created){const delta=Object.fromEntries(Object.keys(s.resources).map(k=>[k,s.resources[k]-(old.resources[k]||0)]));
 const completed=w.buildings.filter(b=>(s.buildings[b.id]?.level||0)>(old.buildings[b.id]?.level||0)).map(b=>b.name);
 s.returnReport={resources:delta,seconds,completed};u.view='report'}persist();
}
function openScene(id){
 let result=E.startScene(s,w,id);if(!result.node){toast('Эта сцена пока недоступна');return}
 s=result.state;u.scene=id;move('stories','dialog');s.activeStory=id;s.dialogLog={...(s.dialogLog||{}),[id]:s.sceneProgress[id]?.nodeId===scenes(id).entry?[]:s.dialogLog?.[id]||[]};resolveSilent(result.session);persist();
}
function resolveSilent(session){let n=E.getSceneNode(w,session.sceneId,session.nodeId),i=0;
 while(n&&['end','condition','effect'].includes(n.type)){if(++i>200)throw Error('Циклический переход в сцене');const r=E.stepScene(s,w,session);s=r.state;session=r.session;n=r.node;if(session.done){s.activeStory=null;move('stories');toast('История сохранена');break}}}
function step(option){
 const id=u.scene,session=s.sceneProgress[id];if(!session)return;
 const n=E.getSceneNode(w,id,session.nodeId);const line=n.type==='choice'?n.options.find(o=>o.id===option)?.text:n.text;
 const r=E.stepScene(s,w,session,option);s=r.state;s.dialogLog={...s.dialogLog,[id]:[...(s.dialogLog?.[id]||[]),substitute(line)]};
 resolveSilent(r.session);persist();
}
function exportFile(){
 const text=E.exportSave(s),filename='AniIdle-save.json';
 if(window.Android){window.Android.exportText(filename,text,'application/json');return}
 const url=URL.createObjectURL(new Blob([text],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function interact(act,id){
 if(!s.created&&!['settings','export','back','nav'].includes(act)){if(act==='person'||act==='site'||act==='gear')toast('Сначала дайте герою имя');return}
 switch(act){
 case 'nav':move(id);break;
 case 'back':back();return;
 case 'manage':move('town','manage');break;
 case 'closeWorld':u.inspected=null;break;
 case 'resident':inspectWorld('resident',id);return;
 case 'streetGift':{const c=character(u.inspected.id);update(E.giveGift,c.id,id);chime();toast(c.profile.giftReaction||'Спасибо!');break}
 case 'pan':{const pan=$('#street');pan.scrollBy({left:Number(id)*pan.clientWidth*.75,behavior:options().reduced?'auto':'smooth'});return}
 case 'goal':if(id==='garden'){inspectWorld('site',id);return}else move(id);break;
 case 'site':inspectWorld('site',id);return;
 case 'settings':move(u.tab,'settings');break;
 case 'person':move('people','person');u.person=id;break;
 case 'gear':move('people','gear');u.item=null;break;
 case 'appearance':move('town');u.edit=true;break;
 case 'build':update(E.buildBuilding,id);chime();toast('Здание восстановлено');break;
 case 'upgrade':update(E.upgradeBuilding,id);toast('Улучшение началось');break;
 case 'craft':update(E.craftItem,id);chime();toast('Предмет изготовлен');break;
 case 'costume':if(!s.buildings.atelier?.built){toast('Сначала восстановите ателье');break}s={...s,hero:{...s.hero,appearance:{...s.hero.appearance,costume:s.hero.appearance.costume==='festival'?'default':'festival'}}};persist();break;
 case 'charCostume':{const p=s.characters[id],c=character(id),arr=c.materials.costumes,i=arr.findIndex(v=>v.id===(p.costume||'default'));s={...s,characters:{...s.characters,[id]:{...p,costume:arr[(i+1)%arr.length].id}}};persist();toast('Костюм изменён');break}
 case 'pickSlot':u.picking=Number(id);break;
 case 'closePicker':u.picking=0;break;
 case 'party':{const targets=s.party.slice(1);const pos=Math.min(Math.max(0,(u.picking||1)-1),targets.length);
 if(id)targets[pos]=id;else targets.splice(pos,1);update(E.setParty,targets);u.picking=0;break}
 case 'route':u.route=id;window.scrollTo(0,0);break;
 case 'repeat':update(E.startExpedition,id,{autoRepeat:true});break;
 case 'stopRepeat':s=E.stopAutoRepeat(s);persist();break;
 case 'start':update(E.startExpedition,id);chime();break;
 case 'claim':{if(!s.expedition?.ready&&!s.expedition?.bankedRuns)return;const run=s.expedition;s=E.claimExpedition(s,w);const result=s.pendingRewards||{};s=E.acknowledgeRewards(s);s.lastResult={routeId:run.routeId,first:run.firstClear,won:run.battle?.won!==false,rewards:result.rewards};persist();chime();move('map','result');break}
 case 'job':update(E.assignJob,u.person,id);toast('Назначение сохранено');break;
 case 'gift':update(E.giveGift,u.person,id);chime();toast(character(u.person).profile.giftReaction||'Спасибо за подарок!');break;
 case 'fav':toggle('favorites',id);break;
 case 'filter':u.filter=id;u.page=0;break;
 case 'page':u.page+=Number(id);break;
 case 'slot':u.slot=id;u.item=null;break;
 case 'item':u.item=id;break;
 case 'sort':u.sort=u.sort==='power'?'name':'power';break;
 case 'gearFilter':u.gearFilter=u.gearFilter==='fav'?'all':'fav';break;
 case 'itemFav':toggle('itemFav',id);break;
 case 'protect':toggle('protectedItems',id);break;
 case 'develop':update(E.chooseDevelopment,id);toast('Герой развил навык');break;
 case 'equip':update(E.equip,u.slot,id);chime();break;
 case 'unequip':update(E.equip,id,null);break;
 case 'scene':openScene(id);break;
 case 'history':u.history=!u.history;break;
 case 'step':{const speech=$('#speech');if(speech?.dataset.full){clearInterval(typing);speech.textContent=speech.dataset.full;delete speech.dataset.full;return}step(id);break}
 case 'skip':for(let i=0;i<200&&u.view==='dialog';i++){const n=E.getSceneNode(w,u.scene,s.sceneProgress[u.scene].nodeId);if(n?.type==='choice')break;step()}break;
 case 'export':exportFile();return;
 case 'dismiss':change('returnReport',null);persist();move(id);break;
 default:return;
 }render()
}
app.addEventListener('click',ev=>{const b=ev.target.closest('[data-act]');if(!b||b.disabled)return;focusTarget='[data-act="'+CSS.escape(b.dataset.act)+'"][data-id="'+CSS.escape(b.dataset.id||'')+'"]';try{awaken(options());if(writing)return;interact(b.dataset.act,b.dataset.id)}catch(err){toast(err.message)}});
app.addEventListener('submit',ev=>{if(ev.target.id!=='create')return;ev.preventDefault();const d=new FormData(ev.target),name=String(d.get('name')).trim();if(!name){toast('Введите имя героя');return}const hero={...s.hero,name,gender:d.get('gender'),appearance:{...s.hero.appearance,hair:d.get('hair'),color:d.get('color')}};s={...s,created:true,hero};s.lastUtc=utc();initialStreet=true;last=performance.now();persist();awaken(options());chime();move('town');render()});
app.addEventListener('input',ev=>{if(ev.target.id==='query'){u.query=ev.target.value;u.page=0;render();const input=$('#query');input.focus();input.setSelectionRange(input.value.length,input.value.length)}
 if(ev.target.closest('#create')&&ev.target.tagName==='SELECT'){const form=ev.target.form,d=new FormData(form);const box=form.querySelector('.heroart');if(box)box.outerHTML=V.sprite({...s,hero:{...s.hero,appearance:{...s.hero.appearance,hair:d.get('hair'),color:d.get('color')}}})}
 if(ev.target.dataset.setting){const el=ev.target,key=el.dataset.setting;change('settings',{...options(),[key]:el.type==='checkbox'?el.checked:Number(el.value)});audioSettings(options());document.body.style.setProperty('--reading-scale',options().textSize/100);document.body.classList.toggle('reduced',options().reduced);document.body.classList.toggle('lowfps',options().fps===30);persist()}});
async function importSaveFile(ev){if(ev.target.id==='importSave'&&ev.target.files[0]){try{writing=true;const file=ev.target.files[0];if(file.size>5e6)throw Error('Файл больше 5 МБ');const raw=await new Promise((ok,no)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=no;reader.readAsText(file)});let val=E.importSave(raw,w);if(!val.hero?.name||!val.resources)throw Error('Неполное сохранение');s=val;move('town');catchReturn();await saveQueue;restoreScreen();render();toast('Прогресс восстановлен')}catch(err){toast('Ошибка импорта: '+err.message)}finally{writing=false}}}
function restoreScreen(){if(s.returnReport)u.view='report';else if(s.activeStory&&s.sceneProgress[s.activeStory]&&sceneOwner(s.activeStory)){u.scene=s.activeStory;move('stories','dialog')}}
document.addEventListener('visibilitychange',()=>{if(!s?.created)return;if(document.hidden){const dt=Math.max(0,Math.floor((performance.now()-last)/1000));if(dt)s=E.advance(s,w,dt);last=performance.now();s={...s,lastUtc:utc()};persist()}else{catchReturn();restoreScreen();render()}});
window.addEventListener('pagehide',()=>{if(s?.created){if(!document.hidden)tick();const json=E.exportSave(s);try{const old=localStorage.getItem('save');if(old&&old!==json){JSON.parse(old);localStorage.setItem('save.backup',old)}localStorage.setItem('save',json)}catch{} }});
document.addEventListener('pointerdown',()=>{keyboard=false});
document.addEventListener('keydown',ev=>{keyboard=true;if(ev.key==='Escape'){ev.preventDefault();back();return}if(!ev.key.startsWith('Arrow')||ev.target.matches('input,textarea,select'))return;const scope=$('#pick')||app;const buttons=Array.from(scope.querySelectorAll('button:not(:disabled),input,select')).filter(b=>b.offsetWidth);const i=buttons.indexOf(document.activeElement),step=['ArrowLeft','ArrowUp'].includes(ev.key)?-1:1;if(buttons.length){ev.preventDefault();buttons[(i+step+buttons.length)%buttons.length].focus()}});
async function boot(){
 const [world,ids,journal]=await Promise.all([read('world.json'),read('content/index.json'),read('journal.json')]);world.journal=journal;world.characters=await Promise.all(ids.map(id=>read('content/characters/'+encodeURIComponent(id)+'.json')));w=world;
 const errors=validateBundle({manifest:{schemaVersion:1,characters:ids},characters:w.characters},{world:w});
 if(errors.length)throw Error(errors[0].file+' · '+errors[0].field+' · '+errors[0].message);
 s=await E.loadSave(storage,w);if(s.created)catchReturn();restoreScreen();render();timer=setInterval(tick,500);window.addEventListener('native-export',ev=>toast(ev.detail?.status==='error'?'Ошибка экспорта':ev.detail?.status==='cancelled'?'Экспорт отменён':'Сохранение экспортировано'));
}
boot().catch(err=>{app.innerHTML='<div class="error"><h2>Не удалось открыть поселение</h2><p>'+e(err.message)+'</p></div>'});

