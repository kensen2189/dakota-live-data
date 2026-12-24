// OBD2 over an ELM327-style adapter: transports, command queue, PID decoding, trouble codes.
// Everything here talks only to the adapter. No data leaves the browser.
(function(){
const F=c=>c*1.8+32, MI=k=>k*0.621371, PCT=a=>a*100/255, TRIM=a=>(a-128)*100/128;
// pid, key, label, unit, group, data bytes, decode, decimals, demo [raw base, raw swing]
const PIDS=[
 ['0C','rpm','Engine RPM','rpm','Engine',2,(a,b)=>(a*256+b)/4,0,[3200,220]],
 ['0D','spd','Vehicle speed','mph','Engine',1,a=>MI(a),0,[0,0]],
 ['04','load','Engine load','%','Engine',1,PCT,0,[55,8]],
 ['43','aload','Absolute load','%','Engine',2,(a,b)=>(a*256+b)*100/255,0,[61,6]],
 ['0E','adv','Timing advance','°','Engine',1,a=>a/2-64,1,[152,6]],
 ['1F','run','Run time since start','s','Engine',2,(a,b)=>a*256+b,0,[222,0]],
 ['05','ect','Coolant temp','°F','Temperatures',1,a=>F(a-40),0,[131,1]],
 ['0F','iat','Intake air temp','°F','Temperatures',1,a=>F(a-40),0,[71,1]],
 ['46','amb','Outside air temp','°F','Temperatures',1,a=>F(a-40),0,[56,0]],
 ['3C','cat1','Catalyst temp B1','°F','Temperatures',2,(a,b)=>F((a*256+b)/10-40),0,[4780,60]],
 ['3D','cat2','Catalyst temp B2','°F','Temperatures',2,(a,b)=>F((a*256+b)/10-40),0,[4700,60]],
 ['0B','map','Manifold pressure','kPa','Air & throttle',1,a=>a,0,[34,3]],
 ['33','baro','Barometric pressure','kPa','Air & throttle',1,a=>a,0,[91,0]],
 ['10','maf','Air flow rate','g/s','Air & throttle',2,(a,b)=>(a*256+b)/100,1,null],
 ['11','tps','Throttle position','%','Air & throttle',1,PCT,0,[36,1]],
 ['45','rtps','Relative throttle','%','Air & throttle',1,PCT,0,[10,1]],
 ['4C','ctps','Commanded throttle','%','Air & throttle',1,PCT,0,[33,1]],
 ['49','app','Gas pedal position','%','Air & throttle',1,PCT,0,[38,0]],
 ['4A','app2','Gas pedal position 2','%','Air & throttle',1,PCT,0,[19,0]],
 ['47','tpsb','Throttle position B','%','Air & throttle',1,PCT,0,[30,0]],
 ['2C','egr','Commanded EGR','%','Emissions',1,PCT,0,[0,0]],
 ['2D','egre','EGR error','%','Emissions',1,TRIM,1,[128,0]],
 ['06','stft1','Short fuel trim B1','%','Fuel',1,TRIM,1,[130,4]],
 ['08','stft2','Short fuel trim B2','%','Fuel',1,TRIM,1,[127,4]],
 ['07','ltft1','Long fuel trim B1','%','Fuel',1,TRIM,1,[132,0]],
 ['09','ltft2','Long fuel trim B2','%','Fuel',1,TRIM,1,[131,0]],
 ['03','fss','Fuel system','','Fuel',2,a=>({1:'Open loop',2:'Closed loop',4:'Open loop (load)',8:'Open loop (fault)',16:'Closed loop (fault)'}[a]||'Off'),null,[512,0]],
 ['44','lam','Commanded air/fuel','λ','Fuel',2,(a,b)=>(a*256+b)/32768,2,[32768,0]],
 ['2F','fuel','Fuel level','%','Fuel',1,PCT,0,[247,0]],
 ['14','o2b1','O2 bank 1 upstream','V','Oxygen sensors',2,a=>a/200,2,[23295,19200]],
 ['18','o2b2','O2 bank 2 upstream','V','Oxygen sensors',2,a=>a/200,2,[23295,19200]],
 ['15','o2b1s2','O2 bank 1 downstream','V','Oxygen sensors',2,a=>a/200,2,[35071,1536]],
 ['19','o2b2s2','O2 bank 2 downstream','V','Oxygen sensors',2,a=>a/200,2,[34047,1536]],
 ['2E','purge','EVAP purge','%','Emissions',1,PCT,0,[46,8]],
 ['32','evap','EVAP pressure','Pa','Emissions',2,(a,b)=>((a*256+b)<<16>>16)/4,0,[65056,80]],
 ['21','mil','Miles with check engine light on','mi','Emissions',2,(a,b)=>MI(a*256+b),0,[0,0]],
 ['31','dclr','Miles since codes cleared','mi','Emissions',2,(a,b)=>MI(a*256+b),0,[6727,0]],
 ['30','warm','Warm-ups since codes cleared','','Emissions',1,a=>a,0,[255,0]],
 ['42','volt','Module voltage','V','Electrical',2,(a,b)=>(a*256+b)/1000,2,[14400,80]]
].map(r=>({pid:r[0],key:r[1],label:r[2],unit:r[3],group:r[4],bytes:r[5],dec:r[6],dp:r[7],sim:r[8]}));
// What each value is. measured = a sensor reading; calculated = the PCM works it out from other inputs;
// commanded = what the PCM is asking for, not a sensor; status = a state or a counter.
// f = SAE J1979 formula (A, B = data bytes).
const META={
 '0C':['measured','(256A+B)/4','Crank sensor'],'0D':['measured','A km/h, shown in mph','Speed sensor'],
 '04':['calculated','100A/255','PCM load model'],'43':['calculated','100(256A+B)/255','PCM load model'],
 '0E':['commanded','A/2-64 degrees','Spark timing the PCM commands'],'1F':['status','256A+B seconds','Counter'],
 '05':['measured','A-40 C, shown in F','Coolant sensor'],'0F':['measured','A-40 C, shown in F','Intake air sensor'],
 '46':['measured','A-40 C, shown in F','Outside temp sensor, via the bus'],
 '3C':['calculated','(256A+B)/10-40 C','Modeled: no catalyst temp sensor. B1 and B2 read the same on the truck'],
 '3D':['calculated','(256A+B)/10-40 C','Modeled: no catalyst temp sensor. B1 and B2 read the same on the truck'],
 '0B':['measured','A kPa','MAP sensor'],'33':['calculated','A kPa','Chrysler learns baro from the MAP sensor at key-on and wide-open throttle'],
 '10':['measured','(256A+B)/100 g/s','Not on this truck (speed-density, no MAF)'],
 '11':['measured','100A/255','Throttle sensor'],'45':['calculated','100A/255','Throttle relative to its learned closed position'],
 '4C':['commanded','100A/255','Electronic throttle target'],'49':['measured','100A/255','Pedal sensor 1'],
 '4A':['measured','100A/255','Pedal sensor 2'],'47':['measured','100A/255','Throttle sensor 2'],
 '2C':['commanded','100A/255','EGR command (this engine has no EGR valve, reads about 0)'],'2D':['calculated','(A-128)*100/128','EGR error'],
 '06':['calculated','(A-128)*100/128','PCM fuel correction'],'08':['calculated','(A-128)*100/128','PCM fuel correction'],
 '07':['calculated','(A-128)*100/128','PCM learned fuel correction'],'09':['calculated','(A-128)*100/128','PCM learned fuel correction'],
 '03':['status','bit field A','Open or closed loop'],'44':['commanded','(256A+B)/32768','Air/fuel ratio target'],
 '2F':['measured','100A/255','Fuel level sender'],
 '14':['measured','A/200 V','Upstream O2 sensor'],'18':['measured','A/200 V','Upstream O2 sensor'],
 '15':['measured','A/200 V','Downstream O2 sensor'],'19':['measured','A/200 V','Downstream O2 sensor'],
 '2E':['commanded','100A/255','Purge valve duty'],'32':['measured','signed(256A+B)/4 Pa','Not on this truck'],
 '21':['status','256A+B km, shown in mi','Counter'],'31':['status','256A+B km, shown in mi','Counter'],'30':['status','A','Counter'],
 '42':['measured','(256A+B)/1000 V','Voltage the PCM sees']
};
// confirmed = listed by the truck and read with sensible values in real drives (Dec 2026); unsupported = not on this truck
const UNSUP=new Set(['10','32']);
PIDS.forEach(p=>{const m=META[p.pid]||['measured','',''];p.kind=m[0];p.formula=m[1];p.src=m[2];p.conf=UNSUP.has(p.pid)?'unsupported':'confirmed'});
const BY_KEY={},BY_PID={};PIDS.forEach(p=>{BY_KEY[p.key]=p;BY_PID[p.pid]=p});

const show=x=>JSON.stringify(x),hexs=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join(' ');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const enc=new TextEncoder(),dec=new TextDecoder();

// ---------- transports ----------
// Bluetooth Low Energy (Web Bluetooth). Works in Chrome on Android, Mac, Windows.
const BLE_SERVICES=[0xfff0,0xffe0,0x18f0,0xffb0,0xae30,0xfee7,
 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Vgate / iCar
 '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Microchip transparent UART
 '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART
 '0000fff0-0000-1000-8000-00805f9b34fb'];
class BLE{
 get name(){return 'Bluetooth LE'}
 async open(log,extra=[]){
  if(!navigator.bluetooth)throw new Error('This browser has no Bluetooth. Use the Chrome app on Android or Chrome on a Mac or PC.');
  this.log=log;this.dev=await navigator.bluetooth.requestDevice({acceptAllDevices:true,optionalServices:[...BLE_SERVICES,...extra]});
  log('Picked: '+(this.dev.name||'unnamed device'));
  this.dev.addEventListener('gattserverdisconnected',()=>{if(this.relinking)return;log('Bluetooth link dropped');this.onClose&&this.onClose()});
  const g=await this.dev.gatt.connect();log('Bluetooth link open');
  let svcs=[];try{svcs=await g.getPrimaryServices()}catch(e){log('No readable services: '+e.message)}
  for(const s of svcs){
   let rx=null,tx=null;log('Service '+s.uuid);
   for(const c of await s.getCharacteristics()){const p=c.properties;
    log('  '+c.uuid+' ['+[p.read&&'read',p.write&&'write',p.writeWithoutResponse&&'write-fast',p.notify&&'notify',p.indicate&&'indicate'].filter(Boolean).join(' ')+']');
    if(!rx&&(p.notify||p.indicate))rx=c;if(!tx&&(p.write||p.writeWithoutResponse))tx=c}
   if(rx&&tx&&!this.rx){this.rx=rx;this.tx=tx}
  }
  if(!this.rx)throw new Error('Connected, but found no data channel. Copy this log and send it to Claude.');
  log('Using '+this.rx.uuid.slice(4,8)+' to listen and '+this.tx.uuid.slice(4,8)+' to talk');
  await this.rx.startNotifications();
  this.h=e=>{const v=e.target.value;this.onData&&this.onData(dec.decode(v),new Uint8Array(v.buffer,v.byteOffset,v.byteLength))};
  this.rx.addEventListener('characteristicvaluechanged',this.h);
  this.mode=this.tx.properties.write?'resp':'fast';log('Write mode: '+this.mode);
  await sleep(300);
 }
 async write(s){const b=enc.encode(s),n=this.chunk==='byte'?1:20;for(let i=0;i<b.length;i+=n){const ch=b.slice(i,i+n);if(n===1&&i)await sleep(15);
  let md=this.mode;if(md==='alt'){md=this.flip=this.flip==='fast'?'resp':'fast'}
  const w=md==='fast'&&this.tx.writeValueWithoutResponse?this.tx.writeValueWithoutResponse(ch):this.tx.writeValueWithResponse?this.tx.writeValueWithResponse(ch):this.tx.writeValue(ch);
  const r=await Promise.race([w.then(()=>'ok'),sleep(2000).then(()=>'slow')]);
  if(r==='slow'){this.log&&this.log('  The Bluetooth write did not finish (mode '+this.mode+')');if(this.mode==='resp'&&this.tx.properties.writeWithoutResponse){this.mode='fast';this.log&&this.log('  Switching to write mode fast')}}}}
 async reconnect(){this.relinking=true;try{try{this.dev.gatt.disconnect()}catch(e){}await sleep(200);const g=await this.dev.gatt.connect();const sv=await g.getPrimaryService(this.rx.service.uuid);const rx=await sv.getCharacteristic(this.rx.uuid),tx=await sv.getCharacteristic(this.tx.uuid);try{this.rx.removeEventListener('characteristicvaluechanged',this.h)}catch(e){}this.rx=rx;this.tx=tx;await rx.startNotifications();rx.addEventListener('characteristicvaluechanged',this.h)}finally{this.relinking=false}}
 async writeBytes(b){const u=new Uint8Array(b);return this.mode==='fast'&&this.tx.writeValueWithoutResponse?this.tx.writeValueWithoutResponse(u):this.tx.writeValueWithResponse?this.tx.writeValueWithResponse(u):this.tx.writeValue(u)}
 async rearm(){try{await this.rx.stopNotifications()}catch(e){}await sleep(60);await this.rx.startNotifications()}
 modes(){const m=[];if(this.tx.properties.write)m.push('resp');if(this.tx.properties.writeWithoutResponse)m.push('fast');return m}
 async close(){try{this.dev&&this.dev.gatt.connected&&this.dev.gatt.disconnect()}catch(e){}}
}
// Classic Bluetooth serial (Web Serial). Chrome on a Mac or PC only, after pairing the dongle in system settings.
const SPP='00001101-0000-1000-8000-00805f9b34fb';
class Serial{
 get name(){return 'Classic Bluetooth'}
 async open(log){
  if(!navigator.serial)throw new Error('Classic Bluetooth needs Chrome on a Mac or PC.');
  this.port=await navigator.serial.requestPort({allowedBluetoothServiceClassIds:[SPP]});
  await this.port.open({baudRate:38400});log('Serial port open');
  this.w=this.port.writable.getWriter();this.reading=true;
  (async()=>{this.r=this.port.readable.getReader();try{while(this.reading){const {value,done}=await this.r.read();if(done)break;this.onData&&this.onData(dec.decode(value),value)}}catch(e){log('Serial read stopped: '+e.message)}
   this.onClose&&this.onClose()})();
 }
 write(s){return this.w.write(enc.encode(s))}
 async close(){this.reading=false;try{await this.r.cancel()}catch(e){}try{this.w.releaseLock();await this.port.close()}catch(e){}}
}
// Demo truck: answers like an ELM327 so every screen can be tried without the truck.
class Demo{
 get name(){return 'Demo truck'}
 async open(log){log('Demo mode: these are made-up numbers, not your truck')}
 write(s){const c=s.trim().toUpperCase().replace(/\s/g,'');setTimeout(()=>this.onData&&this.onData(demoReply(c)+'\r\r>'),20+Math.random()*25)}
 close(){this.onClose&&this.onClose()}
}
const hex=(n,b)=>n.toString(16).toUpperCase().padStart(b*2,'0');
function demoBits(base){let bits=0n;for(let i=0;i<32;i++){const pid=hex(base+1+i,1);if((BY_PID[pid]&&BY_PID[pid].sim)||pid==='01'||(i===31&&base<0x40))bits|=1n<<BigInt(31-i)}return bits.toString(16).toUpperCase().padStart(8,'0')}
function demoReply(c){
 if(c==='ATZ'||c==='ATI')return 'ELM327 v1.5';
 if(c==='ATDPN')return 'A6';if(c==='ATRV')return '14.4V';if(c.startsWith('AT'))return 'OK';
 if(/^01(00|20|40)$/.test(c))return '41'+c.slice(2)+demoBits(parseInt(c.slice(2),16));
 if(c==='0101')return '41010007E500';
 if(c.startsWith('01')){const p=BY_PID[c.slice(2,4)];if(!p||!p.sim)return 'NO DATA';
  const max=2**(8*p.bytes)-1,ph=parseInt(p.pid,16);let raw=Math.round(p.sim[0]+p.sim[1]*Math.sin(Date.now()/(1800+ph*40)+ph));
  return '41'+p.pid+hex(Math.max(0,Math.min(max,raw)),p.bytes)}
 if(c==='03')return '4300';if(c==='07')return '47010442';if(c==='0A')return '4A00';if(c==='04')return '44';
 if(c==='0902'){const d='490201'+[...'DEMO0TRUCK0000000'].map(ch=>hex(ch.charCodeAt(0),1)).join('');const f=[d.slice(0,12)];for(let i=12;i<d.length;i+=14)f.push(d.slice(i,i+14));return '014\r'+f.map((x,i)=>i+':'+x).join('\r')}
 return 'NO DATA';
}

// ---------- ELM327 command queue ----------
class ELM{
 constructor(t,log){this.t=t;this.log=log;this.buf='';this.q=Promise.resolve();this.can=true;this.eol='\r';this.raw=true;this.got=0;
  t.onData=(s,b)=>{this.got+=s.length;if(this.raw)log('  ← '+show(s)+(b?'   hex: '+hexs(b):''));this.buf+=s;const i=this.buf.indexOf('>');if(i<0)return;const r=this.buf.slice(0,i);this.buf=this.buf.slice(i+1);if(this.res)this.res(r)}}
 // One request, straight to the adapter. Everything else goes through send(), which queues.
 _send(cmd,ms=3000){return new Promise((ok,bad)=>{
   const end=()=>{clearTimeout(to);this.res=null;this.fail=null};
   const to=setTimeout(()=>{end();if(this.buf&&!this.live)this.log('  Got this but no ">" prompt after it: '+show(this.buf));this.buf='';bad(new Error('No answer to '+cmd))},ms);
   if(this.raw)this.log('  → '+show(cmd+this.eol));
   this.res=r=>{end();ok(r.replace(/\0/g,'').split(/[\r\n]+/).map(l=>l.trim()).filter(l=>l&&l!==cmd&&!/^SEARCHING/i.test(l)))};
   this.fail=e=>{end();bad(e)};
   (async()=>{if(this.relink&&this.t.reconnect)await this.t.reconnect();if(this.gap)await sleep(this.gap);if(this.rearm&&this.t.rearm)await this.t.rearm();return this.t.write(cmd+this.eol)})().catch(e=>{this.log('  Write failed: '+e.message)});
  })}
 send(cmd,ms=3000){
  const p=this.q.then(async()=>{
   if(this.live){if(this.down)throw new Error('The scanner is disconnected');if(this.dirty)await this.resync()}
   let r;try{r=await this._send(cmd,ms)}catch(e){if(this.live)this.dirty=true;throw e}
   const c=cmd.replace(/\s/g,'').toUpperCase(),h=c.match(/^ATSH([0-9A-F]+)$/);
   if(h){if(r.some(l=>/^OK$/i.test(l)))this.hdr=h[1]}else if(c==='ATD'||c==='ATZ'||c==='ATWS')this.hdr='7DF';
   // A voltage dip while cranking can restart the adapter without dropping Bluetooth. Its settings are gone, so set it up again.
   if(this.live&&!/^(AT(I|Z|WS|@1|D)|STI)$/.test(c)&&r.some(l=>/ELM327|LV RESET/i.test(l))){this.log('The adapter restarted. Setting it up again.');await this.setup();throw new Error('The adapter restarted')}
   return r});
  this.q=p.catch(()=>{});return p;
 }
 // live is set once the page is connected. From then on a missed reply must not shift every later answer by one: a late answer would be
 // taken for the reply to the next request. So wait for quiet, then ask for the adapter's name until the name itself comes back.
 async resync(){for(let k=0;k<4;k++){await sleep(700);if(this.down)break;this.buf='';
   try{const r=(await this._send('ATI',1500)).join(' ');if(r===this.name||/ELM327/i.test(r)){this.dirty=false;return}}catch(e){}}
  if(!this.down&&this.onDead)this.onDead();throw new Error('The scanner stopped answering')}
 // Settings the page relies on. Goes around the queue, so only for resets and reconnects. All of them last until the adapter loses power.
 async setup(){for(const c of ['ATE0','ATL0','ATS0','ATH0','ATAT1','ATSP'+(this.proto||'0'),'ATSH7DF']){const r=await this._send(c,3000);if(c==='ATSH7DF'&&r.some(l=>/^OK$/i.test(l)))this.hdr='7DF'}}
 drop(){this.down=true;this.fail&&this.fail(new Error('The scanner is disconnected'))}
 async to(h){if(this.hdr===h)return;const r=await this.send('ATSH'+h,2500);if(!r.some(l=>/^OK$/i.test(l)))throw new Error('The adapter refused to address '+h)}
 apply(s){const t=this.t;if(s.mode==='alt'){t.flip=t.mode==='fast'?'fast':'resp'}t.mode=s.mode;t.chunk=s.chunk;this.gap=s.gap;this.rearm=s.rearm;this.relink=s.relink}
 async brute(){
  const L=this.log,t=this.t;if(!t.modes)throw new Error('Brute force needs the Bluetooth button, not Classic or Demo.');
  const modes=t.modes();if(modes.length>1)modes.unshift('alt');
  const list=[];
  for(const relink of [false,true])for(const chunk of ['whole','byte'])for(const mode of modes)for(const gap of relink?[0]:[0,600,2500])for(const rearm of relink?[false]:[false,true])list.push({mode,chunk,gap,rearm,relink});
  L('Brute force: '+list.length+' ways to try. This can take 10 minutes. Leave it alone.');
  let i=0;
  for(const s of list){
   if(this.stopped)throw new Error('Stopped');
   i++;const name=`#${i} write ${s.mode}, ${s.chunk==='byte'?'one byte at a time':'whole command'}, pause ${s.gap} ms${s.rearm?', re-arm':''}${s.relink?', fresh link each command':''}`;
   L('Trying '+name);
   try{await t.reconnect()}catch(e){L('  Reconnect failed: '+e.message);await sleep(2000);try{await t.reconnect()}catch(x){L('  Still cannot reconnect. Unplug the dongle for 10 seconds, plug it back in, and run Brute force again.');throw x}}
   this.apply(s);this.buf='';
   let ok=0;for(let k=0;k<3;k++){try{const r=await this.send('ATI',s.relink?9000:6000+s.gap);if(r.join('').includes('ELM'))ok++;else if(r.length)ok++}catch(e){}if(ok<k+1&&k>=1)break}
   L('  → '+ok+' of 3 answered');
   if(ok===3){L('FOUND A WORKING WAY: '+name);try{localStorage.setItem('dakStrat',JSON.stringify(s))}catch(e){}return s}
  }
  L('Brute force tried every way and none kept the dongle talking.');return null;
 }
 // Adapter check for generic ELM327 adapters (for example the black "v1.5" clones). Read-only: every request is either an
 // AT setting that only lasts until the adapter loses power, or a standard read (01 00, 01 0C 0D 05, 09 04). No ATPP (that
 // writes the adapter's memory), no Chrysler requests. Each check looks at what the adapter actually does, not just "OK".
 async qualify(){
  const L=this.log,out=[];const sp=x=>x.replace(/\s/g,'').toUpperCase();
  const q=async(c,ms=3000)=>{const t0=performance.now();try{const r=await this.send(c,ms);return {r,ms:Math.round(performance.now()-t0)}}catch(e){return {r:null,ms:Math.round(performance.now()-t0),err:e.message}}};
  const J=x=>x&&x.r?(x.r.join(' | ')||'(empty)'):'no answer';const isQ=x=>!x.r||x.r.some(l=>l.trim()==='?');
  const add=(name,result,detail,raw)=>{out.push({name,result,detail:detail||'',raw:raw||''});L('Adapter check · '+name+': '+result.toUpperCase()+(detail?' · '+detail:''))};
  try{
   const i=await q('ATI');add('Identity (ATI)',i.r?'info':'fail',i.r?i.r.join(' '):'no answer',J(i));
   const a=await q('AT@1');add('Description (AT@1)',isQ(a)?'info':'info',isQ(a)?'not supported (common on clones)':a.r.join(' '),J(a));
   const s=await q('STI',2000);add('STN chip (STI)','info',/STN/i.test(J(s))?J(s):'none (plain ELM327 or clone)',J(s));
   const v=await q('ATRV');const vn=v.r?parseFloat(v.r.join('').replace(/[^0-9.]/g,'')):NaN;
   add('Plug voltage (ATRV)',vn>9&&vn<16.5?'pass':'fail',isNaN(vn)?'not a number':vn.toFixed(1)+' V',J(v));
   const b=await q('0100',8000);const okB=!!b.r&&b.r.some(l=>sp(l).startsWith('4100'));
   add('Standard request (01 00)',okB?'pass':'fail',okB?'answered in '+b.ms+' ms':'no 41 00 reply',J(b));
   const p=await q('ATDPN');const pd=p.r?sp(p.r.join('')).replace(/^A/,''):'';
   add('Protocol (ATDPN)',pd==='6'?'pass':pd?'warn':'fail',(PROTOCOLS[pd]||pd||'none')+(pd==='6'?'':' (the Dakota uses CAN 11-bit 500k, protocol 6)'),J(p));
   // Headers on: each reply line must start with the CAN id of the module that sent it (7E8 = engine computer).
   await q('ATH1');const h=await q('0100',5000);const hl=(h.r||[]).map(sp);const hdr=hl.some(l=>/^7E8/.test(l));
   add('Headers on (ATH1)',hdr?'pass':'fail',hdr?'replies carry the module id: '+[...new Set(hl.filter(l=>/^7[0-9A-F]{2}/.test(l)).map(l=>l.slice(0,3)))].join(', '):'no CAN id in the reply',J(h));
   // One module only (ATSH 7E0): every reply must now come from 7E8. Enhanced reads (trans temp) depend on this.
   const sh=await q('ATSH7E0');const pa=await q('0100',5000);const pl=(pa.r||[]).map(sp).filter(l=>/^7[0-9A-F]{2}/.test(l));
   const one=!isQ(sh)&&pl.length>0&&pl.every(l=>/^7E8/.test(l));
   add('Ask one module (ATSH 7E0)',one?'pass':'fail',one?'only the engine computer answered':isQ(sh)?'ATSH refused':'expected replies from 7E8 only',J(pa));
   await q('ATSH7DF');
   // CAN auto-format off: we send the ISO-TP length byte ourselves and must get the raw frame back with its length byte.
   const c0=await q('ATCAF0');let caf='fail',cafd='ATCAF0 refused',cafr=J(c0);
   if(!isQ(c0)){const r=await q('020100',5000);const rl=(r.r||[]).map(sp);const hit=rl.find(l=>/^7E80[1-7]4100/.test(l));cafr=J(r);
    caf=hit?'pass':'fail';cafd=hit?'raw frame with its length byte: '+hit.slice(0,13):'expected 7E8 06 41 00 …'}
   await q('ATCAF1');add('Raw CAN frames (ATCAF0)',caf,cafd,cafr);
   await q('ATH0');
   // Multi-frame: the calibration id (09 04) is longer than one CAN frame, so it must be reassembled. Not personal data.
   const m=await q('0904',6000);const ml=(m.r||[]).map(sp);const multi=ml.some(l=>/^[0-9A-F]{3}$/.test(l))&&ml.some(l=>/^1:/.test(l));
   const mb=isoTpBytes(m.r||[]);
   // A calibration id is 16 characters, so the full answer is at least 19 bytes and always takes more than one CAN frame.
   const mfOk=multi&&mb[0]===0x49&&mb[1]===0x04&&mb.length>=19;
   add('Multi-frame reply (09 04)',mfOk?'pass':'fail',mfOk?mb.length+' bytes reassembled':mb[0]===0x49?'cut short: only '+mb.length+' bytes (needs 19 or more)':'no multi-frame reply',J(m));
   // Several PIDs in one request (CAN allows up to 6). Slow clones often drop part of the answer.
   const mp=await q('010C0D05',5000);const mpb=isoTpBytes(mp.r||[]);const mpOk=mpb[0]===0x41&&[0x0c,0x0d,0x05].every(x=>mpb.includes(x));
   add('Several sensors in one request (01 0C 0D 05)',mpOk?'pass':'warn',mpOk?mpb.length+' bytes':'only part of the answer, or none',J(mp));
   // Speed: 10 single requests in a row.
   const ts=[];let miss=0;for(let k=0;k<10;k++){const r=await q('010C',3000);if(r.r&&r.r.some(l=>sp(l).startsWith('410C')))ts.push(r.ms);else miss++}
   const avg=ts.length?Math.round(ts.reduce((x,y)=>x+y,0)/ts.length):null;
   add('Speed (10 × 01 0C)',miss===0&&avg<400?'pass':miss<=1?'warn':'fail',(avg!==null?'average '+avg+' ms, slowest '+Math.max(...ts)+' ms':'no answers')+(miss?', '+miss+' missed':''),ts.join(' '));
  }finally{for(const c of ['ATH0','ATCAF1','ATSH7DF'])try{await this.send(c,2000)}catch(e){}}
  const fails=out.filter(x=>x.result==='fail').map(x=>x.name),warns=out.filter(x=>x.result==='warn').map(x=>x.name);
  const verdict=!fails.length?'Behaves like a real ELM327 for everything DakotaScan needs'+(warns.length?' (watch: '+warns.join(', ')+')':'')+'.'
   :fails.some(n=>/ATSH|ATCAF|Multi/.test(n))?'Basic live data should work, but enhanced reads (trans temp) are unlikely to work: '+fails.join(', ')+'.':'Problems: '+fails.join(', ')+'.';
  return {at:Date.now(),verdict,checks:out}}
 // Enhanced read: point the request at one module (ATSH), read, then point back at everyone (ATSH7DF).
 async enh(def){try{const a=await this.send('ATSH'+def.hdr,2000);if(!a.some(l=>/^OK$/i.test(l)))throw new Error('The adapter refused ATSH '+def.hdr+', so nothing was asked');const lines=await this.send(def.req,4000);return {...decodeEnh(def,lines),lines}}
  finally{try{await this.send('ATSH7DF',2000)}catch(e){}}}
 // Mode 06 on an ELM327/STN adapter: misfire monitors A1-A9 one at a time, standard J1979 records.
 async mode06(){const body=[];const raws=[];for(let m=0xa1;m<=0xa9;m++){try{const l=await this.send('06'+hex(m,1),5000);const b=isoTpBytes(l);raws.push(hex(m,1)+': '+l.join(' '));if(b[0]===0x46)body.push(...b)}catch(e){raws.push(hex(m,1)+': '+e.message)}}
  return {type:body.length?0xda:0xdd,d:body.length?body:[0xc2,0x04],raw:raws.join(' | ')}}
 // hello(): wake the adapter and set it up. Talks only to the adapter, so it works with the key off.
 async hello(){
  const L=this.log,info={};
  const tryc=async(c,ms=2500)=>{try{return await this.send(c,ms)}catch(e){return null}};
  // A blank line first: clears anything half-typed in the adapter (for example the Innova hello bytes the Bluetooth
  // button tries before ELM327). Clones answer it with "?" or nothing; either is fine.
  try{await this.t.write(this.eol)}catch(e){}await sleep(400);this.buf='';
  // Skip the full reset (ATZ): some adapters go quiet after it. ATI just asks for the version.
  let r0=await tryc('ATI',4000);if(r0!==null){L('Adapter says: '+r0.join(' '));const d=await tryc('ATD',3000);L('ATD → '+(d?d.join(' '):'no answer'))}
  if(r0===null){
   L('No normal answer. Trying other ways of talking to it…');
   const t=this.t,modes=t.modes?t.modes():[null],combos=[];
   for(const eol of ['\r','\r\n'])for(const m of modes)combos.push([m,eol]);
   for(const [m,eol] of combos){if(m)t.mode=m;this.eol=eol;L('Trying write mode '+(m||'default')+' with line ending '+show(eol));r0=await tryc('ATI');if(r0!==null){L('That worked: '+r0.join(' '));break}}
   if(r0===null){this.failed=true;throw new Error(this.got?'The dongle sent something back, but not in the standard ELM327 format. Copy this log and send it to Claude.':'The dongle accepted the Bluetooth link but never sent back a single byte. It may not speak the standard ELM327 language. Copy this log and send it to Claude.')}
  }
  await sleep(300);this.buf='';
  // Second command is the real test: this dongle has answered once and then gone quiet.
  let r1=await tryc('ATE0');
  if(r1===null&&this.t.modes&&this.t.modes().length>1){this.t.flip=this.t.mode;this.t.mode='alt';L('Trying: switch write type on every command');r1=await tryc('ATE0');if(r1!==null){L('Switching write type fixed it');r1=await tryc('ATL0');L('Check, second command: '+(r1?'answered':'no answer'));if(r1===null){r1=await tryc('ATL0');L('Check again: '+(r1?'answered':'no answer'))}if(r1===null)this.t.mode='resp'}}
  if(r1===null&&this.t.rearm){L('Trying: re-arm listening before each command');this.rearm=true;r1=await tryc('ATE0');if(r1!==null)L('Re-arming fixed it');else this.rearm=false}
  if(r1===null){L('Trying: 1.5 second pause before each command');this.gap=1500;r1=await tryc('ATE0',4000);if(r1!==null)L('The pause fixed it');else this.gap=0}
  if(r1===null&&this.t.modes&&this.t.modes().length>1){const m=this.t.mode;this.t.mode=m==='resp'?'fast':'resp';L('Trying: write mode '+this.t.mode);r1=await tryc('ATE0');if(r1!==null)L('Write mode '+this.t.mode+' fixed it');else this.t.mode=m}
  if(r1===null&&this.t.reconnect){L('Trying: fresh Bluetooth link for each command');this.relink=true;r1=await tryc('ATE0',6000);if(r1!==null)L('A fresh link got an answer. Using a fresh link per command (slow, but it works)');else this.relink=false}
  if(r1===null){this.failed=true;throw new Error('The dongle answers one command and then goes silent, even after every workaround. Copy this log and send it to Claude.')}
  L('ATE0 → '+r1.join(' '));
  // Setup commands. If one gets no answer, nudge the adapter with a blank line and try again.
  let misses=0;
  for(const c of ['ATL0','ATS0','ATH0','ATAT1','ATSP0']){
   let r=await tryc(c);
   if(r===null){L(c+': no answer, nudging and retrying');try{await this.t.write(this.eol)}catch(e){}await sleep(800);this.buf='';r=await tryc(c)}
   if(r===null){misses++;L(c+': still no answer');if(misses>=2&&c==='ATL0'){L('The adapter went quiet after the reset. Reconnect the Bluetooth link and skip the reset next time.');throw new Error('Adapter stopped answering after reset. Tap Disconnect, unplug the dongle for 10 seconds, plug it back in, and connect again.')}}
   else L(c+' → '+r.join(' '));
  }
  try{info.adapter=this.name=(await this.send('ATI')).join(' ');L('Adapter says: '+info.adapter)}catch(e){}
  try{const d=(await this.send('AT@1',2000)).join(' ');if(d&&d!=='?'){info.adapter_desc=d;L('Adapter description (AT@1): '+d)}else L('AT@1 not supported (common on clones)')}catch(e){L('AT@1: no answer')}
  // OBDLink adapters use an STN chip; STI names it (read-only). Others just answer "?".
  try{const s=(await this.send('STI',2000)).join(' ');if(/STN/i.test(s)){this.stn=s;info.adapter+=' · '+s;L('STN chip: '+s)}}catch(e){}
  try{info.battery=(await this.send('ATRV')).join(' ');L('Battery at the plug: '+info.battery)}catch(e){}
  return info;
 }
 async init(){const info=await this.hello();return this.truck(info)}
 // truck(): find the truck and ask which sensors it has. quick = only try protocol 6 (what the Dakota uses), for asking again and again while the key is off.
 async truck(info={},quick=false){
  const L=this.log;
  const tryc=async(c,ms=2500)=>{try{return await this.send(c,ms)}catch(e){return null}};
  if(quick){await tryc('ATSP6');const a=await tryc('0100',3000);if(!a||!a.some(l=>l.replace(/\s/g,'').startsWith('4100')))throw new Error('The truck did not answer')}
  L('Talking to the truck (first time can take 10 seconds)…');
  const sup=new Set();
  let first=[];try{first=await this.send('0100',15000)}catch(e){first=[e.message]}L('0100 → '+first.join(' '));
  // Some clones fail the automatic protocol search. The Dakota is CAN 11-bit 500k (protocol 6), so try that directly once.
  if(!first.some(l=>l.replace(/\s/g,'').startsWith('4100'))){L('Automatic protocol search failed. Trying CAN 11-bit 500k (protocol 6) directly.');
   if(await tryc('ATSP6')!==null){try{first=await this.send('0100',8000)}catch(e){first=[e.message]}L('0100 on protocol 6 → '+first.join(' '))}}
  if(!first.some(l=>l.replace(/\s/g,'').startsWith('4100')))throw new Error('The truck did not answer. Is the key On? Reply was: '+first.join(' '));
  let r=first;for(const base of [0,0x20,0x40]){
   if(base){try{r=await this.send('01'+hex(base,1),4000)}catch(e){break}}
   // More than one module can answer (engine 7E8, transmission 7E9), in either order, so combine every list.
   const ls=r.map(x=>x.replace(/\s/g,'')).filter(x=>x.startsWith('41'+hex(base,1))&&x.length>=12);if(!ls.length)break;
   for(const l of ls){const bits=parseInt(l.slice(4,12),16);for(let i=0;i<32;i++)if(bits&(1<<(31-i)))sup.add(hex(base+1+i,1))}
   if(!sup.has(hex(base+0x20,1)))break;
  }
  try{const d=(await this.send('ATDPN')).join('').replace(/^A/,'');if(/^[1-9A-C]$/.test(d))this.proto=d;info.protocol=PROTOCOLS[d]||d;this.can=/^[6-9A-C]$/.test(d);L('Protocol: '+info.protocol)}catch(e){}
  L('The truck offers '+[...sup].filter(p=>BY_PID[p]).length+' of the sensors this page knows');
  return {sup,info};
 }
}
// ---------- Innova private protocol (what RepairSolutions2 speaks to the Maddox/Innova dongle) ----------
// Learned from Bluetooth captures of RepairSolutions2, Dec 2026.
// Request frame: AD <cmd> <len> <data...> <sum8>.  Reply frame: DA|DD <cmd+1> <len lo> <len hi> <data...> <sum8>.
// DA = data reply, DD = status reply (C1 00 = OK, C2 xx = refused). DD C3 frames are "still working" keep-alives.
const MODS={'1':'Engine computer (PCM)','3':'ABS brakes','4':'Airbags (ORC)','17':'Wireless control / tire pressure (WCM)','9':'Instrument cluster (CCN)','339':'Front control module (FCM)','8':'Audio amplifier? (AMP)','49':'Overhead module? (EOM)','11':'Hands-free module? (HFM)','178':'Radio?','306':'Central gateway?'};
const modName=(id)=>MODS[String(id)]||('Module 0x'+id.toString(16).toUpperCase());
class INN{
 constructor(t,log){this.t=t;this.log=log;this.kind='innova';this.raw=false;this.can=true;this.rx=[];this.need=0;this.w=null;this.q=Promise.resolve();this.onStream=null;this.vin='';this.fw='';this.trace=[];this.stat={n:0,sum:0,max:0,timeouts:0};
  t.mode='resp';
  t.onData=(s,b)=>this.feed(b)}
 feed(b){
  for(const x of b)this.rx.push(x);
  while(this.rx.length){
   const s=this.rx.findIndex(x=>x===0xda||x===0xdd);if(s<0){this.rx=[];return}if(s>0)this.rx.splice(0,s);
   if(this.rx.length<5)return;const n=this.rx[2]|this.rx[3]<<8,tot=n+5;
   if(n>3000||(this.rx[1]===undefined)){this.rx.shift();continue}
   if(this.rx.length<tot)return;
   let sum=0;for(let i=0;i<tot-1;i++)sum+=this.rx[i];
   if((sum&255)!==this.rx[tot-1]){this.bad=(this.bad||0)+1;if(this.raw)this.log('  Innova: checksum off, resyncing');this.rx.shift();continue}
   this.frame(this.rx.splice(0,tot));
  }
 }
 tr(dir,f){if(dir==='rx'&&f[0]===0xdd&&f[1]===0xc3)return;this.trace.push(new Date().toLocaleTimeString()+(dir==='tx'?'  → ':'  ← ')+f.slice(0,40).map(hx).join(' ')+(f.length>40?' …('+f.length+' bytes)':''));if(this.trace.length>400)this.trace.shift()}
 frame(f){
  this.tr('rx',f);
  const type=f[0],cmd=f[1],d=f.slice(4,f.length-1);
  if(this.raw)this.log('  ← '+(type===0xda?'DA':'DD')+' '+hx(cmd)+' ['+d.length+'] '+d.slice(0,24).map(hx).join(' ')+(d.length>24?' …':''));
  if(type===0xdd&&cmd===0xc3)return; // keep-alive while the dongle works
  if(this.w&&this.w.want===cmd&&(!this.w.match||this.w.match({type,d}))){const w=this.w;this.w=null;clearTimeout(w.to);const lat=performance.now()-w.t0;this.stat.n++;this.stat.sum+=lat;if(lat>this.stat.max)this.stat.max=lat;w.ok({type,d});return}
  if(cmd===0x46&&type===0xda&&this.onStream){this.onStream(d);return}
  if(this.w&&this.w.want===cmd)this.log('  Ignored a late reply that belongs to an earlier request');
 }
 // Send one command and wait for the reply to it (reply cmd = cmd+1).
 cmd(c,data=[],ms=4000,want,match){
  const p=this.q.then(()=>new Promise((ok,bad)=>{
   const f=[0xad,c,data.length&255,...data];let s=0;for(const x of f)s+=x;f.push(s&255);
   const to=setTimeout(()=>{this.w=null;this.stat.timeouts++;bad(new Error('No Innova answer to '+hx(c)))},ms);
   this.w={want:want===undefined?(c+1)&255:want,ok,to,match,t0:performance.now()};this.tr('tx',f);
   if(this.raw)this.log('  → AD '+f.slice(1).map(hx).join(' '));
   this.t.writeBytes(f).catch(e=>{clearTimeout(to);this.w=null;bad(e)});
  }));
  this.q=p.catch(()=>{});return p;
 }
 okStatus(r){return r.type===0xda||(r.d[0]===0xc1)}
 // Handshake RepairSolutions2 does after connecting.
 async init(){
  const L=this.log,info={};
  L('Innova mode: saying hello the way RepairSolutions2 does');
  const v=await this.cmd(0xe1,[],5000);
  // E1 body = three 16-byte ASCII fields: bootloader, firmware, database (per the RS2 app's code)
  const fld=i=>v.d.slice(i*16,i*16+16).map(x=>x>=32&&x<127?String.fromCharCode(x):'').join('').trim();
  this.boot=fld(0);this.fwv=fld(1);this.db=fld(2);
  this.fw=['bootloader '+(this.boot||'?'),'firmware '+(this.fwv||'?')].concat(this.db?['database '+this.db]:[]).join(', ');
  info.adapter='Innova protocol, '+this.fw;L('Dongle '+this.fw);
  try{await this.cmd(0x47,[],4000)}catch(e){L('  0x47: '+e.message)}
  try{await this.cmd(0x48,[],12000)}catch(e){L('  0x48: '+e.message+' (continuing)')}
  try{const r=await this.cmd(0x40,[],6000);this.vin=r.d.map(x=>String.fromCharCode(x)).join('').replace(/[^A-Z0-9]/g,'');if(this.vin.length>=11){info.vin=this.vin;L('VIN read')}}catch(e){L('VIN: '+e.message)}
  // Ask which engine sensors (mode 01 PIDs) the truck supports.
  const sup=new Set();
  try{const r=await this.cmd(0x41,[],8000);if(r.type===0xda){for(const p of r.d)sup.add(hex(p,1))}}catch(e){L('Sensor list: '+e.message)}
  if(!sup.size){L('No sensor list from the dongle; trying a single read');}
  info.protocol='Innova (dongle handles the truck)';
  L('The truck offers '+[...sup].filter(p=>BY_PID[p]).length+' of the sensors this page knows');
  return {sup:sup.size?sup:null,info};
 }
 // One mode 01 reading. Returns ELM-style lines so the rest of the page works unchanged.
 async send(c,ms=4000){
  c=c.replace(/\s/g,'').toUpperCase();
  if(/^01[0-9A-F]{2}$/.test(c)){
   const pid=parseInt(c.slice(2),16);
   await this.cmd(0x43,[],ms);
   await this.cmd(0x42,[0x32,0x00,0x01,pid],ms);
   const r=await this.cmd(0x45,[],ms,0x46);
   try{await this.cmd(0x43,[],ms)}catch(e){}
   if(r.type!==0xda||r.d.length<2)return['NO DATA'];
   return ['41'+hex(r.d[1],1)+r.d.slice(2).map(x=>hex(x,1)).join('')];
  }
  if(c==='0902')return this.vin?['VIN '+this.vin]:['NO DATA'];
  throw new Error('Innova mode can not send '+c);
 }
 // Experimental, read-only: the same single-read sequence, with another OBD mode in the byte that holds 01 for live data.
 // Used to see whether the dongle passes Mode 06 (on-board test results, incl. misfire counts). Returns the raw reply.
 async probe(mode,pid,ms=3000){
  await this.cmd(0x43,[],ms);
  let r;try{await this.cmd(0x42,[0x32,0x00,mode,pid],ms);r=await this.cmd(0x45,[],ms,0x46)}
  finally{try{await this.cmd(0x43,[],ms)}catch(e){}}
  return {type:r.type,d:r.d,raw:hx(r.type)+' '+r.d.map(hx).join(' ')};
 }
 // Mode 06 (on-board test results, incl. misfire counts). RS2's own command for it is AD 05 with no data
 // (GET_RAW_SID6 in the RS2 app); the reply is DA 06 with the raw Mode 06 body. Read-only. It can take a while.
 async mode06(){const r=await this.cmd(0x05,[],120000,0x06);return {type:r.type,d:r.d,raw:hx(r.type)+' '+r.d.map(hx).join(' ')}}
 // Battery voltage measured by the dongle itself at the OBD plug (what RS2's battery and alternator tests use). Answers in about 20 ms.
 async battV(){const r=await this.cmd(0x3c,[0x02],1500);if(r.type!==0xda||r.d.length<2)throw new Error('No voltage reading');return (r.d[0]|r.d[1]<<8)/1000}
 // RPM as the dongle measures it (RS2's alternator test uses this). Reply is thousands of RPM x1000.
 async dongleRpm(){const r=await this.cmd(0x3c,[0x01],1500);if(r.type!==0xda||r.d.length<2)throw new Error('No RPM reading');return (r.d[0]|r.d[1]<<8)}
 // RS2 "Service Checks": 61 asks for an item, a non-zero answer is then fetched with 62. Read-only.
 // OEM items (RS2: GET_OEM_SUPPORTED_PIDS = 61, GET_OEM_PID_DATA = 62). The id goes as LE16 (0x19,0x04 = item 0x0419).
 // A 62 reply holds 10-byte records: id LE16 + 8-byte little-endian IEEE double.
 // Like RS2: on C2 06 (process not ready) wait 1 s and ask again, up to 2 times.
 async cmdReady(c,data,ms){let r;for(let t=0;t<3;t++){r=await this.cmd(c,data,ms);if(!(r.type===0xdd&&r.d[0]===0xc2&&r.d[1]===0x06))return r;if(t<2)await sleep(1000)}r.notReady=true;return r}
 oemVals(d){const out=[];for(let i=0;i+10<=d.length;i+=10){const id=d[i]|d[i+1]<<8,v=new DataView(new Uint8Array(d.slice(i+2,i+10)).buffer).getFloat64(0,true);out.push({id,name:OEM_NAME(id),value:v})}return out}
 async svc(id){const r=await this.cmdReady(0x61,[id,0x04],20000);const raw=r.d.map(hx).join(' ');
  if(r.type===0xdd)return {text:r.notReady?'Dongle not ready (vehicle link). Try again with live data stopped, after connecting has finished':dongleErr(r.d),raw};
  const ref=r.d[0]|r.d[1]<<8;if(!ref)return {text:'N/A on this truck (dongle reports it unsupported)',raw};
  const g=await this.cmdReady(0x62,[r.d[0],r.d[1]],10000);const raw2=g.d.map(hx).join(' ');
  if(g.type===0xdd)return {text:g.notReady?'Dongle not ready (vehicle link)':g.d[0]===0xc2&&g.d[1]===0x02?'The truck did not answer the dongle\'s request (C2 02, no vehicle data)':dongleErr(g.d),raw:raw+' | '+raw2};
  const vals=this.oemVals(g.d);
  return {text:vals.length?'Answered: '+vals.map(x=>x.name+' = '+x.value).join(', '):'Answered: '+raw2,raw:raw+' | '+raw2}}
 // Experimental: ask for ALL OEM items at once (61 [01], RS2's "all ids" payload). RS2 never sends this to Dongle425, so a refusal is expected.
 async oemDiscover(){const r=await this.cmdReady(0x61,[0x01],20000);const raw=hx(r.type)+' '+r.d.map(hx).join(' ');
  if(r.type===0xdd)return {ok:false,raw,text:r.notReady?'Dongle not ready (vehicle link)':dongleErr(r.d)};
  const ids=[];for(let i=0;i+1<r.d.length;i+=2){const id=r.d[i]|r.d[i+1]<<8;if(id)ids.push(id)}
  const vals=[];for(const id of ids.slice(0,64)){try{const g=await this.cmdReady(0x62,[id&255,id>>8],10000);
   if(g.type===0xdd)vals.push({id,name:OEM_NAME(id),err:dongleErr(g.d),raw:g.d.map(hx).join(' ')});else vals.push(...this.oemVals(g.d).map(x=>({...x,raw:g.d.map(hx).join(' ')})))}catch(e){vals.push({id,name:OEM_NAME(id),err:e.message})}}
  return {ok:true,raw,ids,vals}}
 // Transmission temperature, Maddox only (RS2's OEM item 0x042B). Proven on the truck Dec 15 2026 (trans temp lab, 19 of 25 tries):
 // a hello right before 61 2B 04 makes the next 62 return a value. Since v35 it is the FULL hello (E1 47 48 40 41): on the 3:23 PM
 // run, connected mid-drive, the short hello (47, 48) failed and every full hello worked. Only the FIRST 62 after a hello answers;
 // a 61/62 with no fresh hello always gets C2 02. A live stream between the hello and the 61 does not matter.
 // Engine off returns the placeholder -191 (not a temperature). Value = 8-byte double; °F = raw/64 (provisional:
 // it tracked ambient and warm-up on Dec 13 and rose 148→153 °F at idle on Dec 15). Read-only; ~7 s; the caller stops the stream first.
 async transTemp(full=true){
  const t0=performance.now(),steps=[];
  const step=async(label,c,data,ms)=>{const s=performance.now();try{const r=await this.cmd(c,data,ms);steps.push({label,ms:Math.round(performance.now()-s),reply:hx(r.type)+' '+r.d.map(hx).join(' ')});return r}
   catch(e){steps.push({label,ms:Math.round(performance.now()-s),reply:null,err:e.message});throw e}};
  const done=o=>({...o,steps,ms:Math.round(performance.now()-t0)});
  try{
   // full (default): the same hello the page does when it connects (E1, 47, 48, 40, 41). Dec 15 3:23 PM lab run, engine running,
   // connected mid-drive: the short hello (47, 48) got the 61 reference but C2 02 on every 62; every full hello gave a value.
   if(full)await step('E1 versions',0xe1,[],5000);
   await step('47 hello',0x47,[],4000);
   const h=await step('48 hello finish',0x48,[],12000);
   if(!this.okStatus(h))return done({ok:false,err:'Hello refused: '+dongleErr(h.d)});
   if(full){await step('40 VIN',0x40,[],6000);await step('41 PID list',0x41,[],8000)}
   // Like the trans temp lab and RS2: on C2 06 (process not ready) wait 1 s and ask again, up to 3 tries.
   let r;for(let t=0;t<3;t++){if(t)await sleep(1000);r=await step('61 2B 04 trans temp item',0x61,[0x2b,0x04],20000);if(!(r.type===0xdd&&r.d[0]===0xc2&&r.d[1]===0x06))break}
   if(r.type===0xdd)return done({ok:false,notReady:r.d[0]===0xc2&&r.d[1]===0x06,err:dongleErr(r.d)});
   if(r.d.length<2||!(r.d[0]|r.d[1]))return done({ok:false,err:'Dongle says trans temp is not supported (00 00)'});
   const g=await step('62 read',0x62,[r.d[0],r.d[1]],8000);
   if(g.type===0xdd)return done({ok:false,noData:g.d[0]===0xc2&&g.d[1]===0x02,err:g.d[0]===0xc2&&g.d[1]===0x02?'No vehicle data (C2 02)':dongleErr(g.d)});
   const v=this.oemVals(g.d)[0];if(!v)return done({ok:false,err:'Reply too short'});
   const raw=v.value,f=raw/64;
   if(raw===-191)return done({ok:false,raw,err:'Placeholder -191 (the truck gives this with the engine off)'});
   if(!isFinite(f)||f<-40||f>350)return done({ok:false,raw,err:'Out of range ('+f.toFixed(1)+' °F)'});
   return done({ok:true,raw,f});
  }catch(e){return done({ok:false,err:e.message})}
 }
 // Streaming live data: up to 8 PIDs per list, the dongle cycles through them on its own.
 streamStart(pids,cb){this.starting=this._start(pids,cb).finally(()=>{this.starting=null});return this.starting}
 async _start(pids,cb){
  await this._stop();
  this.onStream=d=>{if(d.length>=2)cb(hex(d[1],1),d.slice(2))};
  await this.cmd(0x43,[],4000);
  const r=await this.cmd(0x42,[0x64,0x00,0x01,...pids.slice(0,8).map(p=>parseInt(p,16))],4000);
  if(!this.okStatus(r))throw new Error('Dongle refused the sensor list');
  await this.cmd(0x46,[0x01],4000,0x47);this.streaming=true;
 }
 async streamStop(){if(this.starting){try{await this.starting}catch(e){}}return this._stop()}
 // Two callers can stop at once (the live loop between sensor groups, and a job taking over). The second one waits for the
 // first stop to finish, so a job never starts talking to the dongle while 46 00 / 43 are still in flight.
 async _stop(){if(this.stopping)return this.stopping;if(!this.streaming)return;this.streaming=false;const mine=this.onStream;
  this.stopping=(async()=>{try{await this.cmd(0x46,[0x00],4000,0x47)}catch(e){}if(this.onStream===mine)this.onStream=null;try{await this.cmd(0x43,[],4000)}catch(e){}})().finally(()=>{this.stopping=null});return this.stopping}
 // Module scan, the same requests RepairSolutions2 makes for an all-systems scan.
 async fn(sub,args,ms){const body=[0x04,0,0,0,sub===0x64?0x64:0x65,0,0,0,...args];return this.cmd(0x80,body,ms)}
 async modules(){
  await this.cmd(0x80,[0x04,0,0,0,0x64,0,0,0,0,0x01,0,0,0,0,0,0],15000,undefined,r=>r.d[0]===0xaa);
  const r=await this.cmd(0x80,[0x04,0,0,0,0x65,0,0,0,0x04,0x00,0x03,0x00],15000,undefined,r=>r.d[0]===0x20&&r.d[4]===0xaa);
  const d=r.d,out=[];if(d[4]!==0xaa)throw new Error('Module list refused');
  let i=6;const nsys=d[5];
  for(let s=0;s<nsys&&i<d.length;s++){const sys=d[i]|d[i+1]<<8,n=d[i+2];i+=3;for(let k=0;k<n;k++){out.push({sys,id:d[i]|d[i+1]<<8});i+=2}}
  return out;
 }
 async moduleCodes(m){
  const r=await this.cmd(0x80,[0x04,0,0,0,0x65,0,0,0,0x04,0x00,0x05,m.sys&255,m.sys>>8,m.id&255,m.id>>8],25000,undefined,r=>r.d[0]===0x02||(r.d[0]===0x00&&r.d[4]===0xaa&&(r.d[5]|r.d[6]<<8)===m.id));
  const d=r.d;if(d[0]===0x02||d[4]!==0xaa)return {ok:false,codes:[]};
  const n=d[17],sz=(d[18]||2)+1,codes=[];
  for(let k=0;k<n;k++){const o=19+k*sz,a=d[o],b=d[o+1],st=d[o+sz-1];if(a===undefined)break;const code='PCBU'[a>>6]+((a>>4)&3)+hex(a&15,0).slice(-1)+hex(b,1);codes.push({d:code,active:!!(st&0x40),status:st})}
  return {ok:true,codes};
 }
 async moduleErase(m){
  if(m.id===4||NO_ERASE.has(m.id))throw new Error('Erasing codes in the airbag module (ORC) is blocked in this page');
  const r=await this.cmd(0x80,[0x04,0,0,0,0x65,0,0,0,0x04,0x00,0x06,m.sys&255,m.sys>>8,m.id&255,m.id>>8],25000,undefined,r=>r.d[0]!==0x00&&r.d[0]!==0x20&&r.d[0]!==0xaa);
  return r.d[4]===0xaa;
 }
}
const hx=x=>x.toString(16).padStart(2,'0');
const PROTOCOLS={1:'SAE J1850 PWM',2:'SAE J1850 VPW',3:'ISO 9141-2',4:'ISO 14230 KWP (5 baud)',5:'ISO 14230 KWP (fast)',6:'CAN 11-bit 500k',7:'CAN 29-bit 500k',8:'CAN 11-bit 250k',9:'CAN 29-bit 250k'};

// ---------- parsing ----------
const strip=lines=>lines.map(l=>l.replace(/\s/g,'').toUpperCase());
function mode01(lines,p){
 const L=strip(lines);for(let l of L){l=l.replace(/^\d:/,'');if(l.startsWith('41'+p.pid)){const b=(l.slice(4).match(/../g)||[]).map(h=>parseInt(h,16));if(b.length<p.bytes)continue;return p.dec(...b)}}
 return null;
}
function mode02(lines,p){
 const L=strip(lines);for(let l of L){l=l.replace(/^\d:/,'');if(l.startsWith('42'+p.pid+'00')){const b=(l.slice(6).match(/../g)||[]).map(h=>parseInt(h,16));if(b.length<p.bytes)continue;return p.dec(...b)}}
 return null;
}
function dtc(h){const n=parseInt(h,16);if(!n)return null;return 'PCBU'[n>>14]+((n>>12)&3)+h.slice(1)}
function dtcs(lines,head,can){
 const L=strip(lines).filter(l=>/^[0-9A-F:]+$/.test(l));let msgs;
 if(L.some(l=>/^\d:/.test(l)))msgs=[L.filter(l=>/^\d:/.test(l)).map(l=>l.slice(2)).join('')];else msgs=L.filter(l=>l.startsWith(head));
 const out=new Set();
 for(let m of msgs){if(!m.startsWith(head))continue;m=m.slice(2);if(can)m=m.slice(2);for(let i=0;i+4<=m.length;i+=4){const d=dtc(m.slice(i,i+4));if(d)out.add(d)}}
 return [...out];
}
function vin(lines){
 const L=strip(lines);let h;
 if(L.some(l=>/^\d:/.test(l)))h=L.filter(l=>/^\d:/.test(l)).map(l=>l.slice(2)).join('').replace(/^490201/,'');
 else h=L.filter(l=>l.startsWith('4902')).map(l=>l.slice(6)).join('');
 return (h.match(/../g)||[]).map(x=>String.fromCharCode(parseInt(x,16))).join('').replace(/[^A-Z0-9]/g,'').slice(-17);
}
function monitors(lines){
 const l=strip(lines).map(x=>x.replace(/^\d:/,'')).find(x=>x.startsWith('4101'));if(!l)return null;
 const [A,B,C,D]=(l.slice(4).match(/../g)||[]).map(h=>parseInt(h,16));
 const m=[];const add=(n,avail,inc)=>m.push({name:n,status:avail?(inc?'Not ready':'Ready'):'Not on this truck'});
 [['Misfire',0],['Fuel system',1],['Components',2]].forEach(([n,b])=>add(n,B&(1<<b),B&(1<<(b+4))));
 if(!(B&8))[['Catalyst',0],['Heated catalyst',1],['EVAP (fuel vapor leaks)',2],['Secondary air',3],['O2 sensors',5],['O2 sensor heaters',6],['EGR',7]].forEach(([n,b])=>add(n,C&(1<<b),D&(1<<b)));
 return {mil:!!(A&0x80),count:A&0x7f,list:m};
}

// Short plain-English notes for common engine codes. Anything else gets a look-up link.
const DTC_TXT={
 P0068:'Manifold pressure and throttle readings disagree',P0106:'Manifold pressure sensor reading out of range',P0107:'Manifold pressure sensor reading too low',P0108:'Manifold pressure sensor reading too high',
 P0112:'Intake air temp sensor reading too low',P0113:'Intake air temp sensor reading too high',P0117:'Coolant temp sensor reading too low',P0118:'Coolant temp sensor reading too high',
 P0121:'Throttle position sensor reading out of range',P0122:'Throttle position sensor reading too low',P0123:'Throttle position sensor reading too high',P0125:'Engine slow to warm up enough for closed loop',P0128:'Engine running cooler than expected (often the thermostat)',
 P0131:'Bank 1 upstream O2 sensor voltage low',P0132:'Bank 1 upstream O2 sensor voltage high',P0133:'Bank 1 upstream O2 sensor slow to respond',P0135:'Bank 1 upstream O2 sensor heater circuit',P0137:'Bank 1 downstream O2 sensor voltage low',P0138:'Bank 1 downstream O2 sensor voltage high',P0141:'Bank 1 downstream O2 sensor heater circuit',
 P0151:'Bank 2 upstream O2 sensor voltage low',P0152:'Bank 2 upstream O2 sensor voltage high',P0153:'Bank 2 upstream O2 sensor slow to respond',P0155:'Bank 2 upstream O2 sensor heater circuit',P0157:'Bank 2 downstream O2 sensor voltage low',P0158:'Bank 2 downstream O2 sensor voltage high',P0161:'Bank 2 downstream O2 sensor heater circuit',
 P0171:'Bank 1 running lean (too much air or too little fuel)',P0172:'Bank 1 running rich',P0174:'Bank 2 running lean (too much air or too little fuel)',P0175:'Bank 2 running rich',
 P0300:'Random or multiple cylinder misfire',P0301:'Cylinder 1 misfire',P0302:'Cylinder 2 misfire',P0303:'Cylinder 3 misfire',P0304:'Cylinder 4 misfire',P0305:'Cylinder 5 misfire',P0306:'Cylinder 6 misfire',P0307:'Cylinder 7 misfire',P0308:'Cylinder 8 misfire',
 P0325:'Knock sensor circuit',P0335:'Crankshaft position sensor circuit',P0340:'Camshaft position sensor circuit',P0420:'Bank 1 catalytic converter below efficiency',P0430:'Bank 2 catalytic converter below efficiency',
 P0440:'EVAP system fault',P0441:'EVAP purge flow problem',P0442:'Small EVAP leak (often the gas cap)',P0455:'Large EVAP leak (check the gas cap first)',P0456:'Very small EVAP leak',P0457:'EVAP leak, gas cap loose or missing',
 P0500:'Vehicle speed sensor',P0505:'Idle air control problem',P0506:'Idle speed lower than expected',P0507:'Idle speed higher than expected',P0522:'Oil pressure sensor reading low',P0523:'Oil pressure sensor reading high',
 P0562:'System voltage low',P0563:'System voltage high',P0600:'Engine computer communication fault',P0601:'Engine computer memory fault',P0700:'Transmission computer has a code stored',P0740:'Torque converter clutch circuit',P0750:'Shift solenoid A',P0755:'Shift solenoid B',
 P1281:'Engine is cold too long (Chrysler, often the thermostat)',P1491:'Radiator fan relay circuit (Chrysler)',P1684:'Battery was disconnected recently (Chrysler, normal after battery work)'
};

Object.assign(DTC_TXT,{
 P0010:'Camshaft timing actuator circuit, bank 1',P0100:'Air flow sensor circuit',P0101:'Air flow sensor reading out of range',P0102:'Air flow sensor reading too low',P0103:'Air flow sensor reading too high',
 P0105:'Manifold pressure / barometric sensor circuit',P0110:'Intake air temp sensor circuit',P0115:'Coolant temp sensor circuit',P0116:'Coolant temp sensor reading out of range',P0120:'Throttle position sensor circuit',
 P0130:'Bank 1 upstream O2 sensor circuit',P0134:'Bank 1 upstream O2 sensor not responding',P0136:'Bank 1 downstream O2 sensor circuit',P0139:'Bank 1 downstream O2 sensor slow to respond',P0140:'Bank 1 downstream O2 sensor not responding',
 P0150:'Bank 2 upstream O2 sensor circuit',P0154:'Bank 2 upstream O2 sensor not responding',P0156:'Bank 2 downstream O2 sensor circuit',P0159:'Bank 2 downstream O2 sensor slow to respond',P0160:'Bank 2 downstream O2 sensor not responding',
 P0201:'Cylinder 1 injector circuit',P0202:'Cylinder 2 injector circuit',P0203:'Cylinder 3 injector circuit',P0204:'Cylinder 4 injector circuit',P0205:'Cylinder 5 injector circuit',P0206:'Cylinder 6 injector circuit',P0207:'Cylinder 7 injector circuit',P0208:'Cylinder 8 injector circuit',
 P0230:'Fuel pump relay circuit',P0316:'Misfire detected on startup (first 1000 revolutions)',P0320:'Crankshaft (engine speed) input circuit',P0336:'Crankshaft position sensor reading out of range',P0339:'Crankshaft position sensor signal intermittent',P0341:'Camshaft position sensor reading out of range',P0344:'Camshaft position sensor signal intermittent',
 P0351:'Ignition coil 1 circuit',P0352:'Ignition coil 2 circuit',P0353:'Ignition coil 3 circuit',P0354:'Ignition coil 4 circuit',P0355:'Ignition coil 5 circuit',P0356:'Ignition coil 6 circuit',P0357:'Ignition coil 7 circuit',P0358:'Ignition coil 8 circuit',
 P0403:'EGR control circuit',P0411:'Secondary air injection flow problem',P0443:'EVAP purge valve circuit',P0446:'EVAP vent control circuit',P0451:'EVAP pressure sensor reading out of range',P0452:'EVAP pressure sensor reading too low',P0453:'EVAP pressure sensor reading too high',P0460:'Fuel level sensor circuit',P0461:'Fuel level sensor reading out of range',P0462:'Fuel level sensor reading too low',P0463:'Fuel level sensor reading too high',
 P0501:'Vehicle speed sensor reading out of range',P0503:'Vehicle speed sensor signal erratic',P0508:'Idle air control circuit low',P0509:'Idle air control circuit high',P0513:'Key not recognized by the immobilizer',P0520:'Oil pressure sensor circuit',P0532:'A/C pressure sensor reading too low',P0533:'A/C pressure sensor reading too high',P0551:'Power steering pressure switch reading out of range',
 P0602:'Engine computer not programmed',P0604:'Engine computer memory (RAM) error',P0605:'Engine computer memory (ROM) error',P0606:'Engine computer processor fault',P0627:'Fuel pump control circuit open',P0642:'5-volt sensor supply A low',P0643:'5-volt sensor supply A high',P0652:'5-volt sensor supply B low',P0653:'5-volt sensor supply B high',P0685:'Engine computer power relay control circuit',P0688:'Engine computer power relay sense circuit',
 P0703:'Brake switch input circuit',P0705:'Transmission range sensor circuit',P0710:'Transmission fluid temp sensor circuit',P0711:'Transmission fluid temp sensor reading out of range',P0712:'Transmission fluid temp sensor reading too low',P0713:'Transmission fluid temp sensor reading too high',P0715:'Transmission input speed sensor circuit',P0720:'Transmission output speed sensor circuit',P0725:'Engine speed input to transmission',
 P0731:'Gear 1 ratio incorrect',P0732:'Gear 2 ratio incorrect',P0733:'Gear 3 ratio incorrect',P0734:'Gear 4 ratio incorrect',P0735:'Gear 5 ratio incorrect',P0736:'Reverse ratio incorrect',P0741:'Torque converter clutch stuck off or slipping',P0743:'Torque converter clutch circuit',P0748:'Pressure control solenoid circuit',P0783:'Shift from 3rd to 4th gear problem',P0868:'Transmission line pressure low',P0882:'Transmission computer power input low',P0884:'Transmission computer power input intermittent',P0897:'Transmission fluid worn or low',
 P2096:'Bank 1 running lean after the catalytic converter',P2097:'Bank 1 running rich after the catalytic converter',P2098:'Bank 2 running lean after the catalytic converter',P2099:'Bank 2 running rich after the catalytic converter',P2101:'Electronic throttle motor circuit range',P2111:'Electronic throttle stuck open',P2112:'Electronic throttle stuck closed',P2135:'Throttle position sensors 1 and 2 disagree',P2138:'Gas pedal sensors 1 and 2 disagree',
 P2181:'Cooling system performance (engine not reaching or holding temperature)',P2195:'Bank 1 upstream O2 sensor stuck lean',P2196:'Bank 1 upstream O2 sensor stuck rich',P2197:'Bank 2 upstream O2 sensor stuck lean',P2198:'Bank 2 upstream O2 sensor stuck rich',P2302:'Ignition coil 1 secondary circuit',P2503:'Charging system voltage low',P2504:'Charging system voltage high',
 P1105:'Barometric pressure solenoid circuit (Chrysler)',P1192:'Intake air temp sensor reading low (Chrysler)',P1193:'Intake air temp sensor reading high (Chrysler)',P1282:'Fuel pump relay circuit (Chrysler)',P1294:'Target idle not reached (Chrysler)',P1388:'Auto shutdown relay circuit (Chrysler)',P1389:'No voltage from auto shutdown relay (Chrysler)',
 P1391:'Intermittent loss of cam or crank sensor signal (Chrysler)',P1398:'Misfire learning at its limit, check crank sensor (Chrysler)',P1494:'EVAP leak detection pump switch or mechanical fault (Chrysler)',P1495:'EVAP leak detection pump solenoid circuit (Chrysler)',P1496:'5-volt sensor supply too low (Chrysler)',P1521:'Wrong engine oil viscosity detected (Chrysler)',
 P1594:'Charging system voltage too high (Chrysler)',P1682:'Charging system voltage too low (Chrysler)',P1687:'No message from the instrument cluster (Chrysler)',P1693:'Another module has a code stored (Chrysler, check all modules)',P1696:'Engine computer memory write denied (Chrysler)',P1698:'No messages from the transmission computer (Chrysler)',
 P1756:'Transmission governor pressure not reaching target (Chrysler)',P1762:'Transmission governor pressure sensor offset (Chrysler)',P1763:'Transmission governor pressure sensor voltage high (Chrysler)',P1764:'Transmission governor pressure sensor voltage low (Chrysler)',P1765:'Transmission 12-volt supply relay circuit (Chrysler)',P1899:'Park/neutral switch stuck (Chrysler)',
 B2213:'Instrument cluster (CCN) internal fault',B162C:'Left low beam control circuit high (front control module). It has switched between Active and Stored from drive to drive, so the fault comes and goes. Check the bulb, socket and connector',B1630:'Right low beam control circuit high (front control module). It has switched between Active and Stored from drive to drive, so the fault comes and goes. Check the bulb, socket and connector',C1504:'Tire pressure sensor 4 internal fault (often a dead sensor battery)',C1502:'Tire pressure sensor 2 internal fault (often a dead sensor battery)'
});
const DTC_AREA=d=>{const k=d[0],n=parseInt(d.slice(1,3),10);
 if(k==='B')return 'Body (lights, cluster, doors, airbags, HVAC)';if(k==='C')return 'Chassis (ABS, tire pressure, steering)';if(k==='U')return 'Network (modules not talking to each other)';
 if(d[1]==='1'||d[1]==='3')return 'Manufacturer-specific engine or transmission code';
 const m={0:'Fuel and air metering',1:'Fuel and air metering',2:'Fuel injectors',3:'Ignition or misfire',4:'Emissions controls',5:'Speed, idle and auxiliary inputs',6:'Engine computer and outputs',7:'Transmission',8:'Transmission',9:'Transmission'};
 return m[parseInt(d[2],10)]||'Engine';};
// ---------- enhanced (manufacturer) reads: a reviewed, read-only register ----------
// Only services 21 (read by local id) and 22 (read by data id), sent to one module with ATSH. ELM327/STN adapters only (e.g. OBDLink CX).
// Every entry stays "unconfirmed" until it has given a sensible value on Ken's own 2008 Dakota. Entries are never merged:
// each has its own address, request, expected echo, byte count and formula.
const ENH=[
 {id:'tt_7e1_2172',group:'Transmission temp',name:'Trans temp, 7E1 21 72',hdr:'7E1',req:'2172',echo:'6172',bytes:2,f:(a,b)=>(a*256+b)/64,formula:'(256A+B)/64',unit:'°F',
  src:'ScanGauge X-Gauge list, entry for the 545RFE 2007-2010'},
 {id:'tt_7e1_2118',group:'Transmission temp',name:'Trans temp, 7E1 21 18',hdr:'7E1',req:'2118',echo:'6118',bytes:2,f:(a,b)=>(a*256+b)/64-40,formula:'(256A+B)/64 - 40',unit:'°F',
  src:'OBDb, real reply from a 2006 Dakota (61 18 1E 78 04 = 81.9 °F)'},
 {id:'tt_7e0_2118',group:'Transmission temp',name:'Trans temp, 7E0 21 18',hdr:'7E0',req:'2118',echo:'6118',bytes:2,f:(a,b)=>(a*256+b)/64,formula:'(256A+B)/64',unit:'°F',
  src:'OBDb listing as reviewed by Ken and ChatGPT (engine-side address)'},
 {id:'tt_7e0_22b010',group:'Transmission temp',name:'Trans temp, 7E0 22 B0 10',hdr:'7E0',req:'22B010',echo:'62B010',bytes:2,f:(a,b)=>(a*256+b)/64,formula:'(256A+B)/64',unit:'°F',
  src:'ScanGauge X-Gauge list, 2007-2011 Wrangler 3.8L (same PCM family)'},
 {id:'knock_01ae',group:'Knock',name:'Knock item, 7E0 22 01 AE',hdr:'7E0',req:'2201AE',echo:'6201AE',bytes:0,formula:'raw only (scaling not sourced)',unit:'',src:'OBDb pooled Chrysler list (grade C)'},
 {id:'knock_01a9',group:'Knock',name:'Knock item, 7E0 22 01 A9',hdr:'7E0',req:'2201A9',echo:'6201A9',bytes:0,formula:'raw only (scaling not sourced)',unit:'',src:'OBDb pooled Chrysler list (grade C)'},
 {id:'knock_01aa',group:'Knock',name:'Knock item, 7E0 22 01 AA',hdr:'7E0',req:'2201AA',echo:'6201AA',bytes:0,formula:'raw only (scaling not sourced)',unit:'',src:'OBDb pooled Chrysler list (grade C)'},
 {id:'line_2117',group:'Transmission',name:'Line pressure item, 7E1 21 17',hdr:'7E1',req:'2117',echo:'6117',bytes:0,formula:'raw only (scaling not sourced)',unit:'',src:'OBDb pooled Chrysler list (grade C)'},
 {id:'tcc_b028',group:'Transmission',name:'Converter slip item, 7E0 22 B0 28',hdr:'7E0',req:'22B028',echo:'62B028',bytes:0,formula:'raw only (scaling not sourced)',unit:'',src:'OBDb pooled Chrysler list (grade C)'}
];
// Wanted, but no sourced request exists yet. Listed so the page says so instead of guessing.
const ENH_MISSING=['Desired idle RPM','Commanded vs actual gear','Input and output shaft speed','Engine oil pressure and temperature','Individual wheel speeds','A/C refrigerant pressure'];
const NRC={0x10:'general reject',0x11:'service not supported',0x12:'sub-function not supported',0x13:'wrong length',0x22:'conditions not correct',0x31:'request out of range',0x33:'security access denied',0x78:'response pending'};
// Read one register entry. Validates the echo and length for that entry alone, then applies that entry's formula alone.
function decodeEnh(def,lines){
 let bytes=isoTpBytes(lines);
 // 7F xx 78 means "still working"; the real answer follows it.
 while(bytes.length>3&&bytes[0]===0x7f&&bytes[2]===0x78)bytes=bytes.slice(3);
 const hx=bytes.map(x=>hex(x,1)).join(''),raw=bytes.map(x=>hex(x,1)).join(' ');
 if(!bytes.length)return {ok:false,raw:lines.join(' | '),err:'no data'};
 if(bytes[0]===0x7f)return {ok:false,raw,err:'negative reply: '+(NRC[bytes[2]]||'code '+hex(bytes[2]||0,1))};
 if(!hx.startsWith(def.echo))return {ok:false,raw,err:'reply does not echo '+def.echo};
 const d=bytes.slice(def.echo.length/2);
 if(!def.bytes)return {ok:true,raw,data:d,value:null};
 if(d.length<def.bytes)return {ok:false,raw,err:'too short: need '+def.bytes+' data bytes after '+def.echo};
 return {ok:true,raw,data:d,value:def.f(...d.slice(0,def.bytes))};
}
// ELM327 CAN replies with headers off: single frame "61 18 1E 78", or multi-frame "00E" then "0: 46 ..." "1: ...".
// The last frame of a multi-frame reply is padded to 8 bytes, so cut the answer at the length the adapter printed ("00E").
function isoTpBytes(lines){const out=[];let multi=false;
 const cl=lines.map(l=>l.replace(/\s/g,'').toUpperCase()),lens=cl.filter(l=>/^[0-9A-F]{3}$/.test(l));
 if(lens.length===1){const body=cl.filter(l=>/^[0-9A-F]:([0-9A-F]{2})+$/.test(l)).map(l=>l.slice(2)).join('');
  // Ken's black clone never reports more than 27 bytes (01B), even when the answer is longer, so 01B is not a length to cut at.
  if(body){const all=body.match(/../g).map(x=>parseInt(x,16)),n=parseInt(lens[0],16);return n===27?all:all.slice(0,n)}}
 for(let l of lines){l=l.replace(/\s/g,'').toUpperCase();if(/^(NODATA|\?|STOPPED|CANERROR|BUSINIT|UNABLE|ERROR)/.test(l))continue;
  if(/^[0-9A-F]{3}$/.test(l)){multi=true;continue}
  const m=l.match(/^([0-9A-F]):([0-9A-F]+)$/);if(m)l=m[2];else if(multi&&/^[0-9A-F]:/.test(l))continue;
  if(!/^[0-9A-F]+$/.test(l)||l.length%2)continue;for(let i=0;i<l.length;i+=2)out.push(parseInt(l.slice(i,i+2),16))}
 return out}
// Modules the page never erases. ORC = airbag control module.
const NO_ERASE=new Set([4]);
// Dongle status replies (DD C2 xx), as the RS2 app names them. Only 04 means "not supported"; the others can be temporary.
const C2={0x07:'upgrade write fail',0x00:'no protocol (not talking to the vehicle yet)',0x02:'no vehicle data',0x03:'invalid parameter',0x04:'not supported',0x05:'general error',0x06:'process not ready (busy or not set up yet)'};
// OEM item names from RS2's own list (decimal ids).
const OEM_NAMES={1027:'Mileage',1049:'Brake pad life',1053:'Oil life',1067:'Transmission fluid temp',1071:'Tire pressure LF',1072:'Tire pressure LR',1073:'Tire pressure RF',1074:'Tire pressure RR',
 1099:'Tire status LF',1100:'Tire status LR',1101:'Tire status RF',1102:'Tire status RR',1103:'Spare tire pressure',1115:'Tire threshold 1',1116:'Tire threshold 2',1117:'Tire threshold 3',1118:'Tire threshold 4',
 1166:'Standard pressure 1',1167:'Standard pressure 2',1168:'Standard pressure 3',1169:'Standard pressure 4'};
const OEM_NAME=id=>OEM_NAMES[id]||(id>=1447&&id<=1482?'TPMS sensor item '+id:'OEM item '+id+' (0x'+hex(id,2)+')');
function dongleErr(d){if(d[0]===0xc1)return 'OK';if(d[0]===0xc2)return 'Dongle says: '+(C2[d[1]]||'error '+hex(d[1],1))+' (C2 '+hex(d[1],1)+')';return 'Dongle status '+d.map(x=>hex(x,1)).join(' ')}
// The Test box only sends read-only commands. Innova frames must be one of the commands seen in RS2's own reads;
// the 0x80 module tunnel is not allowed here at all. ELM327 text may be AT setup or read-only OBD services.
// Each allowed Innova request is checked byte for byte against what RS2 itself sends.
const INN_OK={
 0x05:d=>!d.length,                        // Mode 06 results (GET_RAW_SID6)
 0xe1:d=>!d.length,0x47:d=>!d.length,0x48:d=>!d.length,0x40:d=>!d.length,0x41:d=>!d.length,0x43:d=>!d.length,0x45:d=>!d.length,
 0x42:d=>(d.length===4&&d[0]===0x32&&d[1]===0&&d[2]===1)||(d.length>=4&&d.length<=11&&d[0]===0x64&&d[1]===0&&d[2]===1), // mode 01 single read or a stream list of 1-8 PIDs
 0x46:d=>d.length===1&&d[0]<=1,            // stream start/stop
 0x3c:d=>d.length===1&&(d[0]===1||d[0]===2), // dongle RPM, plug voltage
 0x61:d=>d.length===2,0x62:d=>d.length===2 // OEM item lookup/read, one LE16 id
};
// ELM327: only these AT commands (no ATPP, which writes the adapter's memory), and read-only OBD services with exact lengths.
const ST_OK=/^ST(I|DI)$/;
const AT_OK=/^AT(Z|WS|I|@1|RV|DP|DPN|E[01]|L[01]|S[01]|H[01]|SP[0-9A-C]|TP[0-9A-C]|ST[0-9A-F]{2}|AT[0-2]|SH[0-9A-F]{3}|SH[0-9A-F]{6}|CRA|CRA[0-9A-F]{3}|AR|D|CAF[01])$/;
function checkTest(text){
 const t=text.trim();
 if(/^hex\s/i.test(t)){const b=t.slice(4).trim().split(/[\s,]+/).map(x=>parseInt(x,16));
  if(b.some(x=>isNaN(x)||x<0||x>255))return {ok:false,why:'Not valid hex bytes'};
  if(b[0]!==0xad||b.length<4||b[2]!==b.length-4)return {ok:false,why:'Expected an Innova request: AD cmd len data… sum'};
  let s=0;for(let i=0;i<b.length-1;i++)s+=b[i];if((s&255)!==b[b.length-1])return {ok:false,why:'Checksum is wrong; it should be '+hex(s&255,1)};
  const c=b[1],d=b.slice(3,b.length-1);
  if(!INN_OK[c]||!INN_OK[c](d))return {ok:false,why:'Command '+hex(c,1)+' with these bytes is not on the read-only list'};
  return {ok:true,inn:{c,d}}}
 const u=t.replace(/\s/g,'').toUpperCase();
 if(AT_OK.test(u)||ST_OK.test(u))return {ok:true};
 if(/^01([0-9A-F]{2}){1,6}$|^02[0-9A-F]{2}0[0-9A-F]$|^(03|07|0A)$|^09[0-9A-F]{2}$|^06[0-9A-F]{2}$|^21[0-9A-F]{2}$|^22[0-9A-F]{4}$/.test(u))return {ok:true};
 return {ok:false,why:'Only read-only requests are allowed here (listed AT setup commands, or services 01, 02, 03, 06, 07, 09, 0A, 21 xx, 22 xxxx)'};
}
// SAE J1979 Mode 06 on CAN: records of OBDMID, TID, unit/scaling ID, value, min, max (16-bit each).
// A record counts only if its unit/scaling ID is one J1979 defines; values with IDs 0x81-0xBF are signed.
// Each record keeps its raw bytes. Misfire counts are "confirmed format" only for OBDMID A2-A9, TID 0C, unit 24 (counts).
const UAS={0x01:[1,''],0x02:[0.1,''],0x03:[0.01,''],0x04:[0.001,''],0x05:[0.0000305,''],0x06:[0.000305,''],0x07:[0.25,'rpm'],0x08:[0.01,'km/h'],0x09:[1,'km/h'],
 0x0a:[0.122,'mV'],0x0b:[0.001,'V'],0x0c:[0.01,'V'],0x0d:[0.00390625,'mA'],0x0e:[0.001,'A'],0x0f:[0.01,'A'],0x10:[1,'ms'],0x11:[100,'ms'],0x12:[1,'s'],0x13:[1,'mOhm'],
 0x14:[1,'Ohm'],0x15:[1,'kOhm'],0x16:[0.1,'°C'],0x17:[0.01,'kPa'],0x18:[0.0117,'kPa'],0x19:[0.079,'kPa'],0x1a:[1,'kPa'],0x1b:[10,'kPa'],0x1c:[0.01,'°'],0x1d:[0.5,'°'],
 0x1e:[0.0000305,'λ'],0x1f:[0.05,'A/F'],0x20:[0.0039062,''],0x21:[1,'mHz'],0x22:[1,'Hz'],0x23:[1,'kHz'],0x24:[1,'counts'],0x25:[1,'km'],0x26:[0.1,'mV/ms'],0x27:[0.01,'g/s'],
 0x28:[1,'g/s'],0x29:[0.25,'Pa/s'],0x2a:[0.001,'kg/h'],0x2b:[1,'switches'],0x2c:[0.01,'g/cyl'],0x2d:[0.01,'mg/stroke'],0x2e:[1,''],0x2f:[0.01,'%'],0x30:[0.001526,'%'],
 0x31:[0.001,'L'],0x32:[0.0000305,'in'],0x33:[0.00024414,'λ'],0x34:[1,'min'],0x35:[10,'ms'],0x36:[0.01,'g'],0x37:[0.1,'g'],0x38:[1,'g'],0x39:[0.01,'%'],0x3a:[0.001,'g'],0x3b:[0.0001,'g'],
 0x3c:[0.1,'µs'],0x3d:[0.01,'mA'],0x3e:[0.00006103516,'mm²'],0x3f:[0.01,'L'],0x41:[0.01,'kPa'],0x42:[0.001,'kPa'],0x43:[0.1,''],0x44:[0.1,''],0x45:[0.01,'kPa'],0x46:[0.001,'kPa']};
const uasOf=u=>UAS[u]||(u>=0x81&&u<=0xbf?UAS[u-0x80]:null);
function parseMode06(d){
 const memo=new Map();
 const rec=i=>{const u=d[i+2];if(!uasOf(u)||d[i]===0||d[i+1]===0)return null;const sg=u>=0x81,g=k=>{const x=d[i+k]<<8|d[i+k+1];return sg&&x>0x7fff?x-0x10000:x};
  const [sc,unit]=uasOf(u),val=g(3),min=g(5),max=g(7);
  return {mid:d[i],tid:d[i+1],uas:u,val,min,max,unit,scaled:+(val*sc).toPrecision(6),smin:+(min*sc).toPrecision(6),smax:+(max*sc).toPrecision(6),
   pass:val>=min&&val<=max,raw:d.slice(i,i+9).map(x=>hex(x,1)).join(' '),confirmed:d[i]>=0xa2&&d[i]<=0xa9&&d[i+1]===0x0c&&u===0x24}};
 const go=i=>{if(i===d.length)return [];if(memo.has(i))return memo.get(i);let r=null;
  if(d[i]===0x46){const t=go(i+1);if(t)r=t}
  if(!r&&d.length-i>=9){const x=rec(i);if(x){const t=go(i+9);if(t)r=[x,...t]}}
  memo.set(i,r);return r};
 return go(0)||[]}
// One module's answer to one Mode 06 request (46, then 9-byte records that all start with the monitor id asked for).
// cut = the adapter dropped the end of a long answer, so at least one test is missing.
function mode06Reply(d,mid){const recs=[];let i=1;if(d[0]!==0x46)return {recs,cut:false};
 for(;i+9<=d.length&&d[i]===mid;i+=9){const x=parseMode06(d.slice(i,i+9))[0];if(x)recs.push(x);else recs.push({mid,tid:d[i+1],uas:d[i+2],pass:null,raw:d.slice(i,i+9).map(v=>hex(v,1)).join(' '),confirmed:false})}
 return {recs,cut:d.length>i&&d[i]===mid}}
const MID_NAME=m=>m>=0xa2&&m<=0xa9?'Misfire cylinder '+(m-0xa1):m===0xa1?'Misfire, general':m===0x21?'Catalyst bank 1':m===0x22?'Catalyst bank 2':
 m>=0x01&&m<=0x08?'O2 sensor '+['B1S1','B1S2','B1S3','B1S4','B2S1','B2S2','B2S3','B2S4'][m-1]:m>=0x41&&m<=0x48?'O2 heater '+['B1S1','B1S2','B1S3','B1S4','B2S1','B2S2','B2S3','B2S4'][m-0x41]:
 m===0x31?'EGR':m>=0x39&&m<=0x3d?'EVAP':m===0x81?'Fuel system bank 1':m===0x82?'Fuel system bank 2':'Monitor '+hex(m,1);
window.OBD={ENH,ENH_MISSING,decodeEnh,isoTpBytes,dongleErr,parseMode06,mode06Reply,MID_NAME,checkTest,NO_ERASE,INN,modName,PIDS,BY_KEY,BY_PID,BLE,Serial,Demo,ELM,mode01,mode02,dtcs,vin,monitors,DTC_TXT,DTC_AREA,sleep,hex};
})();
