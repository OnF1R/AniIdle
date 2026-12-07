import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir, writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';

const [serial, folder] = process.argv.slice(2);
if (!serial || !folder) throw Error('Usage: node tests/android-village.mjs <adb-serial> <screenshot-directory>');
const adb = (...args) => execFileSync('adb', ['-s',serial,...args], {encoding:'utf8'}).trim();
const pkg = 'com.animeidle.game';
const inGame = () => assert.ok(/mCurrentFocus=[^\n]*com\.animeidle\.game\//.test(adb('shell','dumpsys','window')), 'AniIdle must be in the foreground');
const socket = adb('shell','pidof',pkg);
const port = adb('forward','tcp:0','localabstract:webview_devtools_remote_'+socket);
let ws, seq=0;
const pending=new Map();
function command(method,params={}) {
  return new Promise((ok,no)=>{const id=++seq;pending.set(id,{ok,no});ws.send(JSON.stringify({id,method,params}))});
}
async function js(expression) {
  const r=await command('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(r.exceptionDetails)throw Error(r.result.description);
  return r.result.value;
}
const shot=async label=>{await delay(400);const r=await command('Page.captureScreenshot',{format:'png'});await writeFile(folder+'/'+label+'.png',Buffer.from(r.data,'base64'))};
async function waitFor(expression) {
  for(let i=0;i<60;i++){if(await js(expression))return;await delay(150)}
  throw Error('Timed out: '+expression);
}
try {
  inGame();await mkdir(folder,{recursive:true});
  const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  const tab=tabs.find(x=>x.url==='https://appassets.androidplatform.net/assets/index.html');
  assert.ok(tab);ws=new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise(resolve=>ws.onopen=resolve);
  ws.onmessage=({data})=>{const m=JSON.parse(data),p=pending.get(m.id);if(!p)return;pending.delete(m.id);if(m.error)p.no(Error(m.error.message));else p.ok(m.result)};
  const xmlPath='/data/local/tmp/aniidle-village-ui.xml';
  adb('shell','uiautomator','dump',xmlPath);
  const match=adb('shell','cat',xmlPath).match(/class="android\.webkit\.WebView"[^>]*?bounds="\[(\d+),(\d+)\]/);
  assert.ok(match,'Android WebView bounds');
  const [,x0,y0]=match.map(Number), dpr=await js('devicePixelRatio');
  async function tap(selector) {
    const sel=JSON.stringify(selector);await waitFor('!!document.querySelector('+sel+')');
    inGame();
    const point=await js("(()=>{const e=document.querySelector("+sel+");const r=e.getBoundingClientRect();const x=Math.min(innerWidth-4,Math.max(4,r.left+r.width/2)),y=r.top+r.height*.46;return {x,y,hit:e.contains(document.elementFromPoint(x,y))}})()");
    assert.ok(point.hit,'Hit target: '+selector);
    adb('shell','input','tap',String(Math.round(x0+point.x*dpr)),String(Math.round(y0+point.y*dpr)));await delay(350);
  }
  if(await js("!!document.querySelector('#create')")){
    await tap('[name=name]');await waitFor("document.activeElement.name==='name'");
    await command('Input.insertText',{text:'Путник'});
    adb('shell','input','keyevent','4');await delay(450);await tap('#create button.primary');
  }
  await waitFor("!!document.querySelector('.nav')");
  assert.ok(await js("!!document.querySelector('#street')"),'Откройте деревню и оставьте экран свободным на время проверки');
  if(await js("!!document.querySelector('[data-act=closeWorld]')"))await tap('[data-act=closeWorld]');
  await shot('01-village');
  const camera=await js("document.querySelector('#street').scrollLeft");
  const [width,height]=await js('[innerWidth,innerHeight]');
  const y=Math.round(y0+height*.43*dpr),left=Math.round(x0+width*.21*dpr),right=Math.round(x0+width*.82*dpr);
  const forward=await js("document.querySelector('#street').scrollLeft+innerWidth*2<document.querySelector('#street').scrollWidth");
  inGame();adb('shell','input','swipe',String(forward?right:left),String(y),String(forward?left:right),String(y),'420');await delay(450);
  assert.ok(Math.abs((await js("document.querySelector('#street').scrollLeft"))-camera)>50);
  assert.equal(await js("!!document.querySelector('.world-sheet')"),false);
  await shot('02-street-swipe');
  for(const [kind,id] of [['site','home'],['resident','iva']]){
    const selector='[data-act="'+kind+'"][data-id="'+id+'"]';
    await js('document.querySelector('+JSON.stringify(selector)+').scrollIntoView({behavior:"instant",block:"nearest",inline:"center"})');await delay(650);
    console.log('Tap',kind,id);
    await tap(selector);await waitFor("!!document.querySelector('.world-sheet')");
    if(kind==='resident'){
      await shot('03-resident');await tap('.world-sheet [data-act=scene]');await waitFor("!!document.querySelector('#speech')");
      await shot('04-conversation');inGame();adb('shell','input','keyevent','4');await waitFor("!!document.querySelector('.world-sheet')");
    }
    await tap('[data-act=closeWorld]');
  }
  console.log('PASS Android village, swipe, building, resident, dialogue and system Back.');
} finally { ws?.close();adb('forward','--remove','tcp:'+port) }
