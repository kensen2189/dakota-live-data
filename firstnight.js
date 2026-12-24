// First night with the generic ELM327 adapter: tap Connect once, and the page follows the truck (key on, engine running, driving,
// parked again). Sensors always come first; tests are squeezed in between. One recording, one download.
// Every command passes OBD.checkTest (read-only list), so nothing here can clear codes, run Mode 08 or write adapter memory.
(()=>{
const O=window.OBD,$=id=>document.getElementById(id),K=k=>O.BY_KEY[k];
const VER='firstnight-4';
const SC=()=>window.__fnScale||1;                      // tests run the schedule faster with this
const wait=ms=>new Promise(r=>setTimeout(r,ms/SC()));
const clk=()=>performance.now()*SC();                   // schedule time; samples always carry real time
const lt=t=>new Date(t).toLocaleTimeString([], {hour12:true}),esc=s=>String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'})[c]);
const hx=n=>n.toString(16).toUpperCase().padStart(2,'0'),f1=v=>v==null?'–':v.toFixed(1),f2=v=>v==null?'–':v.toFixed(2);
const MIN=60000;
const TT=O.ENH.filter(d=>d.id.startsWith('tt_'));
const FAST=['0C','42','0B','11'];                       // RPM, voltage, manifold pressure, throttle: in every read
const WORKS='tt_7e0_2118';                              // the one trans temp request this truck answers (Dec 23 2026)
// Service 21 ids the engine computer answered on Dec 23 2026. MOVED ones changed while the engine warmed up. Meanings are not known.
const FOUND='01 02 03 04 05 06 07 08 09 0A 0B 0C 0D 0E 0F 10 11 12 13 14 15 16 17 18 19 1A 1D 1E 1F 20 22 23 25 27 2B 2C 2D 2E 2F 30 31 32 35 36 37 38 39 3A 3B 3C 3D 3F 42 43 44 45 46 47 48 49 4A 4B 4C 4D 4E 4F 50 51 52 53 54 55 56 57 58 59 5A 5B 5C 5D 5E 5F 60 61 64 66 67 6C 6D 6E 6F 70 71 72 75 77 79 7B E0 E5 EA'.split(' ').map(x=>'21'+x);
const MOVED='10 11 17 18 20 2D 3A 44 45 46 47 48'.split(' ').map(x=>'21'+x);

// The page works out by itself which of these is happening. Tests wait for their turn and never hold up the sensors.
const PHASES=[
 {id:'off',title:'Connect',text:'Plug in the scanner and tap Connect. Any time is fine: key off, key on, or engine running. With the key off it also measures the battery at rest.'},
 {id:'key',title:'Key on, engine off',text:'Starts by itself when the key is on. Start the truck whenever you like; anything unfinished waits.',jobs:['sup','all','codes']},
 {id:'warm',title:'Engine running, parked',text:'Starts by itself with the engine. The first minute is sensors only, then the tests run in between.',jobs:['sup','all','codes','m6list','m6','finds','qual','enhAll','mods','info','again']},
 {id:'drive',title:'Driving',text:'Starts by itself when the truck moves. Sensors, trans temp and a few new finds only.',jobs:[]},
 {id:'cool',title:'Parked after a drive',text:'Starts by itself about a minute after you stop, if the engine is still running.',jobs:['codesC','m6C','againC']}
];
const fresh=()=>({page:'DakotaScan first night',ver:VER,start:Date.now(),samples:[],raw:[],feed:[],enh:{},marks:[],tests:{},starts:[],sup:null});
let D=fresh();
const S={tr:null,elm:null,linked:false,hdr:null,base:'7E0',multi:true,badMulti:0,vals:{},ts:{},rot:0,running:null,phase:'off',finish:false,now:'Ready.',req:'',timeouts:0,quiet:0,live:false,moving:0};
window.__fn={S,get D(){return D}};

// ---------------- storage: the whole session is kept in this browser until Start over ----------------
const db=()=>new Promise((ok,bad)=>{const r=indexedDB.open('dakFirstNight',1);r.onupgradeneeded=()=>r.result.createObjectStore('s');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});
const tx=async(mode,fn)=>{const d=await db();try{return await new Promise((ok,bad)=>{const t=d.transaction('s',mode),q=fn(t.objectStore('s'));t.oncomplete=()=>ok(q.result);t.onerror=t.onabort=()=>bad(t.error)})}finally{d.close()}};
let saveWarned=false;
async function save(){try{await tx('readwrite',s=>s.put(D,'cur'))}catch(e){if(!saveWarned){saveWarned=true;say('✗','Could not save in this browser. Download before you close the page.')}}}

// ---------------- messages ----------------
function say(icon,text){D.feed.push([Date.now(),icon,text]);drawFeed()}
function doing(t){S.now=t}
function mark(note){D.marks.push([Date.now()-D.start,note])}

// ---------------- link ----------------
class Lost extends Error{}
const SETUP=['ATD','ATE0','ATL0','ATS0','ATH0','ATAT1'];
async function openLink(){                              // needs a tap: Chrome only shows its Bluetooth list after one
 if(S.tr){const old=S.tr;S.tr=null;old.onClose=null;try{await old.close()}catch(e){}}
 const tr=new O.BLE();await tr.open(blog);
 const elm=new O.ELM(tr,blog);elm.raw=false;
 // The only door to the adapter: read-only list first, then a log of what was sent and what came back.
 const send=elm.send.bind(elm);
 elm.send=async(cmd,ms=2500)=>{
  const c=O.checkTest(cmd);if(!c.ok||c.inn)throw new Error('Not sent: '+(c.why||'wrong adapter'));
  if(!S.linked)throw new Lost('link lost');
  if(!S.live)S.req=cmd;
  const t=performance.now(),at=Date.now()-D.start,hdr=S.hdr;let r;
  try{r=await Promise.race([send(cmd,ms),new Promise((_,bad)=>{S.lose=()=>bad(new Lost('link lost'))})]);S.timeouts=0}
  catch(e){D.raw.push([at,hdr,cmd,'! '+e.message,Math.round(performance.now()-t)]);
   if(!(e instanceof Lost)&&S.running!=='connect'){
    // A late reply would be taken for the answer to the next request, and every one after it. Ask for the adapter's name until the name comes back.
    // Each try starts after a quiet 0.7 s, so an answer still on its way lands before it and is dropped.
    let ok=false;for(let k=0;k<4&&!ok&&S.linked;k++){await O.sleep(700);elm.buf='';ok=await send('ATI',1500).then(r=>/ELM327/i.test(r.join(' ')),()=>false)}S.hdr=null;
    if(!ok||++S.timeouts>=5){S.timeouts=0;S.linked=false;throw new Lost('no answers')}}
   throw e}
  if(!S.live)D.raw.push([at,hdr,cmd,r.join(' | '),Math.round(performance.now()-t)]);
  // A brownout while cranking can restart the adapter without dropping Bluetooth. Its settings are gone, so set it up again.
  if(!/^AT[IZ]/.test(cmd)&&r.some(l=>/ELM327|LV RESET/i.test(l))){S.linked=false;mark('adapter restarted');throw new Lost('adapter restarted')}
  return r};
 tr.onClose=()=>{if(S.tr!==tr)return;S.linked=false;if(S.running!=='connect')mark('Bluetooth dropped');S.lose&&S.lose()};
 S.tr=tr;S.elm=elm;S.linked=true;S.hdr=null;S.timeouts=0;
 return elm}
const blog=s=>{D.raw.push([Date.now()-D.start,null,'log',String(s),0])};
async function setup(){for(const c of [...SETUP,'ATSP'+(D.proto||'0'),'ATSH7DF']){try{await S.elm.send(c,3000)}catch(e){if(e instanceof Lost)throw e}}S.hdr='7DF'}
const limit=(p,ms)=>Promise.race([p,new Promise((_,bad)=>setTimeout(()=>bad(new Error('took too long')),ms))]);
// Reconnects by itself. After about a minute it also offers a button, in case Chrome needs the scanner picked again.
async function relink(){
 if(S.linked&&!S.picking)return;
 say('…','The scanner dropped out (this can happen while cranking). Reconnecting.');const was=S.now;doing('Reconnecting to the scanner…');
 for(let n=1;!S.linked||S.picking;n++){
  if(S.stopAll)throw new Error('stopped');
  if(!S.picking)try{const tr=S.tr;await limit(tr.reconnect(),12000);if(S.picking||S.tr!==tr)continue;S.elm.buf='';S.linked=true;S.timeouts=0;await setup();
   if((await S.elm.send('ATI',3000)).length)break;S.linked=false}catch(e){if(!S.picking)S.linked=false}
  if(n>=2)$('relinkBtn').hidden=false;
  await wait(1500)}
 $('relinkBtn').hidden=true;mark('reconnected');say('✓','Scanner is back.');doing(was)}
$('relinkBtn').addEventListener('click',async()=>{S.picking=true;try{await openLink();await S.elm.hello();await setup();$('relinkBtn').hidden=true}catch(e){S.linked=false;say('✗','Could not reconnect: '+e.message)}S.picking=false});
// Runs fn; if the link drops, reconnects and runs it once more.
async function solid(fn){for(let n=0;;n++){if(!S.linked||S.picking)await relink();try{return await fn()}catch(e){if(!(e instanceof Lost)||n>=2)throw e}}}
async function to(h){if(S.hdr===h)return;const r=await S.elm.send('ATSH'+h,2500);if(!r.some(l=>/^OK$/i.test(l)))throw new Error('the adapter refused to address '+h);S.hdr=h}
const plain=ls=>ls.map(l=>l.replace(/\s/g,'').toUpperCase());

// ---------------- live sensors ----------------
function keep(p,b){const v=p.dec(...b);if(v==null||Number.isNaN(v))return;if(p.key==='adv'&&!(S.vals.rpm>300))return;
 S.vals[p.key]=v;S.ts[p.key]=Date.now();D.samples.push([Date.now()-D.start,p.key,typeof v==='number'?+v.toFixed(3):v])}
async function readPids(pids){                           // several sensors in one request when the adapter can do it
 if(S.multi&&pids.length>1){
  const b=O.isoTpBytes(await S.elm.send('01'+pids.join(''),2500)),left=new Set(pids);
  if(b[0]===0x41)for(let i=1;i<b.length;){const p=O.BY_PID[hx(b[i])];if(!p||!left.has(p.pid)||i+p.bytes>=b.length)break;keep(p,b.slice(i+1,i+1+p.bytes));left.delete(p.pid);i+=1+p.bytes}
  if(!left.size){S.badMulti=0;return pids.length}
  if(left.size===pids.length){const l=plain(await S.elm.send('01'+pids[0],2500)).find(l=>l.startsWith('41'+pids[0]));if(!l)return 0}   // key off, not a poor adapter
  if(++S.badMulti>=4){S.multi=false;say('…','This adapter drops part of grouped answers. Reading sensors one at a time instead.')}
  return pids.length-left.size}
 let n=0;for(const x of pids){const p=O.BY_PID[x],l=plain(await S.elm.send('01'+x,2500)).find(l=>l.startsWith('41'+x)&&l.length>=4+2*p.bytes);
  if(l){keep(p,l.slice(4).match(/../g).slice(0,p.bytes).map(h=>parseInt(h,16)));n++}}
 return n}
const known=()=>(D.sup||[]).filter(x=>O.BY_PID[x]);
async function cycle(){                                  // the fast four, plus the next two of the rest. A missed reply only costs that one read
 try{await solid(async()=>{S.live=true;try{try{await to(S.base)}catch(e){if(e instanceof Lost||S.base==='7DF')throw e;S.base='7DF';S.multi=false;await to('7DF')}const all=known(),fast=FAST.filter(x=>all.includes(x)),rest=all.filter(x=>!FAST.includes(x)),g=[...fast];
  if(!fast.length)g.push('0C');
  for(let i=0;i<2&&rest.length;i++)g.push(rest[S.rot++%rest.length]);
  const n=await readPids([...new Set(g)]);if(n)S.quiet=0;else if(!S.quiet)S.quiet=Date.now()}finally{S.live=false}})}catch(e){if(S.stopAll)throw e;S.missed=(S.missed||0)+1;mark('missed a sensor reply: '+e.message);await O.sleep(200)}
 follow()}
const rpm=()=>Date.now()-(S.ts.rpm||0)<8000?S.vals.rpm:null;
async function sensorLists(){const sup=new Set();await to('7DF');
 for(let b=0;b<=0xA0;b+=0x20){const ls=plain(await S.elm.send('01'+hx(b),4000)).filter(l=>l.startsWith('41'+hx(b))&&l.length>=12);if(!ls.length)break;
  for(const l of ls){const bits=parseInt(l.slice(4,12),16)>>>0;for(let i=0;i<32;i++)if(bits&2**(31-i))sup.add(hx(b+1+i))}
  if(!sup.has(hx(b+0x20)))break}
 return [...sup].filter(x=>!/^[2468A]0$/.test(x))}

// ---------------- enhanced requests (unconfirmed on this truck) ----------------
async function enh(d){
 let r;try{r=await solid(async()=>{await to(d.hdr);return O.decodeEnh(d,await S.elm.send(d.req,3000))})}catch(e){r={ok:false,err:e.message}}
 (D.enh[d.id]=D.enh[d.id]||[]).push({t:Date.now()-D.start,step:S.phase,ok:r.ok,value:r.ok&&r.value!=null?+r.value.toFixed(1):null,raw:r.raw||null,err:r.ok?null:r.err,rpm:rpm()??null,ect:S.vals.ect??null});
 return r}
async function ttRead(){const d=TT.find(x=>x.id===WORKS),r=await enh(d);
 if(r.ok){S.tt=r.value;S.ttAt=Date.now()}
 test('tt','Transmission temp',r.ok?'ok':'bad',r.ok?`${r.value.toFixed(0)} °F, read ${D.enh[d.id].filter(x=>x.ok).length} times`:r.err);
 say(r.ok?'✓':'✗','Transmission temp: '+(r.ok?r.value.toFixed(0)+' °F':r.err)+(S.vals.ect!=null?` (coolant ${S.vals.ect.toFixed(0)} °F)`:''))}
function verdict(d){const h=D.enh[d.id]||[],ok=h.filter(x=>x.ok);if(!h.length)return 'not tried';
 if(!ok.length)return `no answer in ${h.length} tries (${h.at(-1).err})`;
 if(!d.bytes){const n=new Set(ok.map(x=>x.raw)).size;return `answered ${ok.length} of ${h.length}, raw ${n>1?'changed ('+n+' different values)':'never changed'}, last ${ok.at(-1).raw}. Meaning unconfirmed`}
 const a=ok[0].value,b=ok.at(-1).value;
 if(ok.some(x=>x.value<-40||x.value>350))return `answered, but ${a} to ${b} °F is not a believable temperature`;
 if(ok.length<3)return `${b} °F, only ${ok.length} reading${ok.length>1?'s':''}. Unconfirmed`;
 return b-a>=5?`climbed from ${a} to ${b} °F over ${ok.length} readings. Promising, still to be checked`:`${a} to ${b} °F over ${ok.length} readings. It can dip when the truck pulls away and cooler fluid circulates`}

// ---------------- extra ids found on this truck ----------------
async function peek(hdr,req){return solid(async()=>{await to(hdr);const b=O.isoTpBytes(await S.elm.send(req,3000));
 return b[0]===parseInt(req.slice(0,2),16)+0x40&&b[1]===parseInt(req.slice(2,4),16)?b.map(hx).join(' '):null})}
const moved=x=>new Set(x.reads.map(r=>r.raw)).size>1;
async function readFinds(list){D.found=D.found||[];let n=0;
 for(let i=0;i<list.length;i++){doing(`Reading new finds: ${i+1} of ${list.length}`);const raw=await peek('7E0',list[i]);
  if(raw){n++;let x=D.found.find(x=>x.req===list[i]);if(!x)D.found.push(x={hdr:'7E0',req:list[i],reads:[]});x.reads.push({t:Date.now()-D.start,raw,rpm:rpm()??null,ect:S.vals.ect??null,spd:S.vals.spd??null})}
  if(i%3===2)await breathe()}
 return `${n} of ${list.length} answered, ${D.found.filter(moved).length} have changed so far`}
const movers=()=>[...new Set([...MOVED,...(D.found||[]).filter(moved).map(x=>x.req)])];

// ---------------- sensors first ----------------
class Later extends Error{}
// Inside a long test: go back to the sensors for a moment, and give up the turn if the truck has moved on to something else.
async function breathe(){const p=S.phase;for(let i=0;i<4;i++)await cycle();if(S.finish||S.phase!==p&&p!=='off')throw new Later('')}
function test(id,name,state,text){D.tests[id]={name,state,text:text||'',t:Date.now()}}

// ---------------- one-off checks. Each returns the line for the feed ----------------
const ITEMS={
 sup:['Asking the truck which sensors it has',async()=>{const l=await sensorLists();if(!l.length)throw new Error('no sensor list came back');
   const extra=D.sup?l.filter(x=>!D.sup.includes(x)):[];const first=!D.sup;D.sup=[...new Set([...(D.sup||[]),...l])];
   const odd=l.filter(x=>!O.BY_PID[x]&&!['01','02','13','1C','41'].includes(x));
   return first?`${l.length} sensors listed`+(odd.length?`. New to us: ${odd.join(' ')} (raw values saved)`:''):extra.length?'New sensors with the engine running: '+extra.join(' '):'Same sensor list as before, nothing new'}],
 all:['Reading every sensor once',async()=>{let n=0;await to(S.base);const k=known();for(let i=0;i<k.length;i+=6)n+=await readPids(k.slice(i,i+6));
   for(const x of D.sup.filter(x=>!O.BY_PID[x]))await S.elm.send('01'+x,2500);return `${n} of ${k.length} sensors gave a reading`}],
 qual:['Checking what the new scanner can really do (about 30 seconds)',async()=>{const q=await S.elm.qualify();if(!S.linked)throw new Lost('link lost');S.hdr='7DF';D.adapter=q;
   if(q.checks.length<5)throw new Error('the check did not finish');return q.verdict}],
 codes:['Reading engine codes',async()=>{await to('7DF');const g=async(c,h)=>O.dtcs(await S.elm.send(c,5000),h,true);
   const c={t:Date.now()-D.start,stored:await g('03','43'),pending:await g('07','47'),permanent:await g('0A','4A')},m=O.monitors(await S.elm.send('0101',3000));c.monitors=m;(D.codes=D.codes||[]).push(c);
   const all=[...new Set([...c.stored,...c.pending,...c.permanent])];return (all.length?'Codes: '+all.join(', '):'No engine codes')+(m?`, check engine light ${m.mil?'ON':'off'}`:'')}],
 mods:['Looking for other computers that answer',async()=>{const hit=[];for(let i=0;i<8;i++){await to('7E'+i);const l=plain(await S.elm.send('0100',2500));if(l.some(x=>x.startsWith('4100')))hit.push('7E'+i)}D.modules=hit;return hit.length?'Answered at: '+hit.join(', '):'None answered one at a time'}],
 info:['Reading software numbers',async()=>{await to('7DF');const got=[];for(const c of ['0900','0904','0906','090A']){const b=O.isoTpBytes(await S.elm.send(c,5000));if(b[0]===0x49)got.push(c)}return got.length?'Answered: '+got.join(', ')+' (saved in the file)':'No answer'}],
 enhAll:['Trying the other trans temp, knock, line pressure and slip requests',async()=>{let n=0;const l=O.ENH.filter(d=>d.id!==WORKS);for(const d of l){if((await enh(d)).ok)n++;await breathe()}return `${n} of ${l.length} answered`+(n?'':'. The truck refuses these, or nobody is at that address')}],
 finds:['Reading the 101 new finds',()=>readFinds(FOUND)],
 again:['Reading the new finds that move',()=>readFinds(movers())],
 m6list:['Asking which self-test results exist (Mode 06)',async()=>{await to(S.base);const ids=[];for(let b=0;b<=0xE0;b+=0x20){const l=O.isoTpBytes(await S.elm.send('06'+hx(b),4000));if(l[0]!==0x46||l[1]!==b||l.length<6)break;
    const bits=(l[2]*2**24+l[3]*65536+l[4]*256+l[5]);for(let i=0;i<32;i++)if(Math.floor(bits/2**(31-i))%2)ids.push(b+1+i);if(!ids.includes(b+0x20))break}
   D.mids=ids.filter(x=>x%0x20);return D.mids.length?D.mids.length+' self-test groups listed':'No list came back, so only the misfire ones will be tried'}],
 m6:['Self-tests and misfire counts (Mode 06)',async()=>{const ids=D.mids&&D.mids.length?D.mids:[0xa1,0xa2,0xa3,0xa4,0xa5,0xa6,0xa7,0xa8,0xa9];const recs=[],cut=[];
   for(let i=0;i<ids.length;i++){doing(`Reading self-tests: ${i+1} of ${ids.length}`);await solid(async()=>{await to(S.base);const m=O.mode06Reply(O.isoTpBytes(await S.elm.send('06'+hx(ids[i]),4000)),ids[i]);recs.push(...m.recs);if(m.cut)cut.push(hx(ids[i]))});if(i%3===2)await breathe()}
   if(!recs.length)throw new Error('no results in the standard format');
   (D.mode06=D.mode06||[]).push({t:Date.now()-D.start,recs,cut});const mis=recs.filter(x=>x.confirmed),bad=recs.filter(x=>x.pass===false);
   return `${recs.length} results, ${bad.length?bad.length+' outside limits ('+[...new Set(bad.map(x=>O.MID_NAME(x.mid)))].join(', ')+')':'none outside limits'}`+(mis.length?'. Misfires: '+(mis.some(x=>x.val)?mis.filter(x=>x.val).map(x=>`cylinder ${x.mid-0xa1}: ${x.val}`).join(', '):'none'):'')}]
};
ITEMS.codesC=ITEMS.codes;ITEMS.m6C=ITEMS.m6;ITEMS.againC=ITEMS.again;
async function item(id){const [name,fn]=ITEMS[id];doing(name);test(id,name,'run');const t=Date.now();
 try{const r=await solid(fn);test(id,name,'ok',r);say('✓',name+': '+r);return true}
 catch(e){if(S.stopAll)throw e;if(e instanceof Later){test(id,name,'wait','paused, will finish later');return false}
  test(id,name,'bad',e.message);say('✗',name+': '+e.message);return true}
 finally{S.req='';if(Date.now()-t>4000&&!['m6','m6C','finds','again','againC','enhAll'].includes(id))mark(`sensors paused ${Math.round((Date.now()-t)/1000)} s: ${name}`)}}

// ---------------- following the truck ----------------
async function plugVolts(){const v=parseFloat((await S.elm.send('ATRV',2500)).join('').replace(/[^0-9.]/g,''));return v>5&&v<18?v:null}
const words=v=>v>=12.6?'full':v>=12.4?'about three quarters':v>=12.2?'about half':v>=12?'about a quarter':'very low';
const isNew=(k,ms)=>Date.now()-(S.ts[k]||0)<ms;
function enter(p,text){if(S.phase===p)return;S.phase=p;S.since=clk();S.seen=S.seen||{};S.seen[p]=true;mark('phase: '+PHASES.find(x=>x.id===p).title);say('▶',text)}
// Runs after every sensor read. Decides from RPM and speed what the truck is doing.
function follow(){
 if(!S.running)return;const r=isNew('rpm',8000)?S.vals.rpm:null,c=clk();
 if(S.quiet&&Date.now()-S.quiet>6000){if(S.phase!=='off')enter('off','The truck stopped answering, so the key looks off. Waiting for it to come back.');return}
 if(r==null)return;
 if(S.phase==='key'||S.phase==='off'){
  if(isNew('volt',3000))S.low=Math.min(S.low??99,S.vals.volt);
  if(r>0&&r<=400&&!S.cranking){S.cranking=true;mark('cranking seen')}}
 S.runs=r>400?(S.runs||0)+1:0;S.stops=r===0?(S.stops||0)+1:0;
 if(S.runs>=2&&(S.phase==='key'||S.phase==='off')){
  if(S.sawOff){D.starts.push({t:Date.now()-D.start,low:S.low});say('✓',`Engine started. Lowest voltage caught: ${f2(S.low)} V (a quick dip can be missed).`)}
  S.engineAt=c;S.low=null;S.cranking=false;enter('warm','Engine running. Sensors only for the first minute.')}
 if(S.stops>=3&&S.phase!=='key'){S.sawOff=true;S.low=null;enter('key',S.engineAt?'The engine is off, key still on.':'Key on, engine off.')}
 const v=isNew('spd',8000)?S.vals.spd:null;
 if(v>3&&r>400){S.lastMove=c;if(S.phase!=='drive')enter('drive','Driving. Recording by itself, no need to touch the phone.')}
 if(S.phase==='drive'){const dt=Math.min(5000,c-(S.tick||c));S.moving+=v>3?dt:0;if(v!=null)D.miles=(D.miles||0)+v*dt/3600000;if(v===0&&c-S.lastMove>45000){const far=S.moving>3*MIN;if(far)for(const j of ['codesC','m6C','againC'])delete D.tests[j];
  enter(far?'cool':'warm',far?'Parked after a drive. Running the last tests while everything is hot.':'Parked.');S.moving=0}}
 S.tick=c}
const isDone=id=>D.tests[id]&&['ok','bad'].includes(D.tests[id].state);
const jobsLeft=()=>(PHASES.find(p=>p.id===S.phase).jobs||[]).filter(id=>!isDone(id));

async function waitForKey(n){                            // key off: measure the battery and keep asking, gently
 doing('Waiting for the key. Turn it to ON, or just start the truck.');
 if(!D.rest&&!S.engineAt){const v=await plugVolts();if(v){(D.restAll=D.restAll||[]).push(v);if(D.restAll.length>=6){D.rest=+(D.restAll.reduce((a,b)=>a+b,0)/D.restAll.length).toFixed(2);say('✓',`Battery at rest: ${f2(D.rest)} V at the scanner. It read 0.23 V low on Dec 23, so nearer ${f2(D.rest+.23)} V (${words(D.rest+.23)}).`)}}}
 // The Dakota is protocol 6. The adapter's own search takes long with the key off, so it only runs now and then.
 await to('7DF');await S.elm.send(n%12===11?'ATSP0':'ATSP6',2500);
 const up=plain(await S.elm.send('0100',n%12===11?12000:3000)).some(l=>l.startsWith('4100'));
 if(!up){await O.sleep(500);return}
 D.proto='6';S.quiet=0;S.runs=S.stops=0;say('✓','The truck is answering.');if(!D.sup){try{D.sup=await sensorLists()}catch(e){if(e instanceof Lost)throw e}}
 for(let i=0;i<4;i++)await cycle();
 if(S.phase==='off'&&!S.quiet){await cycle();await cycle()}}

// Puts the current recording away (it stays in this browser) and starts an empty one. The scanner stays connected.
async function newRecording(){const old=D;await tx('readwrite',s=>s.put(old,'old-'+old.start));
 D=fresh();D.sup=old.sup;D.proto=old.proto;D.hw=old.hw;S.moving=0;S.low=null;S.gaps=[];S.seen={[S.phase]:true};S.away=null;await save();listOld();
 say('▶','New recording started. The last one is saved under Older recordings.');if(S.running)mark('phase: '+PHASES.find(x=>x.id===S.phase).title)}
async function run(){
 let n=0,lastX=0,lastTT=-1e9,lastMovers=clk(),offAt=0,said=false,reminded=0;
 S.phase='off';S.seen={off:true};S.since=clk();S.engineAt=0;S.sawOff=false;S.moving=0;S.quiet=0;S.runs=S.stops=0;S.low=null;S.vals={};S.ts={};
 while(!S.finish){
  if(S.renew){S.renew=false;try{await newRecording();lastTT=-1e9;lastX=0;said=false}catch(e){say('✗','Could not start a new recording: '+e.message+'. This one carries on.')}}
  if(S.phase==='off'){offAt=offAt||clk();try{await solid(()=>waitForKey(n++))}catch(e){if(S.stopAll)throw e;await O.sleep(500)}
   if(S.phase==='off'&&clk()-offAt>15*MIN){say('…','No answer from the truck for 15 minutes, so I stopped.');break}continue}
  offAt=0;await cycle();if(S.phase==='off')continue;
  const c=clk(),age=c-S.since,sinceStart=c-S.engineAt;let did=true;
  if(S.phase==='key'){
   const low=isNew('volt',8000)&&S.vals.volt<11.7,late=age>5*MIN;
   if((low||late)&&c-reminded>MIN){reminded=c;say('…',(low?`Battery is down to ${f2(S.vals.volt)} V. `:'')+'Start the truck or turn the key off, so the battery does not drain.')}
   doing(low||late?'Start the truck, or turn the key off':jobsLeft().length?'Recording':'Key-on tests are done. Start the truck whenever you like');
   const j=!low&&!late&&age>3000&&c-lastX>1500?jobsLeft()[0]:null;if(j){await item(j);lastX=clk()}
   continue}
  doing(S.phase==='drive'?'Recording the drive':S.phase==='warm'&&sinceStart<MIN?'Recording the start, sensors only':jobsLeft().length?'Recording, next test in a moment':S.phase==='cool'?'All tests are done. Turn the truck off, then tap Finish':'All parked tests are done. Drive whenever you like, or tap Finish');
  if(c-lastX>4000){
   if(sinceStart>8000&&c-lastTT>30000){lastTT=c;doing('Reading transmission temp');await ttRead()}
   else if(S.phase!=='drive'&&sinceStart>MIN&&jobsLeft().length)await item(jobsLeft()[0]);
   else if(c-lastMovers>3*MIN&&sinceStart>2*MIN&&D.found){lastMovers=c;try{await solid(()=>readFinds(movers()))}catch(e){if(S.stopAll)throw e}}
   else did=false;
   if(did){lastX=clk();S.req=''}}
  if(S.phase==='cool'&&!jobsLeft().length&&!said){said=true;buzz()}if(S.phase==='drive')said=false}
}
const buzz=()=>{try{navigator.vibrate&&navigator.vibrate([300,150,300])}catch(e){}};

async function start(){
 if(S.running)return;S.running=true;S.finish=false;S.stopAll=false;wake();let ok=true;
 try{
  // A new outing gets its own recording. The older one stays in this browser until it is deleted.
  const last=D.samples.length?D.start+D.samples.at(-1)[0]:0;if(last&&Date.now()-last>2*60*MIN){await tx('readwrite',s=>s.put(D,'old-'+D.start));D=fresh();listOld()}
  doing('Pick the scanner in the list (it was OBDBLE last time)');const elm=await openLink();doing('Saying hello to the scanner');
  const i=await elm.hello();S.hdr=null;await setup();S.base='7E0';S.multi=true;S.badMulti=0;D.hw={adapter:i.adapter,desc:i.adapter_desc,name:S.tr.dev&&S.tr.dev.name};say('✓','Scanner connected: '+(i.adapter||'unnamed'));
  for(const t of Object.values(D.tests))if(t.state==='run')t.state='wait';
  await run()}
 catch(e){ok=S.finish;if(!ok)say('✗','Stopped: '+(e.name==='NotFoundError'?'no scanner picked':e.message)+'.')}
 S.running=null;S.phase='off';$('relinkBtn').hidden=true;await save();
 doing(ok&&D.samples.length?'Finished. Download the file and unplug the scanner.':'Stopped. Tap Connect to try again.')}

// ---------------- summary and download ----------------
function summary(d=D){const L=[],r=s=>L.push(s),keep=D;D=d;try{
 if(D.rest)r(`Battery at rest: ${f2(D.rest)} V at the scanner`);if(D.keyOn)r(`Key on: ${f2(D.keyOn.truck)} V`);
 for(const s of D.starts||[])r(`Engine start, lowest voltage caught: ${f2(s.low)} V`);if(D.startAt)r(`Engine start, lowest voltage caught: ${f2(D.crankLow)} V`);
 if(D.codes){const c=D.codes.at(-1),a=[...new Set([...c.stored,...c.pending,...c.permanent])];r('Engine codes: '+(a.length?a.join(', '):'none'))}
 if(D.mode06){const m=D.mode06.at(-1);r(`Self-tests: ${m.recs.length} results, ${m.recs.filter(x=>x.pass===false).length} outside limits`)}
 if(D.miles)r(`Driven: ${D.miles.toFixed(1)} miles`);
 for(const x of O.ENH)if(D.enh[x.id])r(x.name+': '+verdict(x));
 if(D.found)r(`New finds: ${D.found.length} read, ${D.found.filter(moved).length} changed over time`)}finally{D=keep}
 return L}
// 21 26 holds the start of the VIN and 21 E1 looks like a serial number: neither goes into a download.
const PRIV=/^21(26|E1)$/;
function exportData(d=D){return {...d,found:(d.found||[]).filter(x=>!PRIV.test(x.req)),raw:(d.raw||[]).filter(x=>!PRIV.test(x[2])),exported:new Date().toString(),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,summary:summary(d),
 how_to_read:'samples: [ms since start, sensor, value]. raw: [ms, address, request, reply, ms taken] for everything except the live sensor reads. enh: every try of the unconfirmed Chrysler requests with RPM and coolant at that moment. found: raw replies of service 21 ids over time. marks: phases, gaps. No VIN is requested. The adapter cuts replies at about 27 bytes.',
 enhanced_defs:O.ENH.map(d=>({id:d.id,name:d.name,address:d.hdr,request:d.req,formula:d.formula,source:d.src}))}}
window.__fn.export=exportData;
function download(src){const d=new Date(src.start),p=x=>String(x).padStart(2,'0'),u=URL.createObjectURL(new Blob([JSON.stringify(exportData(src))],{type:'application/json'})),a=document.createElement('a');
 a.href=u;a.download=`dakota-first-night-${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),5000)}
async function listOld(){try{const ks=(await tx('readonly',s=>s.getAllKeys())).filter(k=>k!=='cur').sort().reverse();
 $('old').innerHTML=ks.map(k=>`<button data-k="${esc(k)}">${new Date(+k.slice(4)).toLocaleString([], {dateStyle:'medium',timeStyle:'short'})}</button>`).join('');$('oldBox').hidden=!ks.length}catch(e){}}

// ---------------- screen ----------------
let wl=null;async function wake(){try{if(navigator.wakeLock&&(!wl||wl.released))wl=await navigator.wakeLock.request('screen')}catch(e){}}
// Coming back to the page: work out from the readings themselves what was recorded meanwhile, and say so.
let left=0;
document.addEventListener('visibilitychange',()=>{if(!S.running)return;mark(document.hidden?'page hidden':'page visible');if(document.hidden){left=Date.now();return}
 wake();if(left){const from=left-D.start,to=Date.now()-D.start;left=0;S.away=awayText(from,to);if(S.away)say(S.away.lost?'✗':'✓',S.away.text);draw()}});
const mmss=ms=>`${Math.floor(ms/60000)}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}`;
function awayText(from,to){if(to-from<3000)return null;const ts=[from];for(let i=D.samples.length-1;i>=0&&D.samples[i][0]>=from;i--)ts.push(D.samples[i][0]);ts.push(to);ts.sort((a,b)=>a-b);
 let lost=0;for(let i=1;i<ts.length;i++)if(ts[i]-ts[i-1]>5000)lost+=ts[i]-ts[i-1];
 return {lost,text:lost?`You were away for ${mmss(to-from)}. No readings for ${mmss(lost)} of that, and the recording shows it as a gap.`:`You were away for ${mmss(to-from)}. It kept recording the whole time.`}}
// Is it really reading? Judged only by when the last sensor value arrived.
function health(){if(!S.running)return ['idle',D.samples.length?'Not recording. Your last recording is saved.':'Not recording'];
 const last=D.samples.length?Date.now()-D.start-D.samples.at(-1)[0]:null,ago=last==null?'':last<60000?`${Math.round(last/1000)} s ago`:`${mmss(last)} ago`;
 if(!S.linked)return ['bad','Scanner disconnected, reconnecting. '+(ago?`Last reading ${ago}`:'')];
 if(S.phase==='off')return ['warn','Connected, waiting for the truck. '+(ago?`Last reading ${ago}`:'')];
 if(last==null||last<4000)return ['good','Recording. Readings are arriving'];
 return last<20000?['warn',`Busy with a test. Last reading ${ago}`]:['bad',`Nothing is arriving. Last reading ${ago}`]}
$('steps').innerHTML=PHASES.map(p=>`<div class="step" id="p_${p.id}"><h2>${p.title}</h2><p>${p.text}</p><div class="bar"><i></i></div><div class="pt"></div></div>`).join('');
const ICON={ok:'✓',bad:'✗',run:'…',wait:'○'};
const put=(id,h)=>{const e=$(id);if(e._h!==h){e._h=h;e.innerHTML=h}},txt=(id,t)=>{const e=$(id);if(e.textContent!==t)e.textContent=t};
function draw(){
 const v=S.vals,o=k=>isNew(k,30000)&&v[k]!=null,run=!!S.running,seen=S.seen||{};
 {const [c,t]=health();$('health').className=c;txt('health',t)}$('away').hidden=!S.away;if(S.away){$('away').className=S.away.lost?'bad':'good';txt('away',S.away.text)}$('newBtn').hidden=$('newBtn2').hidden=!D.samples.length;$('newBtn2').className=S.saved===D.start?'pri':'';$('dlBtn').className=S.saved===D.start?'':'pri';
 txt('nowTxt',S.now);txt('reqTxt',S.req?'Asking for '+S.req:run&&S.phase!=='off'?'Reading sensors':'');
 put('vals',[['RPM',o('rpm')?v.rpm.toFixed(0):'–'],['Volts',o('volt')?f2(v.volt):'–'],['Coolant',o('ect')?v.ect.toFixed(0)+'°':'–'],['Trans',S.tt!=null&&Date.now()-S.ttAt<120000?S.tt.toFixed(0)+'°':'–']].map(x=>`<div>${x[0]}<span>${x[1]}</span></div>`).join(''));
 $('goBtn').hidden=run;$('goBtn').textContent=D.samples.length?'Connect and carry on':'Connect';$('finBtn').hidden=!run;
 for(const p of PHASES){const c=$('p_'+p.id),now=run&&S.phase===p.id,js=p.jobs||[],n=js.filter(isDone).length;
  c.className='step'+(now?' now run':!run&&p.id==='off'?' now':seen[p.id]?' done':'');
  c.querySelector('.bar').hidden=p.id==='drive'||p.id==='off';const f=js.length?n/js.length:now?0:1;c.querySelector('.bar i').style.width=Math.round(f*100)+'%';
  const t=now?(p.id==='drive'?`Recording: ${Math.floor((clk()-S.since)/MIN)}:${String(Math.floor((clk()-S.since)/1000)%60).padStart(2,'0')} · ${(D.miles||0).toFixed(1)} miles tonight`:js.length?`${n} of ${js.length} tests done`:'Waiting for the truck'):seen[p.id]?(js.length&&n<js.length?`${n} of ${js.length} done`:'Done ✓'):'';const e=c.querySelector('.pt');if(e.textContent!==t)e.textContent=t}
 const ids=[...new Set([...(D.tests.tt?['tt']:[]),...(PHASES.find(p=>p.id===S.phase).jobs||[]),...Object.keys(D.tests)])];
 put('tests',ids.map(id=>{const t=D.tests[id]||{name:ITEMS[id][0],state:'wait',text:''};return `<div class="t ${t.state}"><b>${ICON[t.state]}</b><span>${esc(t.name)}${t.text?`<small>${esc(t.text)}</small>`:t.state==='run'?'<small>running now</small>':''}</span></div>`}).join('')||'<p class="note">Tests show up here once the truck answers.</p>');
 const ks=known().map(x=>O.BY_PID[x]);txt('sensT',ks.length?`Recording ${ks.length} sensors (${D.samples.length.toLocaleString()} readings)`:'Sensors');
 if($('sensBox').open)put('sens',ks.map(p=>{const x=v[p.key];return `<div class="${isNew(p.key,3000)?'hot':''}">${esc(p.label)}<span>${x==null?'–':typeof x==='number'?x.toFixed(p.dp??1)+' '+esc(p.unit):esc(x)}</span></div>`}).join(''));
 txt('sumBox',!run&&D.samples.length?summary().join('\n'):'')}
function drawFeed(){put('feed',D.feed.slice(-80).reverse().map(f=>`<div><small>${lt(f[0])}</small>${f[1]} ${esc(f[2])}</div>`).join(''))}
$('goBtn').addEventListener('click',start);
$('finBtn').addEventListener('click',()=>{S.finish=true;doing('Finishing');if(!S.linked)S.stopAll=true});
$('dlBtn').addEventListener('click',()=>{download(D);S.saved=D.start;draw()});
$('away').addEventListener('click',()=>{S.away=null;draw()});
for(const b of ['newBtn','newBtn2'])$(b).addEventListener('click',async()=>{if(S.running){S.renew=true;doing('Starting a new recording')}else{try{await newRecording();doing('New recording ready. Tap Connect.')}catch(e){say('✗','Could not start a new recording: '+e.message);doing('Could not start a new recording. Download this one first.')}draw()}});
$('old').addEventListener('click',async e=>{const k=e.target.dataset.k;if(k)download(await tx('readonly',s=>s.get(k)))});
$('resetBtn').addEventListener('click',async()=>{if(S.running){say('…','Tap Finish first.');return}const b=$('resetBtn');if(!b.dataset.sure){b.dataset.sure=1;b.textContent='Tap again to delete this recording';return}
 D=fresh();S.vals={};S.ts={};S.seen={};S.tt=null;await save();b.dataset.sure='';b.textContent='Delete this recording';doing('Ready.');drawFeed()});
setInterval(()=>{if(S.running)save()},20000);setInterval(draw,400);
$('goBtn').disabled=true;                               // until the saved recording is loaded, so a quick tap can't replace it
(async()=>{try{const o=await tx('readonly',s=>s.get('cur'));if(o&&o.samples){D={...fresh(),...o,ver:VER};if(D.samples.length){doing('Ready. Your last recording is still here.')}}}catch(e){}$('goBtn').disabled=false;listOld();drawFeed();draw()})();
})();
