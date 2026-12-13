// Maddox experiments page. Separate from the normal DakotaScan page.
// It reuses the proven pieces from obd.js: the Bluetooth link (OBD.BLE) and the Innova protocol class (OBD.INN:
// framing, checksums, keep-alive handling, one-request-at-a-time queue). Nothing here writes to the truck or the dongle's flash.
// Every packet this page can send is on the fixed list below; anything else is refused before it reaches Bluetooth.
(()=>{
const O=window.OBD,$=id=>document.getElementById(id);
const VER='exp-2.1 (built on DakotaScan v30; engine state confirmed by RPM or by Ken, uninterrupted warm-up watch, engine start time)';
const h2=b=>b.toString(16).padStart(2,'0').toUpperCase();
const H=a=>Array.from(a||[],h2).join(' ');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const now=()=>performance.now();
const locTime=d=>new Date(d).toLocaleString([], {hour12:true});

// ---------- the only packets this page may send ----------
// key = command + data. 62 is allowed only with a 2-byte item reference that the dongle itself returned.
const ALLOW=window.EXP_PACKETS,allowed=window.EXP_ALLOWED;
window.__expAllowed=allowed;window.__expSend=(c,d)=>S.inn.cmd(c,d,1000);window.__expBusy=()=>S.running;

// ---------- state ----------
const S={tr:null,inn:null,t0:now(),timeline:[],log:[],results:load(),init:{},running:false,stop:false,cur:null,vin:'',fw:null,
 link:{checks:0,fails:0,consec:0},unstable:'',startedAt:Date.now(),refs:new Set(),blocked:[],late:[],malformed:0};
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
// Three separate questions per reply: did the dongle answer at all (transport), is the reply well formed for this request
// (validity), and does it establish a diagnostic capability (capability, set per test, never by the transport alone).
// Only C2 04, or a positive 00 00 reference to 61, counts as "not supported". Timeouts and C2 00/02/05/06 are inconclusive.
const C2=c=>({0x00:'no protocol (not talking to the vehicle yet)',0x02:'no vehicle data',0x03:'invalid parameter',0x04:'not supported',0x05:'general error',0x06:'process not ready',0x07:'upgrade write fail'})[c]||'unknown code';
function classify(r,valid){
 if(!r)return {cls:'inconclusive',why:'no answer before the time limit (timeout)'};
 if(r.type===0xda){
  if(!r.d||!r.d.length)return {cls:'malformed',why:'empty data reply'};
  if(valid){const v=valid(r.d);if(v!==true)return {cls:'malformed',why:'data reply failed the structure check: '+v}}
  return {cls:'valid',why:'data reply, structure checked'}}
 if(!r.d||r.d.length!==2)return {cls:'malformed',why:'status reply with '+(r.d?r.d.length:0)+' bytes (expected 2)'};
 if(r.d[0]===0xc1)return r.d[1]===0?{cls:'ok',why:'status OK (C1 00)'}:{cls:'malformed',why:'unknown status C1 '+h2(r.d[1])};
 if(r.d[0]===0xc2){const k=r.d[1];const why='C2 '+h2(k)+' = '+C2(k);
  if(k===0x04)return {cls:'unsupported',why:why+' (strong evidence against this request)'};
  if(k===0x03)return {cls:'rejected',why:why+' (check the request format; not proof the truck lacks it)'};
  if(k===0x06)return {cls:'inconclusive',why:why+' (investigate initialization)'};
  return {cls:'inconclusive',why}}
 return {cls:'malformed',why:'unknown status '+H(r.d)}}
window.__expClassify=classify;
// Structure checks for data replies.
const V={
 any:d=>d.length>=1||'empty',
 e1:d=>d.length>=32||'expected 2 or 3 fields of 16 bytes, got '+d.length,
 two:d=>d.length>=2||'expected at least 2 bytes, got '+d.length,
 ref:d=>d.length===2||'expected a 2-byte reference, got '+d.length+' bytes',
 list:d=>(d.length>=2&&d.length%2===0)||'expected pairs of bytes, got '+d.length,
 rec62:d=>(d.length>=10&&d.length%10===0)||'expected 10-byte records (id + 8-byte value), got '+d.length,
 speed:d=>(d.length===3&&d[0]===0x01&&d[1]===0x0d)||'expected 01 0D vv, got '+H(d)};
const isOk=st=>st&&st.result&&st.result.cls==='ok';
const isValid=st=>st&&st.result&&st.result.cls==='valid';

// ---------- link ----------
async function connect(){
 if(S.tr||S.running)return;setConn('Connecting…',false);
 const tr=new O.BLE();
 try{await tr.open(log)}catch(e){log('Stopped: '+e.message);setConn('Not connected',false);S.msg={b:'Could not connect ('+e.message+').',a:'Close RepairSolutions2 and any other DakotaScan tab, check the key is ON, then tap Connect and pick Dongle425.',kind:'bad'};draw();return}
 const inn=new O.INN(tr,log);
 // Incoming side: flag bytes that arrive outside a frame (malformed), then let INN reassemble as usual.
 const od=tr.onData;tr.onData=(s,b)=>{if(b&&b.length&&inn.rx.length===0&&b[0]!==0xda&&b[0]!==0xdd){S.malformed++;S.unstable=S.unstable||'Malformed data from the dongle (bytes outside a frame)';log('Malformed bytes from the dongle: '+H(b))}od(s,b)};
 // Outgoing side: the only door to Bluetooth. Every check runs before EVERY transmission.
 const wb=tr.writeBytes.bind(tr);
 tr.writeBytes=async b=>{b=Array.from(b);const c=b[1],d=b.slice(3,3+b[2]);
  let s=0;for(let i=0;i<b.length-1;i++)s+=b[i];
  const cleanup=c===0x43&&!d.length||c===0x46&&d.length===1&&d[0]===0x00;
  let why='';
  if((inn.bad||0)>0&&!S.unstable)S.unstable='A damaged reply (bad checksum or length)';
  if(b[0]!==0xad||b.length!==b[2]+4||(s&255)!==b[b.length-1])why='bad frame';
  else if(!allowed(c,d,S.refs))why=c===0x62?'62 reference not returned by a validated 61 reply on this connection':'not on the reviewed list';
  else if((S.unstable||S.stop)&&!(S.cleanup&&cleanup))why=S.unstable?'link unstable: '+S.unstable:'stop pressed';
  if(why){S.blocked.push({t:locTime(Date.now()),frame:'AD '+H(b.slice(1)),why});log('NOT SENT ('+why+'): AD '+H(b.slice(1)));throw new Error('Blocked: '+why)}
  rec('tx',b);return wb(b)};
 // Raw capture of every incoming frame, including DD C3 keep-alives, before INN handles it.
 const fr=inn.frame.bind(inn);inn.frame=f=>{rec('rx',f);fr(f)};
 tr.onClose=()=>{log('Bluetooth link dropped');S.unstable='Bluetooth link dropped';S.tr=null;S.inn=null;S.init={};S.refs=new Set();setConn('Not connected',false);draw()};
 S.hw={ble_name:tr.dev&&tr.dev.name||'',service:tr.rx&&tr.rx.service?tr.rx.service.uuid:'',notify:tr.rx&&tr.rx.uuid||'',write:tr.tx&&tr.tx.uuid||'',write_mode:tr.mode||'',linked_local:locTime(Date.now()),browser:navigator.userAgent};
 S.connectedAt=Date.now();S.tr=tr;S.inn=inn;S.init={};S.refs=new Set();S.unstable='';S.stop=false;S.malformed=0;S.link={checks:0,fails:0,consec:0};S.toRow=0;
 S.msg=null;setConn('Connected',true);log('Linked. No requests sent yet.');draw();
}
async function disconnect(){if(S.running){S.stop=true;return}S.watching=false;const t=S.tr;S.tr=null;S.inn=null;S.init={};S.refs=new Set();if(t)try{await t.close()}catch(e){}setConn('Not connected',false);draw()}
function setConn(t,on){$('connTxt').textContent=t;$('dot').classList.toggle('off',!on)}

function rec(dir,f){const t=now();const e={t:Math.round(t-S.t0),dir,b:Array.from(f)};S.timeline.push(e);if(S.timeline.length>6000)S.timeline.shift();
 if(S.cur){S.cur.frames.push({ms:Math.round(t-S.cur.t0),dir,b:e.b});if(dir==='rx'&&f[0]===0xdd&&f[1]===0xc3)S.cur.keepalive++}
 if(dir==='rx'){const c3=f[0]===0xdd&&f[1]===0xc3,strm=f[0]===0xda&&f[1]===0x46&&!(S.inn&&S.inn.w);
  const waiting=S.inn&&S.inn.w;
  if(S.step&&S.waiting)S.step.rx.push({ms:Math.round(t-S.step.t0),b:e.b});
  if(!waiting&&!c3&&!strm&&!S.streaming){S.late.push({t:locTime(Date.now()),hex:MH(f)});log('Unrequested or late reply (no request waiting): '+MH(f).slice(0,60))}}
 drawWait()}

// One request with retries. Retries only after a timeout (o.retries) or C2 06 (o.nrRetries, waits o.notReadyWait).
const TS=()=>window.__expTimeScale||1;
async function step(t,label,c,data,ms,o={}){
 const want=o.want===undefined?((c+1)&255):o.want,st={label,tx:'',timeout_ms:ms,attempts:[]};t.steps.push(st);
 const f=[0xad,c,data.length,...data];let sm=0;for(const x of f)sm+=x;f.push(sm&255);st.tx='AD '+H(f.slice(1));
 let r=null,to=0,nr=0;
 for(let a=0;;a++){
  if(S.stop||S.unstable||!S.inn){st.not_sent=S.unstable?'link unstable':S.stop?'stop pressed':'not connected';log('   '+label+' not sent ('+st.not_sent+')');break}
  const at={n:a+1,started_ms:Math.round(now()-t.t0),rx:[]};S.step={t0:now(),rx:at.rx,ms,label};S.waiting=true;drawWait();
  log('→ '+label+'  '+st.tx+(a?'  (retry '+a+')':''));
  r=null;try{r=await S.inn.cmd(c,data,ms>=30000?Math.round(ms*TS()):ms,want)}catch(e){at.error=e.message;if(/Blocked/.test(e.message))st.not_sent=e.message}
  S.waiting=false;at.elapsed_ms=Math.round(now()-S.step.t0);S.step=null;
  const k=classify(r,o.valid);at.cls=k.cls;at.why=k.why;if(r){at.reply_type=r.type===0xda?'DA (data)':'DD (status)';at.reply_len=r.d.length}
  if(a&&r&&at.elapsed_ms<50)at.note='Answered within 50 ms of a retry: this may be the late answer to the previous try';
  st.attempts.push(at);log('← '+label+': '+(st.not_sent?'not sent':k.why)+' after '+(at.elapsed_ms/1000).toFixed(1)+' s'+(r?' ('+r.d.length+' bytes)':''));
  if(st.not_sent)break;
  const notReady=r&&r.type===0xdd&&r.d.length===2&&r.d[0]===0xc2&&r.d[1]===0x06;
  if(r&&!notReady)break;
  let w;if(notReady){if(nr>=(o.nrRetries||0))break;w=(o.notReadyWait||[])[nr]||1000;nr++}else{if(to>=(o.retries||0))break;w=2000;to++}
  log('   waiting '+(w/1000)+' s before trying again');await sleep(w)}
 st.result=st.not_sent?{cls:'not sent',why:st.not_sent}:classify(r,o.valid);st.reply=r;return st}

// ---------- checks between tests ----------
async function linkCheck(t){
 // Plug voltage (AD 3C 02). Fast, read-only, proven on the truck. Two failures in a row = unstable link.
 for(let a=0;a<2;a++){if(S.stop||S.unstable||!S.inn)return null;S.link.checks++;
  try{const r=await S.inn.cmd(0x3c,[0x02],2500);if(r.type===0xda&&r.d.length>=2){S.link.consec=0;const v=(r.d[0]|r.d[1]<<8)/1000;if(t)t.init.volts=v;return v}}catch(e){if(/Blocked/.test(e.message))return null}
  S.link.fails++;S.link.consec++;await sleep(1000)}
 S.unstable=S.unstable||'Two link checks in a row got no answer (battery voltage request)';return null}
async function readRpm(){
 if(S.stop||S.unstable||!S.inn)return {rpm:null,src:'not read'};
 for(let a=0;a<2;a++){try{const r=await S.inn.cmd(0x3c,[0x01],2500);if(r.type===0xda&&r.d.length>=2)return {rpm:r.d[0]|r.d[1]<<8,src:'dongle 3C 01'}}catch(e){if(/Blocked/.test(e.message))return {rpm:null,src:'not read'}}await sleep(500)}
 // Fallback: the proven live stream (same packets as the baseline), RPM from PID 0C.
 let rpm=null;try{const a=await S.inn.cmd(0x43,[],4000);const l=await S.inn.cmd(0x42,[0x64,0x00,0x01,...STREAM.map(x=>parseInt(x,16))],4000);
  if(a.d[0]===0xc1&&l.d[0]===0xc1){S.inn.onStream=d=>{if(d.length>=4&&d[1]===0x0c)rpm=((d[2]<<8)|d[3])/4};S.streaming=true;await S.inn.cmd(0x46,[0x01],4000,0x47);
   const end=now()+5000;while(rpm===null&&now()<end)await sleep(100)}}catch(e){}
 finally{S.cleanup=true;try{if(S.streaming){await S.inn.cmd(0x46,[0x00],4000,0x47);await S.inn.cmd(0x43,[],4000)}}catch(e){}S.cleanup=false;S.streaming=false;if(S.inn)S.inn.onStream=null}
 return rpm===null?{rpm:null,src:'not read (3C 01 and stream PID 0C both failed)'}:{rpm:Math.round(rpm),src:'stream PID 0C (3C 01 did not answer)'}}
// Engine-state check used by the three buttons and single tests. Only RPM confirms the engine state. The dongle often does not
// answer 3C 01 before its hello; then plug voltage is recorded as a HINT only and Ken confirms on screen (ChatGPT review of 2.0:
// a running truck with a weak alternator can sit under 13 V, and a parked truck on a charger can sit above it). Unknown never passes.
async function plugVolts(){if(S.stop||S.unstable||!S.inn)return null;try{const r=await S.inn.cmd(0x3c,[0x02],2500);if(r.type===0xda&&r.d.length>=2)return (r.d[0]|r.d[1]<<8)/1000}catch(e){}return null}
const voltHint=v=>v===null?'no voltage reading':v>=13.4?v.toFixed(2)+' V at the plug suggests the engine is running (charging)':v<=13.0?v.toFixed(2)+' V at the plug suggests the engine is off':v.toFixed(2)+' V at the plug does not suggest either way';
function askEngine(hint){return new Promise(res=>{S.ask={hint,res};draw();chime()})}
async function engineCheck(need,where){
 if(!need)return {ok:true};
 const v=await plugVolts();const rp=await readRpm();
 if(v===null&&rp.rpm===null&&!S.unstable){S.unstable='The dongle did not answer the voltage or RPM request';S.phaseCheck={state:'unknown',decided_by:'nothing readable',rpm:null,rpm_source:rp.src,plug_volts:null,checked:locTime(Date.now()),for:where};return {ok:false,why:'The dongle did not answer.',act:'Unplug the dongle for 10 seconds, plug it back in, then tap Reconnect.'}}
 let state='unknown',by='',how='';
 if(rp.rpm!==null&&(rp.rpm>=400||rp.rpm<=300)){state=rp.rpm>=400?'running':'off';by='RPM '+rp.rpm+' ('+rp.src+')';how='measured RPM'}
 else{log('Engine check for '+where+': RPM not readable ('+rp.src+'). '+voltHint(v)+'. Asking Ken to confirm.');
  const a=await askEngine(voltHint(v));
  if(a===null){S.phaseCheck={state:'unknown',decided_by:'not confirmed',rpm:rp.rpm,rpm_source:rp.src,plug_volts:v,voltage_hint:voltHint(v),checked:locTime(Date.now()),for:where};return {ok:false,why:'The engine state was not confirmed.',act:'Tap '+(need==='off'?'1':'the button')+' again and answer the question.'}}
  state=a;how='confirmed by Ken on screen (RPM not readable)';by='Ken confirmed: engine '+a+'; '+voltHint(v)}
 S.manual=how.startsWith('confirmed')?{state,at:Date.now(),volts:v}:null;
 S.phaseCheck={state,decided_by:by,how,rpm:rp.rpm,rpm_source:rp.src,plug_volts:v,voltage_hint:voltHint(v),checked:locTime(Date.now()),for:where};
 log('Engine check for '+where+': '+state+' ('+by+')');
 if(need==='off'&&state==='running')return {ok:false,why:'The engine is running ('+by+'). Button 1 needs key ON, engine OFF.',act:'Turn the engine off, leave the key ON, and tap 1 again. Or skip it and tap 2.'};
 if(need==='on'&&state==='off')return {ok:false,why:'The engine is not running ('+by+').',act:'Start the engine, leave it in Park with the parking brake on, then tap again.'};
 return {ok:true,rpm:rp.rpm,volts:v,state,by}}

// ---------- the reviewed tests ----------
const OEMV=d=>{const out=[];for(let i=0;i+10<=d.length;i+=10){const id=d[i]|d[i+1]<<8,v=new DataView(new Uint8Array(d.slice(i+2,i+10)).buffer).getFloat64(0,true);out.push({id:'0x'+id.toString(16).toUpperCase().padStart(4,'0'),value:v})}return out};
const ascii=d=>d.map(x=>x>=32&&x<127?String.fromCharCode(x):'').join('').trim();
const STREAM=['0C','05','0D','0B','11','06','07','42'];
const PIDV={ '0C':b=>((b[0]<<8)|b[1])/4,'05':b=>Math.round((b[0]-40)*1.8+32),'0D':b=>Math.round(b[0]*0.621371),'0B':b=>b[0],'11':b=>Math.round(b[0]*100/255),
 '06':b=>+((b[0]-128)*100/128).toFixed(1),'07':b=>+((b[0]-128)*100/128).toFixed(1),'42':b=>((b[0]<<8)|b[1])/1000};
const PIDN={'0C':'rpm','05':'coolant_F','0D':'speed_mph','0B':'map_kPa','11':'throttle_pct','06':'stft_b1_pct','07':'ltft_b1_pct','42':'module_volts'};
const res=(t,cls,why,cap)=>{t.cls=cls;t.why=why;if(cap)t.capability=cap};
async function baseline(t,secsIn){
 const D=t.decoded,secs=secsIn||window.__expBaseSecs||60;
 const v=await step(t,'3C 02 plug voltage',0x3c,[0x02],2500,{valid:V.two});if(isValid(v))D.plug_volts_start=(v.reply.d[0]|v.reply.d[1]<<8)/1000;
 const rp=await step(t,'3C 01 dongle RPM',0x3c,[0x01],2500,{valid:V.two});if(isValid(rp))D.dongle_rpm=rp.reply.d[0]|rp.reply.d[1]<<8;
 const got={};let frames=0;
 const a=await step(t,'43 reset',0x43,[],4000);
 const l=await step(t,'42 stream list (8 proven PIDs)',0x42,[0x64,0x00,0x01,...STREAM.map(x=>parseInt(x,16))],4000);
 let st=null;
 if(isOk(a)&&isOk(l)){
  S.inn.onStream=d=>{if(d.length<2)return;frames++;const p=d[1].toString(16).toUpperCase().padStart(2,'0');const f=PIDV[p];if(!f)return;(got[p]=got[p]||[]).push(f(d.slice(2)))};
  S.streaming=true;st=await step(t,'46 01 start stream',0x46,[0x01],4000,{want:0x47});
  if(isOk(st)){const end=now()+secs*1000;S.step={t0:now(),rx:[],ms:secs*1000,label:'Baseline stream ('+secs+' s)'};while(now()<end&&!S.stop&&!S.unstable&&S.inn)await sleep(250);S.step=null}
  // Stream cleanup: the only requests allowed after a stop.
  S.cleanup=true;try{await step2(t,'46 00 stop stream',0x46,[0x00],4000,0x47);await step2(t,'43 reset',0x43,[],4000)}finally{S.cleanup=false;S.streaming=false;if(S.inn)S.inn.onStream=null}}
 const v2=await step(t,'3C 02 plug voltage',0x3c,[0x02],2500,{valid:V.two});if(isValid(v2))D.plug_volts_end=(v2.reply.d[0]|v2.reply.d[1]<<8)/1000;
 D.stream_frames=frames;D.seconds=secs;D.readings={};
 for(const p of STREAM){const x=got[p]||[];D.readings[PIDN[p]]=x.length?{n:x.length,min:Math.min(...x),max:Math.max(...x),last:x[x.length-1]}:{n:0}}
 const ok=STREAM.filter(p=>(got[p]||[]).length).length;
 if(ok===8)res(t,'valid','8 of 8 stream sensors answered, '+frames+' frames in '+secs+' s','dongle working normally');
 else if(ok)res(t,'partial',ok+' of 8 stream sensors answered, '+frames+' frames in '+secs+' s: partial coverage, not normal full communication','partial');
 else if(S.stop)res(t,'stopped','Stopped before the stream ran');
 else{res(t,'stopped','The proven stream sent nothing: the dongle is not responding normally');S.unstable=S.unstable||'Baseline stream got no data'}}
// Cleanup sends bypass the stop flag (only 46 00 and 43; the guard enforces that).
async function step2(t,label,c,data,ms,want){const keep=S.stop,keepU=S.unstable;S.stop=false;S.unstable='';try{return await step(t,label+' (cleanup)',c,data,ms,{want})}finally{S.stop=keep;S.unstable=keepU||S.unstable}}
async function hwid(t){const v=await step(t,'E1 versions',0xe1,[],5000,{valid:V.e1});
 if(isValid(v)){const d=v.reply.d,f=i=>ascii(d.slice(i*16,i*16+16));S.fw={bootloader:f(0),firmware:f(1),database:f(2)};t.decoded.versions=S.fw}
 const p=await step(t,'E7 product id',0xe7,[],5000,{valid:V.two});if(isValid(p))t.decoded.product_id=H(p.reply.d);
 if(isValid(v)&&isValid(p))res(t,'valid','E1 and E7 both answered with the expected structure');else res(t,(v.result||{}).cls||'inconclusive','E1: '+(v.result||{}).why+'; E7: '+(p.result||{}).why)}
// OEM item read: 61 [id], validate a 2-byte reference, register it for this connection, then 62 [ref].
async function oemItem(t,id,lbl){
 const ask=(x)=>step(t,'61 item 0x'+id.toString(16).toUpperCase().padStart(4,'0')+' '+lbl+(x||''),0x61,[id&255,id>>8],60000,{valid:V.ref,retries:1,nrRetries:2,notReadyWait:[1000,3000]});
 let a=await ask();
 if(a.result.cls==='inconclusive'&&/C2 06/.test(a.result.why)&&!S.stop&&!S.unstable){t.notes.push('Still not ready after 1 s and 3 s waits: running re-discovery (I4), then one more try');const ok=await reDiscover(t);if(ok)a=await step(t,'61 item (after re-discovery)',0x61,[id&255,id>>8],60000,{valid:V.ref})}
 if(!isValid(a)){res(t,a.result.cls==='valid'?'inconclusive':a.result.cls,a.result.why,a.result.cls==='unsupported'?'strong evidence against':'not established');return null}
 const d=a.reply.d,ref=d[0]|d[1]<<8;t.decoded.reference=H(d);
 if(!ref){res(t,'unsupported','Positive 00 00 answer: the dongle says this item is not available (RS2 reads this as N/A)','strong evidence against (dongle says N/A)');return null}
 S.refs.add(H(d));
 const g=await step(t,'62 read reference '+H(d),0x62,[d[0],d[1]],40000,{valid:V.rec62,retries:1,nrRetries:2,notReadyWait:[1000,3000]});
 if(!isValid(g)){res(t,g.result.cls,g.result.why,'not established');if(/C2 02/.test(g.result.why))t.notes.push('C2 02 after a full init: logged as "no vehicle data", not as "unsupported".');return null}
 const vals=OEMV(g.reply.d);const refHex=ref.toString(16).padStart(4,'0');
 const good=vals.filter(x=>x.id.slice(2).toLowerCase()===refHex&&Number.isFinite(x.value));
 t.decoded.records=vals.map((x,k)=>({...x,raw:H(g.reply.d.slice(k*10,k*10+10)),id_matches_reference:x.id.slice(2).toLowerCase()===(ref.toString(16).padStart(4,'0'))}));
 if(!good.length){res(t,'malformed','62 returned '+vals.length+' record(s), none with the requested reference and a finite value','not established');return null}
 if(good.every(x=>x.value===0))t.notes.push('All readings are zero: possible valid data, needs validation');
 res(t,'valid','62 returned a record for reference '+H(d)+' with a finite value','value returned; meaning not yet confirmed');return good}
async function reDiscover(t){freshDiscovery('re-discovery inside '+t.id);delete S.init.I4;const a=await step(t,'47 re-discovery start',0x47,[],4000);if(!isOk(a))return false;await sleep(2000);
 const b=await step(t,'48 re-discovery finish',0x48,[],120000,{retries:1});if(isOk(b)){S.init.I4=Date.now();return true}return false}

const TESTS={
 H:{name:'Hardware identity (E1 versions, E7 product id)',pre:[],max:10,run:hwid},
 B0:{name:'Baseline before: proven live stream 60 s + plug voltage',pre:['I1'],max:90,note:'Same stream DakotaScan uses on your truck. Proves the dongle is working normally before the experiments.',run:baseline},
 BQ:{name:'Quick 10 s live-data check (coolant, RPM, voltage)',pre:['I1'],max:40,note:'Used by the trans temp watch, so each reading has coolant and RPM next to it.',run:t=>baseline(t,window.__expQuickSecs||10)},
 B1:{name:'Baseline after: proven live stream 60 s + plug voltage',pre:[],max:90,note:'If this fails while the first baseline worked, the experiments left the dongle in a bad state.',run:baseline},
 I1:{name:'Hello in RS2 order (E1, 47, 48, 40, 41)',pre:[],max:35,async run(t){
  const rp=await readRpm();const vb=await step(t,'3C 02 plug voltage before discovery',0x3c,[0x02],2500,{valid:V.two});
  const vv=isValid(vb)?(vb.reply.d[0]|vb.reply.d[1]<<8)/1000:null;
  const man=rp.rpm===null&&S.manual&&Date.now()-S.manual.at<120000?S.manual:null;
  t.decoded.engine_before_discovery={rpm:rp.rpm,rpm_source:rp.src,plug_volts:vv,voltage_hint:voltHint(vv),state:rp.rpm!==null?(rp.rpm<=300?'engine off (measured RPM)':'engine running (measured RPM)'):man?'engine '+man.state+' (Ken confirmed, RPM not readable)':'unknown (RPM not readable, not confirmed)'};
  S.i1State=t.decoded.engine_before_discovery.state;
  S.i1Rpm=rp.rpm;S.i1Volts=vv;
  const v=await step(t,'E1 versions',0xe1,[],5000,{valid:V.e1});
  if(isValid(v)){const d=v.reply.d,f=i=>ascii(d.slice(i*16,i*16+16));S.fw={bootloader:f(0),firmware:f(1),database:f(2)};t.decoded.versions=S.fw}
  const a=await step(t,'47 hello start',0x47,[],4000);
  const b=await step(t,'48 hello finish (vehicle discovery)',0x48,[],12000);
  const r=await step(t,'40 VIN',0x40,[],6000,{valid:V.any});
  if(isValid(r)){const vin=ascii(r.reply.d).replace(/[^A-Z0-9]/g,'');if(vin.length>=11){S.vin=vin;S.inn.vin=vin;t.decoded.vin='read, '+vin.length+' characters (masked)'}else t.notes.push('40 answered but not with a VIN-length value')}
  const p=await step(t,'41 PID list',0x41,[],8000,{valid:V.any});
  if(isValid(p))t.decoded.pids=p.reply.d.map(h2).join(' ');
  const need={E1:isValid(v),'47':isOk(a),'48':isOk(b),'41':isValid(p)};t.decoded.checks=need;
  const bad=Object.keys(need).filter(k=>!need[k]);
  if(!bad.length){S.init.I1=Date.now();res(t,'valid','E1, 47, 48 and 41 all answered correctly'+(t.decoded.vin?'; VIN read':'; no VIN'))}
  else res(t,'inconclusive','Init NOT complete: '+bad.map(k=>k+' ('+({E1:v,'47':a,'48':b,'41':p}[k].result.why)+')').join(', '))}},
 I2:{name:'Stop stream, reset single read (46 00, 43)',pre:[],max:8,async run(t){
  const a=await step(t,'46 00 stop stream',0x46,[0x00],4000,{want:0x47});const b=await step(t,'43 reset',0x43,[],4000);
  if(isOk(a)&&isOk(b)){S.init.I2=Date.now();res(t,'ok','46 00 and 43 both answered C1 00')}else res(t,'inconclusive','46 00: '+a.result.why+'; 43: '+b.result.why)}},
 I3:{name:'Speed check, must be 0 (43, 42 speed, 45, 43)',pre:[],max:16,async run(t){
  const a=await step(t,'43 reset',0x43,[],4000);const b=await step(t,'42 speed request',0x42,[0x32,0x00,0x00,0x0d],4000);
  const r=await step(t,'45 read',0x45,[],4000,{want:0x46,valid:V.speed});const c=await step(t,'43 reset',0x43,[],4000);
  if(isOk(a)&&isOk(b)&&isValid(r)){const v=r.reply.d[2];t.decoded.speed_kmh=v;t.init.speed_kmh=v;
   if(v===0){S.init.I3=Date.now();res(t,'valid','Speed 0: parked')}else{res(t,'stopped','Truck is moving ('+v+' km/h). Park first.');S.stop=true}}
  else{res(t,'stopped','The parked check failed: '+[a,b,r,c].map(x=>x.label+': '+x.result.why).join('; '));S.stop=true}}},
 I4:{name:'Re-discovery after "not ready" (47, wait 2 s, 48)',pre:[],max:250,async run(t){
  if(await reDiscover(t))res(t,'ok','47 and 48 both answered C1 00');else res(t,'inconclusive','Re-discovery did not finish with C1 00')}},
 T4:{name:'OEM all-items list (61 01), list only',pre:['I1','I2','I3'],max:90,note:'One shot, 90 s. Saves the list and raw reply only; no items are read until we review what they mean.',async run(t){
  const r=await step(t,'61 01 all items',0x61,[0x01],90000,{valid:V.list});
  if(!isValid(r)){res(t,r.result.cls,r.result.why,r.result.cls==='unsupported'?'strong evidence against':'not established');return}
  const d=r.reply.d,ids=[];for(let i=0;i+1<d.length;i+=2)ids.push(H(d.slice(i,i+2)));t.decoded.entries=ids;
  if(ids.every(x=>x==='00 00')){res(t,'unsupported','Positive answer with no entries (00 00)','strong evidence against');return}
  if(ids.length===1&&S.refs.has(ids[0]))t.notes.push('The single entry equals a reference already returned for another item on this connection, so it may not be a list.');
  if(ids.length===1&&ids[0]==='25 00')t.notes.push('Dec 13 9:31: 61 01 returned 25 00, the same reference as trans temp (61 2B 04).');
  res(t,'valid',ids.length+' two-byte entr'+(ids.length===1?'y':'ies')+' returned; not read','list returned; meaning not yet reviewed')}},
 T5:{name:'Transmission temp after full init (61 2B 04, then 62)',pre:['I1','I2','I3'],need:'on',max:400,note:'Engine running. Cold on Dec 13: raw 3066 = 47.9 °F if raw/64. Run again warm: a real sensor should read much higher.',async run(t){
  const v=await oemItem(t,0x042b,'trans temp');if(!v||!v[0])return;
  const raw=v[0].value;t.decoded.raw=raw;t.decoded.candidates={raw_div64_F:+(raw/64).toFixed(1),raw_div64_minus40_F:+(raw/64-40).toFixed(1)};
  t.decoded.reading=(raw/64).toFixed(1)+' °F if raw/64 (unconfirmed; compare cold vs warm)';t.capability='value returned; trans temp not confirmed until it tracks warm-up';t.why='raw '+raw+' = '+(raw/64).toFixed(1)+' °F if ÷64 (experimental, unconfirmed)'}},
 T10:{name:'OEM tire pressure (61 2F 04, then 62)',pre:['I1','I2','I3'],max:225,note:'Dec 13 key-on: 00 00 after 10 s of busy signals, then C2 05 twice. Waits up to 60 s.',async run(t){
  const v=await oemItem(t,0x042f,'tire pressure');if(v)t.decoded.values=v}},
 T6:{name:'IM readiness (AD 4B)',pre:['I1'],max:8,async run(t){const r=await step(t,'4B readiness',0x4b,[],8000,{valid:V.any});if(isValid(r)){t.decoded.bytes=r.reply.d.length;t.decoded.hex=H(r.reply.d);res(t,'valid','data reply ('+r.reply.d.length+' bytes)')}else res(t,r.result.cls,r.result.why)}},
 T7:{name:'Vehicle data buffer, about 2.5 KB (AD 01)',pre:['I1'],max:125,note:'Raw bytes saved for offline decoding.',async run(t){const r=await step(t,'01 vehicle buffer',0x01,[],60000,{retries:1,valid:V.any});if(isValid(r)){t.decoded.bytes=r.reply.d.length;res(t,'valid','data reply ('+r.reply.d.length+' bytes)')}else res(t,r.result.cls,r.result.why)}},
 T8:{name:'Stored vehicle profiles in the dongle (AD 4A 06 00)',pre:['I1'],max:8,note:'Contains the VIN; it is masked on screen and in the download.',async run(t){const r=await step(t,'4A 06 00 profiles',0x4a,[0x06,0x00],8000,{valid:V.any});if(isValid(r)){t.decoded.bytes=r.reply.d.length;t.decoded.text=ascii(maskBytes(r.reply.d).a);res(t,'valid','data reply ('+r.reply.d.length+' bytes)')}else res(t,r.result.cls,r.result.why)}},
 T9:{name:'Freeze frame and code counts (AD 03, AD 3F)',pre:['I1'],max:16,async run(t){const a=await step(t,'03 freeze frame',0x03,[],8000,{valid:V.any});const b=await step(t,'3F code counts',0x3f,[],8000,{valid:V.any});
  if(isValid(b))t.decoded.code_counts=H(b.reply.d);if(isValid(a))t.decoded.freeze_frame=H(a.reply.d);
  if(isValid(a)&&isValid(b))res(t,'valid','both answered');else res(t,'inconclusive','03: '+a.result.why+'; 3F: '+b.result.why)}},
};
window.__expTests=TESTS;

// The three buttons Ken asked for (Dec 13 10:31). Mode 05 (AD 04) and Mode 06 (AD 05) are gone: both were refused (C2 04)
// on the truck three times on Dec 13 and stay recorded as physically rejected.
const PHASES={
 K:{n:1,name:'1. Key ON, engine OFF',need:'off',list:['H','I1','B0','T9','T6','T8','T7'],next:'Next: start the engine now (the page notes the exact start time), leave it in Park with the parking brake on, then tap 2.'},
 R:{n:2,name:'2. Engine running, parked',need:'on',tt:[0,2,5,10],next:'Next: drive 15-20 minutes, park with the engine running, and tap 3.'},
 W:{n:3,name:'3. Warm engine, parked and running',need:'on',tt:[0],list2:['T4','T10','B1','H'],next:'All three done. Tap Download report.'},
};
const phName=p=>PHASES[p]?PHASES[p].name:p==='TT'?'Trans temp read':'single test';

// ---------- runner ----------
const OKC=new Set(['valid','ok']);
// Init flags that a fresh vehicle discovery (I1 or I4) makes stale, together with the OEM references.
const DEP=['I2','I3'];
function freshDiscovery(why){if(S.refs.size)log('OEM references cleared ('+why+'): '+[...S.refs].join(', '));S.refs.clear();for(const k of DEP)delete S.init[k]}
async function runTest(id,phase){
 const def=TESTS[id];const fresh=['I2','I3'];
 for(const p of def.pre){if(S.stop||S.unstable)return null;if(fresh.includes(p)||!S.init[p]){const r=await runOne(p,phase,'needed before '+id);if(!r||!OKC.has(r.cls)){log(id+' not run: '+p+' did not complete ('+(r?r.why:'not run')+')');return {cls:'not run',why:p+' did not complete'}}}}
 if(S.stop||S.unstable)return null;
 return runOne(id,phase)}
async function runOne(id,phase,why){
 const def=TESTS[id];if(!S.inn){log('Not connected');return null}
 const t={id,name:def.name,phase:phName(phase),reason:why||'',started:locTime(Date.now()),t0:now(),steps:[],frames:[],keepalive:0,decoded:{},notes:[],capability:'not established',
  init:{ken_says:phName(phase),done_this_connection:Object.keys(S.init).filter(k=>S.init[k]),stream:'off',firmware:S.fw&&S.fw.firmware||'not read yet',engine_check:S.phaseCheck||null}};
 S.cur=t;drawProg(id);
 // An init step's flag is cleared before it runs, so a failure never leaves an older success standing.
 if(['I1','I2','I3','I4'].includes(id))delete S.init[id];
 if(id==='I1'||id==='I4')freshDiscovery(id+' starts a fresh vehicle discovery');
 if(!S.unstable&&!S.stop)await linkCheck(t);
 if(S.unstable||S.stop){t.cls='stopped';t.why=S.unstable?'Link unstable: '+S.unstable:'Stop pressed';finish(t);return t}
 try{await def.run(t)}catch(e){t.notes.push('Error: '+e.message);if(!t.cls){t.cls='stopped';t.why=e.message}}
 if(!t.cls){t.cls='inconclusive';t.why='no result'}
 t.transport=t.steps.some(s=>s.attempts.some(a=>a.reply_type))?'replied':t.steps.some(s=>s.attempts.length&&!s.not_sent)?'no reply':'not sent';
 const timedOut=t.steps.length&&t.steps.every(s=>s.not_sent||s.attempts.every(a=>!a.reply_type));
 if(timedOut&&!S.stop){S.toRow=(S.toRow||0)+1;if(S.toRow>=3)S.unstable=S.unstable||'Three tests in a row timed out'}else if(!timedOut)S.toRow=0;
 finish(t);return t}
function finish(t){t.elapsed_ms=Math.round(now()-t.t0);S.cur=null;
 for(const s of t.steps){if(s.reply){s.reply_hex=MH(s.reply.d);s.reply_kind=s.reply.type===0xda?'DA':'DD'}delete s.reply;for(const a of s.attempts)a.rx=a.rx.map(x=>({ms:x.ms,hex:MH(x.b)}))}
 t.frames=t.frames.map(f=>({ms:f.ms,dir:f.dir,hex:MH(f.b)}));delete t.t0;
 t.decoded=JSON.parse(maskTxt(JSON.stringify(t.decoded)));
 S.results.push(t);save();log(t.id+' done: '+t.cls.toUpperCase()+' ('+t.why+'), '+(t.elapsed_ms/1000).toFixed(1)+' s, '+t.keepalive+' keep-alives');draw()}
function markNotRun(ids,phName){for(const id of ids)S.results.push({id,name:TESTS[id].name,phase:phName,started:locTime(Date.now()),cls:'not run',why:'not run (stopped'+(S.unstable?': '+S.unstable:S.stopWhy?': '+S.stopWhy:'')+')',elapsed_ms:0,keepalive:0,steps:[],frames:[],decoded:{},notes:[],init:{}});save()}

// After button 1 the hello is done, so 3C 01 answers. Poll RPM every 2 s until the engine starts and record the real start
// time (separate from the moment button 2 is pressed). Stops after 30 min, on any test, or after 3 missed answers.
async function watchStart(){if(S.watching)return;S.watching=true;S.engineStart=null;let miss=0,last=null;const end=Date.now()+30*60000;log('Watching for the engine start (RPM every 2 s)');
 try{while(Date.now()<end&&S.inn&&!S.unstable&&!S.engineStart&&S.watching){if(S.running){await sleep(500);continue}
  let rpm=null;try{const r=await S.inn.cmd(0x3c,[0x01],2500);if(r.type===0xda&&r.d.length>=2)rpm=r.d[0]|r.d[1]<<8}catch(e){}
  if(rpm===null){if(++miss>=3){log('Engine start watch stopped: RPM not answering');break}}else{miss=0;
   if(rpm>=400&&last!==null&&last<=300){S.engineStart={at:Date.now()-1000,local:locTime(Date.now()-1000),source:'RPM rose from '+last+' to '+rpm+' (3C 01, polled every 2 s, so within about 2 s)'};log('Engine start seen: '+S.engineStart.source);draw();break}
   last=rpm}
  await sleep(2000)}}finally{S.watching=false;draw()}}
async function runPhase(p){
 if(S.running)return;const ph=PHASES[p];
 if(!S.inn){S.msg={b:'Not connected.',a:'Turn the key ON, then tap Connect.'};draw();return}
 if(S.unstable){draw();return}
 const sched=ph.tt||[],steps=[...(ph.list||[]),...sched.map(m=>'T5@'+m),...(ph.list2||[])];
 S.running=true;S.stop=false;S.stopWhy='';S.act='';S.msg=null;S.phaseRun={p,i:0,n:steps.length};let good=0,done=0,ttv=[];draw();
 log('=== '+ph.name+': starting ===');S.phaseLeft=steps.slice();
 try{
  const ec=await engineCheck(ph.need,ph.name);
  if(!ec.ok){S.stopWhy=ec.why;S.act=ec.act;S.stop=true;S.phaseLeft=[];log('Not started: '+ec.why);return}
  if(sched.length){S.engineOnAt=Date.now();S.watching=false;S.b2At=Date.now();
   S.startRec=S.engineStart?{...S.engineStart,button2_local:locTime(S.b2At),button2_after_start_s:Math.round((S.b2At-S.engineStart.at)/1000)}:{at:null,local:null,source:'not observed: the page was not watching when the engine started (run button 1 first, on the same connection)',button2_local:locTime(S.b2At)};
   log('Engine start: '+(S.startRec.local?S.startRec.local+' ('+S.startRec.source+'), button 2 pressed '+S.startRec.button2_after_start_s+' s later':S.startRec.source))}
  for(let i=0;i<steps.length;i++){
   if(S.stop||S.unstable)break;S.phaseRun={p,i,n:steps.length};const id=steps[i];
   if(id.startsWith('T5@')){const m=+id.slice(3),at=S.engineOnAt+m*60000*(window.__ttScale||1);
    S.step={t0:now(),rx:[],ms:Math.max(0,at-Date.now()),label:'Next trans temp reading ('+m+' min after button 2)'};while(Date.now()<at&&!S.stop&&!S.unstable&&S.inn)await sleep(250);S.step=null;
    if(S.stop||S.unstable)break;drawProg('T5');const row=p==='R'?await ttRound(m+' min after button 2',p,'warm-up watch (no re-init)'):await ttRead('warm',p);S.phaseLeft=steps.slice(i+1).map(x=>x.split('@')[0]);done++;
    if(row.cls==='valid'){good++;ttv.push(row.f+' °F')}continue}
   drawProg(id);const r=await runTest(id,p);S.phaseLeft=steps.slice(i+1).map(x=>x.split('@')[0]);done++;
   if(r&&OKC.has(r.cls))good++;
   if(r&&r.cls==='stopped')break;
   if(r&&r.cls==='not run'){S.stop=true;S.stopWhy=id+' could not run because '+r.why;break}
   await sleep(1000)}
 }finally{
  const stopped=S.stop||S.unstable;
  if(stopped&&S.phaseLeft&&S.phaseLeft.length)markNotRun(S.phaseLeft,ph.name);
  S.running=false;S.phaseRun=null;const t=new Date().toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
  if(S.unstable){ph.last='Stopped at '+t+': '+S.unstable;S.msg=null}
  else if(stopped){ph.last=(done?'Stopped at '+t+': ':'Not started at '+t+': ')+(S.stopWhy||'Stop pressed');S.msg={b:ph.last,a:S.act||('Tap '+ph.n+' to run it again.'),kind:'bad'}}
  else{if(p==='K'&&S.init.I1)setTimeout(watchStart,500);ph.last='Done at '+t+': '+good+' of '+done+' steps answered'+(ttv.length?'; trans temp '+ttv.join(', ')+' (if ÷64, unconfirmed)':sched.length?'; no trans temp value':'')+'.';S.msg={b:ph.last,a:ph.next,kind:'good'}}
  savePh();log('=== '+ph.name+': '+ph.last+' ===');S.stop=false;draw();chime()}}
function savePh(){try{localStorage.setItem('dakExpPh',JSON.stringify(Object.fromEntries(Object.entries(PHASES).map(([k,v])=>[k,v.last||'']))))}catch(e){}}
try{const o=JSON.parse(localStorage.getItem('dakExpPh')||'{}');for(const k in o)if(PHASES[k])PHASES[k].last=o[k]}catch(e){}
// ---------- trans temp (experimental) ----------
// Every value so far (Dec 13: 9:31, 10:16, 10:26) came when 61 2B 04 took about 4.3 s right after a hello. Quick 0.3 s answers
// were followed by C2 02. So: read once; if there is no value, do a fresh hello (I1) and try once more (what worked at 10:26).
S.tt=(()=>{try{return JSON.parse(localStorage.getItem('dakExpTT')||'[]')}catch(e){return []}})();
async function ttRound(label,mode,series){
 const q=await runTest('BQ',mode);if(S.stop||S.unstable)return {cls:'not run',n:label};const r=await runTest('T5',mode);const g=x=>x&&x.decoded&&x.decoded.readings;
 const st61=r&&r.steps?r.steps.find(x=>/^61/.test(x.label)):null,st62=r&&r.steps?r.steps.find(x=>/^62/.test(x.label)):null;
 const row={n:label,series:series||'single read',phase:phName(mode),time:new Date().toLocaleTimeString(),cls:r?r.cls:'not run',raw:r&&r.decoded?r.decoded.raw??null:null,f:r&&r.decoded&&r.decoded.candidates?r.decoded.candidates.raw_div64_F:null,
  coolant_F:g(q)?g(q).coolant_F.last:null,rpm:g(q)?g(q).rpm.last:null,volts:q&&q.decoded?q.decoded.plug_volts_end??q.decoded.plug_volts_start:null,
  connection_age_s:S.connectedAt?Math.round((Date.now()-S.connectedAt)/1000):null,engine_running_s:S.startRec&&S.startRec.at?Math.round((Date.now()-S.startRec.at)/1000):null,engine_start_local:S.startRec?S.startRec.local:null,engine_start_source:S.startRec?S.startRec.source:null,since_button2_s:S.b2At?Math.round((Date.now()-S.b2At)/1000):null,
  discovery:S.init.I1?('I1 at '+new Date(S.init.I1).toLocaleTimeString()+', '+(S.i1State||'state unknown')+', RPM '+(S.i1Rpm??'not readable')+', '+(S.i1Volts??'?')+' V'):'none',
  init_flags:Object.keys(S.init).filter(k=>S.init[k]),ref:r&&r.decoded?r.decoded.reference||null:null,
  ms_61:st61&&st61.attempts[0]?st61.attempts[0].elapsed_ms:null,ms_62:st62&&st62.attempts[0]?st62.attempts[0].elapsed_ms:null,reply_62:st62?(st62.reply_kind||'')+' '+(st62.reply_hex||st62.result.why):'',why:r?r.why:''};
 S.tt.push(row);try{localStorage.setItem('dakExpTT',JSON.stringify(S.tt))}catch(e){}draw();return row}
async function ttRead(label,mode){
 let row=await ttRound(label,mode,'single read');
 if(row.cls!=='valid'&&!S.stop&&!S.unstable){log('No trans temp value ('+row.why+'). Fresh hello, then one more try.');
  const i=await runOne('I1',mode,'fresh hello before a trans temp retry');
  if(i&&OKC.has(i.cls)&&!S.stop&&!S.unstable)row=await ttRound(label+', retry',mode,'retry after fresh hello (re-init)')}
 return row}
async function runTTNow(){if(S.running||!S.inn)return;S.running=true;S.stop=false;S.stopWhy='';S.msg=null;draw();
 try{const ec=await engineCheck('on','trans temp now');if(!ec.ok){S.msg={b:ec.why,a:ec.act,kind:'bad'};log('Not run: '+ec.why);return}
  const r=await ttRead('now','TT');S.msg={b:r.cls==='valid'?'Trans temp raw '+r.raw+' = '+r.f+' °F if ÷64 (unconfirmed).':'No trans temp value: '+r.why,a:''}}finally{S.running=false;S.stop=false;draw()}}
async function runSingle(id){if(S.running||!S.inn)return;S.running=true;S.stop=false;S.stopWhy='';S.msg=null;draw();
 try{const ec=await engineCheck(TESTS[id].need,'single test '+id);if(!ec.ok){S.msg={b:id+' not run: '+ec.why,a:ec.act,kind:'bad'};log(id+' not run: '+ec.why);markNotRun([id],'single test');return}
  await runTest(id,null)}finally{S.running=false;S.stop=false;draw()}}

function chime(){try{const a=new AudioContext(),o=a.createOscillator(),g=a.createGain();o.connect(g);g.connect(a.destination);o.frequency.value=880;g.gain.value=.08;o.start();setTimeout(()=>{o.stop();a.close()},250)}catch(e){}if(navigator.vibrate)navigator.vibrate(200)}

// ---------- export ----------
function report(){
 const L=[];const by={};for(const r of S.results)by[r.id]=r;
 L.push('Maddox experiments, '+VER);L.push('Exported '+locTime(Date.now())+' ('+Intl.DateTimeFormat().resolvedOptions().timeZone+')');
 if(S.hw)L.push('Adapter: '+S.hw.ble_name+', service '+S.hw.service);if(S.fw)L.push('Dongle: bootloader '+S.fw.bootloader+', firmware '+S.fw.firmware+(S.fw.database?', database '+S.fw.database:''));
 L.push('Result classes: valid = data reply that passed its structure check; ok = status C1 00; unsupported = C2 04 or a positive 00 00 reference only; inconclusive = timeout, C2 00/02/05/06; rejected = C2 03 (check the request format); malformed = reply with the wrong structure; stopped = safety stop; not run = skipped. "answered" (older results) = any reply. Capability is separate: valid data alone does not prove a feature.');
 for(const r of S.results)L.push(r.started+'  '+r.id+'  '+r.name+'  ['+r.phase+']  '+r.cls.toUpperCase()+': '+r.why+'  ('+(r.elapsed_ms/1000).toFixed(1)+' s, '+r.keepalive+' keep-alives)');
 return L}
const fname=ext=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return 'dakota-maddox-experiments-'+d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'-'+p(d.getHours())+p(d.getMinutes())+'.'+ext};
function dl(name,text,type){const u=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),5000);log('Downloaded '+name)}
function exportText(){const o=exportData();const L=o.summary.slice();
 for(const r of o.results){L.push('','=== '+r.id+' '+r.name+' ['+r.phase+'] '+r.started);L.push('Result: '+String(r.cls).toUpperCase()+' - '+r.why+(r.capability?' | capability: '+r.capability:'')+' ('+((r.elapsed_ms||0)/1000).toFixed(1)+' s, '+(r.keepalive||0)+' keep-alives)');
  if(r.init&&r.init.done_this_connection)L.push('Init done: '+r.init.done_this_connection.join(', ')+'; phase picked: '+r.init.ken_says+(r.init.volts?'; plug '+r.init.volts+' V':''));
  for(const st of r.steps||[]){L.push('  '+st.label+'  TX '+st.tx+'  -> '+(st.result?st.result.cls+': '+st.result.why:''));for(const a of st.attempts)L.push('    try '+a.n+': '+a.elapsed_ms+' ms, '+a.why+(a.note?' ('+a.note+')':'')+(a.rx.length?'; frames: '+a.rx.map(x=>'+'+x.ms+'ms '+(x.hex.length>120?x.hex.slice(0,120)+' …':x.hex)).join(' | '):''))}
  if(Object.keys(r.decoded||{}).length)L.push('  Decoded: '+JSON.stringify(r.decoded).slice(0,3000));if(r.notes&&r.notes.length)L.push('  Notes: '+r.notes.join(' / '))}
 L.push('','=== Not sent (blocked before Bluetooth)');L.push(...o.blocked.map(b=>b.t+' '+b.frame+' - '+b.why));
 L.push('','=== Unrequested or late replies');L.push(...o.late_replies.map(b=>b.t+' '+b.hex));
 L.push('','=== Log');L.push(...o.log);dl(fname('txt'),L.join('\n'),'text/plain')}
window.__expText=exportText;
function exportAll(){const o=exportData();dl(fname('json'),JSON.stringify(o,null,1),'application/json');return o}
function exportData(){const d=new Date();
 const out={page:'DakotaScan Maddox experiments',version:VER,exported_local:locTime(d),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,
  summary:report(),hardware:S.hw||null,dongle_versions:S.fw,vin:'masked',phase_check:S.phaseCheck||null,
  link:{checks:S.link.checks,failed:S.link.fails,unstable:S.unstable||null,checksum_errors:S.inn?S.inn.bad||0:S.lastBad||null,latency:S.inn?S.inn.stat:null},
  safety:{allowed_packets:Object.keys(ALLOW).map(k=>({cmd_data:k,purpose:ALLOW[k]})).concat([{cmd_data:'62:<ref>',purpose:'only a 2-byte non-zero reference returned by a validated 61 reply on the same connection'}]),
   never_sent:'Mode 08 (AD 06), erase, actuator, programming, firmware, mode-switch and tunnel commands are not on the list and are refused before Bluetooth.'},
  engine_start:S.startRec||null,trans_temp_watch:S.tt,blocked:S.blocked,late_replies:S.late,malformed_chunks:S.malformed||0,refs_this_connection:[...(S.refs||[])],
  results:S.results,timeline:S.timeline.map(f=>({ms:f.t,dir:f.dir,hex:MH(f.b)})),log:S.log};
 return out}
window.__expExport=()=>{const o=exportAll();return o};

// ---------- UI ----------
const PILL={valid:'good',ok:'good',malformed:'watch','not sent':'',answered:'good',unsupported:'bad',inconclusive:'watch',rejected:'watch',stopped:'bad','not run':''};
function last(id){for(let i=S.results.length-1;i>=0;i--)if(S.results[i].id===id)return S.results[i];return null}
function testRow(id){const d=TESTS[id],r=last(id);
 return '<div class="xrow"><div><b>'+id+'</b> '+d.name+'<div class="note" style="margin:2px 0 0">'+(d.note?d.note+' ':'')+'Longest possible: about '+(d.max>=90?Math.round(d.max/60)+' min':d.max+' s')+(d.need?'. Needs the engine '+(d.need==='on'?'running':'off'):'')+'.</div>'+(r?'<div class="xres"><span class="pill '+PILL[r.cls]+'">'+r.cls+'</span> '+esc(r.why)+(r.capability&&r.capability!=='not established'?' · <i>'+esc(r.capability)+'</i>':'')+' · '+(r.elapsed_ms/1000).toFixed(1)+' s · '+r.started+'</div>':'')+'</div><button data-one="'+id+'"'+(S.inn&&!S.running?'':' disabled')+'>Run '+id+'</button></div>'}
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
function draw(){
 // one status line: what is happening, and what to tap
 let b,a,kind='';
 if(S.running){const ph=S.phaseRun;b=ph?phName(ph.p)+': step '+(ph.i+1)+' of '+ph.n:'Running…';a='Stay parked. Keep this screen on and the phone near the truck.'}
 else if(!S.tr){b='Not connected.';a='Turn the key ON, then tap Connect.';if(S.msg&&S.msg.kind==='bad'){b=S.msg.b+' Not connected.'}}
 else if(S.unstable){b='Stopped: '+S.unstable+'.';a='Nothing more will be sent on this connection. Unplug the dongle for 10 seconds, plug it back in, then tap Reconnect.';kind='bad'}
 else if(S.msg){b=S.msg.b;a=S.msg.a;kind=S.msg.kind||''}
 else{b='Connected.';a='Key ON with the engine OFF: tap 1. Engine already running: tap 2.'}
 $('stB').textContent=b;$('stA').textContent=a;$('status').className='card status '+kind;
 const cb=$('connBtn');cb.hidden=!!S.tr&&!S.unstable;cb.textContent=S.tr&&S.unstable?'Reconnect':'Connect';cb.disabled=S.running;
 $('stopBtn').hidden=!S.running&&!S.ask;
 const ak=$('ask');ak.hidden=!S.ask;if(S.ask){$('askHint').textContent='RPM can\'t be read yet. '+S.ask.hint[0].toUpperCase()+S.ask.hint.slice(1)+'. Voltage is only a hint, so please confirm:';$('stB').textContent='Is the engine running?';$('stA').textContent=''}
 const es=$('startLine');if(es)es.textContent=S.watching?'Watching for the engine start…':S.engineStart?'Engine start seen at '+new Date(S.engineStart.at).toLocaleTimeString()+'.':'';
 for(const p of Object.keys(PHASES)){const btn=$('run'+p);if(btn)btn.disabled=S.running;const r=$('res'+p);if(r)r.textContent=PHASES[p].last||''}
 const tt=$('ttTable');if(tt)tt.innerHTML=S.tt.length?'<table class="tt"><tr><th>Time</th><th>When</th><th>°F if ÷64</th><th>Raw</th><th>Coolant °F</th><th>RPM</th><th>61 ms</th></tr>'+S.tt.slice(-12).reverse().map(r=>'<tr><td>'+r.time+'</td><td>'+esc(r.n)+(r.series&&r.series!=='single read'?'<div class="note" style="margin:0">'+esc(r.series)+'</div>':'')+'</td><td><b>'+(r.f??'—')+'</b></td><td>'+(r.raw??esc(r.cls))+'</td><td>'+(r.coolant_F??'—')+'</td><td>'+(r.rpm??'—')+'</td><td>'+(r.ms_61??'—')+'</td></tr>').join('')+'</table>':'<p class="note" style="margin:0">No readings yet. Buttons 2 and 3 take them.</p>';
 $('other').innerHTML=Object.keys(TESTS).filter(k=>!/^I[234]$/.test(k)).map(testRow).join('');
 $('fw').textContent=S.fw?'Dongle firmware '+S.fw.firmware+', bootloader '+S.fw.bootloader:'';
 const rs=S.results.slice().reverse();
 $('results').innerHTML=rs.length?rs.slice(0,150).map(r=>'<details><summary><span class="pill '+(PILL[r.cls]||'')+'">'+r.cls+'</span> <b>'+r.id+'</b> '+esc(r.name)+' · '+r.started+(r.cls!=='valid'&&r.cls!=='ok'?'<div class="note" style="margin:2px 0 0 22px">'+esc(r.why)+'</div>':'')+'</summary><pre class="xpre">'+esc(maskTxt(JSON.stringify({why:r.why,elapsed_s:r.elapsed_ms/1000,keepalives:r.keepalive,decoded:r.decoded,notes:r.notes,init:r.init,steps:(r.steps||[]).map(s=>({label:s.label,tx:s.tx,reply:s.reply_kind?(s.reply_kind+' '+s.reply_hex.slice(0,600)):'none',attempts:s.attempts.map(a=>({n:a.n,ms:a.elapsed_ms,result:a.why}))}))},null,1)))+'</pre></details>').join(''):'<p class="note">No results yet.</p>';
 $('count').textContent=S.results.length+' result'+(S.results.length===1?'':'s')+' and '+S.tt.length+' trans temp reading'+(S.tt.length===1?'':'s')+' saved in this browser';
 $('discBtn').disabled=!S.tr;
 drawProg()}
function drawProg(id){const pr=$('prog');
 if(!S.running){pr.hidden=true;return}pr.hidden=false;
 const ph=S.phaseRun;$('progTxt').textContent=(id&&TESTS[id]?id+' '+TESTS[id].name:(S.cur?S.cur.id+' '+S.cur.name:''));
 if(ph&&!S.ask)$('stB').textContent=phName(ph.p)+': step '+(ph.i+1)+' of '+ph.n;
 $('bar').style.width=ph?Math.round(100*ph.i/ph.n)+'%':'50%';drawWait()}
function drawWait(){const el=$('wait');if(!el)return;if(!S.step){el.textContent=S.stop?'Stopping after the current request…':'';return}
 const s=(now()-S.step.t0)/1000,left=Math.max(0,S.step.ms/1000-s);el.textContent=S.step.label+(S.step.ms>=60000?': about '+Math.floor(left/60)+':'+String(Math.floor(left%60)).padStart(2,'0')+' to go':': waiting '+s.toFixed(0)+' s of '+(S.step.ms/1000)+' s')+(S.cur&&S.cur.keepalive?' · dongle busy signals: '+S.cur.keepalive:'')+(S.stop?' · will stop after this':'')}
setInterval(drawWait,1000);

async function reconnect(){S.watching=false;const t=S.tr;S.tr=null;S.inn=null;S.init={};S.refs=new Set();if(t)try{await t.close()}catch(e){}S.unstable='';S.stopWhy='';S.msg=null;setConn('Not connected',false);draw();connect()}
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
 if(b.dataset.one)runSingle(b.dataset.one);
 if(b.dataset.ph)runPhase(b.dataset.ph);if(b.id==='ttNow')runTTNow();if(b.id==='ttClr'){S.tt=[];localStorage.removeItem('dakExpTT');draw()}
 if(b.id==='connBtn'){if(S.tr)reconnect();else connect()}if(b.id==='discBtn')disconnect();
 if(b.id==='askOn'||b.id==='askOff'){const a=S.ask;S.ask=null;if(a)a.res(b.id==='askOn'?'running':'off');draw()}
 if(b.id==='stopBtn'){if(S.ask){const a=S.ask;S.ask=null;a.res(null)}S.stop=true;drawWait();log('Stop asked. The current request finishes or times out first.')}
 if(b.id==='dlBtn')exportAll();if(b.id==='txtBtn')exportText();
 if(b.id==='clrBtn'){if(b.dataset.sure){S.results=[];S.tt=[];localStorage.removeItem('dakExpTT');for(const p in PHASES)PHASES[p].last='';savePh();save();draw();b.textContent='Clear saved results';delete b.dataset.sure}else{b.dataset.sure=1;b.textContent='Tap again to clear'}}
});
window.addEventListener('beforeunload',e=>{if(S.running){e.preventDefault();e.returnValue=''}});
try{navigator.wakeLock&&navigator.wakeLock.request('screen').catch(()=>{})}catch(e){}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)try{navigator.wakeLock.request('screen').catch(()=>{})}catch(e){};if(document.hidden&&S.running)log('Page hidden while a test runs: keep the screen on')});
draw();log('Experiments page ready ('+VER+'). Saved results: '+S.results.length);
})();
