// First night with the generic ELM327 adapter: a guided, temporary page. Connect, Step 1 (key on, engine off), Step 2 (start and
// warm up), then an optional drive and cool down. One recording, one download.
// Every command passes OBD.checkTest (read-only list), so nothing here can clear codes, run Mode 08 or write adapter memory.
(()=>{
const O=window.OBD,$=id=>document.getElementById(id),K=k=>O.BY_KEY[k];
const VER='firstnight-2';
const SC=()=>window.__fnScale||1;                      // tests run the schedule faster with this
const wait=ms=>new Promise(r=>setTimeout(r,ms/SC()));
const clk=()=>performance.now()*SC();                   // schedule time; samples always carry real time
const lt=t=>new Date(t).toLocaleTimeString([], {hour12:true}),esc=s=>String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'})[c]);
const hx=n=>n.toString(16).toUpperCase().padStart(2,'0'),f1=v=>v==null?'–':v.toFixed(1),f2=v=>v==null?'–':v.toFixed(2);
const MIN=60000;
const TT=O.ENH.filter(d=>d.id.startsWith('tt_')),KNOCK=O.ENH.filter(d=>d.group==='Knock'),OTHER=O.ENH.filter(d=>!TT.includes(d)&&!KNOCK.includes(d));
const FAST=['0C','42','0B','11'];                       // RPM, voltage, manifold pressure, throttle: in every read

const STEPS=[
 {id:'connect',title:'Connect',text:'Plug in the scanner. Leave the key OFF, so the first voltage is the battery at rest. Close any other scanner app.',btn:'Connect'},
 {id:'s1',title:'Step 1: key on, truck off',text:'Turn the key to ON but do not start the truck. Keep the headlights and blower off. Then tap the button.',btn:'Key is on. Run Step 1',jump:'Skip to the drive'},
 {id:'s2',title:'Step 2: start the truck',text:'In Park. Tap the button first, then start the truck when the screen says so. It records the start and the warm-up, about 15 to 20 minutes. Stay in Park the whole time.',btn:'Run Step 2',jump:'Skip to the drive'},
 {id:'drive',title:'Drive (optional)',text:'Want to go for a drive? Tap this while parked, put the phone down with the screen on, and leave it alone until you park.',btn:'Yes, record a drive',skip:'No drive tonight'},
 {id:'cool',title:'Cool down',text:'Parked, in Park, engine idling. About 5 minutes.',btn:'Run cool down',skip:'Skip cool down'}
];

const fresh=()=>({page:'DakotaScan first night',ver:VER,start:Date.now(),step:0,status:{},samples:[],raw:[],feed:[],enh:{},marks:[],sup:null,done1:[],todo:[]});
let D=fresh();
const S={tr:null,elm:null,linked:false,hdr:null,base:'7DF',multi:false,badMulti:0,vals:{},ts:{},rot:0,running:null,finish:false,prog:0,now:'Ready.',timeouts:0,quiet:0,live:false,relinking:false};
window.__fn={S,get D(){return D}};

// ---------------- storage: the whole session is kept in this browser until Start over ----------------
const db=()=>new Promise((ok,bad)=>{const r=indexedDB.open('dakFirstNight',1);r.onupgradeneeded=()=>r.result.createObjectStore('s');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});
const tx=async(mode,fn)=>{const d=await db();try{return await new Promise((ok,bad)=>{const t=d.transaction('s',mode),q=fn(t.objectStore('s'));t.oncomplete=()=>ok(q.result);t.onerror=t.onabort=()=>bad(t.error)})}finally{d.close()}};
let saveWarned=false;
async function save(){try{await tx('readwrite',s=>s.put(D,'cur'))}catch(e){if(!saveWarned){saveWarned=true;say('✗','Could not save in this browser. Download before you close the page.')}}}

// ---------------- messages ----------------
function say(icon,text){D.feed.push([Date.now(),icon,text]);drawFeed()}
function doing(t){S.now=t;$('nowTxt').textContent=t}
function shout(t){$('shout').hidden=!t;$('shout').textContent=t||''}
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
  if(n>=8)$('relinkBtn').hidden=false;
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
  if(left.size<pids.length||S.vals.rpm>300)if(++S.badMulti>=4){S.multi=false;say('…','This adapter drops part of grouped answers. Reading sensors one at a time instead.')}
  return pids.length-left.size}
 let n=0;for(const x of pids){const p=O.BY_PID[x],l=plain(await S.elm.send('01'+x,2500)).find(l=>l.startsWith('41'+x)&&l.length>=4+2*p.bytes);
  if(l){keep(p,l.slice(4).match(/../g).slice(0,p.bytes).map(h=>parseInt(h,16)));n++}}
 return n}
const known=()=>(D.sup||[]).filter(x=>O.BY_PID[x]);
async function cycle(){                                  // the fast four, plus the next two of the rest. A missed reply only costs that one read
 try{await solid(async()=>{S.live=true;try{await to(S.base);const all=known(),fast=FAST.filter(x=>all.includes(x)),rest=all.filter(x=>!FAST.includes(x)),g=[...fast];
  if(!fast.length)g.push('0C');
  for(let i=0;i<2&&rest.length;i++)g.push(rest[S.rot++%rest.length]);
  const n=await readPids([...new Set(g)]);if(n)S.quiet=0;else if(!S.quiet)S.quiet=clk()}finally{S.live=false}})}catch(e){if(S.stopAll)throw e;S.missed=(S.missed||0)+1;mark('missed a sensor reply: '+e.message);await wait(200)}
 if(S.quiet&&clk()-S.quiet>20000){S.quiet=clk();say('✗','The truck is not answering. Is the key on?')}
 drawVals()}
const rpm=()=>Date.now()-(S.ts.rpm||0)<8000?S.vals.rpm:null;
async function sensorLists(){const sup=new Set();await to('7DF');
 for(let b=0;b<=0xA0;b+=0x20){const ls=plain(await S.elm.send('01'+hx(b),4000)).filter(l=>l.startsWith('41'+hx(b))&&l.length>=12);if(!ls.length)break;
  for(const l of ls){const bits=parseInt(l.slice(4,12),16)>>>0;for(let i=0;i<32;i++)if(bits&2**(31-i))sup.add(hx(b+1+i))}
  if(!sup.has(hx(b+0x20)))break}
 return [...sup].filter(x=>!/^[2468A]0$/.test(x))}

// ---------------- enhanced requests (unconfirmed on this truck) ----------------
async function enh(d){
 let r;try{r=await solid(async()=>{await to(d.hdr);return O.decodeEnh(d,await S.elm.send(d.req,3000))})}catch(e){r={ok:false,err:e.message}}
 (D.enh[d.id]=D.enh[d.id]||[]).push({t:Date.now()-D.start,step:S.running,ok:r.ok,value:r.ok&&r.value!=null?+r.value.toFixed(1):null,raw:r.raw||null,err:r.ok?null:r.err,rpm:rpm()??null,ect:S.vals.ect??null});
 return r}
async function ttRound(all){                             // a candidate that has never answered is retried every other round
 const list=TT.filter(d=>{const h=D.enh[d.id]||[];return h.some(x=>x.ok)||(all&&h.length<5)});if(!list.length)return;
 doing('Trying transmission temp…');const out=[];
 for(const d of list){const r=await enh(d);out.push(`${d.hdr} ${d.req}: ${r.ok?r.value.toFixed(0)+' °F?':r.err}`)}
 const hit=list.some(d=>D.enh[d.id].at(-1).ok);say(hit?'✓':'✗','Transmission temp try: '+out.join(' · ')+(S.vals.ect!=null?` (coolant ${S.vals.ect.toFixed(0)} °F)`:''))}
function verdict(d){const h=D.enh[d.id]||[],ok=h.filter(x=>x.ok);if(!h.length)return 'not tried';
 if(!ok.length)return `no answer in ${h.length} tries (${h.at(-1).err})`;
 if(!d.bytes){const n=new Set(ok.map(x=>x.raw)).size;return `answered ${ok.length} of ${h.length}, raw ${n>1?'changed ('+n+' different values)':'never changed'}, last ${ok.at(-1).raw}. Meaning unconfirmed`}
 const a=ok[0].value,b=ok.at(-1).value;
 if(ok.some(x=>x.value<-40||x.value>350))return `answered, but ${a} to ${b} °F is not a believable temperature`;
 if(ok.length<3)return `${b} °F, only ${ok.length} reading${ok.length>1?'s':''}. Unconfirmed`;
 return b-a>=5?`climbed from ${a} to ${b} °F over ${ok.length} readings. Promising, still to be checked`:`${a} to ${b} °F, did not climb. Unconfirmed`}

// ---------------- search for data nobody has listed for this truck ----------------
// Read requests only: every Chrysler "local id" (service 21) at the transmission and engine computers, plus the service 22 ids next to
// the documented ones. Most get "not available". Whatever answers is read again later, to see which numbers move and with what.
const h4=n=>hx(n>>8)+hx(n&255),span=(a,b,f)=>Array.from({length:b-a+1},(_,i)=>f(a+i));
const HUNT=[{hdr:'7E1',name:'transmission computer',reqs:span(0,255,i=>'21'+hx(i))},{hdr:'7E0',name:'engine computer',reqs:span(0,255,i=>'21'+hx(i))},
 {hdr:'7E0',name:'engine computer, near the known ids',reqs:[...span(0xb000,0xb03f,i=>'22'+h4(i)),...span(0x01a0,0x01bf,i=>'22'+h4(i))]}];
const parked=()=>!(S.vals.spd>0&&Date.now()-S.ts.spd<20000);
async function peek(hdr,req){return solid(async()=>{await to(hdr);const ls=await S.elm.send(req,3000);let b=O.isoTpBytes(ls);while(b.length>3&&b[0]===0x7f&&b[2]===0x78)b=b.slice(3);
 return b[0]===parseInt(req.slice(0,2),16)+0x40&&b[1]===parseInt(req.slice(2,4),16)?{raw:b.map(hx).join(' ')}:{nrc:b[0]===0x7f?b[2]:null}})}
const note=(x,raw)=>x.reads.push({t:Date.now()-D.start,raw,rpm:rpm()??null,ect:S.vals.ect??null});
async function hunt(){
 D.found=D.found||[];let asked=0;const all=HUNT.reduce((n,h)=>n+h.reqs.length,0);
 for(const h of HUNT){let no=0,hits=0;
  for(let i=0;i<h.reqs.length;i++){
   if(S.finish)return `stopped early after ${asked} requests, ${D.found.length} answered`;
   if(!parked())throw new Error('stopped because the truck is moving');
   const r=await peek(h.hdr,h.reqs[i]);asked++;
   if(r.raw){hits++;let x=D.found.find(x=>x.hdr===h.hdr&&x.req===h.reqs[i]);if(!x)D.found.push(x={hdr:h.hdr,req:h.reqs[i],reads:[]});note(x,r.raw)}
   no=r.nrc===0x11?no+1:0;if(no>=6){asked+=h.reqs.length-i-1;break}     // "service not supported" six times running: skip the rest
   if(i%8===7){await cycle();doing(`Searching for new data: ${Math.round(asked/all*100)}%, ${D.found.length} answered`)}}
  say(hits?'✓':'✗',`Search, ${h.name}: ${hits?hits+' requests answered':'nothing answered'}`)}
 return `${D.found.length} answered in total. They get read again later to see which ones move`}
async function again(){const f=(D.found||[]).filter(x=>S.running!=='drive'||moved(x)).slice(0,S.running==='drive'?16:60);if(!f.length)return 'nothing to read again';
 for(let i=0;i<f.length;i++){if(S.finish)break;const r=await peek(f[i].hdr,f[i].req);if(r.raw)note(f[i],r.raw);if(i%8===7)await cycle()}
 return `${f.length} read, ${f.filter(moved).length} have changed so far`}
const moved=x=>new Set(x.reads.map(r=>r.raw)).size>1;

// ---------------- one-off checks. Each returns the line for the feed ----------------
const ITEMS={
 sup:['Asking the truck which sensors it has',async()=>{const l=await sensorLists();if(!l.length)throw new Error('no sensor list came back');
   const extra=D.sup?l.filter(x=>!D.sup.includes(x)):[];const first=!D.sup;D.sup=[...new Set([...(D.sup||[]),...l])];
   const odd=l.filter(x=>!O.BY_PID[x]&&!['01','02','13','1C','41'].includes(x));
   return first?`${l.length} sensors listed`+(odd.length?`. New to us: ${odd.join(' ')} (raw values saved)`:''):extra.length?'New sensors with the engine running: '+extra.join(' '):'Same sensor list as before, nothing new'}],
 all:['Reading every sensor once',async()=>{let n=0;await to(S.base);const k=known();for(const p of k)n+=await readPids([p]);
   for(const x of D.sup.filter(x=>!O.BY_PID[x]))await S.elm.send('01'+x,2500);drawVals();return `${n} of ${k.length} sensors gave a reading`}],
 qual:['Checking what the new scanner can really do (about 30 seconds)',async()=>{const q=await S.elm.qualify();if(!S.linked)throw new Lost('link lost');S.hdr='7DF';D.adapter=q;
   if(q.checks.length<5)throw new Error('the check did not finish');useAdapter();return q.verdict+(S.multi?' Grouped reads work, so the recording is faster.':'')}],
 codes:['Reading engine codes',async()=>{await to('7DF');const g=async(c,h)=>O.dtcs(await S.elm.send(c,5000),h,true);
   const c={t:Date.now()-D.start,stored:await g('03','43'),pending:await g('07','47'),permanent:await g('0A','4A')},m=O.monitors(await S.elm.send('0101',3000));c.monitors=m;(D.codes=D.codes||[]).push(c);
   const all=[...new Set([...c.stored,...c.pending,...c.permanent])];return (all.length?'Codes: '+all.join(', '):'No engine codes')+(m?`, check engine light ${m.mil?'ON':'off'}`:'')}],
 mods:['Looking for other computers that answer',async()=>{const hit=[];for(let i=0;i<8;i++){await to('7E'+i);const l=plain(await S.elm.send('0100',2500));if(l.some(x=>x.startsWith('4100')))hit.push('7E'+i)}D.modules=hit;return hit.length?'Answered at: '+hit.join(', '):'None answered one at a time'}],
 info:['Reading software numbers',async()=>{await to('7DF');const got=[];for(const c of ['0900','0904','0906','090A']){const b=O.isoTpBytes(await S.elm.send(c,5000));if(b[0]===0x49)got.push(c)}return got.length?'Answered: '+got.join(', ')+' (saved in the file)':'No answer'}],
 enhAll:['Trying knock, line pressure and converter slip',async()=>{let n=0;for(const d of [...KNOCK,...OTHER]){const r=await enh(d);if(r.ok)n++;say(r.ok?'✓':'✗',`${d.name}: ${r.ok?'answered, raw '+r.raw+' (meaning unconfirmed)':r.err}`)}return `${n} of ${KNOCK.length+OTHER.length} answered`}],
 hunt:['Searching for data the Maddox never showed',hunt],
 again:['Reading the new finds again',again],
 m6list:['Asking which self-test results exist (Mode 06)',async()=>{await to(S.base);const ids=[];for(let b=0;b<=0xE0;b+=0x20){const l=O.isoTpBytes(await S.elm.send('06'+hx(b),4000));if(l[0]!==0x46||l[1]!==b||l.length<6)break;
    const bits=(l[2]*2**24+l[3]*65536+l[4]*256+l[5]);for(let i=0;i<32;i++)if(Math.floor(bits/2**(31-i))%2)ids.push(b+1+i);if(!ids.includes(b+0x20))break}
   D.mids=ids.filter(x=>x%0x20);return D.mids.length?D.mids.length+' self-test groups listed':'No list came back, so only the misfire ones will be tried'}],
 m6:['Reading self-test results and misfire counts (Mode 06)',async()=>{const ids=D.mids&&D.mids.length?D.mids:[0xa1,0xa2,0xa3,0xa4,0xa5,0xa6,0xa7,0xa8,0xa9];const recs=[];
   for(let i=0;i<ids.length&&!S.finish;i++){await solid(async()=>{await to(S.base);const b=O.isoTpBytes(await S.elm.send('06'+hx(ids[i]),4000));if(b[0]===0x46)recs.push(...O.parseMode06(b))});if(i%3===2)await cycle()}
   (D.mode06=D.mode06||[]).push({t:Date.now()-D.start,recs});const mis=recs.filter(x=>x.confirmed);
   if(!recs.length)throw new Error('no results in the standard format');
   return `${recs.length} results, ${recs.filter(x=>!x.pass).length} outside limits`+(mis.length?'. Misfires: '+mis.map(x=>`cyl ${x.mid-0xa1}: ${x.val}`).join(', '):'. No standard misfire counts')}]
};
// Enable one-module addressing and grouped reads only when the adapter check proved them.
function useAdapter(){const p=n=>D.adapter&&(D.adapter.checks.find(c=>c.name.startsWith(n))||{}).result==='pass';S.base=p('Ask one module')?'7E0':'7DF';S.multi=p('Several sensors')&&S.base==='7E0';S.badMulti=0}
async function item(id){const [name,fn]=ITEMS[id];doing(name+'…');const t=Date.now();
 try{const r=await solid(fn);say('✓',name+': '+r);return true}catch(e){if(S.stopAll)throw e;say('✗',name+': '+e.message);return false}
 finally{if(Date.now()-t>4000&&!['m6','hunt','again'].includes(id))mark(`sensors paused ${Math.round((Date.now()-t)/1000)} s: ${name}`)}}

// ---------------- the steps ----------------
async function plugVolts(){const v=parseFloat((await S.elm.send('ATRV',2500)).join('').replace(/[^0-9.]/g,''));return v>5&&v<18?v:null}
const words=v=>v>=12.6?'full':v>=12.4?'about three quarters':v>=12.2?'about half':v>=12?'about a quarter':'very low';
const RUN={
 async connect(){
  doing('Pick the scanner in the list (often "OBDII")…');const elm=await openLink();
  doing('Saying hello to the scanner…');const i=await elm.hello();S.hdr='7DF';D.hw={adapter:i.adapter,desc:i.adapter_desc,name:S.tr.dev&&S.tr.dev.name};
  say('✓','Scanner connected: '+(i.adapter||'unnamed'));
  if(D.step>0){await setup();useAdapter();return}
  const v=[];for(let n=0;n<8;n++){S.prog=n/8;doing('Measuring the battery at rest…');const x=await plugVolts();if(x)v.push(x);draw();await wait(1000)}
  if(v.length){D.rest=+(v.reduce((a,b)=>a+b,0)/v.length).toFixed(2);D.restAll=v;say('✓',`Battery at rest: ${f2(D.rest)} V at the plug (${words(D.rest)}). Cheap adapters can be off a little; Step 1 compares it with the truck.`)}
  else say('✗','The scanner gave no voltage. Step 1 uses the truck\'s own reading.')
 },
 async s1(){
  // The key-on scan is kept short so it does not drain a battery that has been sitting.
  const t0=clk();doing('Talking to the truck…');let ok=false;
  for(let n=0;n<30&&!ok&&!S.finish;n++){ok=await solid(async()=>{await S.elm.send(n%2?'ATSP6':'ATSP0',2500);return plain(await S.elm.send('0100',12000)).some(l=>l.startsWith('4100'))}).catch(()=>false);if(!ok){doing('No answer yet. Turn the key to ON…');await wait(3000)}}
  if(!ok)throw new Error('the truck did not answer. Turn the key to ON (dash lights lit), then tap again');
  try{D.proto=plain(await S.elm.send('ATDPN',2500)).join('').replace(/^A/,'').slice(0,1)||'6'}catch(e){D.proto='6'}
  say('✓','The truck is answering.');
  const volts=async()=>{try{await to('7DF');await readPids(['42'])}catch(e){if(e instanceof Lost)throw e}return Date.now()-(S.ts.volt||0)<5000?S.vals.volt:null};
  const a=await solid(plugVolts).catch(()=>null),v0=await solid(volts);if(v0!=null){D.keyOn={truck:v0,plug:a};
   const off=a!=null?a-v0:null;say('✓',`Key-on voltage: ${f2(v0)} V by the truck's computer`+(off!=null&&Math.abs(off)>=0.15?`; the scanner reads ${f2(Math.abs(off))} V ${off>0?'higher':'lower'}`+(D.rest?`, so the real resting voltage is nearer ${f2(D.rest-off)} V`:''):''))}
  await solid(()=>readPids(['0C']));if(S.vals.rpm>400)say('…','The engine is already running, so this is not a truck-off reading.');
  const weak=(v0!=null&&v0<11.9)||(D.rest&&D.rest<12);const cap=weak?1.5*MIN:5*MIN;
  if(weak)say('…','The battery is low, so this step is cut short. The rest runs in Step 2 with the engine on.');
  const list=weak?['sup','all','codes']:['sup','qual','all','codes','tt','enhAll','mods','info','m6list'],full=['sup','qual','all','codes','tt','enhAll','mods','info','m6list'];
  D.todo=full.filter(x=>!list.includes(x)&&!['tt','enhAll'].includes(x));
  for(let i=0;i<list.length;i++){S.prog=i/list.length;draw();const id=list[i];
   const v=i?await solid(volts):v0;const low=v!=null&&v0!=null&&S.vals.rpm<=400&&i>0&&(v<11.6||v0-v>0.4);
   if(S.finish||low||clk()-t0>cap){const left=list.slice(i);D.todo=[...left.filter(x=>!['tt','enhAll','codes'].includes(x)),...D.todo];
    say('…',(low?`Voltage is down to ${f2(v)} V, so I stopped early.`:S.finish?'Stopped early.':'Time limit reached to save the battery.')+' The rest runs in Step 2.');break}
   if(id==='tt')await ttRound(true);else if(!await item(id)&&id==='sup'){D.todo=['sup',...D.todo]}}
  const vEnd=await solid(volts);if(vEnd!=null)D.keyOn={...D.keyOn,end:vEnd};
 },
 s2:()=>engineRun({title:'warm-up',wantStart:true,once:['codes','sup','enhAll','hunt','m6list','m6','again'],min:10*MIN,max:20*MIN,tt:45000,quietFor:60000,ready:()=>S.vals.ect>=160}),
 drive:()=>engineRun({title:'drive',once:[],drive:true,tt:30000,quietFor:10000}),
 cool:()=>engineRun({title:'cool down',once:['codes','again','m6','enhAll'],min:4*MIN,max:6*MIN,tt:45000,quietFor:10000,ready:()=>true})
};
// Sensors record the whole time. Extras are squeezed in one at a time with at least 6 seconds of sensors between them.
async function engineRun(o){
 let t0=clk(),started=!o.wantStart,off=0,lastX=0,lastTT=-1e9,lastKnock=clk(),round=0,moving=0,lastC=clk(),told=false,running2=0,remind=clk();
 const queue=o.wantStart?[...new Set([...(D.todo||[]),...o.once])]:[...o.once],total=queue.length||1;let idx=0;const ect0=S.vals.ect;
 if(!D.sup){D.sup=[...FAST,'05','0D','06','08'];}
 if(o.wantStart){await cycle();await cycle();if(rpm()>400){started=true;mark('engine was already running');say('…','The engine is already running, so there is no start to record.')}
  else{mark('waiting for start');shout('START THE TRUCK NOW');doing('Recording. Waiting for the engine…');say('…','Recording. Start the truck now.')}}
 else if(o.drive){doing('Recording the drive');say('…','Recording. Put the phone down with the screen on. Tap Finish after you park.')}
 while(!S.finish){
  await cycle();const c=clk(),r=rpm();
  if(!started){
   if(S.vals.volt!=null&&Date.now()-S.ts.volt<5000)D.crankLow=Math.min(D.crankLow??99,S.vals.volt);
   if(r>0&&r<=400&&!D.crankAt){D.crankAt=Date.now()-D.start;mark('cranking seen')}
   running2=r>400?running2+1:0;
   if(running2>=2){started=true;t0=lastX=lastKnock=clk();D.startAt=Date.now()-D.start;mark('engine running');shout('');say('✓',`Engine started. Lowest voltage caught: ${f2(D.crankLow)} V (a quick dip can be missed).`);doing('Recording the first minute without interruptions…')}
   else if(c-remind>90000){remind=c;say('…','Still waiting. Start the truck, or turn the key off to save the battery.')}
   S.prog=0;draw();continue}
  const age=c-t0;
  if(r!=null&&r<200){if(!off){off=c;mark('engine stopped');say('…','The engine looks off. Start it again to carry on, or tap Finish.')}}else if(r>400&&off){off=0;mark('engine running again');say('✓','Engine is running again.')}
  if(o.drive){if(S.vals.spd>20&&Date.now()-S.ts.spd<15000)moving+=c-lastC;S.prog=Math.min(1,Math.min(age/(12*MIN),moving/(6*MIN)));
   if(S.prog>=1&&!told){told=true;D.longDrive=true;say('✓','That is a long enough drive. Tap Finish once you are parked.');buzz()}}
  lastC=c;
  let extra=false;
  if(!off&&c-lastX>6000){extra=true;
   if(age>10000&&c-lastTT>o.tt){lastTT=c;await ttRound(round++%2===0);lastX=clk()}
   else if(age>o.quietFor&&idx<queue.length){await item(queue[idx++]);lastX=clk()}
   else if(age>o.quietFor&&c-lastKnock>3*MIN){lastKnock=c;const hit=KNOCK.filter(d=>!D.enh[d.id]||D.enh[d.id].some(x=>x.ok));doing('Reading the knock requests again…');for(const d of hit)await enh(d);if((D.found||[]).length)await item('again');lastX=clk()}
   else extra=false}
  if(extra)doing(o.drive?'Recording the drive':'Recording '+o.title+(S.vals.ect!=null?`, coolant ${S.vals.ect.toFixed(0)} °F`:''));
  if(!o.drive){const warm=o.ready===undefined||ect0==null||ect0>=160?1:Math.max(0,Math.min(1,((S.vals.ect??ect0)-ect0)/(160-ect0)));
   S.prog=Math.min(.99,.4*idx/total+.6*Math.max(age/o.max,Math.min(age/o.min,o.wantStart?warm:1)));
   if(idx>=queue.length&&age>=o.min&&(o.ready()||age>=o.max))break}
  draw()}
 shout('');
 // A last set of transmission temp tries at the end of every step, so there is a first and last reading to compare.
 if(started&&!off)await ttRound(true);
}
const buzz=()=>{try{navigator.vibrate&&navigator.vibrate([300,150,300])}catch(e){}};

async function runStep(i,skip){
 const s=STEPS[i];if(S.running)return;
 if(skip==='drive'){for(const x of STEPS.slice(i,3))if(D.status[x.id]!=='done')D.status[x.id]='skipped';D.step=3;say('…','Skipped to the drive.');save();draw();return}
 if(skip){D.status[s.id]='skipped';if(s.id==='drive')D.status.cool='skipped';D.step=STEPS.length;say('…',s.skip+'.');ending();save();draw();return}
 if(s.id!=='connect'&&!S.tr){S.needLink=true;draw();return}
 S.running=s.id;S.finish=false;S.stopAll=false;S.prog=0;S.quiet=0;D.status[s.id]='run';if(s.id!=='connect'){mark('start: '+s.title);say('▶',s.title)}wake();draw();
 let ok=false;
 try{await RUN[s.id]();ok=true}catch(e){if(S.stopAll)ok=S.finish;else say('✗',s.title+': '+(e.name==='NotFoundError'?'no scanner picked':e.message)+'.')}
 S.running=null;shout('');$('relinkBtn').hidden=true;
 if(ok){D.status[s.id]='done';if(s.id==='connect'){S.needLink=false;D.step=Math.max(D.step,1)}else D.step=Math.max(D.step,i+1);mark('done: '+s.title);say('✓',s.title+': done.');doing(s.title+': done');buzz();
  if(D.step>=STEPS.length)ending()}
 else{D.status[s.id]=null;doing('Stopped. Tap the button to try again.');if(s.id==='connect')S.needLink=S.needLink||D.step>0}
 draw();await save();draw()}
function ending(){doing('All done. Download the file, turn the truck off, and unplug the scanner.')}

// ---------------- summary and download ----------------
function summary(){const L=[],r=s=>L.push(s);
 if(D.rest)r(`Battery at rest: ${f2(D.rest)} V (${words(D.rest)})`);if(D.keyOn)r(`Key on: ${f2(D.keyOn.truck)} V`+(D.keyOn.end!=null?`, ${f2(D.keyOn.end)} V at the end of Step 1`:''));
 if(D.startAt)r(`Lowest voltage caught at start: ${f2(D.crankLow)} V`);
 if(D.adapter)r('Scanner: '+D.adapter.verdict);
 if(D.codes){const c=D.codes.at(-1),a=[...new Set([...c.stored,...c.pending,...c.permanent])];r('Engine codes: '+(a.length?a.join(', '):'none'))}
 if(D.mode06){const m=D.mode06.at(-1);r(`Self-tests: ${m.recs.length} results, ${m.recs.filter(x=>!x.pass).length} outside limits`)}
 for(const d of O.ENH)if(D.enh[d.id])r(d.name+': '+verdict(d));
 if(D.found)r(`Search for new data: ${D.found.length} requests answered, ${D.found.filter(moved).length} changed over time`);
 return L}
function exportData(){return {...D,exported:new Date().toString(),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,summary:summary(),
 how_to_read:'samples: [ms since start, sensor, value]. raw: [ms, address, request, reply, ms taken] for everything except the live sensor reads. enh: every try of the unconfirmed Chrysler requests with RPM and coolant at that moment. marks: gaps, start, stop. No VIN is requested.',
 enhanced_defs:O.ENH.map(d=>({id:d.id,name:d.name,address:d.hdr,request:d.req,formula:d.formula,source:d.src}))}}
window.__fn.export=exportData;
function download(){const d=new Date(),p=x=>String(x).padStart(2,'0'),u=URL.createObjectURL(new Blob([JSON.stringify(exportData())],{type:'application/json'})),a=document.createElement('a');
 a.href=u;a.download=`dakota-first-night-${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),5000)}

// ---------------- screen ----------------
let wl=null;async function wake(){try{if(navigator.wakeLock&&(!wl||wl.released))wl=await navigator.wakeLock.request('screen')}catch(e){}}
document.addEventListener('visibilitychange',()=>{if(S.running&&S.running!=='connect')mark(document.hidden?'page hidden':'page visible');if(!document.hidden&&S.running)wake()});
$('steps').innerHTML=STEPS.map((s,i)=>`<div class="step" id="c_${s.id}" style="margin-bottom:12px"><h2>${s.title}</h2><p>${s.text}</p><button class="bigb pri" data-go="${i}">${s.btn}</button>${s.skip?`<button class="bigb" data-skip="${i}">${s.skip}</button>`:''}${s.jump?`<button class="bigb" data-jump="${i}">${s.jump}</button>`:''}<div class="bar"><i></i></div><div class="pt"></div><button class="bigb" data-fin="${i}">Finish</button></div>`).join('');
$('steps').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.go)runStep(+b.dataset.go);else if(b.dataset.jump)runStep(+b.dataset.jump,'drive');else if(b.dataset.skip)runStep(+b.dataset.skip,true);
 else if(b.dataset.fin){S.finish=true;doing('Finishing…');if(!S.linked){S.stopAll=true}}});
function active(){return S.running?STEPS.findIndex(s=>s.id===S.running):(!S.tr||S.needLink)&&D.step<STEPS.length?0:D.step}
function draw(){const now=active();
 STEPS.forEach((s,i)=>{const c=$('c_'+s.id),run=S.running===s.id,st=D.status[s.id],done=!run&&i!==now&&(st==='done'||st==='skipped');
  c.className='step'+(i===now?' now':'')+(run?' run':'')+(done?' done':'');
  // A skipped step keeps a small button, so it can still be run later.
  const later=st==='skipped'&&done&&!S.running&&S.tr&&!S.needLink&&i<4;c.querySelector('[data-go]').style.display=i===now&&!run?'':later?'block':'none';c.querySelector('[data-go]').textContent=later?'Run it':s.btn;
  const j=c.querySelector('[data-jump]');if(j)j.style.display=i===now&&!run?'':'none';const k=c.querySelector('[data-skip]');if(k)k.style.display=i===now&&!run?'':'none';
  c.querySelector('[data-fin]').style.display=run&&s.id!=='connect'?'':'none';c.querySelector('[data-fin]').textContent=s.id==='drive'?'I am parked. Finish the drive':'Finish this step now';
  c.querySelector('.bar i').style.width=(run?Math.round(S.prog*100):done&&st==='done'?100:0)+'%';
  c.querySelector('.pt').textContent=run?Math.round(S.prog*100)+'%':done?(st==='done'?'Done ✓':'Skipped'):''});
 if(now!==S.seen){S.seen=now;const c=now<STEPS.length?$('c_'+STEPS[now].id):$('dlCard');if(D.feed.length)setTimeout(()=>c.scrollIntoView({block:'center',behavior:'smooth'}),50)}
 $('dlCard').className='step'+(D.step>=STEPS.length&&!S.running?' now':'');$('dlCard').style.opacity=D.samples.length?1:'';
 $('sumBox').textContent=D.step>=3&&!S.running?summary().join('\n'):'';drawVals()}
function drawVals(){const v=S.vals,o=k=>S.ts[k]&&Date.now()-S.ts[k]<30000;
 $('vals').innerHTML=[['RPM',o('rpm')?v.rpm.toFixed(0):'–'],['Volts',o('volt')?f2(v.volt):'–'],['Coolant',o('ect')?v.ect.toFixed(0)+'°':'–'],['Readings',D.samples.length]].map(x=>`<div>${x[0]}<span>${x[1]}</span></div>`).join('')}
function drawFeed(){$('last').innerHTML=D.feed.slice(-3).reverse().map(f=>`<div>${f[1]} ${esc(f[2].length>150?f[2].slice(0,147)+'…':f[2])}</div>`).join('');$('feed').innerHTML=D.feed.slice(-80).reverse().map(f=>`<div><small>${lt(f[0])}</small>${f[1]} ${esc(f[2])}</div>`).join('')}
$('dlBtn').addEventListener('click',download);
$('resetBtn').addEventListener('click',async()=>{if(S.running){say('…','Finish the step first.');return}const b=$('resetBtn');if(!b.dataset.sure){b.dataset.sure=1;b.textContent='Tap again to delete this session';return}
 D=fresh();S.vals={};S.ts={};await save();b.dataset.sure='';b.textContent='Start over (deletes this session)';doing('Ready.');drawFeed();draw()});
setInterval(()=>{if(S.running)save()},15000);
(async()=>{try{const o=await tx('readonly',s=>s.get('cur'));if(o&&o.feed&&o.feed.length&&!S.running){D=o;D.ver=VER;say('…','Picked up your last session. Tap Connect to carry on, or Download to get the file.');if(D.step>=STEPS.length)ending()}}catch(e){}drawFeed();draw()})();
draw();
})();
