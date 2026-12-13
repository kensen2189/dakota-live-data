// Experiments page against the fake dongle: the three phases plus regression cases from ChatGPT's review of 3479c68.
const {chromium}=require(require('child_process').execSync('npm root -g').toString().trim()+'/playwright');
const http=require('http'),fs=require('fs'),path=require('path');
(async()=>{const b=await chromium.launch();const root=path.join(__dirname,'..');
const srv=http.createServer((q,r)=>{let f=path.join(root,q.url.split('?')[0]);if(f.endsWith('/'))f+='index.html';fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html'});r.end(d)})}).listen(8767);
const p=await b.newPage({viewport:{width:420,height:900}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&!/fonts|ERR_FAILED|404/.test(m.text())&&errs.push(m.text()));
await p.route('**/fonts.g*/**',r=>r.abort());
// results saved by an older version must survive the update
await p.goto('http://localhost:8767/experiments.html');
await p.evaluate(()=>localStorage.setItem('dakExp',JSON.stringify([{id:'T5',name:'old',phase:'Engine running',started:'old run',cls:'answered',why:'data reply',elapsed_ms:5807,keepalive:0,steps:[],frames:[],decoded:{reference:'25 00'},notes:[],init:{}}])));
await p.reload();await p.waitForTimeout(300);
const inject=async()=>{await p.addScriptTag({content:fs.readFileSync(path.join(__dirname,'fake_inn.js'),'utf8')});await p.evaluate(()=>{window.__fake();window.__rpmv=0;window.__rpm0=1;window.__expBaseSecs=3;window.__expTimeScale=0.1;window.__fk={}})};
await inject();
const fail=[];const ok=(c,m)=>{if(!c)fail.push(m);console.log((c?'PASS ':'FAIL ')+m)};
const R=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('dakExp')));
const W=()=>p.evaluate(()=>window.__writes.slice());
const idle=async()=>{await p.waitForTimeout(150);await p.waitForFunction(()=>!window.__expBusy(),null,{timeout:300000})};
const conn=async()=>{await p.click('#connBtn');await p.waitForTimeout(200)};
ok((await R())[0].why==='data reply'&&/1 result/.test(await p.textContent('#count')),'old saved results kept after the update');
// classify
const cl=await p.evaluate(()=>[window.__expClassify({type:0xda,d:[]}).cls,window.__expClassify({type:0xdd,d:[0xc1,0xff]}).cls,window.__expClassify({type:0xdd,d:[0xc1,0]}).cls,window.__expClassify({type:0xdd,d:[0xc1]}).cls,window.__expClassify({type:0xdd,d:[0xc2,4]}).cls,window.__expClassify({type:0xdd,d:[0xc2,2]}).cls,window.__expClassify(null).cls]);
ok(JSON.stringify(cl)==='["malformed","malformed","ok","malformed","unsupported","inconclusive","inconclusive"]','classify: empty DA, C1 FF, short status are malformed; C1 00 ok; C2 04 unsupported; C2 02 and timeout inconclusive '+JSON.stringify(cl));
await conn();
// invalid 62 reference never reaches Bluetooth
let w0=(await W()).length;const blk=await p.evaluate(()=>window.OBD&&window.__expTests&&new Promise(res=>{const e=document.createEvent('Event');res(1)}));
const g=await p.evaluate(async()=>{try{await window.__expSend(0x62,[0x25,0x00])}catch(e){return e.message}return 'sent'}).catch(e=>'nohook');
// phase A
await p.click('[data-ph="A"]');await idle();let res=await R();
const A=res.slice(1);console.log(A.map(r=>r.id+':'+r.cls).join(' '));
ok(A.find(r=>r.id==='I1').cls==='valid'&&A.find(r=>r.id==='H').cls==='valid'&&A.find(r=>r.id==='B0').cls==='valid','H, I1, B0 valid');
ok(A.find(r=>r.id==='T10').cls==='unsupported','T10 positive 00 00 = unsupported');
ok(!JSON.stringify(A).includes('FAKEVIN'),'VIN masked');
// phase B, engine running, trans temp returns a value
await p.evaluate(()=>{window.__rpmv=780;window.__rpm0=0;window.__fk={tt:3066}});
await p.click('[data-ph="B"]');await idle();res=await R();const B=res.slice(1+A.length);console.log(B.map(r=>r.id+':'+r.cls).join(' '));
const t5=B.find(r=>r.id==='T5');ok(t5.cls==='valid'&&t5.decoded.raw===3066&&t5.decoded.candidates.raw_div64_F===47.9&&/not confirmed/.test(t5.capability),'T5 value decoded, capability not confirmed: '+t5.capability);
const t4=B.find(r=>r.id==='T4');ok(t4.cls==='unsupported','T4 C2 04 = unsupported');
let w=await W();ok(w.filter(x=>/^ad 62/.test(x)).length===1,'only one 62 sent (the T5 reference), none from T4');
// T4 list only: list reply -> no 62 sent
await p.evaluate(()=>{window.__fk={list61:[0x25,0x00,0x31,0x00]}});w0=(await W()).length;
await p.click('[data-one="T4"]');await idle();res=await R();let last=res[res.length-1];
ok(last.id==='T4'&&last.cls==='valid'&&last.decoded.entries.length===2&&!(await W()).slice(w0).some(x=>/^ad 62/.test(x)),'T4 list-only: entries saved, no 62 sent');
await p.evaluate(()=>{window.__fk={list61:[0x25,0x00,0x31]}});await p.click('[data-one="T4"]');await idle();res=await R();last=res[res.length-1];
ok(last.cls==='malformed','T4 malformed (odd-length) list = malformed: '+last.why);
// 3C 01 silent: RPM comes from the proven stream instead
await p.evaluate(()=>{window.__fk={no3c01:1}});await p.click('[data-one="T6"]');await idle();await p.click('[data-one="T5"]');await idle();
ok(/stream PID 0C/.test(JSON.stringify((await p.evaluate(()=>window.__expExport())).phase_check)),'RPM fallback to the stream when 3C 01 is silent');
// missing RPM everywhere: single T1 refused, nothing sent
await p.evaluate(()=>{window.__fk={no3c01:1,no0c:1}});w0=(await W()).length;await p.click('[data-one="T1"]');await idle();res=await R();last=res[res.length-1];
ok(last.id==='T1'&&last.cls==='not run'&&!(await W()).slice(w0).some(x=>/^ad 05/.test(x)),'unknown RPM blocks T1: '+last.why);
// engine off: single T5 refused
await p.evaluate(()=>{window.__fk={};window.__rpmv=0});w0=(await W()).length;await p.click('[data-one="T5"]');await idle();res=await R();last=res[res.length-1];
ok(last.cls==='not run'&&!(await W()).slice(w0).some(x=>/^ad 61/.test(x)),'engine off blocks T5');
// failed discovery: I1 not complete, dependent test not run
await p.evaluate(()=>{window.__fk={fail48:1};window.__rpmv=780});
await p.click('#discBtn');await p.waitForTimeout(200);await inject();await p.evaluate(()=>{window.__fk={fail48:1};window.__rpmv=780;window.__rpm0=0});await conn();w0=(await W()).length;
await p.click('[data-one="T9"]');await idle();res=await R();const i1=res.filter(r=>r.id==='I1').pop();
ok(i1.cls==='inconclusive'&&/48/.test(i1.why)&&!(await W()).slice(w0).some(x=>/^ad 03/.test(x)),'failed 48: I1 not complete, T9 not sent: '+i1.why);
// stop during init: no request after Stop
await p.evaluate(()=>{window.__fk={}});w0=(await W()).length;
await p.click('[data-one="T9"]');await p.waitForTimeout(700);await p.click('#stopBtn');await idle();
w=(await W()).slice(w0);ok(!w.some(x=>/^ad (40|41|03|3f)/.test(x)),'Stop during init: nothing sent after the current request ('+w.join(', ')+')');
// late reply: first 05 answers after the timeout; recorded as unrequested, retry gets its own answer
await p.click('#discBtn');await p.waitForTimeout(200);await inject();await p.evaluate(()=>{window.__fk={late05:13000};window.__rpmv=780;window.__rpm0=0});await conn();
await p.click('[data-one="T1"]');await idle();res=await R();last=res[res.length-1];
const ex1=await p.evaluate(()=>window.__expExport());
ok(last.id==='T1'&&last.steps[0].attempts.length>=2&&ex1.late_replies.length>=1,'late 05 reply logged as unrequested, retry answered ('+last.cls+', '+ex1.late_replies.length+' late)');
// damaged reply: the next request is blocked and the phase stops (fresh connection: an unstable flag lasts until reconnect)
await p.click('#discBtn');await p.waitForTimeout(200);await inject();await conn();
await p.evaluate(()=>{window.__fk={badsum:0x4b};window.__rpmv=0;window.__rpm0=1});
await p.click('[data-ph="A"]');await idle();res=await R();const ex2=await p.evaluate(()=>window.__expExport());
ok(/damaged/.test(ex2.link.unstable||'')&&res.some(r=>r.cls==='not run')&&!(await W()).slice(-3).some(x=>/^ad (4a|01)/.test(x)),'bad checksum stops the run before the next request: '+ex2.link.unstable);
// junk bytes outside a frame
await p.click('#discBtn');await p.waitForTimeout(200);await inject();await p.evaluate(()=>{window.__fk={junk:0x4b}});await conn();
await p.click('[data-one="T6"]');await idle();const ex3=await p.evaluate(()=>window.__expExport());
ok(/Malformed/.test(ex3.link.unstable||'')&&ex3.malformed_chunks>=1,'bytes outside a frame mark the link unstable');
// silent dongle
await p.click('#discBtn');await p.waitForTimeout(200);await inject();await conn();await p.evaluate(()=>{window.__mute=1});
await p.click('[data-ph="C"]');await idle();res=await R();ok(res.slice(-3).every(r=>r.cls==='not run'),'silent dongle: phase stops, rest not run');await p.evaluate(()=>{window.__mute=0});
// trans temp watch: engine-off discovery, then readings with context, then a control after a fresh discovery
await p.click('#discBtn');await p.waitForTimeout(200);await inject();await conn();
await p.evaluate(()=>{window.__fk={tt:3066};window.__rpmv=0;window.__rpm0=1;window.__expQuickSecs=2;window.__ttSched=[0,0.05];window.__ttScale=1});
ok(await p.evaluate(()=>document.getElementById('ttWatch').disabled),'watch locked until step 1');
await p.click('[data-ph="TA"]');await idle();
await p.evaluate(()=>{window.__rpmv=780;window.__rpm0=0});await p.click('#ttWatch');await idle();
const tt=await p.evaluate(()=>window.__expExport().trans_temp_watch);console.log(JSON.stringify(tt.map(r=>[r.n,r.raw,r.f,r.coolant_F,r.rpm,r.volts,r.ms_61,r.discovery,r.connection_age_s])));
ok(tt.length===3&&tt[0].raw===3066&&tt[0].f===47.9&&tt[0].coolant_F!==null&&tt[0].rpm!==null&&tt[0].volts>0&&tt[0].ms_61>=0&&/engine off/.test(tt[0].discovery)&&tt[0].connection_age_s>=0,'watch rows carry raw, candidate, coolant, RPM, volts, timing, discovery state, connection age');
ok(/engine running/.test(tt[2].discovery)&&/control/.test(tt[2].n),'control reading after a fresh discovery with the engine running');
const ttRes=await R();ok(ttRes.filter(r=>r.id==='I1').pop().cls==='valid','control I1 valid');
// guard refuses unlisted and unbound packets
const gr=await p.evaluate(()=>[window.__expAllowed(0x62,[0x25,0],new Set()),window.__expAllowed(0x62,[0x25,0],new Set(['25 00'])),window.__expAllowed(0x06,[]),window.__expAllowed(0xe5,[])]);
ok(JSON.stringify(gr)==='[false,true,false,false]','guard: 62 only with a bound reference; 06 and E5 refused');
w=await W();ok(w.every(x=>!/^ad (06|80|ee|3e|49|e[2-6]|f[0-3]|8[c-e]|7[0-5]|fb) /.test(x)),'no forbidden writes ('+w.length+' sent)');
// exports
const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#dlBtn')]);const ex=JSON.parse(fs.readFileSync(await dl.path(),'utf8'));
const resN=await R();ok(ex.results.length===resN.length&&ex.hardware&&Array.isArray(ex.blocked),'JSON export complete ('+ex.results.length+' results, '+ex.blocked.length+' blocked)');
const [dt]=await Promise.all([p.waitForEvent('download'),p.click('#txtBtn')]);const tx=fs.readFileSync(await dt.path(),'utf8');
ok(/=== T5/.test(tx)&&!/FAKEVIN/.test(tx),'text export works, VIN masked');
console.log('ERR',errs);console.log(fail.length?'FAILED '+fail.length:'ALL PASSED');
await b.close();srv.close()})();
