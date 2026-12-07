import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { applyBundle, validateBundle } from '../tools/content-core.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const reports = path.join(root, 'reports', 'screens', 'studio');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const waitFor = async fn => {
  for (let i=0;i<200;i++) { try { const x=await fn(); if (x) return x; } catch {} await delay(50); }
  throw new Error('Timed out waiting for studio UI.');
};
const fixture = JSON.parse(await readFile(path.join(root,'tools/examples/vesna.json'),'utf8'));
const profile = await mkdtemp(path.join(tmpdir(),'anidle-studio-'));
const content = path.join(profile,'project','content');
const packageDir = path.join(profile,'incoming');
await mkdir(path.join(content,'assets'),{recursive:true});
await mkdir(path.join(packageDir,'assets'),{recursive:true});
await cp(path.join(root,'web/content/assets/iva.webp'),path.join(content,'assets/test.webp'));
await cp(path.join(root,'web/content/assets/iva-walk.webp'),path.join(content,'assets/test-walk.webp'));
await cp(path.join(root,'web/content/assets/iva.webp'),path.join(packageDir,'assets/test.webp'));
await cp(path.join(root,'web/content/assets/iva-walk.webp'),path.join(packageDir,'assets/test-walk.webp'));
const testCharacters=Array.from({length:100},(_,i)=>{
 const c=structuredClone(fixture), n=String(i).padStart(3,'0');
 c.id='character.test.'+n;c.name='Тестовый житель '+n;c.tags=['fixture','support'];
 c.materials.portrait='content/assets/test.webp';c.materials.sprite='content/assets/test-walk.webp';
 c.materials.emotions={neutral:c.materials.portrait,smile:c.materials.portrait};
 c.materials.costumes[0].texture=c.materials.portrait;
 c.materials.sources=[
  {path:c.materials.portrait,source:'Test fixture copied from local project',license:'test only',attribution:'AniIdle'},
  {path:c.materials.sprite,source:'Test fixture copied from local project',license:'test only',attribution:'AniIdle'}
 ];
 c.scenes[0].id='scene.test.'+n;c.scenes[0].nodes[0].speaker=c.id;
 c.scenes[0].nodes[1].options[0].effects[0].characterId=c.id;
 c.scenes[0].nodes[2].speaker=c.id;c.scenes[0].nodes[3].speaker=c.id;
 return c;
});
const bundle={manifest:{schemaVersion:1,characters:testCharacters.map(c=>c.id)},characters:testCharacters};
await applyBundle(bundle,content,{assetRoot:packageDir,world:JSON.parse(await readFile(path.join(root,'web/world.json'),'utf8'))});
const reserve=createServer();reserve.listen(0,'127.0.0.1');await once(reserve,'listening');const port=reserve.address().port;reserve.close();
const editor=spawn(process.execPath,[path.join(root,'tools/content.mjs'),'editor','--root',content,'--port',String(port)],{cwd:root,stdio:'ignore',windowsHide:true});
const chrome=spawn(process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',[
 '--headless=new','--disable-gpu','--disable-background-networking','--no-default-browser-check','--no-first-run',
 '--enable-precise-memory-info','--remote-debugging-port=0','--user-data-dir='+path.join(profile,'chrome'),'about:blank'
],{stdio:'ignore',windowsHide:true});
let ws,serial=0;const waiting=new Map(),errors=[],network=[];
function cdp(method,params={}){return new Promise((resolve,reject)=>{const id=++serial;waiting.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});}
async function js(expression){const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;}
async function run(command,args){const child=spawn(process.execPath,[path.join(root,'tools/content.mjs'),...args],{cwd:root,stdio:['ignore','pipe','pipe']});let out='',err='';child.stdout.on('data',x=>out+=x);child.stderr.on('data',x=>err+=x);const [code]=await once(child,'close');return {code,out,err};}
async function screenshot(name){await mkdir(reports,{recursive:true});const x=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});await writeFile(path.join(reports,name+'.png'),Buffer.from(x.data,'base64'));}
async function set(selector,value){await js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');e.value='+JSON.stringify(value)+';e.dispatchEvent(new Event(\"input\",{bubbles:true}));e.dispatchEvent(new Event(\"change\",{bubbles:true}));return true})()');}
async function fileInput(selector,file){const d=await cdp('DOM.getDocument');const q=await cdp('DOM.querySelector',{nodeId:d.root.nodeId,selector});assert.ok(q.nodeId,selector+' exists');await cdp('DOM.setFileInputFiles',{nodeId:q.nodeId,files:[file]});await js('document.querySelector('+JSON.stringify(selector)+').dispatchEvent(new Event(\"change\",{bubbles:true}))');}
try{
 const chromeProfile=path.join(profile,'chrome');
 const debugPort=await waitFor(async()=>Number((await readFile(path.join(chromeProfile,'DevToolsActivePort'),'utf8')).split('\n')[0]));
 const pages=await waitFor(async()=>{const r=await fetch('http://127.0.0.1:'+debugPort+'/json/list');return r.ok?await r.json():null;});
 ws=new WebSocket(pages.find(x=>x.type==='page').webSocketDebuggerUrl);await once(ws,'open');
 ws.onmessage=({data})=>{const m=JSON.parse(data),p=waiting.get(m.id);if(p){waiting.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown'||m.method==='Runtime.consoleAPICalled')errors.push(JSON.stringify(m.params));else if(m.method==='Network.requestWillBeSent')network.push({url:m.params.request.url,method:m.params.request.method});else if(['Network.loadingFailed','Network.responseReceived'].includes(m.method))network.push(m.params);};
 await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Network.enable');await cdp('DOM.enable');await cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:profile});
 const origin='http://127.0.0.1:'+port+'/';
 await waitFor(async()=>{const r=await fetch(origin);return r.ok;});
 const loadStart=performance.now();await cdp('Page.navigate',{url:origin});
 try { await waitFor(()=>js('document.querySelectorAll(\"#items .card\").length===100')); }
 catch (e) { console.error('Studio wait failed; page=', await js('document.body.innerText'), 'exceptions=', errors, 'resources=',await js('performance.getEntriesByType(\"resource\").map(x=>({name:x.name,duration:x.duration,size:x.transferSize}))'), 'network=',network); throw e; }
 const listLoadMs=performance.now()-loadStart;
 console.log('1 list rendered');
 const before=await js('({heap:performance.memory?.usedJSHeapSize||0,nodes:document.querySelectorAll(\"#items .card\").length,scroll:document.querySelector(\"#items\").scrollHeight})');
 assert.equal(before.nodes,100);await screenshot('studio-100-characters');
 await js('document.querySelector(\"#search\").value=\"character.test.099\";document.querySelector(\"#search\").dispatchEvent(new Event(\"input\",{bubbles:true}))');
 await waitFor(()=>js('document.querySelectorAll(\"#items .card\").length===1'));
 assert.match(await js('document.querySelector(\"#items\").innerText'),/Тестовый житель 099/);
 await js('document.querySelector(\"#search\").value=\"\";document.querySelector(\"#search\").dispatchEvent(new Event(\"input\",{bubbles:true}));document.querySelector(\"#new\").click()');
 await set('#id','vesna');await set('#name',fixture.name);await set('#tags',fixture.tags.join(','));await set('#personality',fixture.profile.personality);
 await set('#description',fixture.profile.description);await set('#interests',fixture.profile.interests.join(','));
 await set('#greetings','Дорога просохла. Пойдём?\nВидишь там огонёк?');
 await set('#story',fixture.profile.story);await set('#role','support');await set('#job','herbalist');
 await set('#abilities','heal');await set('#venues','herbalist');await set('#gifts','gift.wildflower');
 await set('#unlock',JSON.stringify([{type:'flag',id:'chapter.1.road_cleared',value:true}]));
 await fileInput('#portraitFile',path.join(root,'web/content/assets/iva.webp'));
 await waitFor(()=>js('document.querySelector(\"#portraitPath\").value.endsWith(\"vesna-portrait.webp\")'));
 await fileInput('#spriteFile',path.join(root,'web/content/assets/iva-walk.webp'));
 await waitFor(()=>js('document.querySelector(\"#spritePath\").value.endsWith(\"vesna-sprite.webp\")'));
 const portrait=await js('document.querySelector(\"#portraitPath\").value'),sprite=await js('document.querySelector(\"#spritePath\").value');
 await set('#costumes',JSON.stringify([{id:'default',name:'Дорожный плащ',texture:portrait}]));
 const sources=fixture.materials.sources.map((s,i)=>({...s,path:i===0?portrait:sprite}));
 await set('#sources',JSON.stringify(sources));
 const scenes=structuredClone(fixture.scenes);await set('#scenes',JSON.stringify(scenes));
 const saveStart=performance.now();await js('document.querySelector(\"#save\").click()');
 try { await waitFor(async()=>{const xs=await (await fetch(origin+'api/characters')).json();return xs.some(x=>x.id==='vesna');}); }
 catch (e) { console.error('Save failed:',await js('({message:document.querySelector("#message").innerText,validation:document.querySelector("#validation").innerText,scenes:document.querySelector("#scenes").value,fields:{id:document.querySelector("#id").value,portrait:document.querySelector("#portraitPath").value,sprite:document.querySelector("#spritePath").value}})'),errors); throw e; }
 const saveMs=performance.now()-saveStart;
 console.log('2 form saved');
 const saved=JSON.parse(await readFile(path.join(content,'characters','vesna.json'),'utf8'));
 assert.equal(saved.name,'Весна');assert.equal(saved.scenes[0].nodes.length,6);assert.ok(saved.materials.sources.length===2);
 assert.deepEqual(saved.profile.greetings,['Дорога просохла. Пойдём?','Видишь там огонёк?']);
 await waitFor(()=>js('document.querySelectorAll(\"#items .card\").length===101'));
 await screenshot('studio-vesna-saved');
 await js('document.querySelector(\"#previewScene\").click()');
 await waitFor(()=>js('document.querySelector(\"#scenePreview\").innerText.includes(\"Ты тоже заметил\")'));
 await js('document.querySelector(\"#nextNode\").click()');
 await waitFor(()=>js('document.querySelector("#scenePreview").innerText.includes("Давай пройдём её вместе")'));
 await js('document.querySelector(\"#scenePreview .choice\").click()');
 await waitFor(()=>js('document.querySelector("#scenePreview").innerText.includes("Спасибо. Когда рядом")'));
 assert.equal(await js('window.previewState.characters.vesna.friendship'),5);
 assert.equal(await js('localStorage.getItem(\"save\")'),null);
 await screenshot('studio-scene-preview');
 console.log('3 scene preview passed');
 await js('document.querySelector(\"#export\").click()');
 const download=path.join(profile,'vesna.json');
 await waitFor(async()=>{try{return (await readFile(download)).length>0;}catch{return false;}});
 const exported=JSON.parse(await readFile(download,'utf8'));assert.equal(exported.id,'vesna');assert.equal(exported.scenes[0].id,'scene.vesna.first_meeting');
 await fileInput('#file',download);
 console.log('4 export ready; reimported');
 await waitFor(()=>js('document.querySelector(\"#name\").value===\"Весна\"'));
 assert.equal(await js('document.querySelector(\"#scenes\").value'),JSON.stringify(exported.scenes,null,2));
 await js('document.querySelector(\"#save\").click()');
 await waitFor(async()=>JSON.parse(await readFile(path.join(content,'characters','vesna.json'),'utf8')).version===exported.version);
 const assetNames=await readdir(path.join(content,'assets'));assert.ok(assetNames.includes('test.webp'),'test asset survives form save');
 const indexed=JSON.parse(await readFile(path.join(content,'index.json'),'utf8'));
 const liveBundle={manifest:{schemaVersion:1,characters:indexed},characters:await Promise.all(indexed.map(async id=>JSON.parse(await readFile(path.join(content,'characters',id+'.json'),'utf8'))))};
 const liveErrors=validateBundle(liveBundle,{assetRoot:content,world:JSON.parse(await readFile(path.join(root,'web/world.json'),'utf8'))});
 assert.deepEqual(liveErrors,[],JSON.stringify(liveErrors.slice(0,5)));
 console.log('5 content assets valid; CLI export next');
 const fixtureOut=path.join(root,'workbench','vesna-editor');
 assert.ok(path.relative(root,fixtureOut).split(path.sep)[0]==='workbench');
 await rm(fixtureOut,{recursive:true,force:true});
 await mkdir(path.join(fixtureOut,'content','characters'),{recursive:true});await mkdir(path.join(fixtureOut,'content','assets'),{recursive:true});
 await cp(path.join(content,'characters','vesna.json'),path.join(fixtureOut,'content','characters','vesna.json'));
 await cp(path.join(content,'assets',path.basename(saved.materials.portrait)),path.join(fixtureOut,'content','assets',path.basename(saved.materials.portrait)));
 await cp(path.join(content,'assets',path.basename(saved.materials.sprite)),path.join(fixtureOut,'content','assets',path.basename(saved.materials.sprite)));
 await writeFile(path.join(fixtureOut,'content','index.json'),JSON.stringify(['vesna'],null,2)+'\n');
 await writeFile(path.join(fixtureOut,'content','manifest.json'),JSON.stringify({schemaVersion:1,characters:['vesna'],assets:[saved.materials.portrait,saved.materials.sprite]},null,2)+'\n');
 const exportedPackage=path.join(profile,'exported');const ex=await run('export',['export','--root',path.join(fixtureOut,'content'),'--output',exportedPackage]);assert.equal(ex.code,0,ex.err);
 const dry=await run('dry-run',['import','--input',exportedPackage,'--target',path.join(fixtureOut,'content'),'--dry-run','--replace']);assert.equal(dry.code,0,dry.err);
 const imp=await run('apply',['import','--input',exportedPackage,'--target',path.join(fixtureOut,'content'),'--apply','--replace']);assert.equal(imp.code,0,imp.err);
 const all=await readFile(path.join(fixtureOut,'content','index.json'),'utf8');assert.equal(JSON.parse(all).length,1);
 const listText=await js('document.querySelector(\"#items\").innerText');
 assert.match(listText,/Весна/);assert.match(listText,/Тестовый житель 099/);
 const memoryAfter=await js('({heap:performance.memory?.usedJSHeapSize||0,nodes:document.querySelectorAll(\"#items .card\").length})');
 await screenshot('studio-101-after-roundtrip');
 assert.deepEqual(errors,[]);
 await cp(path.join(fixtureOut,'content','characters','vesna.json'),path.join(root,'tools','examples','vesna.json'));
 console.log(JSON.stringify({passed:true,profiles:100,recordsAfterVesna:memoryAfter.nodes,listLoadMs:listLoadMs.toFixed(1),saveMs:saveMs.toFixed(1),jsHeapBeforeBytes:before.heap,jsHeapAfterBytes:memoryAfter.heap,domCards:memoryAfter.nodes,scenePreviewFriendship:5,exportImport:'GUI export + GUI reimport + CLI export/dry-run/apply',screenshots:reports,consoleErrors:errors},null,2));
}finally{
 ws?.close();editor.kill();chrome.kill();await delay(400);await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});
}
