// Maddox experiments page. Separate from the normal DakotaScan page.
// It reuses the proven pieces from obd.js: the Bluetooth link (OBD.BLE) and the Innova protocol class (OBD.INN:
// framing, checksums, keep-alive handling, one-request-at-a-time queue). Nothing here writes to the truck or the dongle's flash.
// Every packet this page can send is on the fixed list below; anything else is refused before it reaches Bluetooth.
(()=>{
const O=window.OBD,$=id=>document.getElementById(id);
const VER='exp-1.0 (built on DakotaScan v30)';
const h2=b=>b.toString(16).padStart(2,'0').toUpperCase();
const H=a=>Array.from(a||[],h2).join(' ');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const now=()=>performance.now();
const locTime=d=>new Date(d).toLocaleString([], {hour12:true});

// ---------- the only packets this page may send ----------
// key = command + data. 62 is allowed only with a 2-byte item reference that the dongle itself returned.
const ALLOW=window.EXP_PACKETS,allowed=window.EXP_ALLOWED;
window.__expAllowed=allowed;

// ---------- state ----------
const S={tr:null,inn:null,t0:now(),timeline:[],log:[],results:load(),init:{},running:false,stop:false,cur:null,vin:'',fw:null,
 link:{checks:0,fails:0,consec:0},unstable:'',startedAt:Date.now()};
function load(){try{return JSON.parse(localStorage.getItem('dakExp')||'[]')}catch(e){return []}}
function save(){try{localStorage.setItem('dakExp',JSON.stringify(S.results))}catch(e){log('Could not save results in the browser: '+e.message)}}

// ---------- VIN masking (exports and screen) ----------
const VINC=b=>(b>=0x30&&b<=0x39)||(b>=0x41&&b<=0x5a&&b!==0x49&&b!==0x4f&&b!==0x51);
function maskBytes(a){a=Array.from(a);let i=0,hit=false;
 while(i<a.length){if(!VINC(a[i])){i++;continue}let j=i;while(j<a.length&&VINC(a[j]))j++;
  if(j-i>=17){for(let k=i;k<j;k++)a[k]=0x2a;hit=true}i=j}
 if(S.vin&&S.vin.length>=11){const full=[...S.vin].map(c=>c.charCodeAt(0));
  for(let k=0;k+full.length<=a.length;k++)if(full.every((x,m)=>a[k+m]===x)){for(let m=0;m<full.length;m++)a[k+m]=0x2a;hit=true}}
 if(S.vin&&S.vin.length>=8){const tail=[...S.vin.slice(-8)].map(c=>c.charCodeAt(0));
  for(let k=0;k+8<=a.length;k++)if(tail.every((x,m)=>a[k+m]===x)){for(let m=0;m<8;m++)a[k+m]=0x2a;hit=true}}
 return {a,hit}}
const MH=a=>H(maskBytes(a).a);
const maskTxt=s=>S.vin?String(s).split(S.vin).join('[VIN masked]'):String(s);
window.__expMask=maskBytes;

// ---------- log ----------
function log(s){const line=new Date().toLocaleTimeString()+'  '+maskTxt(s);S.log.push(line);if(S.log.length>3000)S.log.shift();
 const el=$('xlog');if(el){el.textContent=S.log.slice(-400).join('\n');el.scrollTop=1e9}}

// ---------- reply classes ----------
// Only C2 04 or a positive 00 00 answer counts as "not supported". Timeouts, C2 06, C2 02, C2 00, C2 05 are inconclusive.
const C2=c=>({0x00:'no protocol (not talking to the vehicle yet)',0x02:'no vehicle data',0x03:'invalid parameter',0x04:'not supported',0x05:'general error',0x06:'process not ready',0x07:'upgrade write fail'})[c]||'unknown code';
function classify(r){
 if(!r)return {cls:'inconclusive',why:'no answer before the time limit (timeout)'};
 if(r.type===0xda)return {cls:'answered',why:'data reply'};
 if(r.d[0]===0xc1)return {cls:'answered',why:'status OK (C1 00)'};
 if(r.d[0]===0xc2){const k=r.d[1];const why='C2 '+h2(k)+' = '+C2(k);
  if(k===0x04)return {cls:'unsupported',why:why+' (strong evidence against this request)'};
  if(k===0x03)return {cls:'rejected',why:why+' (check the request format; not proof the truck lacks it)'};
  if(k===0x06)return {cls:'inconclusive',why:why+' (investigate initialization)'};
  return {cls:'inconclusive',why}}
 return {cls:'inconclusive',why:'unknown status '+H(r.d)}}

// ---------- link ----------
async function connect(){
 if(S.tr||S.running)return;setConn('Connecting…',false);
 const tr=new O.BLE();
 try{await tr.open(log)}catch(e){log('Stopped: '+e.message);setConn('Not connected',false);return}
 const inn=new O.INN(tr,log);
 // Safety gate and raw capture on the outgoing side.
 const wb=tr.writeBytes.bind(tr);
 tr.writeBytes=async b=>{b=Array.from(b);const c=b[1],d=b.slice(3,3+b[2]);
  let s=0;for(let i=0;i<b.length-1;i++)s+=b[i];
  if(b[0]!==0xad||b.length!==b[2]+4||(s&255)!==b[b.length-1]||!allowed(c,d)){log('BLOCKED by the safety list: AD '+H(b.slice(1)));throw new Error('Blocked by the safety list')}
  rec('tx',b);return wb(b)};
 // Raw capture on the incoming side, including DD C3 keep-alives, before INN handles the frame.
 const fr=inn.frame.bind(inn);inn.frame=f=>{rec('rx',f);fr(f)};
 tr.onClose=()=>{log('Bluetooth link dropped');S.unstable='Bluetooth link dropped';S.tr=null;S.inn=null;S.init={};setConn('Not connected',false);draw()};
 S.hw={ble_name:tr.dev&&tr.dev.name||'',service:tr.rx&&tr.rx.service?tr.rx.service.uuid:'',notify:tr.rx&&tr.rx.uuid||'',write:tr.tx&&tr.tx.uuid||'',write_mode:tr.mode||'',linked_local:locTime(Date.now()),browser:navigator.userAgent};
 S.tr=tr;S.inn=inn;S.init={};S.unstable='';S.link={checks:0,fails:0,consec:0};
 setConn('Connected (nothing sent yet)',true);log('Linked. No requests sent yet. Pick a phase or a single test.');draw();
}
async function disconnect(){if(S.running){S.stop=true;return}const t=S.tr;S.tr=null;S.inn=null;S.init={};if(t)try{await t.close()}catch(e){}setConn('Not connected',false);draw()}
function setConn(t,on){$('connTxt').textContent=t;$('dot').classList.toggle('off',!on)}

function rec(dir,f){const t=now();const e={t:Math.round(t-S.t0),dir,b:Array.from(f)};S.timeline.push(e);if(S.timeline.length>6000)S.timeline.shift();
 if(S.cur){S.cur.frames.push({ms:Math.round(t-S.cur.t0),dir,b:e.b});if(dir==='rx'&&f[0]===0xdd&&f[1]===0xc3)S.cur.keepalive++}
 if(S.step&&dir==='rx'){S.step.rx.push({ms:Math.round(t-S.step.t0),b:e.b})}
 drawWait()}

// One request with retries. Retries happen only after a timeout or C2 06 (process not ready).
async function step(t,label,c,data,ms,o={}){
 const want=o.want===undefined?((c+1)&255):o.want,retries=o.retries||0,st={label,tx:'',timeout_ms:ms,attempts:[]};t.steps.push(st);
 let r=null;
 for(let a=0;a<=retries;a++){
  if(S.stop&&a)break;
  const at={n:a+1,started_ms:Math.round(now()-t.t0),rx:[]};S.step={t0:now(),rx:at.rx,ms,label};drawWait();
  const f=[0xad,c,data.length,...data];let s=0;for(const x of f)s+=x;f.push(s&255);st.tx='AD '+H(f.slice(1));
  log('→ '+label+'  '+st.tx+(a?'  (retry '+a+')':''));
  try{r=await S.inn.cmd(c,data,ms,want)}catch(e){r=null;at.error=e.message}
  at.elapsed_ms=Math.round(now()-S.step.t0);S.step=null;
  const k=classify(r);at.cls=k.cls;at.why=k.why;if(r){at.reply_type=r.type===0xda?'DA (data)':'DD (status)';at.reply_len=r.d.length}
  st.attempts.push(at);log('← '+label+': '+k.why+' after '+(at.elapsed_ms/1000).toFixed(1)+' s'+(r?' ('+r.d.length+' bytes)':''));
  const notReady=r&&r.type===0xdd&&r.d[0]===0xc2&&r.d[1]===0x06;
  if(r&&!notReady)break;
  if(a<retries){const w=notReady?(o.notReadyWait?o.notReadyWait[a]||1000:1000):2000;log('   waiting '+(w/1000)+' s before trying again');await sleep(w)}
 }
 st.result=classify(r);st.reply=r;return r}

// ---------- checks between tests ----------
async function linkCheck(t){
 // Plug voltage (AD 3C 02). Fast, read-only, proven on the truck. Two failures in a row = unstable link.
 for(let a=0;a<2;a++){S.link.checks++;
  try{const r=await S.inn.cmd(0x3c,[0x02],2500);if(r.type===0xda&&r.d.length>=2){S.link.consec=0;const v=(r.d[0]|r.d[1]<<8)/1000;if(t)t.init.volts=v;return v}}catch(e){}
  S.link.fails++;S.link.consec++;await sleep(1000)}
 S.unstable='Two link checks in a row got no answer (battery voltage request)';return null}
async function readRpm(){
 try{const r=await S.inn.cmd(0x3c,[0x01],2500);if(r.type===0xda&&r.d.length>=2)return {rpm:r.d[0]|r.d[1]<<8,src:'dongle 3C 01'}}catch(e){}
 return {rpm:null,src:'not read'}}

// ---------- the reviewed tests ----------
const OEMV=d=>{const out=[];for(let i=0;i+10<=d.length;i+=10){const id=d[i]|d[i+1]<<8,v=new DataView(new Uint8Array(d.slice(i+2,i+10)).buffer).getFloat64(0,true);out.push({id:'0x'+id.toString(16).toUpperCase().padStart(4,'0'),value:v})}return out};
const ascii=d=>d.map(x=>x>=32&&x<127?String.fromCharCode(x):'').join('').trim();
const STREAM=['0C','05','0D','0B','11','06','07','42'];
const PIDV={ '0C':b=>((b[0]<<8)|b[1])/4,'05':b=>Math.round((b[0]-40)*1.8+32),'0D':b=>Math.round(b[0]*0.621371),'0B':b=>b[0],'11':b=>Math.round(b[0]*100/255),
 '06':b=>+((b[0]-128)*100/128).toFixed(1),'07':b=>+((b[0]-128)*100/128).toFixed(1),'42':b=>((b[0]<<8)|b[1])/1000};
const PIDN={'0C':'rpm','05':'coolant_F','0D':'speed_mph','0B':'map_kPa','11':'throttle_pct','06':'stft_b1_pct','07':'ltft_b1_pct','42':'module_volts'};
async function baseline(t){
 const D=t.decoded,secs=window.__expBaseSecs||60;
 const v=await step(t,'3C 02 plug voltage',0x3c,[0x02],2500);if(v&&v.type===0xda&&v.d.length>=2)D.plug_volts_start=(v.d[0]|v.d[1]<<8)/1000;
 const rp=await step(t,'3C 01 dongle RPM',0x3c,[0x01],2500);if(rp&&rp.type===0xda&&rp.d.length>=2)D.dongle_rpm=rp.d[0]|rp.d[1]<<8;
 const got={};let frames=0;
 await step(t,'43 reset',0x43,[],4000);
 const r=await step(t,'42 stream list (8 proven PIDs)',0x42,[0x64,0x00,0x01,...STREAM.map(x=>parseInt(x,16))],4000);
 S.inn.onStream=d=>{if(d.length<2)return;frames++;const p=d[1].toString(16).toUpperCase().padStart(2,'0');const f=PIDV[p];if(!f)return;(got[p]=got[p]||[]).push(f(d.slice(2)))};
 const st=await step(t,'46 01 start stream',0x46,[0x01],4000,{want:0x47});
 if(st&&!S.stop){const end=now()+secs*1000;S.step={t0:now(),rx:[],ms:secs*1000,label:'Baseline stream ('+secs+' s)'};while(now()<end&&!S.stop&&!S.unstable&&S.inn)await sleep(250);S.step=null}
 S.inn.onStream=null;
 await step(t,'46 00 stop stream',0x46,[0x00],4000,{want:0x47});await step(t,'43 reset',0x43,[],4000);
 const v2=await step(t,'3C 02 plug voltage',0x3c,[0x02],2500);if(v2&&v2.type===0xda&&v2.d.length>=2)D.plug_volts_end=(v2.d[0]|v2.d[1]<<8)/1000;
 D.stream_frames=frames;D.seconds=secs;D.readings={};
 for(const p of STREAM){const a=got[p]||[];D.readings[PIDN[p]]=a.length?{n:a.length,min:Math.min(...a),max:Math.max(...a),last:a[a.length-1]}:{n:0}}
 const ok=STREAM.filter(p=>(got[p]||[]).length).length;t.key=st;
 t.cls=ok?'answered':'stopped';t.why=ok?ok+' of 8 stream sensors answered, '+frames+' frames in '+secs+' s':'The proven stream sent nothing: the dongle is not responding normally';
 if(!ok)S.unstable='Baseline stream got no data'}
async function hwid(t){const v=await step(t,'E1 versions',0xe1,[],5000);
 if(v&&v.type===0xda){const f=i=>ascii(v.d.slice(i*16,i*16+16));S.fw={bootloader:f(0),firmware:f(1),database:f(2)};t.decoded.versions=S.fw}
 const p=await step(t,'E7 product id',0xe7,[],5000);if(p&&p.type===0xda)t.decoded.product_id=H(p.d);t.key=v}
const TESTS={
 H:{name:'Hardware identity (E1 versions, E7 product id)',pre:[],run:hwid},
 B0:{name:'Baseline before: proven live stream 60 s + plug voltage',pre:['I1'],note:'Same stream DakotaScan uses on your truck. Proves the dongle is working normally before the experiments.',run:baseline},
 B1:{name:'Baseline after: proven live stream 60 s + plug voltage',pre:[],note:'If this fails while the first baseline worked, the experiments left the dongle in a bad state.',run:baseline},
 I1:{name:'Hello in RS2 order (E1, 47, 48, 40, 41)',pre:[],async run(t){
  const v=await step(t,'E1 versions',0xe1,[],5000);
  if(v&&v.type===0xda){const f=i=>ascii(v.d.slice(i*16,i*16+16));S.fw={bootloader:f(0),firmware:f(1),database:f(2)};t.decoded.versions=S.fw}
  await step(t,'47 hello start',0x47,[],4000);
  await step(t,'48 hello finish',0x48,[],12000);
  const r=await step(t,'40 VIN',0x40,[],6000);
  if(r&&r.type===0xda){const vin=ascii(r.d).replace(/[^A-Z0-9]/g,'');if(vin.length>=11){S.vin=vin;S.inn.vin=vin;t.decoded.vin='read, '+vin.length+' characters (masked)'}}
  const p=await step(t,'41 PID list',0x41,[],8000);
  if(p&&p.type===0xda)t.decoded.pids=p.d.map(h2).join(' ');
  t.key=v;if(v&&v.type===0xda){S.init.I1=Date.now()}}},
 I2:{name:'Stop stream, reset single read (46 00, 43)',pre:[],async run(t){
  await step(t,'46 00 stop stream',0x46,[0x00],4000,{want:0x47});const r=await step(t,'43 reset',0x43,[],4000);t.key=r;if(r)S.init.I2=Date.now()}},
 I3:{name:'Speed check, must be 0 (43, 42 speed, 45, 43)',pre:[],async run(t){
  await step(t,'43 reset',0x43,[],4000);await step(t,'42 speed request',0x42,[0x32,0x00,0x00,0x0d],4000);
  const r=await step(t,'45 read',0x45,[],4000,{want:0x46});await step(t,'43 reset',0x43,[],4000);t.key=r;
  if(r&&r.type===0xda){const i=r.d.indexOf(0x0d);const v=i>=0?r.d[i+1]:undefined;t.decoded.speed_kmh=v;t.init.speed_kmh=v;
   if(v===0)S.init.I3=Date.now();else{t.cls='stopped';t.why=v===undefined?'Speed reply could not be read':'Truck is moving ('+v+' km/h). Park first.';S.stop=true}}
  else{t.cls='stopped';t.why='No speed answer, so the parked check failed';S.stop=true}}},
 I4:{name:'Re-discovery after "not ready" (47, wait 2 s, 48)',pre:[],async run(t){
  await step(t,'47 re-discovery start',0x47,[],4000);await sleep(2000);const r=await step(t,'48 re-discovery finish',0x48,[],120000,{retries:1});t.key=r;if(r)S.init.I4=Date.now()}},
 T1:{name:'Mode 06 raw, per-cylinder misfire (AD 05)',pre:['I1','I2'],note:'Up to 120 s per try, 2 retries. Firmware 01.05.22 is below RS2\'s 01.06.03 gate; only the truck can tell us the answer.',async run(t){
  const r=await step(t,'05 Mode 06',0x05,[],120000,{retries:2});t.key=r;
  if(r&&r.type===0xda){const m=O.parseMode06(r.d);t.decoded.records=m.length;
   if(m.length){t.decoded.misfire=m.filter(x=>x.mid>=0xa2&&x.mid<=0xa9).map(x=>({cylinder:x.mid-0xa1,tid:h2(x.tid),uas:h2(x.uas),value:x.scaled,confirmed_format:x.confirmed}));
    t.decoded.all=m.map(x=>({mid:h2(x.mid),name:O.MID_NAME(x.mid),tid:h2(x.tid),uas:h2(x.uas),value:x.scaled,min:x.smin,max:x.smax,unit:x.unit,pass:x.pass,raw:x.raw}))}
   else t.decoded.parse='Reply did not parse as J1979 Mode 06 records; raw bytes kept'}}},
 T2:{name:'O2 sensor bank check (AD 41)',pre:['I1'],async run(t){
  const r=await step(t,'41 PID list',0x41,[],8000);t.key=r;if(r&&r.type===0xda){S.init.T2=Date.now();t.decoded.has13=r.d.includes(0x13);t.decoded.has1D=r.d.includes(0x1d);t.decoded.o2pid=t.decoded.has13?'13':t.decoded.has1D?'1D':'13 (default)'}}},
 T3:{name:'Mode 05 raw, O2 sensor tests (AD 04)',pre:['I1','I2','T2'],note:'30 s per try, 2 retries. On CAN trucks Mode 05 is normally refused.',async run(t){
  const r=await step(t,'04 Mode 05',0x04,[],30000,{retries:2});t.key=r;if(r&&r.type===0xda)t.decoded.bytes=r.d.length}},
 T4:{name:'OEM all-items list (61 01), then read each item',pre:['I1','I2','I3'],note:'One shot, 90 s. RS2 never sends this to this dongle model, so a refusal is likely.',async run(t){
  const r=await step(t,'61 01 all items',0x61,[0x01],90000);t.key=r;
  if(r&&r.type===0xda){const ids=[];for(let i=0;i+1<r.d.length;i+=2){const id=r.d[i]|r.d[i+1]<<8;if(id)ids.push(id)}t.decoded.ids=ids.map(x=>'0x'+x.toString(16).toUpperCase().padStart(4,'0'));
   if(!ids.length){t.cls='unsupported';t.why='Positive answer with no items (00 00)'}
   t.decoded.values=[];for(const id of ids.slice(0,64)){if(S.stop)break;const g=await step(t,'62 item 0x'+id.toString(16),0x62,[id&255,id>>8],10000);
    if(g&&g.type===0xda)t.decoded.values.push(...OEMV(g.d));else t.decoded.values.push({id:'0x'+id.toString(16),result:classify(g).why})}}}},
 T5:{name:'Transmission temp after full init (61 2B 04, then 62)',pre:['I1','I2','I3'],note:'Run with the engine running. Do it again when the trans is warm.',async run(t){
  const ask=()=>step(t,'61 item 0x042B trans temp',0x61,[0x2b,0x04],60000,{retries:2,notReadyWait:[1000,3000]});
  let r=await ask();
  if(r&&r.type===0xdd&&r.d[0]===0xc2&&r.d[1]===0x06&&!S.stop){t.notes.push('Still not ready after 1 s and 3 s waits: running re-discovery (I4), then one more try');await TESTS.I4.run(t);r=await step(t,'61 item 0x042B (after re-discovery)',0x61,[0x2b,0x04],60000)}
  t.key=r;if(!r||r.type!==0xda)return;
  const ref=r.d[0]|r.d[1]<<8;t.decoded.reference=H(r.d.slice(0,2));
  if(!ref){t.cls='unsupported';t.why='Positive 00 00 answer: the dongle says this item is not available';return}
  let g=await step(t,'62 read trans temp',0x62,[r.d[0],r.d[1]],40000,{retries:2,notReadyWait:[1000,3000]});
  t.key=g;if(g&&g.type===0xda){const v=OEMV(g.d);t.decoded.values=v;if(v.length&&v.every(x=>x.value===0))t.notes.push('All readings are zero: possible valid data, needs validation');if(v[0]){t.decoded.reading=v[0].value+' (units as the dongle reports them; confirm against the dash or an IR thermometer)'}}
  else if(g&&g.type===0xdd&&g.d[1]===0x02)t.notes.push('C2 02 after a full init. Logged as "no vehicle data", not as "unsupported".')}},
 T10:{name:'OEM tire pressure (61 2F 04, then 62)',pre:['I1','I2','I3'],note:'Dec 12: about 10 s of busy signals, then no answer. Waits up to 60 s this time.',async run(t){
  let r=await step(t,'61 item 0x042F tire pressure',0x61,[0x2f,0x04],60000,{retries:1,notReadyWait:[1000,3000]});t.key=r;if(!r||r.type!==0xda)return;
  const ref=r.d[0]|r.d[1]<<8;t.decoded.reference=H(r.d.slice(0,2));
  if(!ref){t.cls='unsupported';t.why='Positive 00 00 answer: the dongle says this item is not available (RS2 reads this as N/A)';return}
  const g=await step(t,'62 read tire pressure',0x62,[r.d[0],r.d[1]],40000,{retries:2,notReadyWait:[1000,3000]});t.key=g;
  if(g&&g.type===0xda){t.decoded.values=OEMV(g.d);if(t.decoded.values.length&&t.decoded.values.every(x=>x.value===0))t.notes.push('All readings are zero: possible valid data, needs checking against a gauge')}}},
 T6:{name:'IM readiness (AD 4B)',pre:['I1'],async run(t){const r=await step(t,'4B readiness',0x4b,[],8000);t.key=r;if(r&&r.type===0xda)t.decoded.bytes=r.d.length}},
 T7:{name:'Vehicle data buffer, about 2.5 KB (AD 01)',pre:['I1'],note:'Raw bytes saved for offline decoding.',async run(t){const r=await step(t,'01 vehicle buffer',0x01,[],60000,{retries:1});t.key=r;if(r&&r.type===0xda)t.decoded.bytes=r.d.length}},
 T8:{name:'Stored vehicle profiles in the dongle (AD 4A 06 00)',pre:['I1'],note:'Contains the VIN; it is masked on screen and in the download.',async run(t){const r=await step(t,'4A 06 00 profiles',0x4a,[0x06,0x00],8000);t.key=r;if(r&&r.type===0xda){t.decoded.bytes=r.d.length;t.decoded.text=ascii(maskBytes(r.d).a)}}},
 T9:{name:'Freeze frame and code counts (AD 03, AD 3F)',pre:['I1'],async run(t){const a=await step(t,'03 freeze frame',0x03,[],8000);const b=await step(t,'3F code counts',0x3f,[],8000);t.key=b||a;if(b&&b.type===0xda)t.decoded.code_counts=H(b.d);if(a&&a.type===0xda)t.decoded.freeze_frame_bytes=a.d.length}},
};
window.__expTests=TESTS;

const PHASES={
 A:{name:'Key ON, engine OFF',rpm:'off',list:['H','I1','B0','T9','T6','T8','T7','T10']},
 B:{name:'Engine running, parked (cold is fine)',rpm:'on',list:['I2','I3','T5','T4']},
 C:{name:'Warm engine, after a 15-20 minute drive, parked and running',rpm:'on',list:['I1','I2','T5','T1','T10','B1','H'],after:{T1:['T2','T3']}},
};

// ---------- runner ----------
async function runTest(id,phase){
 const def=TESTS[id];const fresh=['I2','I3'];
 for(const p of def.pre){if(S.stop||S.unstable)return null;if(fresh.includes(p)||!S.init[p]){const r=await runOne(p,phase,'needed before '+id);if(!r||r.cls==='stopped'||(p==='I1'&&r.cls!=='answered')){return null}}}
 if(S.stop||S.unstable)return null;
 return runOne(id,phase)}
async function runOne(id,phase,why){
 const def=TESTS[id];if(!S.inn){log('Not connected');return null}
 const t={id,name:def.name,phase:phase?PHASES[phase].name:'single test',reason:why||'',started:locTime(Date.now()),t0:now(),steps:[],frames:[],keepalive:0,decoded:{},notes:[],
  init:{ken_says:phase?PHASES[phase].name:'single test (state not stated)',done_this_connection:Object.keys(S.init).filter(k=>S.init[k]),stream:'off (this page never starts a stream)',firmware:S.fw&&S.fw.firmware||'not read yet'}};
 S.cur=t;drawProg(id);
 const bad0=S.inn.bad||0;
 if(!S.unstable)await linkCheck(t);
 if(S.unstable){t.cls='stopped';t.why='Link unstable: '+S.unstable;finish(t);return t}
 try{await def.run(t)}catch(e){t.notes.push('Error: '+e.message);if(/Blocked/.test(e.message)){t.cls='stopped';t.why=e.message}}
 if((S.inn&&S.inn.bad||0)>bad0){S.unstable='A damaged reply (bad checksum or length) during '+id}
 if(!t.cls){const k=t.key===undefined?{cls:'inconclusive',why:'no request was answered'}:classify(t.key);t.cls=k.cls;t.why=k.why}
 if(/timeout/.test(t.why||'')){S.toRow=(S.toRow||0)+1;if(S.toRow>=3)S.unstable='Three tests in a row timed out'}else S.toRow=0;
 finish(t);return t}
function finish(t){t.elapsed_ms=Math.round(now()-t.t0);delete t.key;S.cur=null;
 for(const s of t.steps){if(s.reply){s.reply_hex=MH(s.reply.d);s.reply_kind=s.reply.type===0xda?'DA':'DD'}delete s.reply;for(const a of s.attempts)a.rx=a.rx.map(x=>({ms:x.ms,hex:MH(x.b)}))}
 t.frames=t.frames.map(f=>({ms:f.ms,dir:f.dir,hex:MH(f.b)}));delete t.t0;
 t.decoded=JSON.parse(maskTxt(JSON.stringify(t.decoded)));
 S.results.push(t);save();log(t.id+' done: '+t.cls.toUpperCase()+' ('+t.why+'), '+(t.elapsed_ms/1000).toFixed(1)+' s, '+t.keepalive+' keep-alives');draw()}

async function runPhase(p){
 if(S.running||!S.inn)return;const ph=PHASES[p];S.running=true;S.stop=false;S.unstable='';S.phaseRun={p,i:0,n:ph.list.length};draw();
 log('=== '+ph.name+': starting ===');
 try{
  S.phaseLeft=ph.list.slice();
  const v=await linkCheck(null);
  if(v===null){log('Stopped: the dongle is not answering. Unplug it for 10 s, plug it back in, reconnect.');return}
  const rp=await readRpm();log('Before starting: '+v.toFixed(2)+' V, RPM '+(rp.rpm===null?'unknown':rp.rpm)+' ('+rp.src+')');
  S.phaseCheck={volts:v,rpm:rp.rpm,rpm_source:rp.src};
  if(ph.rpm==='off'&&rp.rpm!==null&&rp.rpm>300){log('Stopped: the engine is running. This phase needs key ON, engine OFF.');S.stopWhy='Engine running';return}
  if(ph.rpm==='on'&&rp.rpm!==null&&rp.rpm<400){log('Stopped: the engine does not seem to be running (RPM '+(rp.rpm===null?'unknown':rp.rpm)+'). Start it and try again.');S.stopWhy='Engine not running';return}
  if(rp.rpm===null)log('RPM could not be read, so the engine state was not checked. Going by the phase you picked.');
  const list=ph.list.slice();
  for(let i=0;i<list.length;i++){
   S.phaseLeft=list.slice(i);if(S.stop||S.unstable)break;S.phaseRun={p,i,n:list.length};drawProg(list[i]);
   const r=await runTest(list[i],p);S.phaseLeft=list.slice(i+1);
   if(r&&r.cls==='stopped')break;
   if(ph.after&&ph.after[list[i]]){if(r&&r.cls==='answered'){list.splice(i+1,0,...ph.after[list[i]]);S.phaseRun.n=list.length;log('T1 answered, so T2 and T3 are added')}else log('T1 did not answer with data, so T2 and T3 are skipped')}
   await sleep(1500);
  }
  S.phaseLeft=S.stop||S.unstable?S.phaseLeft:[];
 }finally{
  if(S.stop||S.unstable){const left=S.phaseLeft||[];for(const id of left){S.results.push({id,name:TESTS[id].name,phase:ph.name,started:locTime(Date.now()),cls:'not run',why:'not run (stopped'+(S.unstable?': '+S.unstable:'')+')',elapsed_ms:0,keepalive:0,steps:[],frames:[],decoded:{},notes:[],init:{}})}save();if(S.unstable)setTimeout(()=>{$('dlCard').scrollIntoView({behavior:'smooth'});$('dlCard').classList.add('warn')},300)}
  S.running=false;const why=S.unstable?'Stopped: link unstable ('+S.unstable+'). Unplug the dongle 10 s, reconnect, then rerun the phase.':S.stop?'Stopped.':'Finished.';
  log('=== '+ph.name+': '+why+' ===');S.phaseRun=null;S.stop=false;draw();chime()}}
async function runSingle(id){if(S.running||!S.inn)return;S.running=true;S.stop=false;try{await runTest(id,null)}finally{S.running=false;S.stop=false;draw()}}

function chime(){try{const a=new AudioContext(),o=a.createOscillator(),g=a.createGain();o.connect(g);g.connect(a.destination);o.frequency.value=880;g.gain.value=.08;o.start();setTimeout(()=>{o.stop();a.close()},250)}catch(e){}if(navigator.vibrate)navigator.vibrate(200)}

// ---------- export ----------
function report(){
 const L=[];const by={};for(const r of S.results)by[r.id]=r;
 L.push('Maddox experiments, '+VER);L.push('Exported '+locTime(Date.now())+' ('+Intl.DateTimeFormat().resolvedOptions().timeZone+')');
 if(S.hw)L.push('Adapter: '+S.hw.ble_name+', service '+S.hw.service);if(S.fw)L.push('Dongle: bootloader '+S.fw.bootloader+', firmware '+S.fw.firmware+(S.fw.database?', database '+S.fw.database:''));
 L.push('Result classes: answered = real data or OK; unsupported = C2 04 or a positive 00 00 only; inconclusive = timeout, C2 06, C2 02, C2 00, C2 05; rejected = C2 03 (check the request format); not run = skipped after a stop; all-zero readings need validation; stopped = safety stop.');
 for(const r of S.results)L.push(r.started+'  '+r.id+'  '+r.name+'  ['+r.phase+']  '+r.cls.toUpperCase()+': '+r.why+'  ('+(r.elapsed_ms/1000).toFixed(1)+' s, '+r.keepalive+' keep-alives)');
 return L}
const fname=ext=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return 'dakota-maddox-experiments-'+d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'-'+p(d.getHours())+p(d.getMinutes())+'.'+ext};
function dl(name,text,type){const u=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),5000);log('Downloaded '+name)}
function exportAll(){const o=exportData();dl(fname('json'),JSON.stringify(o,null,1),'application/json');return o}
function exportData(){const d=new Date();
 const out={page:'DakotaScan Maddox experiments',version:VER,exported_local:locTime(d),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,
  summary:report(),hardware:S.hw||null,dongle_versions:S.fw,vin:'masked',phase_check:S.phaseCheck||null,
  link:{checks:S.link.checks,failed:S.link.fails,unstable:S.unstable||null,checksum_errors:S.inn?S.inn.bad||0:null,latency:S.inn?S.inn.stat:null},
  safety:{allowed_packets:Object.keys(ALLOW).map(k=>({cmd_data:k,purpose:ALLOW[k]})).concat([{cmd_data:'62:<2-byte ref from the dongle>',purpose:'read an OEM item the dongle offered'}]),
   never_sent:'Mode 08 (AD 06), erase, actuator, programming, firmware, mode-switch and tunnel commands are not on the list and are refused before Bluetooth.'},
  results:S.results,timeline:S.timeline.map(f=>({ms:f.t,dir:f.dir,hex:MH(f.b)})),log:S.log};
 return out}
window.__expExport=()=>{const o=exportAll();return o};

// ---------- UI ----------
const PILL={answered:'good',unsupported:'bad',inconclusive:'watch',rejected:'watch',stopped:'bad','not run':''};
function last(id){for(let i=S.results.length-1;i>=0;i--)if(S.results[i].id===id)return S.results[i];return null}
function testRow(id){const d=TESTS[id],r=last(id);
 return '<div class="xrow"><div><b>'+id+'</b> '+d.name+(d.note?'<div class="note" style="margin:2px 0 0">'+d.note+'</div>':'')+(r?'<div class="xres"><span class="pill '+PILL[r.cls]+'">'+r.cls+'</span> '+esc(r.why)+' · '+(r.elapsed_ms/1000).toFixed(1)+' s · '+r.started+'</div>':'')+'</div><button data-one="'+id+'"'+(S.inn&&!S.running?'':' disabled')+'>Run '+id+'</button></div>'}
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
function draw(){
 for(const p of Object.keys(PHASES)){const el=$('ph'+p);if(!el)continue;const ph=PHASES[p];
  el.querySelector('.list').innerHTML=ph.list.concat(ph.after?Object.values(ph.after).flat():[]).filter((x,i,a)=>a.indexOf(x)===i).map(testRow).join('');
  el.querySelector('.runph').disabled=!S.inn||S.running}
 $('other').innerHTML=['H','B0','B1','I4','T2','T3'].map(testRow).join('');
 $('stopBtn').disabled=!S.running;$('connBtn').disabled=!!S.tr;$('discBtn').disabled=!S.tr;
 $('fw').textContent=S.fw?'Dongle firmware '+S.fw.firmware+', bootloader '+S.fw.bootloader:'';
 const rs=S.results.slice().reverse();
 $('results').innerHTML=rs.length?rs.map(r=>'<details><summary><span class="pill '+PILL[r.cls]+'">'+r.cls+'</span> <b>'+r.id+'</b> '+esc(r.name)+' · '+r.started+'</summary><pre class="xpre">'+esc(maskTxt(JSON.stringify({why:r.why,elapsed_s:r.elapsed_ms/1000,keepalives:r.keepalive,decoded:r.decoded,notes:r.notes,init:r.init,steps:r.steps.map(s=>({label:s.label,tx:s.tx,reply:s.reply_kind?(s.reply_kind+' '+s.reply_hex.slice(0,600)):'none',attempts:s.attempts.map(a=>({n:a.n,ms:a.elapsed_ms,result:a.why}))}))},null,1)))+'</pre></details>').join(''):'<p class="note">No results yet.</p>';
 $('count').textContent=S.results.length+' result'+(S.results.length===1?'':'s')+' saved in this browser';
 drawProg()}
function drawProg(id){const pr=$('prog');
 if(!S.running){pr.hidden=true;return}pr.hidden=false;
 const ph=S.phaseRun;$('progTxt').textContent=(ph?PHASES[ph.p].name+': step '+(ph.i+1)+' of '+ph.n+' · ':'')+(id?id+' '+TESTS[id].name:(S.cur?S.cur.id+' '+S.cur.name:''));
 $('bar').style.width=ph?Math.round(100*ph.i/ph.n)+'%':'50%';drawWait()}
function drawWait(){const el=$('wait');if(!el)return;if(!S.step){el.textContent=S.stop?'Stopping after the current request…':'';return}
 const s=(now()-S.step.t0)/1000;el.textContent=S.step.label+': waiting '+s.toFixed(0)+' s of '+(S.step.ms/1000)+' s'+(S.cur&&S.cur.keepalive?' · dongle busy signals: '+S.cur.keepalive:'')+(S.stop?' · will stop after this':'')}
setInterval(drawWait,1000);

document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
 if(b.dataset.one)runSingle(b.dataset.one);
 if(b.dataset.ph)runPhase(b.dataset.ph);
 if(b.id==='connBtn')connect();if(b.id==='discBtn')disconnect();
 if(b.id==='stopBtn'){S.stop=true;drawWait();log('Stop asked. The current request finishes or times out first.')}
 if(b.id==='dlBtn')exportAll();if(b.id==='txtBtn')exportText();
 if(b.id==='clrBtn'){if(b.dataset.sure){S.results=[];save();draw();b.textContent='Clear saved results';delete b.dataset.sure}else{b.dataset.sure=1;b.textContent='Tap again to clear'}}
});
window.addEventListener('beforeunload',e=>{if(S.running){e.preventDefault();e.returnValue=''}});
try{navigator.wakeLock&&navigator.wakeLock.request('screen').catch(()=>{})}catch(e){}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)try{navigator.wakeLock.request('screen').catch(()=>{})}catch(e){};if(document.hidden&&S.running)log('Page hidden while a test runs: keep the screen on')});
draw();log('Experiments page ready ('+VER+'). Saved results: '+S.results.length);
})();
