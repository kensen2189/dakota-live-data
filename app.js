{
const VER=38;
const O=window.OBD,$=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ls={get(k,d){try{const v=localStorage.getItem(k);return v===null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
const toast=t=>{const e=$('toast');e.textContent=t;e.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>e.classList.remove('on'),2200)};

// ---------- saved logs (IndexedDB) ----------
const db=(()=>{let p;const open=()=>p||(p=new Promise((ok,bad)=>{const r=indexedDB.open('dakota',1);r.onupgradeneeded=()=>r.result.createObjectStore('logs',{keyPath:'id'});r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)}));
 const run=async(mode,fn)=>{const d=await open();return new Promise((ok,bad)=>{const t=d.transaction('logs',mode);const r=fn(t.objectStore('logs'));t.oncomplete=()=>ok(r&&r.result);t.onerror=()=>bad(t.error)})};
 return {put:l=>run('readwrite',s=>s.put(l)),all:()=>run('readonly',s=>s.getAll()),del:id=>run('readwrite',s=>s.delete(id))}})();

// ---------- state ----------
const DEFAULT=['rpm','spd','load','adv','ect','iat','map','tps','stft1','stft2','ltft1','ltft2','fss','o2b1','o2b2','o2b1s2','o2b2s2','volt'];
// Phone gauges: only the essentials (trans temp has its own big card above these).
const E=['rpm','spd','ect','volt','stft1','stft2'];
const LANES=[['RPM',['rpm']],['Short trims',['stft1','stft2']],['O2 upstream',['o2b1','o2b2']],['Voltage',['volt']]];
const PRESETS={'Everything':O.PIDS.map(p=>p.key),'Cold start':['ect','iat','volt','rpm','fss','stft1','stft2','o2b1'],'Fuel trims':['rpm','load','map','stft1','stft2','ltft1','ltft2','o2b1','o2b2','fss'],'Catalyst & O2':['o2b1','o2b2','o2b1s2','o2b2s2','cat1','cat2','rpm','load'],'Battery & charging':['volt','rpm','ect','load'],'Highway drive':['spd','rpm','load','map','tps','ect','stft1','stft2','ltft1','ltft2','adv','volt']};
const st={elm:null,tr:null,sup:null,on:new Set(ls.get('dakOn',DEFAULT)),vals:{},ts:{},hist:{},rate:0,rec:null,codes:null,mon:null,info:ls.get('dakInfo',{}),phone:false,cur:'dash',busy:false};
const saveOn=()=>ls.set('dakOn',[...st.on]);
const K=k=>O.BY_KEY[k];
const fmt=(k,v)=>v==null?'–':typeof v==='string'?v:v.toFixed(K(k).dp);
const active=()=>[...st.on].filter(k=>K(k)&&(!st.sup||st.sup.has(K(k).pid)));

// ---------- connection log ----------
const logLines=[];
function log(t){const d=new Date();logLines.push(d.toLocaleTimeString()+'  '+t);if(logLines.length>400)logLines.shift();const e=$('clog');e.textContent=logLines.join('\n');e.scrollTop=e.scrollHeight}

// ---------- alerts: chime, buzz, notification ----------
let actx=null;
function primeAlerts(){try{actx=actx||new (window.AudioContext||window.webkitAudioContext)();actx.resume()}catch(e){}
 try{if(window.Notification&&Notification.permission==='default')Notification.requestPermission()}catch(e){}}
function alertDone(ok,text){
 try{const t0=actx.currentTime;(ok?[660,880,1320]:[440,330]).forEach((f,i)=>{const o=actx.createOscillator(),g=actx.createGain();o.frequency.value=f;o.connect(g);g.connect(actx.destination);g.gain.setValueAtTime(0.0001,t0+i*0.25);g.gain.exponentialRampToValueAtTime(0.4,t0+i*0.25+0.02);g.gain.exponentialRampToValueAtTime(0.0001,t0+i*0.25+0.4);o.start(t0+i*0.25);o.stop(t0+i*0.25+0.45)})}catch(e){}
 try{navigator.vibrate&&navigator.vibrate(ok?[300,150,300,150,600]:[800])}catch(e){}
 try{if(window.Notification&&Notification.permission==='granted')new Notification('Dakota live data',{body:text,icon:'icon.svg'})}catch(e){}
 toast(text);
}

// ---------- connect ----------
async function connect(T,opt={}){
 if(window.healthReset)healthReset('new connection');
 if(st.busy)return;if(st.elm)await disconnect();
 primeAlerts();st.busy=true;try{st.wl=await navigator.wakeLock.request('screen')}catch(e){}const tr=new T();let linked=null;setConn('Connecting…',false);
 try{
  await tr.open(log,(($('uuid').value||'').trim()?[$('uuid').value.trim().toLowerCase()]:[]));
  tr.onClose=()=>{if(st.tr===tr&&linked&&linked.elm.live&&tr.reconnect){relink(tr,linked.elm);return}if(st.rec&&st.tr===tr)(st.rec.marks=st.rec.marks||[]).push({t:Date.now(),note:'Bluetooth disconnected',gap:1});if(st.tr===tr){st.elm=null;st.tr=null;setConn('Not connected',false);log('Disconnected')}};
  let elm=null;
  // ELM327 clones give themselves away by name (Ken's is OBDBLE), so they skip the Maddox hello.
  if(T===O.BLE&&!opt.elm&&/^(OBD(BLE|II|2)|ELM|V-?LINK|IOS-?VLINK|VGATE|VEEPEAK)/i.test(tr.dev&&tr.dev.name||'')){opt={...opt,elm:!opt.brute};log('This looks like an ELM327 adapter.')}
  if(T===O.BLE&&!opt.brute&&!opt.elm){
   const inn=new O.INN(tr,log);inn.raw=$('rawChk').checked;
   try{const r=await inn.init();elm=inn;linked={tr,elm};st.cur_elm=elm;
    st.tr=tr;st.elm=inn;st.sup=r.sup;st.connAt=Date.now();ttReset();st.demo=false;Object.assign(st.info,r.info);
    setConn('Connected · Innova mode',true);ls.set('dakInfo',st.info);
    alertDone(true,'Connected in Innova mode. Live data is running.');toast('Connected');poll();if(st.cur==='setup')location.hash='dash';
    st.busy=false;route();if(window.AUTO)AUTO.connected();
    setTimeout(async()=>{if(st.elm!==inn)return;
     // Trans temp first, before the code scan: on Dec 15 every read after the module scan got C2 06.
     if(TT.on&&engineRunning()!==false)await ttRead(false);if(st.elm!==inn)return;await readMonitors();if(st.elm===inn&&window.readStatusPids)await readStatusPids();if(st.elm===inn)await readCodesInn(true,true)},8000);return;
   }catch(e){if(elm){throw e}log('Innova mode did not answer ('+e.message+'). Trying the ELM327 way.');}
  }
  elm=new O.ELM(tr,log);linked={tr,elm};st.cur_elm=elm;
  if(opt.brute){const w=await elm.brute();if(!w)throw new Error('No working way found');}
  else if(T===O.BLE){const saved=ls.get('dakStrat',null);if(saved){log('Using the method that worked before: write '+saved.mode+(saved.chunk==='byte'?', one byte at a time':'')+(saved.gap?', pause '+saved.gap+' ms':'')+(saved.rearm?', re-arm':'')+(saved.relink?', fresh link':''));elm.apply(saved)}}
  let sup,info;
  if(T===O.BLE&&!opt.brute){info=await elm.hello();elm.raw=$('rawChk').checked;elm.live=true;elm.onDead=()=>relink(tr,elm);st.tr=tr;({sup,info}=await waitTruck(elm,tr,info))}
  else{({sup,info}=await elm.init());elm.raw=$('rawChk').checked}
  st.tr=tr;st.elm=elm;st.sup=sup;st.demo=T===O.Demo;
  Object.assign(st.info,info);
  setConn((st.demo?'Demo truck':'Connected')+' · '+(info.protocol||'OBD2'),true);
  st.connAt=Date.now();ttReset();
  // Automatic trip: sensors first. Codes and the rest are read a little later, between sensor readings.
  if(window.AUTO&&AUTO.want()){ls.set('dakInfo',st.info);toast('Connected');poll();if(st.cur==='setup')location.hash='dash';st.busy=false;route();AUTO.connected();return}
  await readMonitors();
  if(elm.kind==='innova'){st.info.vin=elm.vin}else try{const v=O.vin(await elm.send('0902',5000));if(v.length>=11){st.info.vin=v;log('VIN read')}}catch(e){log('VIN: '+e.message)}
  if(!st.demo)ls.set('dakInfo',st.info);
  await readCodes(true);
  if(opt.brute)alertDone(true,'Connected! The Maddox is talking.');toast('Connected');poll();if(st.cur==='setup')location.hash='dash';if(window.AUTO)AUTO.connected();
 }catch(e){log('Stopped: '+e.message);st.waitKey=null;
  if(e.cancelled){if(st.tr===tr){st.tr=null;try{await tr.close()}catch(x){}}setConn('Not connected',false);st.busy=false;if(!e.quiet)toast(e.message);route();return}
  if(opt.brute)alertDone(false,'Brute force finished without a working method.');toast(e.name==='NotFoundError'?'No device picked':'Could not connect. See the log.');
  if(linked&&T!==O.Demo){st.tr=linked.tr;st.raw=linked.elm;setConn('Linked, but not answering',false);log('Still linked. You can try commands in the Test box below.')}
  else{setConn('Not connected',false);try{await tr.close()}catch(x){}}}
 st.busy=false;route();
}
// Key off: stay linked and keep asking gently until the truck answers. The battery is measured at the plug meanwhile.
async function waitTruck(elm,tr,info){
 const t0=Date.now(),volts=[];const stop=(m,quiet)=>Object.assign(new Error(m),{cancelled:true,quiet});
 for(let n=0;;n++){
  if(st.tr!==tr)throw stop('Connecting was cancelled',true);
  if(elm.down){await O.sleep(300);continue}
  try{const r=await elm.truck(info,n%12!==1);st.waitKey=null;if(volts.length>=4)st.restPlug={v:volts.reduce((a,b)=>a+b,0)/volts.length,at:Date.now()};return r}
  catch(e){if(st.tr!==tr)continue;log(e.message);
   if(Date.now()-t0>15*60000)throw stop('No answer from the truck for 15 minutes, so I stopped. Unplug the scanner to save the battery.');
   let v=null;try{v=parseFloat((await elm.send('ATRV',2500)).join('').replace(/[^0-9.]/g,''))}catch(x){}if(v>5&&v<18)volts.push(v);
   st.waitKey={v:v>5&&v<18?v:null,since:t0};setConn('Waiting for the key',false);await O.sleep(700)}}}
// The Bluetooth link dropped or the adapter went quiet (cranking can do both). Reconnect without a tap; the recording stays open and shows a gap.
async function relink(tr,e){
 if(st.relinking||st.tr!==tr)return;const R=st.relinking={since:Date.now(),tries:0};e.drop();log('The scanner dropped out. Reconnecting…');
 const note=t=>{if(st.rec)(st.rec.marks=st.rec.marks||[]).push({t:Date.now(),note:t,gap:1})};note('Bluetooth disconnected');setConn('Reconnecting…',false);
 while(st.relinking===R&&st.tr===tr){
  R.tries++;
  try{await Promise.race([tr.reconnect(),O.sleep(12000).then(()=>{throw new Error('took too long')})]);if(st.tr!==tr)break;
   e.buf='';await e.setup();e.dirty=false;e.down=false;st.relinking=null;note(`reconnected after ${Math.round((Date.now()-R.since)/1000)} s`);log('Reconnected');
   if(st.elm===e)setConn('Connected · '+(st.info.protocol||'OBD2'),true);return}
  catch(x){e.down=true;log('  Reconnect try '+R.tries+': '+x.message)}
  await O.sleep(1500)}
 if(st.relinking===R)st.relinking=null}
async function disconnect(){st.polling=false;st.relinking=null;st.waitKey=null;st.keyOff=false;if(st.cur_elm)st.cur_elm.stopped=true;const t=st.tr;st.elm=null;st.tr=null;st.raw=null;if(t)await t.close();setConn('Not connected',false)}
function setConn(t,on){$('connTxt').textContent=t;$('dot').classList.toggle('off',!on);if(typeof drawLive==='function')drawLive()}

// ---------- live polling ----------
function shownKeys(){return st.phone?E.filter(k=>K(k)&&(!st.sup||st.sup.has(K(k).pid))):active()}
async function pollInn(){
 const e=st.elm;let n=0,t0=performance.now(),lastRec=0;
 const cb=(pid,b)=>{const p=O.BY_PID[pid];if(!p||b.length<p.bytes)return;const v=p.dec(...b);if(v===null||v===undefined)return;if(pid==='0E'&&!(st.vals.rpm>300))return;st.vals[p.key]=v;st.ts[p.key]=Date.now();if(st.rec&&st.rec.samples&&st.rec.samples.length<500000)st.rec.samples.push([st.ts[p.key]-st.rec.start,p.key,v]);
  if(typeof v==='number'){const h=st.hist[p.key]=st.hist[p.key]||[];h.push(v);if(h.length>160)h.shift()}n++};
 while(st.polling&&st.elm===e){
  if(st.pause){await st.pause;continue} // the job already stopped the stream; stopping here again could cut off a job's own stream
  // What is on screen gets priority. RPM and speed go in every list; the rest rotate through the free slots.
  const prof=st.rec&&st.rec.prof&&st.rec.prof!=='all';
  const shown=prof?st.rec.keys.map(k=>K(k).pid):shownKeys().map(k=>K(k).pid),pids=shown;
  const bg=st.rec&&!prof?st.rec.keys.map(k=>K(k).pid).filter(x=>!shown.includes(x)):[];
  if(!shown.length&&!bg.length){await e.streamStop();await O.sleep(400);continue}
  const fast=shown.filter(x=>x==='0C'||x==='0D'),rest=shown.filter(x=>!fast.includes(x));
  const groups=[];
  if(shown.length+bg.length<=8)groups.push([...shown,...bg]);
  else if(fast.length+rest.length<=6&&bg.length){const room=8-shown.length;for(let i=0;i<bg.length;i+=room)groups.push([...shown,...bg.slice(i,i+room)])}
  else{const pool=[...rest,...bg],room=8-fast.length;for(let i=0;i<pool.length;i+=room)groups.push([...fast,...pool.slice(i,i+room)])}
  const cur=()=>(st.rec&&st.rec.prof&&st.rec.prof!=='all'?st.rec.keys.map(k=>K(k).pid):shownKeys().map(k=>K(k).pid)).join()+'|'+(st.rec?st.rec.id:'');const sig=cur();const same=()=>cur()===sig;
  for(const g of groups){
   if(!st.polling||st.elm!==e||st.pause||!same())break;
   try{await e.streamStart(g,cb)}catch(x){log('Live data: '+x.message);await O.sleep(1500);continue}
   const end=performance.now()+(groups.length>1?g.length*380+1500:1e9);
   while(st.polling&&st.elm===e&&!st.pause&&performance.now()<end&&same()){
    await O.sleep(250);const now=performance.now();
    if(now-t0>2000){st.rate=n*1000/(now-t0);n=0;t0=now}
    if(st.rec&&now-lastRec>=1000){recRow();lastRec=now}
   }
   if(st.pause)break; // a job took over the dongle and already stopped this stream; stopping again would cut off the job's own stream
   if(groups.length>1||!same())await e.streamStop();
  }
 }
 try{await e.streamStop()}catch(x){}
}
async function poll(){
 if(st.polling)return;
 if(st.elm&&st.elm.kind==='innova'){st.polling=true;try{await pollInn()}finally{st.polling=false}return}
 st.polling=true;try{await pollElm()}finally{st.polling=false}
}
// ELM327 adapters. RPM, voltage, manifold pressure and throttle are in every request and the rest take turns, several sensors per request.
// (Measured on Ken's clone Dec 23: about 150 ms per request, at most 27 bytes per answer.) A missed reply only costs that one reading.
const FAST=['0C','42','0B','11'];
async function pollElm(){
 const e=st.elm;let n=0,t0=performance.now(),lastRec=0,rot=0,poor=0,multi=!st.demo&&e.can,heard=Date.now(),base=heard;st.keyOff=false;
 const keep=(p,b)=>{const v=p.dec(...b);if(v===null||v===undefined||Number.isNaN(v)||(p.pid==='0E'&&!(st.vals.rpm>300)))return;
  const k=p.key;st.vals[k]=v;st.ts[k]=heard=Date.now();if(st.rec&&st.rec.samples&&st.rec.samples.length<500000)st.rec.samples.push([st.ts[k]-st.rec.start,k,typeof v==='number'?+v.toFixed(3):v]);
  if(typeof v==='number'){const h=st.hist[k]=st.hist[k]||[];h.push(v);if(h.length>160)h.shift()}n++};
 const one=async x=>{const p=O.BY_PID[x],l=(await e.send('01'+x,2500)).map(l=>l.replace(/\s/g,'').toUpperCase().replace(/^\d:/,'')).find(l=>l.startsWith('41'+x)&&l.length>=4+2*p.bytes);
  if(l)keep(p,l.slice(4).match(/../g).slice(0,p.bytes).map(h=>parseInt(h,16)));return !!l};
 const read=async pids=>{
  if(!multi||pids.length<2){for(const x of pids)await one(x);return}
  if(e.hdr!=='7E0')try{await e.to('7E0')}catch(x){if(e.down||e.dirty)throw x;multi=false;await e.to('7DF');return}
  const b=O.isoTpBytes(await e.send('01'+pids.join(''),2500)),left=new Set(pids);
  if(b[0]===0x41)for(let i=1;i<b.length;){const p=O.BY_PID[hx2(b[i])];if(!p||!left.has(p.pid)||i+p.bytes>=b.length)break;keep(p,b.slice(i+1,i+1+p.bytes));left.delete(p.pid);i+=1+p.bytes}
  if(!left.size){poor=0;return}
  if(left.size===pids.length&&!await one(pids[0]))return; // the key is off; that says nothing about the adapter
  if(++poor>=4){multi=false;log('This adapter drops part of grouped answers. Reading sensors one at a time instead.');await e.to('7DF')}};
 while(st.polling&&st.elm===e){
  if(st.pause){await st.pause;base=Date.now();continue} // a long test is not a silent truck
  if(e.down){await O.sleep(300);base=Date.now();continue}
  const prof=st.rec&&st.rec.prof&&st.rec.prof!=='all',keys=prof?st.rec.keys:st.rec?[...new Set([...active(),...st.rec.keys])]:active();
  // Speed, RPM and voltage are always read: the automatic trip works out from them what the truck is doing.
  const all=[...new Set([...(st.demo?[]:['0C','0D','42'].filter(x=>!st.sup||st.sup.has(x))),...keys.map(k=>K(k).pid)])];
  if(!all.length){await O.sleep(400);continue}
  const fast=FAST.filter(x=>all.includes(x)),rest=all.filter(x=>!fast.includes(x));let g;
  if(multi){g=[...fast];let size=1+g.reduce((a,x)=>a+1+O.BY_PID[x].bytes,0);for(let i=0;i<rest.length&&g.length<6;i++){const x=rest[rot%rest.length],w=1+O.BY_PID[x].bytes;if(size+w>26)break;g.push(x);size+=w;rot++}}
  else{const x=all[rot%all.length];g=rot%5===4&&fast.includes('0C')&&x!=='0C'?[x,'0C']:[x];rot++}
  const r=read(g);st.reading=r.catch(()=>{});
  try{await r}catch(x){if(st.elm!==e)break;if(!e.down){log(x.message);await O.sleep(100)}}
  if(!st.pause&&!e.down&&st.elm===e){const t=transLive(e,multi);if(t){st.reading=t;await t}}
  const now=performance.now();if(now-t0>2000){st.rate=n*1000/(now-t0);n=0;t0=now}
  if(st.rec&&now-lastRec>=1000&&Date.now()-heard<3000){recRow();lastRec=now}
  st.keyOff=!e.down&&Date.now()-Math.max(heard,st.keyOff?0:base)>8000;
  if(st.keyOff){if(Date.now()-heard>15*60000){log('No answer from the truck for 15 minutes. Disconnecting to save the battery.');if(st.rec)await recStop();await disconnect();toast('Disconnected. Unplug the scanner to save the battery.');return}await O.sleep(1500)}
 }
}
// Run a one-off job (codes, monitors) between live reads.
// One-off jobs run one at a time, and live data pauses while each runs.
let jobQ=Promise.resolve();
// hdr: which computer an ELM327 adapter should address during the job (7DF = every one).
function job(fn,label,hdr='7DF'){const run=async()=>{let done;st.pause=new Promise(r=>done=r);const t0=Date.now(),rec=st.rec;try{const e=st.elm;if(e&&e.streamStop)await e.streamStop();else if(e&&e.live){if(st.reading)await st.reading;await e.to(hdr)}return await fn()}finally{st.pause=null;done();const sec=(Date.now()-t0)/1000;if(rec&&rec===st.rec&&sec>=3){(rec.marks=rec.marks||[]).push({t:t0,note:`no live data for ${Math.round(sec)} s (${label||'test'})`,gap:1})}}};const p=jobQ.then(run,run);jobQ=p.catch(()=>{});return p}

// ---------- transmission temp and line pressure ----------
// ELM327: read live between the sensor requests by transLive(). Maddox: trans temp only, one read at a time, as below.
// Proven Dec 15 2026 in the trans temp lab: a fresh short hello before each 61/62 read gives a value with the engine running.
// Runs as a job, so live data pauses (~7 s) and resumes on its own. Only tries when the engine is running.
const TT={f:null,at:0,raw:null,hist:[],fails:0,running:false,last:0,msg:'',on:ls.get('dakTTAuto',true),every:ls.get('dakTTEvery',60)};
const ttOk=()=>st.elm&&(st.elm.kind==='innova'?st.elm.transTemp:!!st.elm.live);
// ELM327: 7E0 21 18, raw/64. The only trans temp request this truck answers (Dec 23 2026: 46 °F cold, 104 °F after a short drive, always
// below coolant, and it dropped from 128 to 113 °F when the truck pulled away, then climbed again, as fluid through a cooler does). Treated as
// real. The formula comes from another Chrysler, and a fully hot transmission has not been seen yet.
const TT_ELM=O.ENH.find(d=>d.id==='tt_7e0_2118');
// ELM327: 7E0 21 17. Data byte 2 = measured line pressure, byte 4 = the pressure the computer is asking for (psi), bytes 0-1 = solenoid duty.
// Matched on Dec 23 2026 standing still only (about 118 psi cold, 51 warm), so it stays provisional until it has been seen on a drive.
const LP_ELM={name:'Line pressure, 7E0 21 17',hdr:'7E0',req:'2117',echo:'6117',bytes:5,f:(a,b,c)=>c,formula:'byte 2 = psi measured, byte 4 = psi requested, (256A+B)/655 = solenoid duty % (provisional)'};
const LP={psi:null,want:null,at:0,hist:[],fails:0,low:0};
const LIVE_MS=10000;                                                // on an ELM327 a reading older than this is no longer shown as current
const isElm=()=>!!(st.elm&&st.elm.kind!=='innova');
function ttReset(){Object.assign(TT,{f:null,at:0,raw:null,hist:[],fails:0,msg:'',hot:0});Object.assign(LP,{psi:null,want:null,at:0,hist:[],fails:0,low:0});TL.temp=TL.lp=0}
const ttFresh=at=>!!(at&&st.elm&&!st.elm.down&&!st.keyOff&&Date.now()-at<(isElm()?LIVE_MS:TT.on?TT.every*1000+30000:60000));
// 545RFE: 80 to 240 °F is the normal range (converter lockup starts at 80, the overheat shift pattern at 240, code P0218 at 260).
// The 220 step is this page's own early warning, because Ken's truck has an added cooler.
const ttState=f=>f>=240?['hot','TOO HOT. Ease off, pull over when safe and let it idle in Park.']:f>=220?['warm','Getting hot. Ease off, especially when towing or climbing.']:f>=80?['','Normal (80 to 240 °F)']:['','Still cold. Normal in winter.'];
// Chrysler sets P0868 when pressure stays more than 15 psi under the request for 3.5 s in a forward gear. The number alone says little: 50 psi at a warm idle is normal here.
const lpLow=()=>LP.low&&LP.at-LP.low>=3500;
function ttKeep(f,raw,src){const t=Date.now();TT.f=f;TT.raw=raw;TT.at=t;TT.fails=0;TT.hist.push(f);if(TT.hist.length>120)TT.hist.shift();
 if(st.rec)(st.rec.tt=st.rec.tt||[]).push({t,f:+f.toFixed(1),raw,src});
 if(f>=240){if(++TT.hot===2)alertDone(false,'Transmission is too hot: '+f.toFixed(0)+' °F. Ease off and pull over when safe.')}else if(f<235)TT.hot=0}
function lpKeep(d,raw){const t=Date.now(),duty=(d[0]*256+d[1])/655;LP.low=d[4]-d[2]>15?(LP.low&&t-LP.at<LIVE_MS?LP.low:t):0;LP.psi=d[2];LP.want=d[4];LP.at=t;LP.fails=0;LP.hist.push(d[2]);if(LP.hist.length>120)LP.hist.shift();
 if(st.rec)(st.rec.lp=st.rec.lp||[]).push({t,psi:d[2],want:d[4],duty:+duty.toFixed(1),raw})}
// A failed read is recorded, but the request log only gets the first success and the first miss of a row, so a drive does not fill it.
function transMiss(o,def,err,raw){if(!o.fails++){reqLog({what:def.name,addr:def.hdr,req:def.req,ok:false,raw:raw||null,formula:def.formula,err});log(def.name+': '+err)}
 if(st.rec){const k=o===TT?'tt':'lp';(st.rec[k]=st.rec[k]||[]).push(o===TT?{t:Date.now(),f:null,err}:{t:Date.now(),psi:null,err})}}
async function transAsk(e,which){const o=which==='temp'?TT:LP,def=which==='temp'?TT_ELM:LP_ELM;await e.to('7E0');const first=!o.at,r=O.decodeEnh(def,await e.send(def.req,2500));
 if(r.ok&&which==='temp'&&!(r.value>-40&&r.value<350)){r.ok=false;r.err='not a believable temperature ('+r.value.toFixed(0)+' °F)'}
 if(st.elm!==e)return false;if(!r.ok){transMiss(o,def,r.err,r.raw);return false}
 if(which==='temp')ttKeep(r.value,r.raw,'7E0 21 18');else lpKeep(r.data,r.raw);
 if(first)reqLog({what:def.name,addr:def.hdr,req:def.req,ok:true,value:which==='temp'?r.value.toFixed(1)+' °F':`${LP.psi} psi, requested ${LP.want}`,raw:r.raw,formula:def.formula});return true}
// One small request (about 0.15 s) between two sensor requests, temp and pressure taking turns about 2 s apart each. After 3 misses in a row it asks every 15 s.
const TL={temp:0,lp:0};
function transLive(e,multi){
 if(!TT.on||!e.live||st.demo||e.kind==='innova'||engineRunning()!==true)return null;const n=Date.now(),wait=o=>o.fails>=3?15000:multi?2000:5000;
 const which=[['temp',TT],['lp',LP]].filter(([k,o])=>n-TL[k]>=wait(o)).sort((a,b)=>TL[a[0]]-TL[b[0]])[0];if(!which||n-Math.max(TL.temp,TL.lp)<700)return null;TL[which[0]]=n;
 return (async()=>{try{await transAsk(e,which[0])}catch(x){if(st.elm===e&&!e.down)transMiss(which[1],which[0]==='temp'?TT_ELM:LP_ELM,x.message)}
  if(!multi&&!e.down)try{await e.to('7DF')}catch(x){}})()}
const ttNote=()=>isElm()?'Read live between the other sensors, so nothing pauses. Pressure is new and has only been checked while parked.':'Each read pauses the other gauges for about 8 seconds. °F = raw/64 (provisional).';
function engineRunning(){const t=st.ts.rpm||0;if(Date.now()-t<15000)return st.vals.rpm>300?true:false;return null}
async function ttRead(manual){
 const e=st.elm;if(!ttOk()){if(manual)toast('Connect to the truck first');return}
 if(TT.running)return;TT.running=true;TT.last=Date.now();TT.msg=isElm()?'':'Reading trans temp…';ttDraw();
 let res;
 try{res=await job(async()=>{
   if(e.kind!=='innova'){const ok=await transAsk(e,'temp');try{await transAsk(e,'lp')}catch(x){}return ok?{ok:true,elm:true}:{ok:false,elm:true,err:'The truck did not answer the trans temp request'}}
   let eng=engineRunning();
   if(eng===null){try{eng=(await e.dongleRpm())>300}catch(x){try{eng=(await e.battV())>=13.4}catch(y){eng=null}}}
   if(eng===false)return {ok:false,skip:true,err:'Engine is off. Trans temp only reads with the engine running.'};
   let r=await e.transTemp();
   // Dec 15 drive (v34, short hello): every read got C2 06 after the code scan. Now every read uses the full hello, and a
   // C2 06 or C2 02 gets one more full-hello try (so a read pauses the gauges for about 8 s, at most about 16 s).
   if(!r.ok&&(r.notReady||r.noData)){const r2=await e.transTemp();r2.steps=[...(r.steps||[]),...(r2.steps||[])];r2.retried='second full hello after '+(r.notReady?'C2 06':'C2 02');r=r2}
   if(r.ok&&!(r.f>-40&&r.f<350))return {...r,ok:false,err:'Not a believable temperature ('+r.f.toFixed(0)+' °F)'};
   return r},'trans temp')}
 catch(x){res={ok:false,err:x.message}}
 finally{TT.running=false}
 if(st.elm!==e)return;
 const raws=(res.steps||[]).map(s=>s.label.split(' ')[0]+':'+(s.reply||'none')+' '+s.ms+'ms').join(' | ');
 if(res.elm){TT.msg='';if(manual&&!res.ok)toast(res.err);ttDraw();return}
 if(!res.skip)reqLog({what:'Trans temp (Maddox OEM item 0x042B)',addr:'dongle',req:'E1, 47, 48, 40, 41, 61 2B 04, 62 [ref]'+(res.retried?' (then '+res.retried+')':''),ok:!!res.ok,value:res.ok?+res.f.toFixed(1)+' °F':null,raw:raws+(res.raw!=null?' | double '+res.raw:''),err:res.ok?null:res.err,formula:'8-byte double / 64 = °F (provisional)'});
 if(res.ok){ttKeep(res.f,res.raw,'Maddox');TT.msg='Read in '+(res.ms/1000).toFixed(1)+' s'}
 else{if(!res.skip)TT.fails++;TT.msg=res.err+(TT.fails>=3?' · Auto-read paused after 3 misses in a row; tap Read now to try again':'');
  if(st.rec&&!res.skip)(st.rec.tt=st.rec.tt||[]).push({t:Date.now(),f:null,err:res.err});
  if(!res.skip)log('Trans temp: '+res.err)}
 if(manual&&!res.ok)toast(res.err);
 ttDraw();
}
const ago=at=>{const a=Math.round((Date.now()-at)/1000);return a<90?a+' s ago':Math.round(a/60)+' min ago'};
// A big number is always a current one. Anything older is blank, with the last value and its age in small print.
function ttDraw(){
 const c=$('ttCard');if(!c)return;const show=ttOk()||TT.at||LP.at;c.hidden=!show;if(!show)return;
 const el=isElm()||!!LP.at,eng=engineRunning(),live=isElm()&&TT.on,idle=!st.elm?'not connected':eng===false?'engine off':'not read yet';c.classList.toggle('haslp',el);
 const put=(num,sub,on,val,[cls,txt],last)=>{$(num).textContent=on?val:'–';$(num).className='num '+(on?cls:'');$(sub).textContent=on?txt:last||idle;$(sub).className='sub '+(on?cls:'')};
 const f=ttFresh(TT.at),p=ttFresh(LP.at);
 put('ttNum','ttAge',f,TT.f==null?'':TT.f.toFixed(0),TT.f==null?['','']:ttState(TT.f),TT.at?`last ${TT.f.toFixed(0)} °F, ${ago(TT.at)}`:'');
 if(f&&!isElm())$('ttAge').textContent+=' · '+ago(TT.at);if(TT.running&&!isElm())$('ttAge').textContent='reading…';
 $('lpBox').hidden=!el;put('lpNum','lpAge',p,LP.psi,lpLow()?['warm',`Low: ${LP.want-LP.psi} under the ${LP.want} requested`]:['',`${LP.want} requested`],LP.at?`last ${LP.psi} psi, ${ago(LP.at)}`:'');
 const h=TT.hist;$('ttSpark').innerHTML=h.length>1?`<polyline fill="none" stroke="var(--red)" stroke-width="1.6" vector-effect="non-scaling-stroke" points="${pts(h,100,24,Math.min(...h)-1,Math.max(...h)+1)}"/>`:'';
 $('ttEveryBox').hidden=isElm();$('ttLiveTxt').hidden=!isElm();
 $('ttMsg').textContent=TT.msg||(live&&(TT.fails>=3||LP.fails>=3)?(TT.fails>=3?'Trans temp':'Pressure')+' is not answering. Trying again every 15 s.':eng===false&&st.elm?'Waiting for the engine to run.':ttNote());
 // Live on the ELM327 needs no button. The Maddox does, and so does an ELM327 with live reading switched off.
 $('ttNow').hidden=!st.elm||live;$('ttNow').disabled=TT.running||!ttOk();
}
$('ttAuto').checked=TT.on;$('ttEvery').value=String(TT.every);
$('ttAuto').addEventListener('change',e=>{TT.on=e.target.checked;ls.set('dakTTAuto',TT.on);if(TT.on)TT.fails=LP.fails=0;TT.msg='';ttDraw()});
$('ttEvery').addEventListener('change',e=>{TT.every=+e.target.value||60;ls.set('dakTTEvery',TT.every)});
$('ttNow').addEventListener('click',()=>{TT.fails=0;ttRead(true)});
setInterval(()=>{
 ttDraw();
 if(!TT.on||!ttOk()||isElm()||TT.running||st.pause||st.busy||st.scanning||!st.polling||TT.fails>=3)return;
 if(st.keyOff||st.elm.down||!st.connAt||Date.now()-st.connAt<20000)return; // let the startup code/monitor reads finish first
 if(Date.now()-TT.last<TT.every*1000)return;
 if(engineRunning()===false)return;
 ttRead(false);
},1000);

// ---------- recording ----------
let wake=null;
// Saving a recording: never fail silently. A full or blocked browser storage is reported once per recording.
async function saveRec(r){try{await db.put(r);r.saveErr=null}catch(e){if(!r.saveErr){r.saveErr=e.message||String(e);log('Could not save the recording: '+r.saveErr);toast('Recording could not be saved to this browser: '+r.saveErr)}}}
async function recStart(){
 if(!st.elm){toast('Connect first');location.hash='setup';return}
 $('saved').hidden=true;
 const keys=recKeys();const prof=$('prof')?$('prof').value:'all';st.rec={id:Date.now(),start:Date.now(),keys,prof,rows:[],marks:[],samples:[],name:(prof==='all'?'':PROFILES[prof].name+' · ')+defaultName()};ls.set('dakProf',prof);$('saved').hidden=true;
 try{wake=await navigator.wakeLock.request('screen')}catch(e){}
 if(window.healthReset)healthReset('new recording');st.rec.ver=VER;st.rec.info={...st.info};saveRec(st.rec);
 st.saveT=setInterval(()=>st.rec&&saveRec(st.rec),15000);
 drawRec();
}
async function recStop(quiet){
 const r=st.rec;st.rec=null;clearInterval(st.saveT);try{wake&&wake.release()}catch(e){}wake=null;
 if(r){r.end=Date.now();r.ver=VER;r.fw=st.elm&&st.elm.fw||null;r.codes=st.codes;r.mon=st.mon;r.clog=logLines.slice();r.trace=st.elm&&st.elm.trace?st.elm.trace.slice(-200):null;r.tests=testsNow();r.health=window.healthLines?healthLines():null;r.codeHist=histLines(r.start-24*3600e3,r.end);r.reqs=ls.get('dakReqLog',[]).filter(x=>x.at>=r.start-24*3600e3&&x.at<=r.end);r.demo=!!st.demo;r.info={...st.info};if(r.rows.length){await saveRec(r);if(quiet!==true)showSaved(r)}else{db.del(r.id).catch(()=>{});toast('Nothing recorded. Leave it running a few seconds.')}}
 drawRec();
}
// ---------- battery check ----------
let batt=null;
async function battCheck(){
 const e=st.elm;if(!e){toast('Connect first');location.hash='setup';return}
 if(batt){batt.cancel=true;return}
 if(st.vals.rpm>300){toast('Engine is running. Turn it off, key back to On, then try again.');return}
 batt={cancel:false};const B=batt,box=$('batt'),txt=$('battTxt'),btn=$('battBtn');box.classList.add('on');btn.textContent='Cancel';
 const say=t=>{txt.innerHTML=t};let res=null;
 try{await job(async()=>{
  const read=[];let last=null;
  const take=v=>{last=v;read.push([Date.now(),v])};
  let stop=async()=>{};
  if(e.battV){let on=true;(async()=>{while(on&&!B.cancel){try{take(await e.battV())}catch(x){await O.sleep(200)}await O.sleep(40)}})();stop=async()=>{on=false;await O.sleep(100)}}
  else if(e.streamStart){await e.streamStart(['42'],(pid,b)=>{if(pid==='42')take((b[0]*256+b[1])/1000)});stop=()=>e.streamStop()}
  else{let on=true;(async()=>{while(on&&!B.cancel){try{const v=O.mode01(await e.send('0142',2000),K('volt'));if(v!=null)take(v)}catch(x){}}})();stop=async()=>{on=false}}
  // 1) resting voltage, 8 seconds
  const t0=Date.now();while(Date.now()-t0<8000&&!B.cancel){say(`Key On, engine OFF. Measuring the battery at rest… ${Math.ceil((8000-(Date.now()-t0))/1000)}s <b>${last?last.toFixed(2)+' V':''}</b>`);await O.sleep(250)}
  const restV=read.filter(r=>r[0]>=t0);const rest=restV.length?restV.map(r=>r[1]).reduce((x,y)=>x+y,0)/restV.length:null;
  if(B.cancel){await stop();return}
  // 2) crank
  const t1=Date.now();let min=99,started=0;
  while(!B.cancel&&Date.now()-t1<60000){
   const v=last;if(v!=null&&Date.now()-t1>300)min=Math.min(min,...read.filter(r=>r[0]>=t1).map(r=>r[1]));
   if(v!=null&&v>13.2){if(!started)started=Date.now();if(Date.now()-started>3000)break}else started=0;
   say(`<b style="color:var(--red)">Start the engine now.</b> Lowest so far: ${min<99?min.toFixed(2)+' V':'–'} · now ${v?v.toFixed(2)+' V':'–'}`);await O.sleep(150)}
  // 3) charging, 5 s
  const t2=Date.now();while(!B.cancel&&Date.now()-t2<5000){say('Engine running. Checking charging… '+(last?last.toFixed(2)+' V':''));await O.sleep(250)}
  const chg=read.filter(r=>r[0]>=t2).map(r=>r[1]);
  await stop();
  if(!B.cancel)res={at:Date.now(),rest,crank:min<99?min:null,charge:chg.length?chg.reduce((x,y)=>x+y,0)/chg.length:null,samples:read.length};
 })}catch(x){log('Battery check: '+x.message)}
 batt=null;box.classList.remove('on');btn.textContent='Start battery check';
 if(!res){say('Battery check cancelled.');return}
 const h=ls.get('dakBatt',[]);h.push(res);ls.set('dakBatt',h.slice(-20));st.batt=res;
 log(`Battery check: rest ${res.rest?.toFixed(2)} V, cranking low ${res.crank?.toFixed(2)} V, charging ${res.charge?.toFixed(2)} V (${res.samples} readings)`);
 drawBatt();toast('Battery check saved');
}
function battWords(r){const o=[];
 if(r.rest!=null)o.push(r.rest>=12.6?'Rest: full charge':r.rest>=12.4?'Rest: about 75% charged':r.rest>=12.2?'Rest: about half charged':'Rest: low, battery is weak or drained');
 if(r.crank!=null)o.push(r.crank>=10?'Cranking: strong':r.crank>=9.6?'Cranking: OK':'Cranking: weak, battery may be failing');
 if(r.charge!=null)o.push(r.charge>=13.8&&r.charge<=14.8?'Charging: normal':'Charging: outside 13.8–14.8 V');
 return o.join(' · ')}
function drawBatt(){const r=st.batt||ls.get('dakBatt',[]).slice(-1)[0];if(!r)return;
 $('battTxt').innerHTML=`Last check ${loc(r.at)}<div class="res"><div>At rest<br><b>${r.rest!=null?r.rest.toFixed(2):'–'} V</b></div><div>Cranking low<br><b>${r.crank!=null?r.crank.toFixed(2):'–'} V</b></div><div>Charging<br><b>${r.charge!=null?r.charge.toFixed(2):'–'} V</b></div></div><div class="sub" style="margin-top:6px">${battWords(r)}. ${r.samples>100?'Measured right at the plug, about 15 times a second.':''} Do it again on a cold morning or after the truck sits a few days.</div>`}
$('battBtn').addEventListener('click',tracked('Battery check',battCheck));
// ---------- tests (read-only) ----------
const tl=t=>{if(typeof TS!=='undefined'&&TS.active.length)TS.active[0].lines.push(String(t));const e=$('tlog');e.textContent+=`${new Date().toLocaleTimeString()}  ${t}\n`;e.scrollTop=e.scrollHeight;log('Test: '+t)};
// Test status bar (Ken, Dec 13: "I need some type of reaction"). Every Tests-tab button runs through tracked(): the bar at the
// top of the screen says what is running and for how long, what is waiting, and how the last one ended.
const TS={active:[],last:null,hideAt:0};
const TS_BAD=/\bNo:|fail|not supported|no answer|did not answer|didn't answer|error|not ready|refused|could not|couldn't|timed out|stopped|no reply/i;
function drawTS(){const b=$('tsBar');if(!b)return;const now=Date.now();let cls='',txt='';
 if(TS.active.length){const a=TS.active[0];cls='run';txt='⏳ Testing: '+a.name+' · '+Math.round((now-a.t0)/1000)+' s'+(TS.active.length>1?' · waiting: '+TS.active.slice(1).map(x=>x.name).join(', '):'')+(st.rec?' · live data pauses while it runs':'')}
 else if(TS.last&&now<TS.hideAt){cls=TS.last.ok?'ok':'bad';txt=(TS.last.ok?'✓ Done: ':'✗ '+(TS.last.notRun?'Not run: ':'Problem: '))+TS.last.name+(TS.last.text?' · '+TS.last.text:'')+' ('+TS.last.secs+' s)'}
 b.className='tsbar '+cls;b.hidden=!cls;b.querySelector('span').textContent=txt}
setInterval(drawTS,1000);
// stop: for tests with a Stop/Cancel button. A second tap while the test runs must reach the test (Ken, Dec 15: the idle
// profile's Stop only said "already running" and kept recording), so it calls stop() instead of refusing.
function tracked(name,fn,stop){return async(...args)=>{
 if(TS.active.some(x=>x.name===name)){if(stop&&stop()!==false){toast('Stopping '+name+'…');return}toast(name+' is already running');return}
 const run={name,t0:Date.now(),lines:[]};
 if(!st.elm){TS.last={name,ok:false,notRun:true,text:'not connected. Go to Connect first.',secs:0};TS.hideAt=Date.now()+15000;drawTS();return fn(...args)}
 TS.active.push(run);if(TS.active.length>1)toast(name+' will start when '+TS.active[0].name+' finishes');drawTS();
 let err=null;try{await fn(...args)}catch(e){err=e}
 TS.active=TS.active.filter(x=>x!==run);
 const lastLine=run.lines[run.lines.length-1]||'';const text=err?err.message:lastLine.replace(/^Test: /,'');
 TS.last={name,ok:!err&&!TS_BAD.test(text),text:text.length>160?text.slice(0,157)+'…':text,secs:Math.round((Date.now()-run.t0)/1000)};TS.hideAt=Date.now()+30000;drawTS()}}
let altRun=null;
async function altTest(){
 const e=st.elm;if(!e){toast('Connect first');location.hash='setup';return}
 if(!e.battV){toast('This test needs the Maddox in Innova mode');return}
 if(altRun){altRun.cancel=true;return}
 const R=altRun={cancel:false},btn=$('altBtn'),say=t=>{$('altTxt').innerHTML=t};btn.textContent='Cancel';$('alt').classList.add('on');
 const res={};
 try{await job(async()=>{
  const rpm=async()=>{try{return await e.dongleRpm()}catch(x){return st.vals.rpm||null}};
  const phase=async(ms,label,need)=>{const v=[];let t=0,last=performance.now();
   while(t<ms&&!R.cancel){const r=await rpm(),volt=await e.battV().catch(()=>null);const now=performance.now();
    const ok=need?need(r):true;if(ok){t+=now-last;if(volt)v.push(volt)}last=now;
    say(`${label(ok)} <b>${Math.ceil((ms-t)/1000)}s</b> · ${volt?volt.toFixed(2)+' V':'–'} · ${r?Math.round(r)+' rpm':'– rpm'}`);await O.sleep(150)}
   return v.length?v.reduce((x,y)=>x+y,0)/v.length:null};
  const r0=await rpm();if(!(r0>400)){say('<b style="color:var(--red)">Start the engine first</b>, then tap Start alternator test again.');R.cancel=true;return}
  res.idle=await phase(10000,()=>'Idle, no extra load. Measuring…');
  if(R.cancel)return;
  res.high=await phase(15000,ok=>ok?'Holding about 2,000 RPM. Keep it there…':'<b style="color:var(--red)">Press the gas to about 2,000 RPM and hold.</b> Paused until you do.',r=>r>1800);
  if(R.cancel)return;
  res.load=await phase(10000,ok=>ok?'Back at idle with load. Measuring…':'<b style="color:var(--red)">Let it idle, then turn ON the headlights and the blower on high.</b>',r=>r<1200);
 })}catch(x){tl('Alternator test: '+x.message)}
 altRun=null;btn.textContent='Start alternator test';$('alt').classList.remove('on');
 if(R.cancel&&res.load==null){if(!$('altTxt').innerHTML.includes('Start the engine'))say('Alternator test cancelled.');return}
 const f=v=>v!=null?v.toFixed(2)+' V':'–',ok=v=>v!=null&&v>=13.8&&v<=14.8;
 const drop=res.idle!=null&&res.load!=null?res.idle-res.load:null;
 const verdict=[ok(res.idle)&&ok(res.high)?'Charging is normal':(res.high!=null&&res.high<13.5)?'Charging is low at 2,000 RPM. Check the alternator, belt and battery cables':(res.high>14.8||res.idle>14.8)?'Charging is high (over 14.8 V). The voltage regulator may be faulty':'Borderline. Run it again warm',
  drop!=null?(drop>0.5?`Voltage drops ${drop.toFixed(2)} V with lights and blower on. The alternator struggles under load`:'Holds up under load'):''].filter(Boolean).join('. ');
 say(`<div class="res"><div>Idle<br><b>${f(res.idle)}</b></div><div>2,000 RPM<br><b>${f(res.high)}</b></div><div>Idle + load<br><b>${f(res.load)}</b></div></div><div class="sub" style="margin-top:6px">${verdict}.</div>`);
 tl(`Alternator test: idle ${f(res.idle)}, 2000 rpm ${f(res.high)}, idle+load ${f(res.load)}. ${verdict}`);
 const h=ls.get('dakAlt',[]);h.push({at:Date.now(),...res,verdict});ls.set('dakAlt',h.slice(-20));
}
$('altBtn').addEventListener('click',tracked('Alternator test',altTest,()=>{if(!altRun)return false;altRun.cancel=true}));
async function svcChecks(){
 const e=st.elm;if(!e){toast('Connect first');location.hash='setup';return}
 if(!e.svc){toast('This needs the Maddox in Innova mode');return}
 if(st.ts.spd&&Date.now()-st.ts.spd<10000&&st.vals.spd>0){toast('Stop the truck first. Service checks run only at 0 mph, like the Innova app');return}
 $('svcBtn').disabled=true;const out=[];
 try{await job(async()=>{
  for(const [name,id] of [['Brake life',0x19],['Oil life',0x1d],['Oil level',0x37],['Transmission fluid temp',0x2b],['Tire pressure',0x2f]]){
   $('svcTxt').textContent='Asking: '+name+'…';
   let r;try{r=await e.svc(id)}catch(x){r={text:'No answer within 20 s'+(id===0x2f?' (TPMS; the dongle kept saying it was still working)':''),raw:''}}
   reqLog({what:'OEM item '+name,addr:'dongle',req:'61 '+hx2(id)+' 04',ok:/^Answered/.test(r.text),raw:r.raw,formula:'id LE16 + LE double',err:/^Answered/.test(r.text)?null:r.text});out.push([name,r]);tl(`${name}: ${r.text}${r.raw?' (raw '+r.raw+')':''}`)}
  try{const v=await e.battV();out.push(['Battery voltage',{text:v.toFixed(2)+' V'}]);tl('Battery voltage: '+v.toFixed(2)+' V')}catch(x){}
 })}catch(x){tl('Service checks: '+x.message)}
 $('svcBtn').disabled=false;ls.set('dakSvc',{at:Date.now(),out:out.map(([n,r])=>({name:n,text:r.text,raw:r.raw||''}))});
 $('svcTxt').innerHTML='<div class="res" style="grid-template-columns:1fr 1fr">'+out.map(([n,r])=>`<div>${esc(n)}<br><b>${esc(r.text)}</b></div>`).join('')+'</div>';
}
$('svcBtn').addEventListener('click',tracked('Service checks',svcChecks));
const hx2=n=>n.toString(16).toUpperCase().padStart(2,'0');
let sweepRun=null;
// Asks the engine computer itself which sensors it has (the standard 00/20/40… lists), then reads every one of them
// in groups of 8, the same way the gauges do. Every answer, refusal and error goes in the test log.
async function pidSweep(){
 const e=st.elm;if(!e){toast('Connect first');location.hash='setup';return}
 if(sweepRun){sweepRun.cancel=true;tl('Sweep: stopped by a tap on Stop');return}
 if(!e.streamStart){toast('This needs the Maddox in Innova mode');return}
 const R=sweepRun={cancel:false};$('sweepBtn').textContent='Stop sweep';
 const res={at:Date.now(),lists:{},sup:[],vals:{},fails:[]},say=t=>$('sweepTxt').textContent=t;
 tl('Sweep started');
 try{
  for(const b of [0x00,0x20,0x40,0x60,0x80,0xA0]){if(R.cancel)break;
   say(`Asking which sensors ${hx2(b+1)}–${hx2(b+0x20)} exist…`);
   await job(async()=>{try{const r=await e.send('01'+hx2(b),3000),l=(r[0]||'').replace(/\s/g,'');
    if(l.startsWith('41'+hx2(b))&&l.length>=12){const bits=parseInt(l.slice(4,12),16)>>>0;res.lists[hx2(b)]=l.slice(4,12);
     for(let i=0;i<32;i++)if(bits&(2**(31-i)))res.sup.push(hx2(b+1+i));tl(`Supported list ${hx2(b)}: ${l.slice(4,12)}`)}
    else{res.fails.push(hx2(b)+': '+(r[0]||'no data'));tl(`Supported list ${hx2(b)}: no answer (${r[0]||'no data'})`)}}
   catch(x){res.fails.push(hx2(b)+': '+x.message);tl(`Supported list ${hx2(b)}: error, ${x.message}`)}},'sensor sweep');
   if(b<0xA0&&!res.sup.includes(hx2(b+0x20))){if(res.lists[hx2(b)])tl(`The engine computer says it has no sensors past ${hx2(b+0x20)}.`);break}}
  const want=res.sup.filter(x=>!['20','40','60','80','A0','C0'].includes(x));
  if(st.sup){const dong=[...st.sup].filter(x=>!['20','40','60','80','A0'].includes(x));
   const extra=want.filter(x=>!st.sup.has(x)),miss=dong.filter(x=>!want.includes(x));
   tl(`Engine computer lists ${want.length} sensors; the dongle's own list has ${dong.length}.`+(extra.length?` Only in the computer's list: ${extra.join(' ')}.`:'')+(miss.length?` Only in the dongle's list: ${miss.join(' ')}.`:' The two lists match.'))}
  for(let i=0;i<want.length&&!R.cancel;i+=8){const g=want.slice(i,i+8);
   for(let t=0;t<2&&!R.cancel;t++){const left=g.filter(x=>!res.vals[x]);if(!left.length)break;
    if(t)tl(`No reading yet from ${left.join(' ')}; asking once more`);
    say(`Reading sensors ${i+1}–${i+g.length} of ${want.length}…`);
    await job(async()=>{try{await e.streamStart(left,(pid,bb)=>{res.vals[pid]=Array.from(bb)});await O.sleep(left.length*380+1500)}
     catch(x){res.fails.push(left.join(',')+': '+x.message);tl(`Reading ${left.join(' ')}: error, ${x.message}`)}
     finally{try{await e.streamStop()}catch(x){}}},'sensor sweep')}}
  for(const pid of want){const v=res.vals[pid],k=O.BY_PID[pid];
   if(!v){tl(`Sensor ${pid}${k?' ('+k.label+')':''}: listed but no reading came back`);continue}
   if(!v.length){tl(`Sensor ${pid}${k?' ('+k.label+')':''}: the dongle sent an empty reply (it may not stream this one)`);continue}
   if(pid==='13'){tl(`Sensor 13 (oxygen sensors present): raw ${v.map(hx2).join(' ')} = ${['B1S1','B1S2','B1S3','B1S4','B2S1','B2S2','B2S3','B2S4'].filter((n,i)=>v[0]&(1<<i)).join(', ')}`);continue}
   let d='';try{if(k&&v.length>=k.bytes){const x=k.dec(...v);d=' = '+(typeof x==='number'?x.toFixed(k.dp??1):x)+' '+k.unit}}catch(x){}
   tl(`Sensor ${pid}${k?' ('+k.label+')':' (not on the page yet)'}: raw ${v.map(hx2).join(' ')}${d}`)}
 }catch(x){tl('Sweep: '+x.message)}
 sweepRun=null;$('sweepBtn').textContent='Start sweep';
 const got=Object.keys(res.vals).length;res.read=got;ls.set('dakSweep',res);
 say(`${R.cancel?'Stopped. ':'Done. '}The engine computer lists ${res.sup.length?res.sup.filter(x=>!['20','40','60','80','A0'].includes(x)).length:'no'} sensors, and ${got} sent a reading.${res.fails.length?' '+res.fails.length+' request(s) failed.':''} Details are in the test log below.`);
 tl(`Sweep finished: ${got} sensors read${res.fails.length?', failures: '+res.fails.join('; '):''}`);
}

async function m06Probe(){
 const e=st.elm;if(!e){toast('Connect first');location.hash='setup';return}
 if(!e.mode06){toast('This needs the Maddox in Innova mode');return}
 $('m06Btn').disabled=true;$('m06Txt').textContent='Asking the engine computer for its test results (can take up to 2 minutes)…';
 let res={at:Date.now(),ok:false};
 await job(async()=>{try{const r=await e.mode06();res.raw=r.raw;
   if(r.type!==0xda){if(e.kind!=='innova'){res.text='The engine computer gave no misfire results through this adapter (raw '+r.raw+').';return}
    res.text=O.dongleErr(r.d)+' (raw '+r.raw+'). RS2 only uses Mode 06 on dongle firmware 01.06.03 or newer, so this is most likely the firmware.';return}
   const recs=O.parseMode06(r.d);res.ok=recs.length>0;res.recs=recs;
   tl(`Mode 06 raw: ${r.raw}`);
   const mis=recs.filter(x=>x.confirmed);
   recs.forEach(x=>tl(`Mode 06 ${O.MID_NAME(x.mid)} (MID ${hx2(x.mid)} TID ${hx2(x.tid)}${x.tid>=0x80?', Chrysler-specific test':''}): ${x.scaled} ${x.unit} (limits ${x.smin}–${x.smax}) ${x.pass?'pass':'OUTSIDE LIMITS'}${x.confirmed?'':' · unverified'} [raw ${x.raw}]`));
   res.text=!recs.length?`Got an answer, but it doesn't look like standard Mode 06 records. Raw is in the test log.`:
    (mis.length?'Misfire counts (standard format, first real reading to be double-checked): '+mis.map(x=>`cyl ${x.mid-0xa1}: ${x.val}`).join(', ')+'. ':'No records in the standard misfire-count format. ')+
    `${recs.length} test results, ${recs.filter(x=>!x.pass).length} outside limits, ${recs.filter(x=>!x.confirmed).length} not yet verified. Raw is kept in the test log.`;
  }catch(x){res.text='No answer within 2 minutes, so most likely not supported by this dongle firmware ('+(e.fwv||'unknown')+'). Harmless.'}},'Mode 06');
 reqLog({what:'Mode 06 (misfire counts)',addr:e.kind==='innova'?'dongle':'7DF',req:e.kind==='innova'?'AD 05':'06 A1-A9',ok:!!res.ok,raw:res.raw||null,formula:'SAE J1979 Mode 06 records',err:res.ok?null:res.text});
 tl('Mode 06: '+res.text);ls.set('dakM06',{at:res.at,answered:res.ok?1:0,text:res.text,raw:res.raw||null});
 $('m06Txt').textContent=res.text;$('m06Btn').disabled=false;
}
$('m06Btn').addEventListener('click',tracked('Mode 06',m06Probe));
async function qualProbe(){
 const e=st.elm;if(!e){toast('Connect first');location.hash='setup';return}
 if(!e.qualify){toast('This check is for ELM327 adapters. The Maddox uses its own protocol.');return}
 if(st.demo){toast('Connect a real adapter for this check');return}
 $('qualBtn').disabled=true;$('qualTxt').textContent='Checking the adapter (about 30 seconds)…';$('qualList').innerHTML='';
 let r=null;try{r=await job(()=>e.qualify(),'adapter check')}catch(x){r={at:Date.now(),verdict:'Check stopped: '+x.message,checks:[]}}
 r.adapter=st.info.adapter||'';ls.set('dakQual',r);
 tl('Adapter check: '+r.verdict);r.checks.forEach(c=>tl(`Adapter check ${c.name}: ${c.result.toUpperCase()}${c.detail?' · '+c.detail:''} [raw ${c.raw}]`));
 drawQual();$('qualBtn').disabled=false}
function drawQual(){const r=ls.get('dakQual',null);if(!r)return;const C={pass:'#2f9e6a',warn:'#c98a14',fail:'#c8423a',info:'#8e96a3'};
 $('qualTxt').textContent=loc(r.at)+': '+r.verdict;
 $('qualList').innerHTML=r.checks.map(c=>`<div><b style="color:${C[c.result]||''}">${c.result.toUpperCase()}</b> ${esc(c.name)}${c.detail?' · '+esc(c.detail):''}</div>`).join('')}
$('qualBtn').addEventListener('click',tracked('Adapter check',qualProbe));drawQual();
$('elmBtn').addEventListener('click',()=>connect(O.BLE,{elm:true}));
// Idle profile: RPM straight from the dongle (command 3C 01, about 10 readings a second) plus battery voltage, for 3 minutes.
// Catches short dips that the normal gauges (one RPM reading every couple of seconds) miss. Read-only.
let idleRun=null;
async function idleProfile(){
 const e=st.elm;if(!e){toast('Connect first');location.hash='setup';return}
 if(!e.dongleRpm){toast('This needs the Maddox in Innova mode');return}
 if(idleRun){idleRun.cancel=true;return}
 const R=idleRun={cancel:false},say=t=>$('idleTxt').innerHTML=t,secs=window.__idleSecs||180,pts=[],volts=[];$('idleBtn').textContent='Stop';
 let cmp='';
 await job(async()=>{
  try{const a=await e.dongleRpm(),b=await e.send('010C',3000),c=await e.dongleRpm();const l=(b[0]||'').replace(/\s/g,'');
   if(l.startsWith('410C')){const p=(parseInt(l.slice(4,6),16)*256+parseInt(l.slice(6,8),16))/4;cmp=`RPM check: dongle 3C said ${a} and ${c}, engine computer PID 0C said ${Math.round(p)}.`;tl(cmp)}}catch(x){tl('RPM source check: '+x.message)}
  const t0=Date.now();let lastV=0;
  while(!R.cancel&&Date.now()-t0<secs*1000){
   try{const r=await e.dongleRpm();pts.push([Date.now()-t0,r])}catch(x){}
   if(Date.now()-lastV>1000){lastV=Date.now();try{volts.push([lastV-t0,await e.battV()])}catch(x){}}
   const n=pts.length,last=n?pts[n-1][1]:null;
   if(n%10===0)say(`Recording idle… <b>${Math.ceil((secs*1000-(Date.now()-t0))/1000)} s</b> left · ${last!=null?last+' rpm':'–'} · ${n} readings`);
   await O.sleep(60)}
 },'idle profile');
 idleRun=null;$('idleBtn').textContent='Start idle profile';
 if(pts.length<20){say('Not enough RPM readings came back ('+pts.length+'). Is the engine running?');return}
 const rs=pts.map(p=>p[1]),srt=rs.slice().sort((a,b)=>a-b),med=srt[Math.floor(srt.length/2)],dur=(pts[pts.length-1][0]-pts[0][0])/1000;
 const dips=[];let inDip=null;
 pts.forEach(([t,r])=>{if(r<med-100){if(!inDip)inDip={t,min:r,end:t};else{inDip.min=Math.min(inDip.min,r);inDip.end=t}}else if(inDip){dips.push(inDip);inDip=null}});if(inDip)dips.push(inDip);
 const vs=volts.map(v=>v[1]),text=`${pts.length} RPM readings over ${Math.round(dur)} s (${(pts.length/dur).toFixed(1)} per second). Median ${med} rpm, lowest ${srt[0]}, highest ${srt[srt.length-1]}. ${dips.length} dip${dips.length===1?'':'s'} of 100+ rpm below median${dips.length?': '+dips.slice(0,12).map(d=>`${(d.t/1000).toFixed(1)} s to ${d.min} rpm (${Math.round(d.end-d.t)} ms)`).join(', '):''}.${vs.length?` Battery ${Math.min(...vs).toFixed(2)}–${Math.max(...vs).toFixed(2)} V.`:''} ${cmp}`;
 tl('Idle profile: '+text);
 const h=ls.get('dakIdle',[]);h.push({at:Date.now(),text,med,min:srt[0],dips:dips.length,rps:+(pts.length/dur).toFixed(1)});ls.set('dakIdle',h.slice(-10));
 if(st.rec)(st.rec.idle=st.rec.idle||[]).push({at:Date.now(),rpm:pts,volts});
 say(`<div class="res"><div>Median<br><b>${med} rpm</b></div><div>Lowest<br><b>${srt[0]} rpm</b></div><div>Dips<br><b>${dips.length}</b></div></div><div class="sub" style="margin-top:6px">${esc(text)}</div>`);
}
$('idleBtn').addEventListener('click',tracked('Idle profile',idleProfile,()=>{if(!idleRun)return false;idleRun.cancel=true;$('idleTxt').innerHTML='Stopping… finishing the last reading.'}));
// Experimental, read-only: Chrysler KWP service 21, local ID 18 (transmission temp on 2006-era Dakota PCMs, per OBDb captures),
// sent through the same single-read command. Counts only if the reply echoes 61 18.
async function ttProbe(){
 const e=st.elm;if(!e){toast('Connect first');location.hash='setup';return}
 if(e.enh)return ttEnh(e);
 if(!e.probe){toast('This needs an ELM327 adapter or the Maddox');return}
 $('ttBtn').disabled=true;let txt;
 await job(async()=>{try{const r=await e.probe(0x21,0x18,3000);const d=r.d;
   const i=d.findIndex((x,k)=>x===0x61&&d[k+1]===0x18);
   if(r.type===0xda&&i>=0&&d.length>=i+4){const f=((d[i+2]<<8|d[i+3])/64-40);txt=`Answered: about ${f.toFixed(0)} °F (raw ${r.raw}). Send me the log so I can double-check the decode.`}
   else txt=`No: the reply ${r.type===0xda?'came back as normal live data (marked '+hx2(d[0]||0)+')':'was a refusal'}, raw ${r.raw}.`}
  catch(x){txt='No answer: '+x.message}},'trans temp probe');
 reqLog({what:'Trans temp probe',addr:'dongle',req:'AD 42 [32 00 21 18]',ok:/^Answered/.test(txt),raw:(txt.match(/raw ([^)]*)/)||[])[1]||null,formula:'(256A+B)/64 - 40 (OBDb 2006 Dakota)',err:/^Answered/.test(txt)?null:txt});
 tl('Trans temp probe (21 18): '+txt);ls.set('dakTT',{at:Date.now(),text:txt});$('ttTxt').textContent=txt;$('ttBtn').disabled=false;
}
// ELM327 adapters: ask each trans temp candidate in the enhanced register once (read-only, services 21 and 22). None is confirmed on
// this truck, so each result is shown on its own with its raw bytes and never fed to the gauges.
async function ttEnh(e){
 $('ttBtn').disabled=true;$('ttTxt').textContent='Asking for trans temp '+O.ENH.filter(d=>d.id.startsWith('tt_')).length+' different ways…';const out=[];
 try{await job(async()=>{for(const d of O.ENH.filter(x=>x.id.startsWith('tt_'))){
   let r;try{r=await e.enh(d)}catch(x){r={ok:false,err:x.message}}
   const val=r.ok?r.value.toFixed(1)+' '+d.unit:null;
   reqLog({what:d.name+' (unconfirmed)',addr:d.hdr,req:d.req,ok:r.ok,value:val,raw:r.raw||null,formula:d.formula,err:r.ok?null:r.err});
   tl(`${d.name}: ${r.ok?val:r.err} [raw ${r.raw||'none'}]`);out.push(`${d.name}: ${r.ok?val+' (raw '+r.raw+')':r.err}`)}},'trans temp probe')}
 finally{$('ttBtn').disabled=false}
 const txt='Unconfirmed until it tracks the real temperature. '+out.join('; ');ls.set('dakTT',{at:Date.now(),text:txt});$('ttTxt').textContent=txt;
}
$('ttBtn').addEventListener('click',tracked('Trans temp probe',ttProbe));
async function oemDisc(){
 const e=st.elm;if(!e){toast('Connect first');location.hash='setup';return}
 if(!e.oemDiscover){toast('This needs the Maddox in Innova mode');return}
 $('oemBtn').disabled=true;$('oemTxt').textContent='Asking the dongle for every OEM item it supports…';let res;
 await job(async()=>{try{res=await e.oemDiscover()}catch(x){res={ok:false,text:'No answer: '+x.message}}},'OEM discovery');
 let txt;
 if(!res.ok)txt=`Refused: ${res.text}${res.raw?' (raw '+res.raw+')':''}. That was expected on this dongle; it's harmless.`;
 else{txt=`${res.ids.length} item ids came back. `+res.vals.map(v=>v.err?`${v.name}: ${v.err}`:`${v.name} = ${v.value}`).join('; ');res.vals.forEach(v=>tl(`OEM ${v.name}: ${v.err||v.value} [raw ${v.raw||''}]`))}
 reqLog({what:'OEM discovery (all items)',addr:'dongle',req:'61 01',ok:!!res.ok,raw:res.raw||null,formula:'LE16 ids, then 62 id → LE double',err:res.ok?null:res.text});
 tl('OEM discovery (61 01): '+txt+(res.raw?' [raw '+res.raw+']':''));ls.set('dakOEM',{at:Date.now(),text:txt,raw:res.raw||null});
 $('oemTxt').textContent=txt;$('oemBtn').disabled=false;
}
$('oemBtn').addEventListener('click',tracked('OEM items',oemDisc));

$('sweepBtn').addEventListener('click',tracked('Sensor sweep',pidSweep,()=>{if(!sweepRun)return false;sweepRun.cancel=true;tl('Sweep: stopped by a tap on Stop')}));setTimeout(drawBatt,0);
// Recording profiles: fewer sensors = each one read more often. The Maddox streams about 3 readings a second in total,
// so 6 sensors ≈ one reading each every 2 s, 37 sensors ≈ every 12 s. For faster RPM use the Idle profile test (about 10 a second).
const PROFILES={
 all:{name:'Comprehensive (every sensor)',keys:null},
 idle:{name:'Rough idle',keys:['rpm','map','adv','tps','stft1','stft2'],tip:'Warm, in Park. Also run the Idle profile test for fast RPM.'},
 fuel:{name:'Fuel system',keys:['stft1','stft2','ltft1','ltft2','o2b1','o2b2','o2b1s2','o2b2s2']},
 trans:{name:'Transmission',keys:['spd','rpm','load','tps','ect','aload'],tip:'Trans temp is read on its own card about once a minute (Maddox only) and saved with the recording. The other transmission sensors do not come through the Maddox.'},
 cold:{name:'Cold start',keys:['rpm','ect','iat','volt','fss','stft1','stft2','run']},
 elec:{name:'Electrical',keys:['volt','rpm','load','ect']},
 hwy:{name:'Highway economy',keys:['spd','rpm','load','map','iat','tps','stft1','ltft1']}
};
function recKeys(){const pr=PROFILES[$('prof')?$('prof').value:'all']||PROFILES.all;const ok=p=>!st.sup||st.sup.has(p.pid);
 return pr.keys?pr.keys.filter(k=>O.BY_KEY[k]&&ok(O.BY_KEY[k])):O.PIDS.filter(ok).map(p=>p.key)}
function showSaved(r){const s=$('saved');s.hidden=false;
 const n=ls.get('dakRecCount',0)+1;ls.set('dakRecCount',n);const askOdo=n%3===1;
 s.innerHTML=`<h3>✓ Recording saved</h3><div class="sub">${esc(r.name)} · ${dur(r.end-r.start)} · ${r.keys.length} sensors · ${r.rows.length.toLocaleString()} rows</div>
 <div class="acts"><button class="pri" data-sv="json">Download everything</button><button data-sv="csv">Spreadsheet (CSV)</button><button data-sv="share">Share…</button></div>
 <div class="acts"><button data-sv="new" id="svNew">Start a new recording</button></div>
 ${askOdo?`<div class="odo"><label>Quick check: what's the odometer right now? <input id="odoIn" inputmode="numeric" placeholder="e.g. 144500"></label> <button data-sv="odo">Save</button></div>`:''}
 <ol class="sub"><li>Tap <b>Download everything</b>. It saves to your Downloads folder.</li><li>Open your <b>Dakota</b> project in the Claude app, tap <b>+</b>, then attach the file from Downloads.</li><li><b>Share…</b> also works, but the Claude app opens it in a new chat, not your project.</li></ol>`;
 st.lastLog=r;s.scrollIntoView({behavior:'smooth',block:'center'})}
$('saved').addEventListener('click',async e=>{const b=e.target.closest('[data-sv]');if(!b)return;const l=st.lastLog;if(!l){toast('Open Logs to find it');return}
 if(b.dataset.sv==='odo'){const v=parseInt(($('odoIn').value||'').replace(/\D/g,''),10);if(!v){toast('Type the miles first');return}l.odo=v;ls.set('dakOdo',{mi:v,at:Date.now()});await db.put(l);b.closest('.odo').innerHTML='<span class="sub">Odometer saved: '+v.toLocaleString()+' mi</span>';toast('Odometer saved');return}
 if(b.dataset.sv==='new'){newRec();return}
 $('svNew').className='pri';if(b.dataset.sv==='share')share(l);else if(b.dataset.sv==='json'){download(fname(l).replace(/\.csv$/,'.json'),json(l));toast('Saved to Downloads')}else{download(fname(l),csv(l));toast('Saved to Downloads')}});
// One tap to a fresh recording, any time. A running one is saved first. The scanner stays connected; if it is not, this connects.
async function newRec(){
 if(st.busy){toast('Still connecting. Recording starts by itself.');return}
 if(!st.elm){st.wantRec=true;await connect(O.BLE);st.wantRec=false;if(st.elm&&!st.rec)await recStart();return}
 const had=!!st.rec;if(had)await recStop(true);await recStart();if(had)toast('Saved under Logs. New recording started.')}
$('newRecBtn').addEventListener('click',newRec);
function recRow(){const r=st.rec,now=Date.now(),prev=r.last||r.start-1000;
 if(r.last&&now-r.last>5000&&!(r.marks||[]).some(m=>m.gap&&m.t>=r.last-1000))(r.marks=r.marks||[]).push({t:r.last,note:`no rows for ${Math.round((now-r.last)/1000)} s (cause unknown)`,gap:1});r.rows.push([now,...r.keys.map(k=>(st.ts[k]||0)>prev?(st.vals[k]??null):null)]);r.last=now}
function defaultName(){const h=new Date().getHours();return (h<11?'Morning':h<17?'Afternoon':'Evening')+' drive'}
function drawRec(){
 $('newRecBtn').hidden=!st.rec;const b=$('recBtn');b.classList.toggle('idle',!st.rec);b.classList.toggle('on',!!st.rec);b.setAttribute('aria-label',st.rec?'Stop recording':'Start recording');$('recLbl').textContent=st.rec?'Stop recording':'Start recording';
 if(st.rec){const e=Math.floor((Date.now()-st.rec.start)/1000);$('clock').textContent=String(Math.floor(e/60)).padStart(2,'0')+':'+String(e%60).padStart(2,'0');$('recTxt').textContent=`Recording all ${st.rec.keys.length} sensors · ${st.rec.rows.length.toLocaleString()} rows · tap Stop when done`}
 else{$('clock').textContent='00:00';$('recTxt').textContent=st.elm?`Live. Recording saves every sensor the truck offers${st.sup?' ('+recKeys().length+')':''}, once a second, even ones not on screen.`:'Connect to the truck, then tap Start recording'}
}
$('recBtn').addEventListener('click',()=>{if(window.AUTO)AUTO.hold=!!st.rec;st.rec?recStop():recStart()});
// Big status button on the dashboard: red = not connected, amber = connecting or waiting, blue = paused for a test, green = live data arriving.
function liveState(){
 if(st.relinking)return ['s-off','Disconnected · reconnecting',(st.rec?'Nothing is being recorded right now. ':'')+(st.relinking.tries>2?'Tap here to pick the scanner again.':'Trying by itself…')];
 if(!st.elm&&st.waitKey)return ['s-wait','Waiting for the key','Turn the key to ON, or just start the truck.'+(st.waitKey.v?' Battery at the plug: '+st.waitKey.v.toFixed(1)+' V':'')];
 if(!st.elm)return st.busy?['s-wait','Connecting…','Working on it. No need to tap again.']:['s-off','Not connected','Tap here to connect to the truck'];
 if(st.demo)return ['s-ok','Demo truck','Pretend data, not the real truck'];
 const last=Math.max(0,...Object.values(st.ts));const age=last?(Date.now()-last)/1000:null;
 if(st.pause)return ['s-job','Connected · busy',(TT.running?'Reading trans temp':st.scanMsg||'Running a test or code scan')+'. Gauges resume in a few seconds.'];
 if(st.keyOff)return ['s-wait','Connected · the key looks off','No reading for '+Math.round(age)+' s'+(st.rec?', so nothing is being recorded':'')+'. Unplug the scanner if you are done.'];
 if(age==null||age>6)return ['s-wait',st.rec?'Recording paused · no readings':'Connected · waiting for data',age==null?'Starting live data…':'No new reading for '+Math.round(age)+' s'];
 return ['s-ok',st.rec?'RECORDING · live':'LIVE · reading the truck',(st.rec?'':'Not recording. ')+'Last reading '+(age<1.5?'just now':Math.round(age)+' s ago')];
}
function drawLive(){const b=$('liveBtn');if(!b)return;const [c,t,s]=liveState();if(!b.classList.contains(c)){b.className='livebtn '+c};$('liveTop').textContent=t;$('liveSub').textContent=s;b.setAttribute('aria-label',t+'. '+s);
 const bb=$('bleBtn');bb.textContent=st.busy&&!st.elm?'Connecting…':st.elm&&!st.demo?'Connected ✓ (tap to reconnect)':'Bluetooth';bb.classList.toggle('conok',!!(st.elm&&!st.demo))}
$('liveBtn').addEventListener('click',()=>{if(st.relinking&&!st.busy){connect(O.BLE,{elm:true});return}if(st.busy){toast('Still connecting. Give it a few seconds.');return}if(st.elm){toast(st.demo?'Demo truck is running.':'Already connected. Gauges are live.');return}connect(O.BLE)});
setInterval(drawLive,500);
$('markBtn').addEventListener('click',()=>{if(!st.rec){toast('Start recording to mark moments');return}const note=`Mark ${st.rec.marks.length+1}`;st.rec.marks.push({t:Date.now(),note});toast(note+' saved')});

// ---------- dashboard ----------
const pts=(a,w,h,mn,mx)=>{if(a.length<2)return'';const r=mx-mn||1;return a.map((v,i)=>`${(i/(a.length-1)*w).toFixed(1)},${(h-3-(v-mn)/r*(h-6)).toFixed(1)}`).join(' ')};
const mm=k=>{const h=st.hist[k]||[];if(!h.length)return'';const d=K(k).dp;return `${Math.min(...h).toFixed(d)} – ${Math.max(...h).toFixed(d)}`};
const isOn=k=>active().includes(k);
function age(k){const t=st.ts[k];if(!t)return'';const s=Math.round((Date.now()-t)/1000);return s>=8?` · ${s}s ago`:''}
function groups(){
 const keys=active();const g=[...new Set(O.PIDS.map(p=>p.group))];
 $('groups').innerHTML=keys.length?g.map(c=>{const l=O.PIDS.filter(p=>p.group===c&&keys.includes(p.key));return l.length?`<div class="grp"><h3>${c}</h3><div class="dense">${l.map(p=>`<div class="cell"><span class="lab">${p.label} <span class="kind k-${p.kind}" title="${esc(p.src)}">${p.kind}</span></span>${st.vals[p.key]==null&&st.elm?`<span class="num wait">waiting…</span><div class="mm">read in turn, every few seconds</div></div>`:`<span class="num">${fmt(p.key,st.vals[p.key])}</span><span class="u">${p.unit}</span><div class="mm">${mm(p.key)}${age(p.key)}</div></div>`}`).join('')}</div></div>`:''}).join(''):'<p class="empty">No sensors picked. Choose some under Sensors.</p>';
}
function ess(){$('ess').innerHTML=E.map(k=>{const p=K(k),h=st.hist[k]||[],on=!st.sup||st.sup.has(p.pid);return `<div class="cell${on?'':' off'}"><span class="lab">${p.label}</span><span class="num">${on&&Date.now()-(st.ts[k]||0)<20000?fmt(k,st.vals[k]):'–'}</span><span class="u">${p.unit}</span>${on?`<svg viewBox="0 0 100 24" preserveAspectRatio="none"><polyline fill="none" stroke="var(--red)" stroke-width="1.6" vector-effect="non-scaling-stroke" points="${pts(h,100,24,Math.min(...h),Math.max(...h))}"/></svg>`:'<div class="mm">Truck does not report this</div>'}</div>`}).join('')}
function mult(){const box=$('mult');const w=Math.max(200,(box.clientWidth||600)-140);const C=['var(--red)','var(--ink)'];
 box.innerHTML=LANES.map(([n,ks])=>{const use=ks.filter(isOn);const all=use.flatMap(k=>st.hist[k]||[]);const mn=Math.min(...all),mx=Math.max(...all);
  return `<div class="lane"><div class="k">${n}<b>${use.length?use.map(k=>fmt(k,st.vals[k])).join(' / '):'–'}</b></div>${use.length?`<svg viewBox="0 0 ${w} 56" preserveAspectRatio="none">${use.map((k,i)=>`<polyline fill="none" stroke="${C[i]}" stroke-width="2" points="${pts(st.hist[k]||[],w,56,mn,mx)}"/>`).join('')}</svg>`:'<span class="sub">Not picked or not offered by the truck</span>'}</div>`}).join('')}
const multRO=new ResizeObserver(()=>st.cur==='dash'&&!st.phone&&mult());multRO.observe($('mult'));
function glance(){
 const v=st.vals,r=[];
 if(v.volt!=null)r.push(['Charging',`${v.volt.toFixed(2)} V`,v.volt<13.2?'<span class="no">Low for a running engine. Normal is 13.8–14.8 V</span>':v.volt>15?'<span class="no">High. Normal is 13.8–14.8 V</span>':'Normal range is 13.8–14.8 V with the engine running']);
 if(v.stft1!=null&&v.ltft1!=null){const a=v.stft1+v.ltft1,b=v.stft2!=null&&v.ltft2!=null?v.stft2+v.ltft2:null;const bad=Math.abs(a)>10||(b!=null&&Math.abs(b)>10);r.push(['Fuel trims',`${a.toFixed(1)}%${b!=null?' / '+b.toFixed(1)+'%':''}`,bad?'<span class="no">Over ±10% total. Worth a closer look</span>':'Total, bank 1 / bank 2. Under ±10% is healthy'])}
 if(v.fss)r.push(['Fuel system',esc(v.fss),'Closed loop means the O2 sensors are steering the fuel']);
 if(v.ect!=null)r.push(['Coolant',`${v.ect.toFixed(0)} °F`,v.ect>230?'<span class="no">Running hot</span>':'Fully warm is about 195–220 °F']);
 r.push(['Engine codes',st.codes?(st.codes.stored.length?`<span class="no">${st.codes.stored.length} stored</span>`:'None'):'Not read yet',st.codes&&st.codes.pending.length?`${st.codes.pending.length} pending`:'']);
 $('glance').innerHTML=r.map(x=>`<tr><td>${x[0]}</td><td><b>${x[1]}</b><div class="sub">${x[2]}</div></td></tr>`).join('');
}
function alertCard(){
 const a=$('alert');
 if(!st.elm){a.innerHTML=`<div><b>Not connected.</b> <span class="sub">Plug in the dongle, key On, then connect.</span></div><button data-go="setup">Connect</button>`;return}
 if(st.scanMsg){a.innerHTML=`<div><b>${esc(st.scanMsg)}</b> <span class="sub">Gauges keep running. Codes show up here when it finishes.</span></div><button data-go="codes">Codes</button>`;return}
 const c=st.codes,n=c?(c.items?c.items.length:c.stored.length+c.pending.length+c.perm.length):0,what=c&&c.items?'code':'engine code';
 a.innerHTML=`<div><b>${c?(n?n+' '+what+(n>1?'s':'')+(c.items?' in '+new Set(c.items.map(i=>i.mod)).size+' module'+(new Set(c.items.map(i=>i.mod)).size>1?'s':''):''):'No '+what+'s'):'Codes not read yet'}.</b> <span class="sub">${st.mon?(st.mon.mil?'Check engine light ON · ':'Check engine light off · ')+(st.mon.list.every(m=>m.status!=='Not ready')?'emissions ready':'some monitors not ready'):''}</span></div><button data-go="codes">Review codes</button>`;
}
function liveDraw(){drawRec();if(st.cur!=='dash')return;alertCard();if(st.phone)ess();else{groups();mult();glance()}}
setInterval(liveDraw,600);

// ---------- codes ----------
async function readCodesInn(quiet,bg,full){
 const e=st.elm;const items=[],mods=[],scan=[];let n=0;
 if(st.scanning){toast('A code scan is already running');return}
 st.scanning=true;const show=t=>{st.scanMsg=t;$('codeWhen').textContent=t;alertCard()};
 try{
  log(bg?'Code scan running in the background, between live readings…':'Scanning every module the dongle knows (about a minute)…');
  let list;try{list=await job(()=>e.modules(),'code scan: module list')}catch(x){log('Module list: '+x.message);list=[{sys:1,id:1}]}
  const AB=ls.get('dakAbsent2',{}),week=7*24*3600e3;for(const k in AB)if(Date.now()-AB[k]>week)delete AB[k];
  if(full){for(const k in AB)delete AB[k];log('  Full scan: asking every module, including ones that did not answer before')}
  const absent=new Set(Object.keys(AB).map(Number));
  {const skip=list.filter(m=>absent.has(m.id));if(skip.length){log(`  Skipping ${skip.length} module(s) that never answer: ${skip.map(m=>O.modName(m.id)).join(', ')}`);skip.forEach(m=>scan.push({name:O.modName(m.id),status:'skipped',codes:[]}))}list=list.filter(m=>!absent.has(m.id))}
  for(const m of list){
   if(st.elm!==e)break;
   n++;const name=O.modName(m.id);show(`Scanning modules ${n} of ${list.length}: ${name}…`);
   let r=null,err='';
   await job(async()=>{for(let t=0;t<2&&!r;t++){
    if(t){log(`  ${name}: trying once more`);try{await e.modules()}catch(x){}}
    try{r=await e.moduleCodes(m)}catch(x){err=x.message}}},'code scan: '+name);
   const row={name,status:'',codes:[]};scan.push(row);
   if(!r){row.status='timeout';log(`  ${name}: no reply (${err})`)}
   else if(!r.ok){row.status='absent';absent.add(m.id);AB[m.id]=AB[m.id]||Date.now();log(`  ${name}: the dongle reports no response from this module (probably not installed; skipped for 7 days, or until a full scan)`)}
   else{row.status=r.codes.length?'codes':'clean';row.codes=r.codes;mods.push({...m,name,codes:r.codes});
    log(`  ${name}: ${r.codes.length?r.codes.map(c=>c.d+(c.active?' active':' stored')+' (status 0x'+c.status.toString(16).padStart(2,'0')+')').join(', '):'no codes'}`);
    for(const c of r.codes)items.push({d:c.d,cls:c.active?'active':'stored',lab:c.active?'Active':'Stored',mod:name+' · status 0x'+c.status.toString(16).padStart(2,'0')})}
   if(r&&r.ok){absent.delete(m.id);delete AB[m.id]}ls.set('dakAbsent2',AB);
   if(bg)await O.sleep(15000); // let the gauges run between modules
  }
 }finally{st.scanning=false;st.scanMsg=''}
 if(st.elm!==e)return;
 st.innMods=mods;
 st.codes={stored:items.filter(i=>/PCM/.test(i.mod)).map(i=>i.d),pending:[],perm:[],items,scan,at:Date.now()};codeHist({at:Date.now(),kind:'scan',codes:items.map(i=>i.d+' '+i.lab.toLowerCase()+' ('+i.mod+')'),incomplete:scan.filter(r=>r.status==='timeout').map(r=>r.name)});st.ff=null;
 log(`Codes: ${items.length} found in ${mods.length} modules that answered`);
 if(!quiet)toast('Codes read');drawCodes();route();alertCard();
}
async function readCodes(quiet){
 if(!st.elm){toast('Connect first');return}
 if(st.elm.kind==='innova')return readCodesInn(quiet);
 const can=st.elm.can;let got=false;
 await job(async()=>{
  const miss=[];const g=async(c,h)=>{try{const l=await st.elm.send(c,5000);if(!l.some(x=>x.replace(/\s/g,'').replace(/^\d:/,'').startsWith(h)))miss.push(c);return O.dtcs(l,h,can)}catch(e){log(c+': '+e.message);miss.push(c);return[]}};
  const stored=await g('03','43'),pending=await g('07','47'),perm=await g('0A','4A');
  got=!miss.includes('03');if(!got)return; // no answer is not the same as no codes
  st.codes={stored,pending,perm,at:Date.now(),missed:miss};codeHist({at:Date.now(),kind:'scan',codes:[...stored.map(d=>d+' stored'),...pending.map(d=>d+' pending'),...perm.map(d=>d+' permanent')].map(x=>x+' (engine)')});
  st.ff=null;
  if(stored.length){try{const ff={};for(const k of ['load','ect','stft1','ltft1','stft2','ltft2','map','rpm','spd','adv','iat','tps','fss']){const v=O.mode02(await st.elm.send('02'+K(k).pid+'00',2500),K(k));if(v!==null)ff[k]=v}st.ff=ff}catch(e){log('Freeze frame: '+e.message)}}
 });
 if(!got){log('Codes: the engine computer did not answer, so nothing changed');if(!quiet)toast('No answer to the code request. Try again.');return false}
 await readMonitors();
 log(`Codes: ${st.codes.stored.length} stored, ${st.codes.pending.length} pending, ${st.codes.perm.length} permanent`);
 if(!quiet)toast('Codes read');drawCodes();return true;
}
async function readMonitors(){if(!st.elm)return;await job(async()=>{try{st.mon=O.monitors(await st.elm.send('0101',3000))}catch(e){log('Monitors: '+e.message)}},'monitors');drawMon()}
function drawCodes(){
 const c=st.codes;
 if(!c){$('codeList').innerHTML='';return}
 $('codeWhen').textContent='Read at '+new Date(c.at).toLocaleTimeString()+(st.demo?' from the demo truck':'');
 const all=c.items?c.items.map(i=>[i.d,i.cls,i.lab,i.mod]):[...c.stored.map(d=>[d,'active','Stored']),...c.pending.map(d=>[d,'pending','Pending']),...c.perm.map(d=>[d,'stored','Permanent'])];
 $('codeList').innerHTML=all.length?all.map(([d,cls,lab,mod])=>{const t=O.DTC_TXT[d];return `<details class="code"><summary><span class="cid">${esc(d)}</span><span><b>${t?esc(t):esc(O.DTC_AREA(d))+' code'}</b><div class="sub">${esc(mod||O.DTC_AREA(d))}</div></span><span class="tag ${cls}">${lab}</span></summary><div class="cbody"><div><h4>What the status means</h4><p>${lab==='Active'?'The fault is happening right now.':mod&&lab==='Stored'?'Seen before, not happening right now.':lab==='Stored'?'Confirmed fault. Usually turns on the check engine light.':lab==='Pending'?'Seen once. It becomes Stored if it happens again on another drive.':'Can only be erased by the truck itself after it passes the self-test.'}</p></div><div><h4>Next step</h4><p>${t?'':'No built-in note for this exact code yet. '}Ask Claude for likely causes and what to check on a 4.7L.</p><button data-ask="${esc(d)}|${lab}" style="margin-top:8px">Copy question for Claude</button></div></div></details>`}).join(''):`<div class="card"><b class="ok">No codes.</b> <span class="sub">${c.items?'No module reported a code.':'Stored, pending and permanent all empty.'}</span></div>`;
 $('codeList').insertAdjacentHTML('beforeend',c.scan?`<div class="card"><b>Modules scanned</b><dl style="margin-top:8px">${c.scan.map(s=>`<dt>${esc(s.name)}</dt><dd class="${s.status==='codes'?'warn':s.status==='timeout'?'bad':''}">${s.status==='codes'?s.codes.length+' code'+(s.codes.length>1?'s':''):s.status==='clean'?'No codes':s.status==='absent'?'No response (likely not installed)':s.status==='skipped'?'Skipped (no response last time)':'No reply. Scan again'}</dd>`).join('')}</dl></div>`:'');
 $('ff').innerHTML=st.ff&&Object.keys(st.ff).length?`<dl>${Object.entries(st.ff).map(([k,v])=>`<dt>${K(k).label}</dt><dd>${esc(fmt(k,v))} ${K(k).unit}</dd>`).join('')}</dl>`:(c.stored.length?'The truck sent no freeze frame.':'None, because there are no stored engine codes.');
}
function drawMon(){
 const m=st.mon;if(!m)return;
 $('milTxt').textContent=`Check engine light ${m.mil?'ON':'off'} · ${m.count} code${m.count===1?'':'s'} counted by the engine computer`;
 $('monT').innerHTML=m.list.map(x=>`<tr><td>${x.name}</td><td>${x.status==='Ready'?'<span class="ok">Ready</span>':x.status==='Not ready'?'<span class="no">Not ready</span>':'<span class="sub">Not on this truck</span>'}</td></tr>`).join('');
}
$('codeList').addEventListener('click',async e=>{const b=e.target.closest('[data-ask]');if(!b)return;const [d,lab]=b.dataset.ask.split('|');
 const q=`2008 Dodge Dakota 4.7L V8, about 144k miles. Engine code ${d} (${lab.toLowerCase()})${O.DTC_TXT[d]?': '+O.DTC_TXT[d]:''}. What does it mean on this truck, what are the likely causes from most to least common, and what should I check first?`+(st.ff&&Object.keys(st.ff).length?'\nFreeze frame: '+Object.entries(st.ff).map(([k,v])=>K(k).label+' '+fmt(k,v)+' '+K(k).unit).join(', '):'');
 try{await navigator.clipboard.writeText(q);toast('Copied. Paste it into Claude')}catch(x){toast('Copy failed')}});
$('readBtn').addEventListener('click',()=>readCodes(false));
if($('prof'))$('prof').value=ls.get('dakProf','all');
$('fullScanBtn').addEventListener('click',()=>{if(!st.elm||st.elm.kind!=='innova'){toast('Full scan needs the Maddox in Innova mode');return}readCodesInn(false,false,true)});
$('clrBtn').addEventListener('click',()=>{if(!st.elm){toast('Connect first');return}
 if(st.elm.kind==='innova'){const ms=(st.innMods||[]).filter(m=>m.codes.length&&!O.NO_ERASE.has(m.id));if(!ms.length){toast('Read codes first. Nothing to erase.');return}
  ask('Erase codes in '+ms.length+' module'+(ms.length>1?'s':'')+'?',ms.map(m=>m.name+': '+m.codes.map(c=>c.d).join(', ')).join(' · ')+'. Active faults come right back. Erasing engine codes resets the emissions monitors. Key On, engine off is best.','Erase codes',async()=>{
   await job(async()=>{for(const m of ms){try{const ok=await st.elm.moduleErase(m);log(`Erase ${m.name}: ${ok?'done':'refused'}`)}catch(x){log(`Erase ${m.name}: ${x.message}`)}}});
   codeHist({at:Date.now(),kind:'erase',modules:ms.map(m=>m.name),codes:ms.flatMap(m=>m.codes.map(c=>c.d))});
   await readCodes(true);toast('Erase finished. See the code list.')});return}
 ask('Clear all engine codes?','This turns off the check engine light and erases freeze frame data. The emissions monitors reset too, so the truck would fail a smog check until it has been driven for a few days. Engine off, key On is best.','Clear codes',async()=>{await job(async()=>{try{const r=await st.elm.send('04',5000);log('Clear → '+r.join(' '))}catch(e){log('Clear: '+e.message)}});await readCodes(true);toast('Codes cleared')})});

// ---------- sensors ----------
function pick(){
 const cats=[...new Set(O.PIDS.map(p=>p.group))];
 $('pick').innerHTML=cats.map(c=>`<div class="cat">${c}</div><div class="pick">${O.PIDS.filter(p=>p.group===c).map(p=>{const na=st.sup&&!st.sup.has(p.pid);return `<label class="${na?'na':''}"><input type="checkbox" data-k="${p.key}"${st.on.has(p.key)?' checked':''}${na?' disabled':''}>${p.label}<small>${na?'not offered':p.unit}</small></label>`}).join('')}</div>`).join('');rate()}
function rate(){const n=active().length;const r=st.rate||14;$('selCount').textContent=n;$('hz').textContent=n?(r/n).toFixed(1):'–';$('rateNote').textContent=st.rate?`Right now the dongle is doing ${st.rate.toFixed(1)} reads a second, shared by everything you pick.`:'The dongle shares its speed across everything you pick. Around 10–20 reads a second is typical.'}
$('pick').addEventListener('change',e=>{const k=e.target.dataset.k;e.target.checked?st.on.add(k):st.on.delete(k);saveOn();rate()});
$('presets').innerHTML=Object.keys(PRESETS).map(n=>`<button data-p="${n}">${n}</button>`).join('')+'<button data-p="">Clear all</button>';
$('presets').addEventListener('click',e=>{const p=e.target.dataset.p;if(p===undefined)return;st.on.clear();(PRESETS[p]||[]).forEach(k=>st.on.add(k));saveOn();pick()});

// ---------- logs, CSV, summary ----------
const dur=ms=>{const s=Math.round(ms/1000);return s<60?s+' s':Math.floor(s/60)+' min'+(s%60?' '+s%60+' s':'')};
function csv(l){
 const head=['local time','time (UTC)','seconds',...l.keys.map(k=>K(k).label+' ('+[K(k).unit,'PID '+K(k).pid].filter(Boolean).join(', ')+')'),'mark'];
 const q=v=>/[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v;
 const marks=[...(l.marks||[])].sort((a,b)=>a.t-b.t);
 const rows=l.rows.map(r=>{const m=marks.length&&marks[0].t<=r[0]?marks.shift().note:'';return [loc(r[0]),new Date(r[0]).toISOString(),((r[0]-l.start)/1000).toFixed(1),...r.slice(1).map((v,i)=>v==null?'':typeof v==='number'?v.toFixed(Math.max(K(l.keys[i]).dp??0,1)):v),m]});
 if(l.tt&&l.tt.length){head.push('Trans temp (°F, '+ttSrc(l)+', raw/64, provisional; blank = no new read)');const q2=l.tt.filter(x=>x.f!=null).sort((a,b)=>a.t-b.t);let j=0;rows.forEach((r,i)=>{const t=l.rows[i][0];let v='';while(j<q2.length&&q2[j].t<=t){v=q2[j].f.toFixed(1);j++}r.push(v)})}
 if(l.lp&&l.lp.length){head.push('Trans line pressure (psi, request 7E0 21 17, provisional)','Trans line pressure requested (psi)');const q2=l.lp.filter(x=>x.psi!=null).sort((a,b)=>a.t-b.t);let j=0;rows.forEach((r,i)=>{const t=l.rows[i][0];let v=['',''];while(j<q2.length&&q2[j].t<=t){v=[q2[j].psi,q2[j].want];j++}r.push(...v)})}
 head.push('odometer (mi)');rows.forEach((r,i)=>r.push(i===0&&l.odo?l.odo:''));
 const pre=summary(l,true).split('\n').map(x=>'# '+x).join('\n');
 return pre+'\n# ---- recorded data below ----\n'+[head,...rows].map(r=>r.map(x=>q(String(x))).join(',')).join('\n');
}
// Same data as the CSV plus what each value is, the codes and the test results, for tools and for Claude.
function json(l){
 const sens=l.keys.map(k=>{const p=K(k);return {key:k,pid:p.pid,label:p.label,unit:p.unit,kind:p.kind,formula:p.formula,source:p.src,confidence:p.conf}});
 const marks=(l.marks||[]).slice().sort((a,b)=>a.t-b.t);
 return JSON.stringify({format:'dakota-live-data log v1',vehicle:'2008 Dodge Dakota 4.7L V8',name:l.name,
  start_local:loc(l.start),start_utc:new Date(l.start).toISOString(),end_utc:new Date(l.end||l.start).toISOString(),
  odometer_mi:l.odo||null,demo:!!l.demo,
  note:'Each row holds only values read fresh since the previous row. A missing key means not read in that second, not zero.',
  sensors:sens,
  rows:l.rows.map(r=>{const o={t:loc(r[0]),s:+((r[0]-l.start)/1000).toFixed(1)};r.slice(1).forEach((v,i)=>{if(v!=null)o[l.keys[i]]=v});return o}),
  samples_note:'samples = every single reading with its exact time: [milliseconds after start, sensor key, value]. RPM here is PID 0C from the engine computer.',samples:l.samples||null,
  marks:marks.map(m=>({t:loc(m.t),s:+((m.t-l.start)/1000).toFixed(1),note:m.note})),
  trip:l.trip||null,trans_temp_note:l.tt?ttSrc(l)+'; f = raw/64 °F (provisional); f null = the read failed (see err)':undefined,trans_temp:l.tt?l.tt.map(x=>({t:loc(x.t),s:+((x.t-l.start)/1000).toFixed(1),f:x.f,raw:x.raw??null,err:x.err||null})):null,
  line_pressure_note:l.lp?LP_ELM.name+'; '+LP_ELM.formula+'; psi null = the read failed (see err)':undefined,line_pressure:l.lp?l.lp.map(x=>({s:+((x.t-l.start)/1000).toFixed(1),psi:x.psi,requested:x.want??null,duty_pct:x.duty??null,raw:x.raw??null,err:x.err||null})):null,
  codes:l.codes||null,monitors:l.mon||null,info:l.info||null,
  tests:l.tests||null,requests:l.reqs||null,idle_profiles:l.idle||null,health:l.health||null,page_version:l.ver||null,adapter_firmware:l.fw||null,report:summary(l,true),connection_log:l.clog||null,raw_frames:l.trace||null},null,1);
}
function loc(t){const d=new Date(t),z=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`}
const fname=l=>'dakota-'+loc(l.start).slice(0,16).replace(' ','-').replace(':','')+'-'+l.name.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.csv';
function linkStats(){const e=st.elm;if(!e||!e.stat)return null;const s=e.stat;return {replies:s.n,avg_ms:s.n?Math.round(s.sum/s.n):null,max_ms:Math.round(s.max),timeouts:s.timeouts,checksum_errors:e.bad||0}}
// Every scan and every erase is kept (last 60), so codes erased today still show in the history and in exports.
function codeHist(e){const h=ls.get('dakCodeHist',[]);h.push(e);ls.set('dakCodeHist',h.slice(-60))}
function histLines(from,to){return ls.get('dakCodeHist',[]).filter(e=>e.at>=from&&e.at<=to).map(e=>`${loc(e.at)} ${e.kind==='erase'?'ERASED in '+e.modules.join(', ')+': '+e.codes.join(', '):'scan: '+(e.codes.length?e.codes.join(', '):'no codes')+(e.incomplete&&e.incomplete.length?' (incomplete, no reply from '+e.incomplete.join(', ')+')':'')}`)}
// Every diagnostic request (success or failure) with what it was, where it went, the raw reply and how it was decoded.
function reqLog(e){const h=ls.get('dakReqLog',[]);const el=st.elm||{};
 h.push({at:Date.now(),adapter:el.kind==='innova'?'Maddox (Innova protocol)':el.stn?'ELM327/STN '+el.stn:el.kind||'ELM327',firmware:el.fwv||el.stn||null,
  vehicle:'2008 Dodge Dakota 4.7L'+(st.info.protocol?' · '+st.info.protocol:''),...e});ls.set('dakReqLog',h.slice(-500))}
function reqLines(from,to){return ls.get('dakReqLog',[]).filter(r=>r.at>=from&&r.at<=to).map(r=>`${loc(r.at)} ${r.what} → ${r.addr||'dongle'} ${r.req}: ${r.ok?'OK':'FAILED'}${r.value!=null?' = '+r.value:''}${r.err?' ('+r.err+')':''} [raw ${r.raw||'none'}] formula: ${r.formula||'–'} · ${r.adapter}${r.firmware?' fw '+r.firmware:''}`)}
function testsNow(){return {link:linkStats(),battery:ls.get('dakBatt',[]).slice(-3),alternator:ls.get('dakAlt',[]).slice(-3),service_checks:ls.get('dakSvc',null),sweep:ls.get('dakSweep',null),mode06:ls.get('dakM06',null),idle:ls.get('dakIdle',[]).slice(-3),trans_probe:ls.get('dakTT',null),oem:ls.get('dakOEM',null),adapter_check:ls.get('dakQual',null)}}
const ttSrc=l=>(l.tt||[]).some(x=>/7E0/.test(x.src||'')||/61 18/.test(x.raw||''))?'request 7E0 21 18':'Maddox OEM item 0x042B';
function summary(l,full){
 const pad=(s,n)=>String(s).padEnd(n),lines=[],f2=v=>v!=null?v.toFixed(2)+' V':'–';
 const vin=l?(l.info&&l.info.vin):st.info.vin;lines.push('2008 Dodge Dakota 4.7L V8'+(vin?' · VIN '+vin:'')+' · page version '+(l&&l.ver?l.ver:VER)+(l&&l.ver&&l.ver!==VER?' (recorded), exported with '+VER:'')+(l&&l.fw?' · dongle firmware '+l.fw:''));
 const hl=l?(l.health||null):(full&&window.healthLines?healthLines():null);if(full&&hl){lines.push('','TRUCK HEALTH',...hl,'')}
 if(l){lines.push(`Log: ${l.name} · profile: ${(PROFILES[l.prof||'all']||PROFILES.all).name} · ${loc(l.start)} to ${loc(l.end||Date.now())}${l.odo?' · odometer '+l.odo.toLocaleString()+' mi':''} · ${dur((l.end||Date.now())-l.start)} · ${l.keys.length} sensors · ${l.rows.length} rows`+(l.demo?' · DEMO DATA, not the real truck':''));lines.push('');
  lines.push(pad('Sensor',36)+pad('min',10)+pad('avg',10)+pad('max',10)+pad('readings',10)+'every');
  l.keys.forEach((k,i)=>{const p=K(k),v=l.rows.map(r=>r[i+1]).filter(x=>typeof x==='number');if(!v.length){const s=l.rows.map(r=>r[i+1]).filter(Boolean);lines.push(pad(p.label,36)+(s.length?[...new Set(s)].join(', '):'no readings'));return}
   const d=p.dp??1;lines.push(pad(p.label+(p.unit?' '+p.unit:''),36)+pad(Math.min(...v).toFixed(d),10)+pad((v.reduce((a,b)=>a+b,0)/v.length).toFixed(d),10)+pad(Math.max(...v).toFixed(d),10)+pad(v.length,10)+(v.length>1?Math.round(((l.end||Date.now())-l.start)/1000/v.length)+' s':'–'))});
  if(l.tt&&l.tt.length){const v=l.tt.filter(x=>x.f!=null).map(x=>x.f);lines.push(pad('Trans temp °F (raw/64)',36)+(v.length?pad(Math.min(...v).toFixed(1),10)+pad((v.reduce((a,b)=>a+b,0)/v.length).toFixed(1),10)+pad(Math.max(...v).toFixed(1),10)+pad(v.length,10)+(l.tt.length-v.length?(l.tt.length-v.length)+' failed reads':''):'no readings ('+l.tt.length+' failed reads)'))}
  if(l.lp&&l.lp.length){const v=l.lp.filter(x=>x.psi!=null),a=v.map(x=>x.psi);lines.push(pad('Trans line pressure psi (provisional)',36)+(v.length?pad(Math.min(...a),10)+pad((a.reduce((x,y)=>x+y,0)/a.length).toFixed(0),10)+pad(Math.max(...a),10)+pad(a.length,10)+`furthest below the request: ${Math.max(0,...v.map(x=>x.want-x.psi))} psi`:'no readings ('+l.lp.length+' failed reads)'))}
  if(l.trip&&window.AUTO){const t=AUTO.lines(l);if(t.length)lines.push('','TRIP AND TESTS',...t)}
  if(l.marks&&l.marks.length){lines.push('');lines.push('Marks and gaps: '+l.marks.slice().sort((a,b)=>a.t-b.t).map(m=>`${loc(m.t).slice(11)} ${m.note}`).join('; '))}}
 else{lines.push('Live readings right now'+(st.demo?' · DEMO DATA':''));lines.push('');active().forEach(k=>lines.push(pad(K(k).label,30)+fmt(k,st.vals[k])+' '+K(k).unit))}
 const c=l?l.codes:st.codes,m=l?l.mon:st.mon; // a saved recording only ever shows what was true when it was recorded
 lines.push('');
 if(c&&c.items){lines.push('All-module code scan'+(c.at?' at '+loc(c.at):'')+': '+(c.items.length?c.items.map(i=>i.d+' '+i.lab.toLowerCase()+' ('+i.mod+')').join(', '):(c.scan&&c.scan.some(r=>r.status==='timeout')?'no codes in the modules that answered, but the scan was INCOMPLETE (no reply from '+c.scan.filter(r=>r.status==='timeout').map(r=>r.name).join(', ')+')':'no codes in the modules that answered')));
  if(full&&c.scan)lines.push('Modules: '+c.scan.map(r=>`${r.name} = ${r.status==='clean'?'no codes':r.status==='codes'?r.codes.map(x=>x.d+' 0x'+x.status.toString(16).padStart(2,'0')).join(' '):r.status==='absent'?'no response (likely not installed)':r.status==='skipped'?'skipped (no response last time)':'timed out'}`).join('; '))}
 lines.push('Engine codes: '+(c?[c.stored.length?'stored '+c.stored.join(', '):'none stored',c.pending.length?'pending '+c.pending.join(', '):'',c.perm.length?'permanent '+c.perm.join(', '):''].filter(Boolean).join(' · '):'not read'));
 if(m)lines.push('Check engine light: '+(m.mil?'ON':'off')+' · Monitors not ready: '+(m.list.filter(x=>x.status==='Not ready').map(x=>x.name).join(', ')||'none'));
 const T=l?(l.tests||{battery:[],alternator:[]}):testsNow();const when=at=>!l||!at?'':at>=l.start&&at<=(l.end||Date.now())?' [this recording]':' [carried over from earlier]';if(l&&!l.tests)lines.push('(This recording was made before test results were saved with recordings.)');
 if(T.link)lines.push(`Bluetooth link: ${T.link.replies} replies, average ${T.link.avg_ms} ms, slowest ${T.link.max_ms} ms, ${T.link.timeouts} timeouts, ${T.link.checksum_errors} bad frames`);
 if(T.battery.length)lines.push('Battery checks: '+T.battery.map(r=>`${loc(r.at)}${when(r.at)} rest ${f2(r.rest)}, cranking low ${f2(r.crank)}, charging ${f2(r.charge)}`).join('; '));
 if(T.alternator.length)lines.push('Alternator tests: '+T.alternator.map(r=>`${loc(r.at)}${when(r.at)} idle ${f2(r.idle)}, 2000 rpm ${f2(r.high)}, idle+load ${f2(r.load)}${r.verdict?' ('+r.verdict+')':''}`).join('; '));
 if(full){
  {const day=24*3600e3,from=l?l.start-day:Date.now()-7*day,to=l?(l.end||Date.now()):Date.now(),hl=l&&l.codeHist?l.codeHist:histLines(from,to);if(hl.length)lines.push('Code history (scans and erases'+(l?', from a day before this recording to its end':', last 7 days')+'): '+hl.join('; '))}
  {const lines2=l?(l.reqs?l.reqs.map(r=>`${loc(r.at)} ${r.what} → ${r.addr||'dongle'} ${r.req}: ${r.ok?'OK':'FAILED'}${r.value!=null?' = '+r.value:''}${r.err?' ('+r.err+')':''} [raw ${r.raw||'none'}]`):[]):reqLines(Date.now()-7*24*3600e3,Date.now()).slice(-40);if(lines2.length)lines.push('Diagnostic requests ('+lines2.length+'): '+lines2.join('; '))}
  if(T.service_checks)lines.push(`Service checks ${loc(T.service_checks.at)}${when(T.service_checks.at)}: `+T.service_checks.out.map(o=>`${o.name} ${o.text}${o.raw?' [raw '+o.raw+']':''}`).join('; '));
  if(T.sweep)lines.push(`Sensor sweep ${loc(T.sweep.at)}${when(T.sweep.at)}: computer lists ${JSON.stringify(T.sweep.lists)}, ${T.sweep.read} sensors read`+(T.sweep.fails.length?', failures: '+T.sweep.fails.join('; '):''));
  if(T.idle&&T.idle.length)lines.push('Idle profiles (RPM from the dongle, command 3C): '+T.idle.map(r=>`${loc(r.at)}${when(r.at)} ${r.text}`).join('; '));
  if(T.oem)lines.push(`OEM item discovery ${loc(T.oem.at)}${when(T.oem.at)}: ${T.oem.text}`);
  if(T.trans_probe)lines.push(`Trans temp probe ${loc(T.trans_probe.at)}${when(T.trans_probe.at)}: ${T.trans_probe.text}`);
  if(T.adapter_check)lines.push(`Adapter check ${loc(T.adapter_check.at)}${when(T.adapter_check.at)}: ${T.adapter_check.verdict} `+T.adapter_check.checks.map(c=>`${c.name} ${c.result}${c.detail?' ('+c.detail+')':''}`).join('; '));
  if(T.mode06)lines.push(`Mode 06 ${loc(T.mode06.at)}${when(T.mode06.at)}: ${T.mode06.text||(T.mode06.answered?'answered':'no answer')}${T.mode06.raw?' [raw '+T.mode06.raw+']':''}`);
 }
 const notes=ls.get('dakNotes','');if(notes)lines.push('','My notes: '+notes);
 if(full){const cl=l?(l.clog||[]):logLines;if(cl.length){lines.push('','Connection and test log (last '+cl.length+' lines):',...cl)}}
 else lines.push('','Question: anything here look off for this engine?');
 return lines.join('\n');
}
function download(name,text){const u=URL.createObjectURL(new Blob([text],{type:name.endsWith('.json')?'application/json':'text/csv'}));const a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),5000)}
async function share(l){const f=new File([csv(l)],fname(l),{type:'text/csv'});
 if(navigator.canShare&&navigator.canShare({files:[f]})){try{await navigator.share({files:[f],title:l.name,text:summary(l)})}catch(e){if(e.name!=='AbortError')toast('Share failed')}}
 else{download(fname(l),csv(l));toast('Sharing not available here, so it downloaded instead')}}
let logs=[];
async function drawLogs(){
 try{logs=(await db.all()).sort((a,b)=>b.start-a.start)}catch(e){logs=[]}
 $('logList').innerHTML=logs.length?logs.map(l=>`<div class="card log"><div><h3>${esc(l.name)}${l.demo?' <span class="tag pending">demo</span>':''}</h3><div class="sub">${new Date(l.start).toLocaleString()} · ${dur((l.end||l.start)-l.start)} · ${l.keys.length} sensors · ${l.rows.length.toLocaleString()} rows${l.odo?' · '+l.odo.toLocaleString()+' mi':''}${l.marks&&l.marks.length?' · '+l.marks.length+' marks':''}</div></div><div class="acts"><button data-a="ask" data-id="${l.id}">Ask Claude</button><button class="pri" data-a="csv" data-id="${l.id}">Download CSV</button><button data-a="json" data-id="${l.id}">JSON</button><button data-a="share" data-id="${l.id}">Share…</button><button data-a="ren" data-id="${l.id}">Rename</button><button data-a="del" data-id="${l.id}">Delete</button></div></div>`).join(''):'<div class="card"><b>No logs yet.</b> <span class="sub">Connect, then tap Start recording on the dashboard.</span></div>';
 drawAskSel();
}
$('logList').addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;const l=logs.find(x=>String(x.id)===b.dataset.id);if(!l)return;
 if(b.dataset.a==='csv')download(fname(l),csv(l));if(b.dataset.a==='json')download(fname(l).replace(/\.csv$/,'.json'),json(l));
 if(b.dataset.a==='share')share(l);
 if(b.dataset.a==='ask'){askPick=String(l.id);location.hash='ask'}
 if(b.dataset.a==='del')ask('Delete this log?',`"${l.name}" will be removed from this browser. Download the CSV first if you want to keep a copy.`,'Delete',async()=>{await db.del(l.id);drawLogs()});
 if(b.dataset.a==='ren'){const card=b.closest('.log');const h=card.querySelector('h3');h.innerHTML=`<input value="${esc(l.name)}" aria-label="Log name">`;const i=h.querySelector('input');i.focus();i.select();const done=async()=>{l.name=i.value.trim()||l.name;await db.put(l);drawLogs()};i.addEventListener('keydown',ev=>{if(ev.key==='Enter')done()});i.addEventListener('blur',done)}
});
let askPick='live';
function drawAskSel(){$('askSel').innerHTML=`<option value="live">Live readings now</option>`+logs.map(l=>`<option value="${l.id}">${esc(l.name)} · ${new Date(l.start).toLocaleDateString()}</option>`).join('');$('askSel').value=logs.some(l=>String(l.id)===askPick)?askPick:'live'}
const curLog=()=>logs.find(l=>String(l.id)===$('askSel').value)||null;
function drawAsk(){$('sum').textContent=summary(curLog())}
$('askSel').addEventListener('change',()=>{askPick=$('askSel').value;drawAsk()});
$('copyBtn').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('sum').textContent);toast('Copied. Paste it into Claude')}catch(e){toast('Copy failed. Press and hold the text to copy')}});
$('shareBtn').addEventListener('click',()=>{const l=curLog();l?share(l):toast('Pick a saved log to share its CSV')});
$('dlBtn').addEventListener('click',()=>{const l=curLog();l?download(fname(l),csv(l)):toast('Pick a saved log to download')});

// ---------- truck info ----------
const verN=v=>(v||'').replace(/[^0-9.]/g,'').split('.').map(Number);
const verLt=(a,b)=>{const x=verN(a),y=verN(b);for(let i=0;i<3;i++){if((x[i]||0)!==(y[i]||0))return (x[i]||0)<(y[i]||0)}return false};
function dongleRows(){const e=st.elm&&st.elm.kind==='innova'?st.elm:null,d=e?{name:st.tr&&st.tr.dev&&st.tr.dev.name,boot:e.boot,fw:e.fwv,db:e.db}:ls.get('dakDongle',null);if(!d)return [];
 if(e)ls.set('dakDongle',d);
 return [['Dongle',(d.name||'unknown name')+(e?'':' (last connected)')],['Dongle bootloader',d.boot||'–'],['Dongle firmware',d.fw||'–'],...(d.db?[['Dongle database',d.db]]:[]),
  ['Mode 06 (misfire counts)',d.fw?(verLt(d.fw,'01.06.03')?'Firmware '+d.fw+' is below 01.06.03, the version RS2 needs before it uses Mode 06. An official update may be offered in RS2; not verified.':'Firmware is at or above RS2\'s 01.06.03 threshold'):'–']]}
function drawInfo(){const i=st.info;$('truckDl').innerHTML=[['Vehicle','2008 Dodge Dakota'],['Engine','4.7L V8'],['VIN',i.vin||'Read after connecting'],['Protocol',i.protocol||'Detected after connecting'],['Adapter',i.adapter||'–'],['Battery at the plug',i.battery||'–'],...dongleRows()].map(([a,b])=>`<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}
$('notes').value=ls.get('dakNotes','');$('notes').addEventListener('input',()=>ls.set('dakNotes',$('notes').value));
$('vinCopy').addEventListener('click',async()=>{if(!st.info.vin){toast('Connect first to read the VIN');return}try{await navigator.clipboard.writeText(st.info.vin);toast('VIN copied')}catch(e){toast(st.info.vin)}});

// ---------- connect buttons ----------
$('bleBtn').addEventListener('click',()=>connect(O.BLE));
$('bruteBtn').addEventListener('click',()=>connect(O.BLE,{brute:true}));
$('serBtn').addEventListener('click',()=>connect(O.Serial));
// ---------- Innova handshake test (binary protocol seen from RepairSolutions2) ----------
function innFrame(cmd,data=[]){const f=[0xad,cmd,data.length&255,...data];let s=0;for(const x of f)s+=x;f.push(s&255);return f}
const hexs2=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join(' ');
const txt=b=>Array.from(b,x=>x>=32&&x<127?String.fromCharCode(x):'.').join('');
async function innovaTest(){
 if(st.busy)return;if(st.tr)await disconnect();primeAlerts();st.busy=true;try{st.wl=await navigator.wakeLock.request('screen')}catch(e){}
 const tr=new O.BLE();let got=[];
 try{
  await tr.open(log,[]);tr.mode='resp';
  tr.onData=(s,b)=>{got.push(b);log('  ← '+hexs2(b)+'   "'+txt(b)+'"');if((b[0]===0xda||b[0]===0xdd)&&b.length>=5){const n=b[2]|b[3]<<8,d=b.slice(4,4+n);let sum=0;for(let i=0;i<b.length-1;i++)sum+=b[i];log('    Innova reply to 0x'+(b[1]-1&255).toString(16)+(b[0]===0xdd?' (status)':'')+', '+n+' bytes: "'+txt(d).replace(/\.+$/,'')+'"'+((sum&255)===b[b.length-1]?'':' (checksum off)'))}};
  log('Innova test: sending the same opening RepairSolutions2 sends');
  let any=0;
  for(const c of [0xe1,0x40,0x47,0x48]){const f=innFrame(c);got=[];log('  → '+hexs2(f));try{await tr.writeBytes(f)}catch(e){log('  Write failed: '+e.message)}await O.sleep(2500);if(got.length)any++}
  log('Innova commands answered: '+any+' of 4');
  log('Now checking if ELM327 commands work after the handshake');
  const elm=new O.ELM(tr,log);elm.raw=true;let ok=0;
  for(let i=0;i<3;i++){try{const r=await elm.send('ATI',5000);if(r&&r.join('').trim()){ok++;log('  ATI answer '+(i+1)+': '+r.join(' | '))}else log('  ATI '+(i+1)+': no answer')}catch(e){log('  ATI '+(i+1)+': '+e.message)}}
  log('ELM327 after handshake: '+ok+' of 3 answered');
  alertDone(any>0,'Innova test done: '+any+'/4 Innova, '+ok+'/3 ELM. Copy the log for Claude.');
  st.tr=tr;st.raw=elm;setConn(any?'Linked (Innova mode)':'Linked, but not answering',false);log('Still linked. Test box takes text, or hex like: hex ad e1 00 8e');
 }catch(e){log('Stopped: '+e.message);toast(e.name==='NotFoundError'?'No device picked':'See the log');try{await tr.close()}catch(x){}setConn('Not connected',false)}
 st.busy=false;
}
$('innBtn').addEventListener('click',innovaTest);
$('demoBtn').addEventListener('click',()=>connect(O.Demo));
$('discBtn').addEventListener('click',()=>{if(st.rec)recStop();disconnect();log('Disconnected by you')});
$('sendBtn').addEventListener('click',async()=>{const e=st.elm||st.raw;if(!e){toast('Connect first');return}const c=$('cmd').value.trim();if(!c)return;
 const was=e.raw;e.raw=true;e.eol=$('eol').value.replace('CR','\r').replace('LF','\n');if(st.tr&&st.tr.modes&&$('wmode').value!=='auto')st.tr.mode=$('wmode').value;
 log('Test: '+c);const chk=O.checkTest(c);if(!chk.ok){log('  Not sent: '+chk.why);e.raw=was;return}
 if(chk.inn){if(!e.cmd){log('  Not sent: hex frames need the Maddox in Innova mode');e.raw=was;return}
  try{const r=await job(()=>e.cmd(chk.inn.c,chk.inn.d,4000),'test box');log('  ← '+(r.type===0xda?'DA':'DD')+' '+r.d.map(x=>x.toString(16).padStart(2,'0')).join(' '))}catch(x){log('  '+x.message)}e.raw=was;return}
 try{const r=await job(()=>e.send(c,4000),'test box');log('Answer: '+(r.join(' | ')||'(empty)'))}catch(x){log(x.message)}e.raw=was});
$('rawChk').addEventListener('change',()=>{const e=st.elm||st.raw;if(e)e.raw=$('rawChk').checked});
$('logCopy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(logLines.join('\n'));toast('Log copied')}catch(e){toast('Copy failed')}});
if(!navigator.bluetooth)log('This browser has no Bluetooth LE. Use the Chrome app on Android or Chrome on a Mac.');
if(!navigator.serial)$('serBtn').disabled=true;

// ---------- dialog ----------
let dlgFn=null;
function ask(t,p,yes,fn){$('dT').textContent=t;$('dP').textContent=p;$('dYes').textContent=yes;dlgFn=fn;$('dlg').showModal()}
$('dNo').addEventListener('click',()=>$('dlg').close());
$('dYes').addEventListener('click',()=>{$('dlg').close();const f=dlgFn;dlgFn=null;f&&f()});

// ---------- views and routing ----------
const NAV_G=[['dash','Dashboard'],['codes','Codes'],['mon','Monitors'],['tests','Tests'],['sensors','Sensors'],['logs','Logs'],['ask','Ask Claude'],['info','Truck info'],['setup','Connect']];
const NAV_P=[['dash','Gauges'],['codes','Codes'],['tests','Tests'],['logs','Logs'],['ask','Claude'],['setup','Connect']];
document.addEventListener('click',e=>{const g=e.target.closest('[data-go]');if(g)location.hash=g.dataset.go});
function setView(p){st.phone=p;document.body.classList.toggle('phone',p);$('vP').setAttribute('aria-pressed',p);$('vG').setAttribute('aria-pressed',!p);ls.set('dakView',p?'phone':'garage');route()}
$('vG').addEventListener('click',()=>setView(false));$('vP').addEventListener('click',()=>setView(true));
function route(){
 const list=st.phone?NAV_P:NAV_G;let h=(location.hash||'#dash').slice(1);if(!list.some(n=>n[0]===h))h=st.elm||h!=='dash'?'dash':'dash';
 if(!list.some(n=>n[0]===h))h='dash';st.cur=h;
 const n=st.codes?(st.codes.items?st.codes.items.length:st.codes.stored.length+st.codes.pending.length+st.codes.perm.length):0;
 $('nav').innerHTML=list.map(x=>`<a href="#${x[0]}"${x[0]===h?' aria-current="page"':''}>${x[1]}${x[0]==='codes'&&n?`<b>${n}</b>`:''}</a>`).join('');
 document.querySelectorAll('main section').forEach(s=>s.classList.toggle('on',s.id===h));
 if(h==='sensors')pick();if(h==='codes')drawCodes();if(h==='mon')drawMon();if(h==='logs')drawLogs();if(h==='info')drawInfo();if(h==='ask')drawLogs().then(drawAsk);
 liveDraw();
}
addEventListener('hashchange',route);
{const v=ls.get('dakView',null);setView(v?v==='phone':matchMedia('(max-width:700px)').matches)}
if(!location.hash)location.hash='setup';
log('Version '+VER+'. Ready. Pick Bluetooth to connect, or Demo truck to try it out.');
// Screen off or app switched while recording: note it in the log, and take the wake lock back when the page returns.
document.addEventListener('visibilitychange',async()=>{
 const r=st.rec,now=Date.now();
 if(document.hidden){if(r){st.hiddenAt=now;(r.marks=r.marks||[]).push({t:now,note:'page hidden (screen off or another app)',gap:1});saveRec(r)}else st.hiddenAt=now;log('Page hidden');return}
 if(r&&st.hiddenAt){(r.marks=r.marks||[]).push({t:now,note:`page back after ${Math.round((now-st.hiddenAt)/1000)} s`,gap:1})}st.hiddenAt=null;
 log('Page visible again');
 try{if(r&&(!wake||wake.released))wake=await navigator.wakeLock.request('screen');if(st.elm&&(!st.wl||st.wl.released))st.wl=await navigator.wakeLock.request('screen')}catch(e){log('Screen wake lock: '+e.message)}
});
// A recording that never got a Stop (page closed, phone killed Chrome) is still saved every 15 s. Finish it so it shows up whole.
(async()=>{try{for(const l of await db.all()){if(l.end||!l.rows)continue;l.end=l.rows.length?l.rows[l.rows.length-1][0]:l.start;l.interrupted=true;l.name+=' (interrupted)';(l.marks=l.marks||[]).push({t:l.end,note:'recording interrupted here; recovered on the next visit',gap:1});await db.put(l);log('Recovered an interrupted recording: '+l.name);toast('Recovered an interrupted recording. It is under Logs.')}}catch(e){}})();
// Developer view: raw frames to and from the dongle.
function drawTrace(){const e=st.elm;$('trace').textContent=e&&e.trace?(e.trace.length?e.trace.join('\n'):'Nothing sent yet.'):'Connect in Innova mode to see raw frames. (With an ELM327 adapter, turn on raw logging under Connect.)';const s=linkStats();$('traceStats').textContent=s?`${s.replies} replies · average ${s.avg_ms} ms · slowest ${s.max_ms} ms · ${s.timeouts} timeouts · ${s.checksum_errors} bad frames`:''}
$('traceBtn').addEventListener('click',drawTrace);
$('traceCopy').addEventListener('click',async()=>{drawTrace();try{await navigator.clipboard.writeText($('trace').textContent);toast('Raw frames copied')}catch(e){toast('Copy not allowed here')}});
window.APP={st,ls,loc,esc,job,log,toast,tl,tracked,reqLog,recStart,recStop,saveRec,readCodes,readCodesInn,readStatusPids:()=>window.readStatusPids&&readStatusPids(),engineRunning,TT,ttRead,route,alertDone,K};
}
