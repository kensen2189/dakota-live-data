// Trans temp lab: one page, one job. Find out what makes the Maddox answer trans temp (OEM item 0x042B: 61 2B 04, then 62 with
// the reference the dongle returns). It tries one strategy at a time, 3-5 s apart, and logs everything around each try.
// Reuses OBD.BLE and OBD.INN from obd.js unchanged. Every frame goes through the experiments allowlist (exp_packets.js);
// anything else is refused before Bluetooth. Read-only, parked only.
(()=>{
const O=window.OBD,$=id=>document.getElementById(id);
const VER='tt-1.0 (trans temp lab, built on DakotaScan v33 obd.js and the experiments allowlist)';
const h2=b=>b.toString(16).padStart(2,'0').toUpperCase(),H=a=>Array.from(a||[],h2).join(' ');
const SC=()=>window.__ttScale||1;                       // tests shrink every wait with this
const sleep=ms=>new Promise(r=>setTimeout(r,ms*SC()));
const now=()=>performance.now(),loc=t=>new Date(t).toLocaleString([], {hour12:true}),lt=t=>new Date(t).toLocaleTimeString([], {hour12:true});
const allowed=window.EXP_ALLOWED;
const C2={0x00:'no protocol',0x02:'no vehicle data',0x03:'invalid parameter',0x04:'not supported',0x05:'general error',0x06:'process not ready'};

const S={t0:now(),tr:null,inn:null,running:false,stop:false,unstable:'',refs:new Set(),log:[],timeline:[],attempts:[],bg:[],stream:[],
 connAt:0,hello:null,since:[],streamedSinceHello:false,rpm:null,volts:null,coolF:null,speed:null,engineStart:null,toRow:0,blocked:[],late:[],run:null,msg:null};
window.__ttState=S;

function log(s){const line=lt(Date.now())+'  '+s;S.log.push(line);if(S.log.length>5000)S.log.shift();const e=$('tlog');if(e){e.textContent=S.log.slice(-300).join('\n');e.scrollTop=1e9}}

// ---------------- link ----------------
async function connect(){
 const tr=new O.BLE();await tr.open(log);
 const inn=new O.INN(tr,log);
 const wb=tr.writeBytes.bind(tr);
 // The only door to Bluetooth: frame check + allowlist (62 only with a reference a 61 returned on this connection) + stop/unstable.
 tr.writeBytes=async b=>{b=Array.from(b);const c=b[1],d=b.slice(3,3+b[2]);let s=0;for(let i=0;i<b.length-1;i++)s+=b[i];
  const cleanup=(c===0x43&&!d.length)||(c===0x46&&d.length===1&&d[0]===0);let why='';
  if((inn.bad||0)>0&&!S.unstable)S.unstable='a damaged reply (bad checksum)';
  if(b[0]!==0xad||b.length!==b[2]+4||(s&255)!==b[b.length-1])why='bad frame';
  else if(!allowed(c,d,S.refs))why=c===0x62?'62 reference not returned by a 61 on this connection':'not on the reviewed list';
  else if((S.unstable||S.stop)&&!cleanup)why=S.unstable?'link unstable: '+S.unstable:'stop pressed';
  if(why){S.blocked.push({t:loc(Date.now()),frame:'AD '+H(b.slice(1)),why});log('NOT SENT ('+why+'): AD '+H(b.slice(1)));throw new Error('Blocked: '+why)}
  rec('tx',b);return wb(b)};
 const fr=inn.frame.bind(inn);inn.frame=f=>{rec('rx',f);fr(f)};
 tr.onClose=()=>{log('Bluetooth link dropped');S.unstable=S.unstable||'Bluetooth link dropped';S.tr=null;S.inn=null;S.refs=new Set();draw()};
 S.hw={ble_name:tr.dev&&tr.dev.name||'',write_mode:tr.mode||'',linked_local:loc(Date.now()),browser:navigator.userAgent};
 S.tr=tr;S.inn=inn;S.connAt=Date.now();S.hello=null;S.since=[];S.streamedSinceHello=false;S.refs=new Set();S.unstable='';S.toRow=0;
 log('Linked (fresh connection). Nothing sent yet.');
}
// VIN reply (DA 41) is masked in the timeline; nothing else carries it on this page.
function rec(dir,f){let b=Array.from(f);if(dir==='rx'&&b[0]===0xda&&b[1]===0x41)b=b.map((x,i)=>i>=4&&i<b.length-1?0x2a:x);
 const e={ms:Math.round(now()-S.t0),local:lt(Date.now()),dir,hex:H(b)};S.timeline.push(e);if(S.timeline.length>20000)S.timeline.shift();
 if(S.cur)S.cur.frames.push(e);
 if(dir==='rx'&&!(S.inn&&S.inn.w)&&!(b[0]===0xdd&&b[1]===0xc3)&&!(b[0]===0xda&&b[1]===0x46)){S.late.push(e);log('Late or unrequested reply: '+e.hex.slice(0,60))}}

// One request. Returns {r, ms, cls, why}. Records it in the current attempt and in "commands since the hello".
async function send(label,c,data,ms,o={}){
 if(S.stop&&!o.cleanup)return {cls:'not sent',why:'stopped'};
 if(S.unstable||!S.inn)return {cls:'not sent',why:S.unstable||'not connected'};
 const t=now();let r=null,err='';
 try{r=await S.inn.cmd(c,data,ms,o.want)}catch(e){err=e.message}
 const el=Math.round(now()-t);let cls,why;
 if(!r){if(/Blocked/.test(err)){cls='not sent';why=err}else{cls='timeout';why='no answer in '+(ms/1000)+' s';if(!o.bg)S.toRow++;if(S.toRow>=3)S.unstable='3 timeouts in a row'}}
 else{S.toRow=0;if(r.type===0xda){cls='data';why=r.d.length+' bytes'}
  else if(r.d[0]===0xc1){cls='ok';why='C1 00'}
  else if(r.d[0]===0xc2){cls='C2 '+h2(r.d[1]);why=cls+' = '+(C2[r.d[1]]||'unknown')}
  else{cls='odd';why='status '+H(r.d)}}
 const st={label,tx:'AD '+h2(c)+' '+h2(data.length)+(data.length?' '+H(data):''),ms:el,cls,why,reply:r?(r.type===0xda?'DA ':'DD ')+(c===0x40?'(VIN masked)':H(r.d)):null,at_ms:Math.round(t-S.t0)};
 if(S.cur)S.cur.steps.push(st);
 if(!o.bg)S.since.push(label+' ('+(el/1000).toFixed(1)+' s, '+cls+')');
 log((o.bg?'  · ':'→ ')+label+': '+why+' in '+(el/1000).toFixed(2)+' s');
 return {r,ms:el,cls,why}}

// ---------------- building blocks ----------------
async function hello(full){
 S.since=[];S.streamedSinceHello=false;S.refs=new Set();      // a fresh discovery: references from before it are dropped
 const parts=[];
 if(full){const e=await send('E1 versions',0xe1,[],5000);if(e.r&&e.r.type===0xda&&!S.fw){const f=i=>e.r.d.slice(i*16,i*16+16).map(x=>x>=32&&x<127?String.fromCharCode(x):'').join('').trim();S.fw={bootloader:f(0),firmware:f(1)}}parts.push('E1')}
 await send('47 hello start',0x47,[],4000);parts.push('47');
 const h=await send('48 hello finish (vehicle discovery)',0x48,[],12000);parts.push('48');
 if(full){await send('40 VIN',0x40,[],6000);await send('41 PID list',0x41,[],8000);parts.push('40','41')}
 S.hello={kind:full?'full (E1 47 48 40 41)':'short (47 48)',at:Date.now(),ms48:h.ms,ok48:h.cls==='ok'};
 S.since=[];                                                  // "since the hello" starts after the hello itself
 return h.cls==='ok'}
async function single(label,pid){ // RS2-form single Mode 01 read: 43, 42 32 00 00 pid, 45, 43
 await send('43 reset',0x43,[],4000,{bg:true});
 const a=await send('42 single '+label,0x42,[0x32,0,0,pid],4000,{bg:true});
 let v=null;if(a.cls==='ok'){const r=await send('45 read '+label,0x45,[],4000,{bg:true});if(r.r&&r.r.type===0xda&&r.r.d[0]===1&&r.r.d[1]===pid)v=r.r.d.slice(2)}
 await send('43 reset',0x43,[],4000,{bg:true});return v}
// Background sensors between tries: RPM and plug voltage from the dongle itself, coolant and speed as single reads (after a hello).
async function background(why){
 const t=Date.now(),o={local:lt(t),ms:Math.round(now()-S.t0),why};
 const a=await send('3C 01 RPM',0x3c,[0x01],1500,{bg:true});if(a.r&&a.r.type===0xda&&a.r.d.length>=2){S.rpm=a.r.d[0]|a.r.d[1]<<8;o.rpm=S.rpm}
 const b=await send('3C 02 volts',0x3c,[0x02],1500,{bg:true});if(b.r&&b.r.type===0xda&&b.r.d.length>=2){S.volts=(b.r.d[0]|b.r.d[1]<<8)/1000;o.volts=S.volts}
 if(S.hello){const c=await single('coolant',0x05);if(c){S.coolF=Math.round((c[0]-40)*9/5+32);o.coolant_F=S.coolF}
  const s=await single('speed',0x0d);if(s){S.speed=s[0];o.speed_kmh=S.speed}}
 if(S.engineStart==null&&S.rpm>400&&S.run&&S.run.offSeen){S.engineStart=Date.now();log('Engine start seen (RPM '+S.rpm+')')}
 if(S.rpm>0&&S.run)S.run.everRunning=true;if(S.rpm===0&&S.run)S.run.offSeen=true;
 S.bg.push(o);if(S.speed>0){S.unstable='the truck is moving (speed '+S.speed+' km/h); this page is parked only';}
 draw();return o}
function engine(){if(S.rpm==null)return S.volts==null?'unknown':(S.volts>=13.4?'probably running (voltage only)':'probably off (voltage only)');return S.rpm>400?'running':S.rpm>0?'cranking/stalling':'off'}

// The trans temp read itself: 61 2B 04 → reference; then 62 ref. On C2 02 the 62 is asked twice more, 3 s apart.
// After a value, 62 is asked twice more 4 s apart to see whether the number is live or a cached copy.
async function ttRead(a){
 a.before_61=S.since.slice();a.streamed_since_hello=S.streamedSinceHello;
 a.since_hello_s=S.hello?+((Date.now()-S.hello.at)/1000).toFixed(1):null;a.hello=S.hello?{...S.hello,at:lt(S.hello.at)}:null;
 a.connection_age_s=+((Date.now()-S.connAt)/1000).toFixed(1);a.engine=engine();a.rpm=S.rpm;a.volts=S.volts;a.coolant_F=S.coolF;
 a.engine_running_s=S.engineStart?Math.round((Date.now()-S.engineStart)/1000):null;
 let g;for(let k=0;k<3;k++){g=await send('61 2B 04 trans temp item',0x61,[0x2b,0x04],20000);if(g.cls!=='C2 06')break;await sleep(1000)}
 a.ms_61=g.ms;a.reply_61=g.r?H(g.r.d):g.why;
 if(!(g.r&&g.r.type===0xda&&g.r.d.length===2)){a.result=g.cls==='timeout'?'61 timeout':'61 '+g.why;return}
 if(!(g.r.d[0]|g.r.d[1])){a.result='61 says unsupported (00 00)';return}
 a.ref=H(g.r.d);S.refs.add(a.ref);a.reads=[];
 for(let k=0;k<3;k++){if(k)await sleep(3000);const v=await read62(g.r.d);a.reads.push(v);if(v.raw!=null)break;if(v.cls!=='C2 02')break}
 const hit=a.reads.find(x=>x.raw!=null);
 if(hit){a.result='VALUE';a.raw=hit.raw;a.f_div64=+(hit.raw/64).toFixed(1);
  for(let k=0;k<2;k++){await sleep(4000);a.reads.push({...(await read62(g.r.d)),repeat:true})}}
 else a.result=a.reads.map(x=>x.cls).join(', ')}
async function read62(ref){const r=await send('62 '+H(ref)+' read',0x62,[ref[0],ref[1]],40000);const o={ms:r.ms,cls:r.cls,at:lt(Date.now())};
 if(r.r&&r.r.type===0xda&&r.r.d.length>=10&&r.r.d[0]===ref[0]&&r.r.d[1]===ref[1]){const v=new DataView(new Uint8Array(r.r.d.slice(2,10)).buffer).getFloat64(0,true);if(isFinite(v)){o.raw=v;o.f_div64=+(v/64).toFixed(1)}o.reply=H(r.r.d)}
 else o.reply=r.r?H(r.r.d):r.why;return o}
async function stream10(a){ // the only live stream on this page: proven 8-PID list, 10 s, then stopped
 await send('43 reset',0x43,[],4000);const l=await send('42 stream list',0x42,[0x64,0,1,0x0c,0x05,0x0d,0x0b,0x11,0x06,0x07,0x42],4000);
 if(l.cls!=='ok')return;let n=0;
 S.inn.onStream=d=>{if(d.length>=3){n++;S.stream.push({ms:Math.round(now()-S.t0),local:lt(Date.now()),pid:h2(d[1]),bytes:H(d.slice(2))})}};
 await send('46 01 start stream',0x46,[0x01],4000);S.streamedSinceHello=true;await sleep(10000);
 await send('46 00 stop stream',0x46,[0x00],4000,{cleanup:true});await send('43 reset',0x43,[],4000,{cleanup:true});S.inn&&(S.inn.onStream=null);
 if(a)a.stream_frames=n;}

// ---------------- the strategies ----------------
const STRATS={
 N0:{name:'No hello at all on this fresh connection, then 61 → 62',run:async a=>{await ttRead(a)}},
 H1:{name:'Short hello (47, 48), then 61 → 62 right away',run:async a=>{await hello(false);await ttRead(a)}},
 H2:{name:'Full hello (E1 47 48 40 41), then 61 → 62 right away',run:async a=>{await hello(true);await ttRead(a)}},
 H3:{name:'Full hello, one speed single read, then 61 → 62 (copy of the Dec 13 10:26 success)',run:async a=>{await hello(true);const v=await single('speed',0x0d);S.since.push('single speed read');await ttRead(a)}},
 H4:{name:'Full hello, wait 5 s, then 61 → 62',run:async a=>{await hello(true);await sleep(5000);S.since.push('waited 5 s');await ttRead(a)}},
 H5:{name:'Full hello, 61 01 all-items list, then 61 → 62',run:async a=>{await hello(true);const l=await send('61 01 all-items list',0x61,[0x01],20000);a.list_61_01=l.r?H(l.r.d):l.why;await ttRead(a)}},
 H6:{name:'Full hello, 10 s live stream, stop, then 61 → 62 (what failed today)',run:async a=>{await hello(true);await stream10(a);await ttRead(a)}},
 Z0:{name:'No new hello (reuse the last discovery), 61 → 62',run:async a=>{await ttRead(a)}}};
const OFF_LIST=['N0','H1','H2','H3','H4','H5','H6','Z0'];
const RUN_LIST=['Z0','H3','H1','H2','H4','H5','H6','Z0'];
const LOOP=['H3','H1','H2','H4','H5','Z0','H6'];

async function attempt(id,phase){
 if(S.stop||S.unstable)return null;
 const a={n:S.attempts.length+1,strategy:id,what:STRATS[id].name,phase,started:loc(Date.now()),steps:[],frames:[]};
 S.cur=a;setStat('Try '+a.n+': '+id,STRATS[id].name);draw();log('=== Try '+a.n+' ('+phase+'): '+id+' — '+a.what+' ===');
 const t=now();try{await STRATS[id].run(a)}catch(e){a.error=e.message;log('Try stopped: '+e.message)}
 a.elapsed_s=+((now()-t)/1000).toFixed(1);a.result=a.result||(S.stop?'stopped':S.unstable?'not finished: '+S.unstable:'no result');
 S.cur=null;S.attempts.push(a);save();
 log('=== Try '+a.n+': '+a.result+(a.raw!=null?' raw '+a.raw+' = '+a.f_div64+' °F if ÷64':'')+' (61 took '+(a.ms_61!=null?(a.ms_61/1000).toFixed(1)+' s':'–')+') ===');
 draw();await sleep(1500);if(!S.stop&&!S.unstable)await background('after try '+a.n);await sleep(1500);return a}

// ---------------- the run ----------------
async function start(){
 if(S.running)return;S.running=true;S.stop=false;S.unstable='';S.attempts=[];S.bg=[];S.stream=[];S.timeline=[];S.blocked=[];S.late=[];S.engineStart=null;S.rpm=null;S.volts=null;S.coolF=null;S.speed=null;
 S.run={started:loc(Date.now()),offSeen:false,everRunning:false};S.msg=null;wake();draw();
 try{
  if(S.tr){try{await S.tr.close()}catch(e){}S.tr=null;S.inn=null}
  setStat('Connecting…','Pick Dongle425 in the list.');
  try{await connect()}catch(e){throw new Error('Could not connect ('+e.message+'). Close RepairSolutions2 and DakotaScan, key ON, then Start again.')}
  await background('start');
  // Phase 1: key ON, engine OFF
  for(const id of OFF_LIST){if(S.stop||S.unstable)break;if(id==='N0'&&S.hello)continue;await attempt(id,S.rpm>400?'engine running (was already on)':'key on, engine off')}
  // Phase 2: wait for the engine to start
  if(!S.stop&&!S.unstable&&!(S.rpm>400)){
   setStat('START THE ENGINE NOW','Leave it in Park. The page keeps reading sensors and carries on by itself when it sees RPM.');$('big').hidden=false;
   const t=Date.now();while(!S.stop&&!S.unstable&&!(S.rpm>400)&&Date.now()-t<10*60000/SC()){await background('waiting for engine start');await sleep(1500)}
   $('big').hidden=true;
   if(!(S.rpm>400)&&!S.stop&&!S.unstable)log('No engine start seen in 10 minutes; carrying on with the engine off')}
  for(const id of RUN_LIST){if(S.stop||S.unstable)break;await attempt(id,engine()==='running'?'engine running':'key on, engine off')}
  // Phase 3: keep cycling. A strategy that gave a value goes again right away, to see if it repeats.
  const maxMs=(window.__ttMaxMin||25)*60000;const t0=Date.now();let round=0;
  while(!S.stop&&!S.unstable&&Date.now()-t0<maxMs*SC()){round++;
   for(const id of LOOP){if(S.stop||S.unstable||Date.now()-t0>=maxMs*SC())break;
    const a=await attempt(id,(engine()==='running'?'engine running':'engine '+engine())+', round '+round);
    if(a&&a.result==='VALUE'&&!S.stop&&!S.unstable){log('Got a value: trying '+id+' again to see if it repeats');await attempt(id,'repeat of a success, round '+round)}}}
  setStat(S.stop?'Stopped.':S.unstable?'Stopped: '+S.unstable+'.':'Done.',summaryLine()+' Tap Download and send me the file.');
 }catch(e){log(e.message);setStat('Stopped.',e.message)}
 S.running=false;save();draw()}

function summaryLine(){const v=S.attempts.filter(a=>a.result==='VALUE');return S.attempts.length+' tries, '+v.length+' with a trans temp value'+(v.length?' ('+[...new Set(v.map(a=>a.strategy))].join(', ')+')':'')+'.'}
function table(){const by={};for(const a of S.attempts){const eng=/running/.test(a.engine||'')?'running':'off';const k=a.strategy+' | engine '+eng;(by[k]=by[k]||{strategy:a.strategy,what:a.what,engine:eng,tries:0,values:0,fast61:0,slow61:0}).tries++;
  if(a.result==='VALUE')by[k].values++;if(a.ms_61!=null)(a.ms_61>=2000?by[k].slow61++:by[k].fast61++)}return Object.values(by)}

// ---------------- export, storage, screen ----------------
function exportData(){return {page:'DakotaScan trans temp lab',version:VER,exported_local:loc(Date.now()),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,
 run:S.run,hardware:S.hw||null,dongle_versions:S.fw||null,vin:'masked',engine_start_local:S.engineStart?loc(S.engineStart):null,
 summary:summaryLine(),by_strategy:table(),
 how_to_read:'Each try: what was sent since the last hello (before_61), how long 61 took (ms_61; Dec 13 successes all had a slow ~4.3 s 61), every 62 reply, and the engine/coolant/voltage at that moment. °F = raw/64 is still provisional.',
 strategies:Object.fromEntries(Object.entries(STRATS).map(([k,v])=>[k,v.name])),
 attempts:S.attempts,background:S.bg,stream_samples:S.stream,blocked:S.blocked,late_replies:S.late,
 link:S.inn?{latency:S.inn.stat,bad_checksums:S.inn.bad||0}:null,timeline:S.timeline,log:S.log}}
function stamp(){const d=new Date(),p=x=>String(x).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'-'+p(d.getHours())+p(d.getMinutes())}
function download(){const o=S.attempts.length?exportData():(load()||exportData());const txt=JSON.stringify(o,null,1);
 const u=URL.createObjectURL(new Blob([txt],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download='dakota-trans-temp-lab-'+stamp()+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),5000);log('Downloaded '+a.download);return o}
window.__ttExport=exportData;
function save(){try{const o=exportData();o.timeline=o.timeline.slice(-6000);localStorage.setItem('dakTTLab',JSON.stringify(o))}catch(e){log('Could not save in the browser: '+e.message)}}
function load(){try{return JSON.parse(localStorage.getItem('dakTTLab')||'null')}catch(e){return null}}
function wake(){try{navigator.wakeLock&&navigator.wakeLock.request('screen').catch(()=>{})}catch(e){}}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)wake();else if(S.running)log('Page hidden while running: keep the screen on')});

let stB='Ready.',stA='Key ON, engine OFF. Close RepairSolutions2 and DakotaScan, then tap Start.';
function setStat(b,a){stB=b;stA=a||'';draw()}
const esc=s=>String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'})[c]);
function draw(){
 $('stB').textContent=stB;$('stA').textContent=stA;
 $('startBtn').hidden=S.running;$('stopBtn').hidden=!S.running;
 $('live').textContent=[S.rpm!=null?S.rpm+' rpm':'rpm –',S.coolF!=null?'coolant '+S.coolF+' °F':'coolant –',S.volts!=null?S.volts.toFixed(2)+' V':'volts –',S.connAt&&S.tr?'link '+Math.round((Date.now()-S.connAt)/1000)+' s':'',S.engineStart?'engine on '+Math.round((Date.now()-S.engineStart)/60000)+' min':''].filter(Boolean).join(' · ');
 const rows=S.attempts.slice().reverse().map(a=>`<tr><td>${a.n}</td><td>${lt(new Date(a.started))}</td><td><b>${a.strategy}</b></td><td>${esc((a.engine||'').replace(/ \(.*/,''))}</td><td>${a.ms_61!=null?(a.ms_61/1000).toFixed(1)+' s':'–'}</td><td class="${a.result==='VALUE'?'hit':''}">${a.result==='VALUE'?a.raw+' ('+a.f_div64+' °F?)':esc(a.result||'')}</td></tr>`).join('');
 $('tries').innerHTML=rows?`<table class="tt"><tr><th>#</th><th>Time</th><th>Try</th><th>Engine</th><th>61</th><th>Result</th></tr>${rows}</table>`:'<p class="note">No tries yet.</p>';
 $('sum').textContent=S.attempts.length?summaryLine():'';
}
setInterval(()=>{if(S.running)draw()},2000);

$('startBtn').addEventListener('click',start);
$('stopBtn').addEventListener('click',()=>{S.stop=true;setStat('Stopping…','Finishing the current request.')});
$('dlBtn').addEventListener('click',download);
$('legend').innerHTML=Object.entries(STRATS).map(([k,v])=>`<div><b>${k}</b> ${esc(v.name)}</div>`).join('');
const prev=load();if(prev&&prev.attempts&&prev.attempts.length)log('Last run saved in this browser ('+prev.summary+') — Download gets it until you tap Start again.');
log('Trans temp lab ready ('+VER+')');draw();
})();
