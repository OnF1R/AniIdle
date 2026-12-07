import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile,mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';

const root=fileURLToPath(new URL('../web/',import.meta.url));
const output=fileURLToPath(new URL('../reports/screens/',import.meta.url));
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const server=createServer(async(req,res)=>{try{
 const file=path.resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname).replace(/\/$/,'/index.html'));
 if(!file.startsWith(root))throw Error('path');
 const type={'.mjs':'text/javascript','.js':'text/javascript','.webp':'image/webp','.json':'application/json','.html':'text/html','.css':'text/css'}[path.extname(file)];
 res.setHeader('content-type',type||'application/octet-stream');res.end(await readFile(file));
}catch{res.statusCode=404;res.end()}});
server.listen(0,'127.0.0.1');await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
const profile=await mkdtemp(path.join(tmpdir(),'aniidle-chrome-'));
const chrome=spawn(process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-gpu','--disable-background-networking','--no-default-browser-check','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true});
let ws,serial=0;const waiting=new Map(),errors=[];
async function until(fn){let last;for(let i=0;i<180;i++){try{const result=await fn();if(result)return result}catch(err){last=err}await delay(100)}throw last||Error('Истекло время проверки интерфейса')}
function call(method,params={}){return new Promise((resolve,reject)=>{const id=++serial;waiting.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))})}
async function js(expression){const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.result.description);return r.result.value}
const has=selector=>js('!!document.querySelector('+JSON.stringify(selector)+')');
const click=async selector=>{await until(()=>has(selector));const ok=await js('(()=>{const b=document.querySelector('+JSON.stringify(selector)+');if(b.disabled)return false;b.click();return true})()');assert.ok(ok,'disabled '+selector);await delay(35)};
const act=(action,id)=>click('[data-act="'+action+'"]'+(id?'[data-id="'+id+'"]':''));
async function tapStreet(action,id){
 const selector=JSON.stringify('[data-act="'+action+'"][data-id="'+id+'"]');
 await js("document.querySelector("+selector+").scrollIntoView({block:'nearest',inline:'center'})");await delay(100);
 const point=await js("(()=>{const el=document.querySelector("+selector+"),r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height*.42;return {x,y,hit:el.contains(document.elementFromPoint(x,y))}})()");
 assert.ok(point.hit,'Свободная зона касания '+id);
 await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y}]});
 await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await until(()=>has('.world-sheet'));
}
const shot=async name=>{await delay(160);await mkdir(output,{recursive:true});await writeFile(path.join(output,name+'.png'),Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'))};
const size=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
try{
 const port=await until(async()=>Number((await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]));
 const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);await once(ws,'open');
 ws.onmessage=({data})=>{const m=JSON.parse(data),p=waiting.get(m.id);if(p){waiting.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text)};
 await call('Page.enable');await call('Runtime.enable');await size(393,852);await call('Page.navigate',{url:origin});await until(()=>has('#create'));
 await js("document.querySelector('[name=name]').value='Лис';document.querySelector('[name=gender]').value='female';document.querySelector('[name=hair]').value='long';document.querySelector('#create').requestSubmit()");
 await until(()=>has('.nav'));
 assert.ok(await has('.player-hud [data-act=gear]'),'Из HUD можно открыть снаряжение героя');
 assert.equal(await js("document.querySelectorAll('.nav img').length"),4);
 assert.ok(await js("document.querySelector('.pan').clientHeight>=innerHeight*.89"),'Моя деревня занимает игровой экран');
 assert.ok(await js("document.documentElement.scrollHeight<=innerHeight+2"),'Главный экран без вертикальной страницы');
 assert.ok(await js("!document.querySelector('.quest-sheet')"),'Главный экран без постоянной карточки задания');
 assert.ok(await js("document.querySelector('[data-act=goal]').getBoundingClientRect().bottom<=document.querySelector('.nav').getBoundingClientRect().top"),'Главная цель видна над нижней навигацией');
 await shot('01-settlement');
 const camera=await js("document.querySelector('#street').scrollLeft");
 await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:320,y:380}]});
 for(const x of [295,250,195,135,80])await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:380}]});
 await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await delay(400);
 assert.ok(await js("Math.abs(document.querySelector('#street').scrollLeft-"+camera+")>50"));
 assert.ok(!await has('.world-sheet'),'Свайп не открыл здание');
 const beforeDrag=await js("document.querySelector('#street').scrollLeft");
 const mouse=(type,x,pressed)=>call('Input.dispatchMouseEvent',{type,x,y:350,button:'left',buttons:pressed?1:0,clickCount:1});
 await mouse('mousePressed',85,true);for(const x of [115,155,190,245])await mouse('mouseMoved',x,true);await mouse('mouseReleased',245,false);
 assert.ok(await js("document.querySelector('#street').scrollLeft<"+(beforeDrag-50)));assert.ok(!await has('.world-sheet'));
 await tapStreet('site','home');assert.ok(await has('#street'));await shot('10-building');await act('closeWorld');
 await tapStreet('resident','iva');assert.ok(await has('.world-sheet [data-act=scene]'));
 assert.ok(await js("document.querySelector('.world-sheet').getBoundingClientRect().bottom<=document.querySelector('[data-act=resident][data-id=iva] img').getBoundingClientRect().top"),'Иву видно во время разговора');
 assert.ok(await has('.resident-line'));await shot('11-resident');
 await act('scene','scene.iva.1');await until(()=>has('#speech'));await act('back');
 assert.ok(await has('.world-sheet [data-act=scene]'));await act('closeWorld');
 await act('nav','map');assert.equal(await js("document.querySelectorAll('.formation-card').length"),3);
 await act('pickSlot','1');await act('party','iva');assert.equal(await js("document.querySelectorAll('.field .unit.ally').length"),2);
 await shot('08-party');await act('start','route.old_road');await until(()=>has('.field .enemy meter'));await shot('02-expedition');
 await until(()=>has('[data-act=claim]'));await act('claim');
 await act('nav','town');await act('site','garden');await act('build','garden');
 await act('nav','people');await shot('03-collection');await act('gear');await act('item','gear.rusty_sword');await act('equip','gear.rusty_sword');await shot('04-equipment');
 await act('nav','people');await act('person','iva');await act('gift','gift.moon_tea');await act('scene','scene.iva.1');
 await until(()=>js("!!document.querySelector('#speech')&&!document.querySelector('#speech').dataset.full"));await shot('05-dialogue');
 await call('Page.reload',{ignoreCache:true});await until(()=>has('#speech'));assert.match(await js("document.querySelector('#speech').dataset.full||document.querySelector('#speech').textContent"),/белый пух/);
 const nextLine=async()=>{await until(()=>js("!!document.querySelector('#speech')&&!document.querySelector('#speech').dataset.full"));await act('step')};
 await nextLine();await nextLine();await until(()=>has('[data-act=step][data-id=together]'));await act('step','together');await nextLine();
 await until(()=>js("JSON.parse(localStorage.getItem('save')).characters.iva.readScenes.includes('scene.iva.1')"));
 const state=await js("JSON.parse(localStorage.getItem('save'))");assert.equal(state.hero.name,'Лис');assert.equal(state.hero.gender,'female');assert.equal(state.hero.appearance.hair,'long');assert.equal(state.equipment.weapon,'gear.rusty_sword');assert.equal(state.buildings.garden.level,1);
 await size(320,568);await act('nav','people');assert.ok(await js('document.documentElement.scrollWidth<=innerWidth'));await shot('06-small');
 await size(412,915);await act('nav','town');assert.ok(await js('document.documentElement.scrollWidth<=innerWidth'));
 await act('nav','people');await act('person','iva');await act('settings');assert.ok(await js('window.aniBack()'));assert.ok(await has('.personhead'));
 await act('settings');await js("const size=document.querySelector('[data-setting=textSize]');size.value='200';size.dispatchEvent(new Event('input',{bubbles:true}))");
 await size(320,568);assert.ok(await js('document.documentElement.scrollWidth<=innerWidth'));await js("(()=>{const el=document.querySelector('[data-setting=textSize]');el.value='100';el.dispatchEvent(new Event('input',{bubbles:true}))})()");
 await size(412,915);
 await call('Page.navigate',{url:'about:blank'});await delay(300);await call('Page.navigate',{url:origin});await until(()=>has('.nav'));
 await js("const q=JSON.parse(localStorage.getItem('save'));q.lastUtc-=300;localStorage.setItem('save',JSON.stringify(q));");await call('Page.navigate',{url:origin+'/index.html?return=1'});
 // The outgoing page flushes on navigation. Adjust the fixture before game code runs.
 await call('Page.addScriptToEvaluateOnNewDocument',{source:"try{const s=JSON.parse(localStorage.getItem('save'));if(s){s.lastUtc-=300;localStorage.setItem('save',JSON.stringify(s));}}catch{}"});
 await call('Page.reload',{ignoreCache:true});await until(()=>has('[data-act=dismiss]'));await shot('07-return');await act('dismiss','town');
 await act('site','cafe');await act('build','cafe');await act('nav','map');await act('pickSlot','2');await act('party','mira');
 await act('route','route.road_wraith');await act('start','route.road_wraith');
 const run=await js("JSON.parse(localStorage.getItem('save')).expedition");
 const index=run.battle.log.findIndex(r=>r.signals.some(v=>v.kind==='reaction'));
 assert.ok(index>=0,'Ива и Мира вызывают реакцию');
 const remaining=300-Math.round(300*(index+0.5)/run.battle.log.length);
 // Reopen this real battle at the middle of its reaction round.
 await call('Page.addScriptToEvaluateOnNewDocument',{source:"const stored=JSON.parse(localStorage.getItem('save'));stored.lastUtc=Math.floor(Date.now()/1000);stored.expedition.remainingSeconds="+remaining+";localStorage.setItem('save',JSON.stringify(stored));"});
 await call('Page.reload',{ignoreCache:true});await until(()=>has('.nav'));await act('nav','map');
 await until(()=>has('.enemy .fx-reaction'));assert.match(await js("document.querySelector('.enemy .fx-reaction').textContent"),/Тёплый туман/);await shot('09-reaction');
 const downloads=path.join(profile,'game-saves');await mkdir(downloads);
 await call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
 await act('settings');await act('export');
 const exported=path.join(downloads,'AniIdle-save.json');
 const saved=await until(async()=>JSON.parse(await readFile(exported,'utf8')));
 assert.equal(saved.hero.name,'Лис');assert.ok(saved.characters.iva.readScenes.includes('scene.iva.1'));
 const importFile=async file=>{const doc=await call('DOM.getDocument');const el=await call('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'#importSave'});await call('DOM.setFileInputFiles',{nodeId:el.nodeId,files:[file]})};
 const invalid=path.join(downloads,'future.json');await writeFile(invalid,JSON.stringify({...saved,version:99}));
 await importFile(invalid);await until(()=>js("document.querySelector('#toast').textContent.includes('Ошибка импорта')"));assert.equal(await js("JSON.parse(localStorage.save).hero.name"),'Лис');
 await importFile(exported);await until(()=>has('#street'));const loaded=await js('JSON.parse(localStorage.save)');
 assert.equal(loaded.hero.name,saved.hero.name);assert.deepEqual(loaded.equipment,saved.equipment);assert.deepEqual(loaded.characters.iva.readScenes,saved.characters.iva.readScenes);
 await act('settings');
 await js("(()=>{const original=document.querySelector('#importSave');const data=JSON.parse(localStorage.save);data.hero.name='Файл после паузы';const files=new DataTransfer();files.items.add(new File([JSON.stringify(data)],'roundtrip.json',{type:'application/json'}));original.files=files.files;document.dispatchEvent(new Event('visibilitychange'));if(original.isConnected)throw Error('Expected the settings view to refresh');original.dispatchEvent(new Event('change',{bubbles:true}))})()");
 await until(()=>js("JSON.parse(localStorage.save).hero.name==='Файл после паузы'"));
 assert.deepEqual(errors,[]);console.log('PASS mobile UI: village swipe/drag, buildings and residents, party, expedition, gear, gifting, conversation resume, collection, offline report, elemental reaction and file export/import.');
}finally{ws?.close();chrome.kill();server.close();await delay(450);await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:300}).catch(()=>{})}

