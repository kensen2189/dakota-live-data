// Experiments page 2.0 against the fake dongle: the three buttons, the status line, and the regression cases from
// ChatGPT's reviews (guard, damaged reply, junk bytes, silent dongle, late reply, Stop, VIN masking).
const {chromium}=require(require('child_process').execSync('npm root -g').toString().trim()+'/playwright');
const http=require('http'),fs=require('fs'),path=require('path');
(async()=>{const b=await chromium.launch();const root=path.join(__dirname,'..');
const srv=http.createServer((q,r)=>{let f=path.join(root,q.url.split('?')[0]);if(f.endsWith('/'))f+='index.html';fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html'});r.end(d)})}).listen(8767);
const p=await b.newPage({viewport:{width:420,height:900}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&!/fonts|ERR_FAILED|404/.test(m.text())&&errs.push(m.text()));
await p.route('**/fonts.g*/**',r=>r.abort());
await p.goto('http://localhost:8767/experiments.html');
await p.evaluate(()=>localStorage.setItem('dakExp',JSON.stringify([{id:'T1',name:'old Mode 06',phase:'Warm',started:'old run',cls:'unsupported',why:'C2 04',elapsed_ms:74,keepalive:0,steps:[],frames:[],decoded:{},notes:[],init:{}}])));
await p.reload();await p.waitForTimeout(300);
const inject=async(fk={})=>{await p.addScriptTag({content:fs.readFileSync(path.join(__dirname,'fake_inn.js'),'utf8')});await p.evaluate(fk=>{window.__fake();window.__rpmv=0;window.__rpm0=1;window.__mv=12500;window.__expBaseSecs=3;window.__expQuickSecs=2;window.__expTimeScale=0.1;window.__ttScale=0.002;window.__fk=fk},fk)};
await inject();
const fail=[];const ok=(c,m)=>{if(!c)fail.push(m);console.log((c?'PASS ':'FAIL ')+m)};
const R=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('dakExp')));
const W=()=>p.evaluate(()=>window.__writes.slice());
const ST=()=>p.evaluate(()=>document.getElementById('stB').textContent+' | '+document.getElementById('stA').textContent);
const idle=async()=>{await p.waitForTimeout(150);await p.waitForFunction(()=>!window.__expBusy(),null,{timeout:300000})};
const conn=async()=>{await p.click('#connBtn');await p.waitForTimeout(200)};
const fresh=async(fk)=>{if(await p.evaluate(()=>!document.getElementById('discBtn').disabled)){await p.click('summary');await p.click('#discBtn');await p.click('summary')}await p.waitForTimeout(200);await inject(fk);await conn()};
ok((await R())[0].id==='T1'&&/1 result/.test(await p.textContent('#count')),'old saved results (including the old Mode 06 result) kept');
const cl=await p.evaluate(()=>[window.__expClassify({type:0xda,d:[]}).cls,window.__expClassify({type:0xdd,d:[0xc1,0xff]}).cls,window.__expClassify({type:0xdd,d:[0xc1,0]}).cls,window.__expClassify({type:0xdd,d:[0xc1]}).cls,window.__expClassify({type:0xdd,d:[0xc2,4]}).cls,window.__expClassify({type:0xdd,d:[0xc2,2]}).cls,window.__expClassify(null).cls]);
ok(JSON.stringify(cl)==='["malformed","malformed","ok","malformed","unsupported","inconclusive","inconclusive"]','classify unchanged '+JSON.stringify(cl));
// the page is simple: three buttons, one Download, details collapsed
ok(await p.evaluate(()=>['runK','runR','runW','dlBtn','connBtn'].every(id=>{const e=document.getElementById(id);return e&&e.offsetParent!==null})&&!document.querySelector('details').open),'Connect, buttons 1-3 and Download visible; details collapsed');
// a button tapped before connecting says why
await p.click('#runK');await p.waitForTimeout(100);ok(/Not connected/.test(await ST())&&/Connect/.test(await ST()),'tap 1 before connecting: '+await ST());
await conn();ok(/Connected/.test(await ST()),'status after connect: '+await ST());
// 1 with the engine running is refused with the reason and what to do; nothing but the checks is sent
await p.evaluate(()=>{window.__rpmv=849;window.__rpm0=0;window.__mv=14300});let w0=(await W()).length;
await p.click('#runK');await idle();let st=await ST();
ok(/engine is running/i.test(st)&&/Turn the engine off/.test(st)&&(await W()).slice(w0).every(x=>/^ad 3c/.test(x)),'1 refused with the engine running: '+st);
ok(/Not started/.test(await p.textContent('#resK')),'button 1 result line: '+await p.textContent('#resK'));
const answer=sel=>p.waitForSelector(sel,{state:'visible',timeout:60000}).then(e=>e.click());
// RPM not readable: the page asks (voltage is only a hint). Stop instead of answering = not run.
await p.evaluate(()=>{window.__fk={no3c01:1,no0c:1};window.__mv=13200});await p.click('#runK');await p.waitForSelector('#askOn',{state:'visible'});
ok(/Is the engine running/.test(await ST())&&/only a hint/.test(await p.textContent('#askHint')),'RPM unreadable: page asks, voltage shown as a hint: '+await p.textContent('#askHint'));
w0=(await W()).length;await p.click('#stopBtn');await idle();st=await ST();
ok(/not confirmed/.test(st)&&!(await W()).slice(w0).length,'no answer: refused, nothing sent: '+st);
// Ken says running: button 1 refuses
await Promise.all([answer('#askOn'),p.click('#runK')]);await idle();st=await ST();
ok(/Ken confirmed: engine running/.test(st),'Ken says running: button 1 refuses: '+st);
// 1 when 3C 01 only answers after the hello (Dec 13 10:23): Ken confirms engine off, everything runs
await fresh({rpmAfterHello:1,no0c:1});await p.evaluate(()=>{window.__rpmv=0;window.__rpm0=1;window.__mv=12500});
await Promise.all([answer('#askOff'),p.click('#runK')]);await idle();let res=await R();const K=res.filter(r=>/^1\./.test(r.phase));
console.log(K.map(r=>r.id+':'+r.cls).join(' '));
ok(['H','I1','B0','T9','T6','T8','T7'].every(id=>K.some(r=>r.id===id&&!/not run|stopped/.test(r.cls))),'button 1 runs all its tests (fake: no freeze frame, stream without RPM)');
const i1=K.find(r=>r.id==='I1');const eb=i1.decoded.engine_before_discovery;ok(eb&&eb.plug_volts===12.5&&/Ken confirmed/.test(eb.state)&&/suggests the engine is off/.test(eb.voltage_hint),'I1 records RPM, voltage hint and Ken\'s confirmation before discovery: '+JSON.stringify(eb));
let ex=await p.evaluate(()=>window.__expExport());ok(ex.phase_check.state==='off'&&/confirmed by Ken/.test(ex.phase_check.how)&&/12.50 V/.test(ex.phase_check.voltage_hint),'engine state recorded as Ken\'s confirmation, voltage kept as a hint');
ok(/Done/.test(await p.textContent('#resK'))&&/tap 2/.test(await ST()),'after 1: '+await ST());
// the page watches for the real engine start after button 1
await p.waitForTimeout(2500);await p.evaluate(()=>{window.__rpmv=780;window.__rpm0=0;window.__mv=14300});
await p.waitForFunction(()=>/Engine start seen/.test(document.getElementById('startLine').textContent),null,{timeout:15000}).catch(()=>{});
ok(/Engine start seen/.test(await p.textContent('#startLine')),'engine start detected from RPM: '+await p.textContent('#startLine'));
await p.waitForTimeout(3000);
// 2: uninterrupted warm-up watch, NO re-init even when a reading has no value
await p.evaluate(()=>{window.__fk={tt:3066,ttArm:'first'}});w0=(await W()).length;
await p.click('#runR');await p.waitForTimeout(400);ok(await p.evaluate(()=>!document.getElementById('prog').hidden&&!document.getElementById('stopBtn').hidden&&/step/.test(document.getElementById('stB').textContent)),'progress and Stop shown while running');
await idle();ex=await p.evaluate(()=>window.__expExport());let tt=ex.trans_temp_watch;
console.log(JSON.stringify(tt.map(r=>[r.n,r.series,r.cls,r.raw,r.engine_running_s,r.since_button2_s])));
ok(tt.length===4&&tt.every(r=>r.series==='warm-up watch (no re-init)'),'button 2: 4 readings, all labeled warm-up watch');
ok(!(await W()).slice(w0).some(x=>/^ad (47|48) /.test(x))&&!(await R()).some(r=>/^2\./.test(r.phase)&&r.id==='I1'),'button 2 never re-initializes (no 47/48 sent)');
ok(['0 min','2 min','5 min','10 min'].every(m=>tt.some(r=>r.n.startsWith(m))),'readings at 0, 2, 5 and 10 min after button 2');
ok(tt.every(r=>r.coolant_F!==null&&r.rpm!==null&&r.volts>0&&r.ms_61>=0&&r.connection_age_s>=0&&r.engine_running_s>r.since_button2_s&&r.engine_start_local&&r.discovery!=='none'),'each reading: coolant, RPM, volts, 61 timing, connection age, time since the real start (longer than since button 2), discovery state');
ok(ex.engine_start&&ex.engine_start.local&&/RPM rose/.test(ex.engine_start.source)&&ex.engine_start.button2_after_start_s>=0,'report has the real start time separate from button 2: '+JSON.stringify(ex.engine_start));
ok(/Done/.test(await p.textContent('#resR'))&&/tap 3/.test(await ST()),'after 2: '+await p.textContent('#resR'));
// 3: warm; a single read with no value gets one fresh hello and a retry, labeled as such
await p.evaluate(()=>{window.__fk={tt:8653,ttArm:1}});await p.click('#runW');await idle();res=await R();const Wr=res.filter(r=>/^3\./.test(r.phase));
console.log(Wr.map(r=>r.id+':'+r.cls).join(' '));
tt=(await p.evaluate(()=>window.__expExport())).trans_temp_watch.slice(4);console.log(JSON.stringify(tt.map(r=>[r.n,r.series,r.cls,r.raw])));
ok(tt.length===2&&tt[0].series==='single read'&&tt[0].cls==='inconclusive'&&tt[1].series==='retry after fresh hello (re-init)'&&tt[1].raw===8653,'button 3: single read, then a labeled retry after a fresh hello');
ok((await p.textContent('#ttTable')).includes('135.2')&&(await p.textContent('#ttTable')).includes('warm-up watch'),'readings table shows values and series');
ok(Wr.some(r=>r.id==='T5'&&r.cls==='valid'&&r.decoded.raw===8653)&&Wr.some(r=>r.id==='T4')&&Wr.some(r=>r.id==='T10'&&r.cls==='unsupported')&&Wr.some(r=>r.id==='B1'&&r.cls==='valid')&&Wr.some(r=>r.id==='H'),'button 3 runs trans temp, T4, T10, B1, H');
ok(/Download/.test(await ST()),'after 3: '+await ST());
let w=await W();ok(!w.some(x=>/^ad (05|04) /.test(x)),'Mode 05/06 never sent');
ok(w.every(x=>!/^ad (06|80|ee|3e|49|e[2-6]|f[0-3]|8[c-e]|7[0-5]|fb) /.test(x)),'no forbidden writes ('+w.length+' sent)');
const gr=await p.evaluate(()=>[window.__expAllowed(0x62,[0x25,0],new Set()),window.__expAllowed(0x62,[0x25,0],new Set(['25 00'])),window.__expAllowed(0x06,[]),window.__expAllowed(0xe5,[]),window.__expAllowed(0x05,[]),window.__expAllowed(0x04,[])]);
ok(JSON.stringify(gr)==='[false,true,false,false,false,false]','guard: 62 only with a bound reference; 06, E5, 05, 04 refused');
const g=await p.evaluate(async()=>{try{await window.__expSend(0x05,[])}catch(e){return e.message}return 'sent'});ok(/Blocked/.test(g),'guard blocks AD 05 before Bluetooth: '+g);
// single tests in Details still work: T4 list only, no 62
await p.click('summary');await p.evaluate(()=>{window.__fk={list61:[0x25,0x00,0x31,0x00]}});w0=(await W()).length;
await p.click('[data-one="T4"]');await idle();res=await R();let last=res[res.length-1];
ok(last.id==='T4'&&last.cls==='valid'&&last.decoded.entries.length===2&&!(await W()).slice(w0).some(x=>/^ad 62/.test(x)),'single T4 list-only: entries saved, no 62 sent');
// late reply: first AD 01 answers after its timeout; logged as unrequested, the retry gets its own answer
await p.click('summary');await fresh({late01:13000});await p.evaluate(()=>{window.__mv=12500;window.__rpmv=0;window.__rpm0=1});
await p.click('summary');await p.click('[data-one="T7"]');await idle();await p.waitForTimeout(7000);res=await R();last=res[res.length-1];ex=await p.evaluate(()=>window.__expExport());
ok(last.id==='T7'&&last.steps[0].attempts.length>=2&&ex.late_replies.length>=1,'late reply logged as unrequested, retry answered ('+last.cls+', '+ex.late_replies.length+' late)');
await p.click('summary');
// Stop during a run: nothing new after the current request
await fresh({});await p.evaluate(()=>{window.__mv=12500;window.__rpmv=0;window.__rpm0=1});w0=(await W()).length;
await p.click('#runK');await p.waitForTimeout(1500);await p.click('#stopBtn');await idle();w=(await W()).slice(w0);st=await ST();
ok(!w.some(x=>/^ad (03|3f|4b|01) /.test(x))&&/Stop/.test(st),'Stop: later tests not sent; status: '+st);
// damaged reply: run stops, status says so, Reconnect appears and works
await fresh({badsum:0x4b});await p.evaluate(()=>{window.__mv=12500;window.__rpmv=0;window.__rpm0=1});
await p.click('#runK');await idle();st=await ST();ex=await p.evaluate(()=>window.__expExport());
ok(/damaged/.test(ex.link.unstable||'')&&/Reconnect/.test(st)&&(await p.textContent('#connBtn'))==='Reconnect'&&!(await W()).slice(-2).some(x=>/^ad (4a|01) /.test(x)),'bad checksum stops the run, status says Reconnect: '+st);
await p.evaluate(()=>{window.__fk={}});await p.click('#connBtn');await p.waitForTimeout(400);
ok(/^Connected/.test(await ST())&&(await p.isHidden('#connBtn')),'Reconnect gives a clean connection: '+await ST());
// junk bytes outside a frame
await fresh({junk:0x4b});await p.click('summary');await p.click('[data-one="T6"]');await idle();ex=await p.evaluate(()=>window.__expExport());await p.click('summary');
ok(/Malformed/.test(ex.link.unstable||'')&&ex.malformed_chunks>=1,'bytes outside a frame mark the link unstable');
// silent dongle
await fresh({});await p.evaluate(()=>{window.__mute=1});await p.click('#runW');await idle();st=await ST();
ok(/did not answer/.test(st)&&/Reconnect/.test(st),'silent dongle: refused or stopped with a reason: '+st);await p.evaluate(()=>{window.__mute=0});
// exports
const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#dlBtn')]);ex=JSON.parse(fs.readFileSync(await dl.path(),'utf8'));
const resN=await R();ok(ex.results.length===resN.length&&ex.hardware&&Array.isArray(ex.blocked)&&ex.trans_temp_watch.length>=5,'JSON report complete ('+ex.results.length+' results, '+ex.trans_temp_watch.length+' trans temp rows)');
ok(!JSON.stringify(ex).includes('FAKEVIN'),'VIN masked in the JSON');
await p.click('summary');const [dt]=await Promise.all([p.waitForEvent('download'),p.click('#txtBtn')]);const tx=fs.readFileSync(await dt.path(),'utf8');
ok(/T5/.test(tx)&&!/FAKEVIN/.test(tx),'text copy works, VIN masked');
await p.screenshot({path:'/tmp/exp2.png',fullPage:false});
console.log('ERR',errs);ok(!errs.length,'no page errors');console.log(fail.length?'FAILED '+fail.length:'ALL PASSED');
await b.close();srv.close()})();
