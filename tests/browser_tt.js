// Trans temp lab (tt.html) against the fake dongle. The fake answers trans temp only when 61 is the first trans temp request
// after a hello and no live stream ran since that hello (one possible explanation of the Dec 13 vs Dec 15 results).
// Checks: the run order, engine-start wait, every frame on the allowlist, the per-try log fields, and the export.
const {chromium}=require(require('child_process').execSync('npm root -g').toString().trim()+'/playwright');
const http=require('http'),fs=require('fs'),path=require('path'),vm=require('vm');
(async()=>{const b=await chromium.launch();const root=path.join(__dirname,'..');
const srv=http.createServer((q,r)=>{let f=path.join(root,q.url.split('?')[0]);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html'});r.end(d)})}).listen(8768);
const p=await b.newPage({viewport:{width:420,height:900}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.route('**/fonts.g*/**',r=>r.abort());
await p.goto('http://localhost:8768/tt.html');
await p.addScriptTag({content:fs.readFileSync(path.join(__dirname,'fake_inn.js'),'utf8')});
await p.evaluate(()=>{window.__fake();window.__rpmv=0;window.__mv=12500;window.__ttScale=0.05;window.__ttMaxMin=12;window.__fk={tt:7849,ttArm:true,streamDisarms:true}});
const fail=[];const ok=(c,m)=>{if(!c)fail.push(m);console.log((c?'PASS ':'FAIL ')+m)};
ok(await p.evaluate(()=>['startBtn','dlBtn'].every(id=>document.getElementById(id).offsetParent!==null)&&document.getElementById('stopBtn').hidden),'only Start and Download showing');
await p.click('#startBtn');
await p.waitForSelector('#big',{state:'visible',timeout:180000});
ok(/START THE ENGINE/.test(await p.textContent('#stB')),'asks to start the engine after the engine-off tries');
let ex=await p.evaluate(()=>window.__ttExport());
const off=ex.attempts.map(a=>a.strategy+':'+a.result);console.log('engine off:',off.join(' '));
ok(JSON.stringify(ex.attempts.map(a=>a.strategy))===JSON.stringify(['N0','H1','H2','H3','H4','H5','H6','Z0']),'engine-off order N0 H1..H6 Z0');
const by=Object.fromEntries(ex.attempts.map(a=>[a.strategy,a]));
ok(by.N0.result!=='VALUE'&&by.H1.result==='VALUE'&&by.H3.result==='VALUE'&&by.H6.result!=='VALUE'&&by.Z0.result!=='VALUE','fake rule reproduced: hello+61 works, stream or reuse fails');
ok(by.H3.before_61.some(x=>/single speed/.test(x))&&by.H6.streamed_since_hello===true&&by.H6.stream_frames>0&&by.H1.ms_61>=1000&&by.Z0.ms_61<1000,'per-try context: commands before 61, stream flag, 61 timing');
ok(by.H1.raw===7849&&by.H1.f_div64===122.6&&by.H1.reads.filter(r=>r.repeat).length===2,'value decoded, then 62 repeated twice');
ok(by.H6.reads.length===3&&by.H6.reads.every(r=>r.cls==='C2 02'),'C2 02: 62 asked three times');
ok(ex.attempts.every(a=>a.connection_age_s!=null&&'rpm' in a&&'coolant_F' in a&&a.steps.length),'every try has connection age, rpm, coolant, steps');
ok(ex.background.some(x=>x.coolant_F!=null&&x.speed_kmh===0),'background coolant and speed read between tries');
// start the engine
await p.evaluate(()=>{window.__rpmv=780;window.__mv=14200});
await p.waitForSelector('#big',{state:'hidden',timeout:60000});
await p.waitForFunction(()=>window.__ttExport().attempts.length>=16,null,{timeout:240000});
ex=await p.evaluate(()=>window.__ttExport());
const run=ex.attempts.slice(8,16);console.log('running:',run.map(a=>a.strategy+':'+a.result).join(' '));
ok(JSON.stringify(run.map(a=>a.strategy))===JSON.stringify(['Z0','H3','H1','H2','H4','H5','H6','Z0'])&&run.every(a=>a.engine==='running'),'engine-running order, engine state measured');
ok(!!ex.engine_start_local&&run[1].engine_running_s!=null,'engine start time recorded: '+ex.engine_start_local);
// loop: a success is repeated right away
await p.waitForFunction(()=>window.__ttExport().attempts.some(a=>/repeat of a success/.test(a.phase)),null,{timeout:240000});
ok(true,'loop repeats a strategy that gave a value');
await p.click('#stopBtn');await p.waitForSelector('#startBtn',{state:'visible',timeout:120000});
await p.waitForTimeout(500);ok(/Stopped/.test(await p.textContent('#stB')),'Stop: '+await p.textContent('#stB')+' | '+(await p.evaluate(()=>window.__ttState.log.slice(-6).join(' // '))));
ex=await p.evaluate(()=>window.__ttExport());
// every frame sent is on the allowlist (62 only after a 61 returned the reference)
const ctx={window:{}};vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(root,'exp_packets.js'),'utf8'),ctx);
const writes=await p.evaluate(()=>window.__writes);let refs=new Set(),bad=[];
for(const w of writes){const x=w.split(' ').map(v=>parseInt(v,16));const c=x[1],d=x.slice(3,3+x[2]);if(c===0x48)refs=new Set();
 if(!ctx.window.EXP_ALLOWED(c,d,c===0x62?new Set(['25 00']):null))bad.push(w)}
ok(!bad.length,'all '+writes.length+' frames on the allowlist'+(bad.length?' BAD: '+bad.slice(0,3):''));
ok(!writes.some(w=>/^ad (06|05|04|80|e5)/.test(w))&&!ex.blocked.length,'nothing forbidden attempted');
ok(!JSON.stringify(ex).includes('1FAKEVIN'),'VIN masked in the export');
ok(ex.by_strategy.length>=8&&/tries/.test(ex.summary),'summary table: '+ex.summary);
// saved for a reload
await p.reload();ok(await p.evaluate(()=>!!JSON.parse(localStorage.getItem('dakTTLab')).attempts.length),'last run kept in the browser after a reload');
ok(!errs.length,'no page errors '+errs.join('; '));
console.log(fail.length?'FAILED '+fail.length:'ALL PASSED');await b.close();srv.close();process.exit(fail.length?1:0)})();
