// Trans temp and line pressure gauges (v38) on an ELM327 against fake_elm.js and fake_truck.js: read live without pausing the other sensors,
// blank instead of stale, warnings, the poor clone, and the downloads.
const {chromium}=require(require('child_process').execSync('npm root -g').toString().trim()+'/playwright');
const http=require('http'),fs=require('fs'),path=require('path');const root=path.join(__dirname,'..'),truck=require('./fake_truck.js');
const srv=http.createServer((q,r)=>{let f=path.join(root,q.url.split('?')[0]);if(f.endsWith('/'))f+='index.html';fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html'});r.end(d)})}).listen(8776);
let fails=0;const ok=(c,m)=>{if(!c)fails++;console.log((c?'PASS ':'FAIL ')+String(m).slice(0,300))};
(async()=>{const b=await chromium.launch();
const open=async(T,ek={})=>{const c=await b.newContext({viewport:{width:390,height:900},acceptDownloads:true}),p=await c.newPage();p.errs=[];p.on('pageerror',e=>p.errs.push(e.message));
 await p.route('**/fonts.g*/**',r=>r.abort());await p.goto('http://localhost:8776/#dash');await p.click('#vP');await p.addScriptTag({content:fs.readFileSync(path.join(__dirname,'fake_elm.js'),'utf8')});
 await p.evaluate(ek=>{window.__ek=ek;window.__fakeElm();const B=OBD.BLE;OBD.BLE=class extends B{constructor(){super();this.dev={name:'OBDBLE'}}}},ek);await p.evaluate(truck);await set(p,T);await p.click('#liveBtn');return p};
const set=(p,o)=>p.evaluate(o=>Object.assign(__T,o),o),until=(p,f,ms=20000)=>p.waitForFunction(f,null,{timeout:ms}).then(()=>true,()=>false);
const g=p=>p.evaluate(()=>Object.fromEntries(['ttNum','ttAge','lpNum','lpAge','ttMsg'].map(i=>[i,document.getElementById(i).textContent])));
const shot=async(p,n)=>{if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/t'+n+'.png'})};
const main=async()=>{const p=await open({key:1,run:1,spd:60,ect:90,tcm:150});
ok(await until(p,()=>document.getElementById('ttNum').textContent>100&&document.getElementById('lpNum').textContent==='118'),'both gauges fill by themselves '+JSON.stringify(await g(p)));
ok(/^120 requested/.test((await g(p)).lpAge),'requested pressure shown');await p.waitForTimeout(12000);await shot(p,1);
{const s=await p.evaluate(()=>{const r=APP.st.rec,gap=a=>Math.max(...a.slice(1).map((x,i)=>x-a[i])),t0=Date.now()-10000;return {rpm:gap(r.samples.filter(x=>x[1]==='rpm'&&x[0]+r.start>t0).map(x=>x[0])),tt:gap(r.tt.filter(x=>x.t>t0).map(x=>x.t)),lp:gap(r.lp.filter(x=>x.t>t0).map(x=>x.t)),log:JSON.parse(localStorage.dakReqLog).filter(x=>x.req==='2117').length,marks:r.marks.filter(m=>m.gap).length}});
 ok(s.rpm<1500&&s.tt<4000&&s.lp<4000&&!s.marks,'no pause for the other sensors: longest gaps ms '+JSON.stringify(s));ok(s.log===1,'the request log is not flooded')}
await set(p,{psi:95});await until(p,()=>document.getElementById('lpNum').textContent==='95');ok(!/Low:/.test((await g(p)).lpAge),'a short dip is not a warning');ok(await until(p,()=>/^Low: 25 under/.test(document.getElementById('lpAge').textContent),9000),'25 psi under for over 3.5 s: warning');await shot(p,2);
await set(p,{psi:null,want:52});ok(await until(p,()=>/^52 requested/.test(document.getElementById('lpAge').textContent)&&document.getElementById('lpNum').textContent==='50'),'50 psi with 52 requested is fine');
const temp=f=>p.evaluate(f=>{Object.defineProperty(__T,'tcm',{get:()=>f,set(){},configurable:true})},f);
for(const [f,re] of [[60,/Still cold/],[225,/Getting hot/],[245,/TOO HOT/]]){await temp(f);ok(await until(p,'document.getElementById("ttNum").textContent==="'+f+'"')&&re.test((await g(p)).ttAge),f+' °F: '+(await g(p)).ttAge)}
ok(await until(p,()=>/too hot/.test(document.getElementById('toast').textContent)),'too hot also sounds the alert');
await temp(-191);ok(await until(p,()=>document.getElementById('ttNum').textContent==='–',16000),'a default value is not shown: '+(await g(p)).ttAge);ok(/last 245 °F/.test((await g(p)).ttAge),'the last value is labelled with its age');await temp(180);
await set(p,{noLp:1});ok(await until(p,()=>document.getElementById('lpNum').textContent==='–'&&/last 50 psi/.test(document.getElementById('lpAge').textContent),16000),'pressure stops answering: blank within seconds, '+(await g(p)).lpAge);ok(await until(p,()=>/Pressure is not answering/.test(document.getElementById('ttMsg').textContent)),(await g(p)).ttMsg);await shot(p,3);
await set(p,{noLp:0});ok(await until(p,()=>document.getElementById('lpNum').textContent==='50',20000),'and comes back by itself');
ok(!await p.isVisible('#ttNow'),'no Read now button while it reads live');await p.uncheck('#ttAuto');await p.waitForTimeout(11500);ok((await g(p)).ttNum==='–'&&(await g(p)).lpNum==='–','switched off: blank, not stale');await p.click('#ttNow');ok(await until(p,()=>document.getElementById('ttNum').textContent==='180'&&document.getElementById('lpNum').textContent==='50'),'Read now reads both');await p.check('#ttAuto');
await p.waitForTimeout(3000);await p.evaluate(()=>APP.recStop());await p.waitForTimeout(800);
const dl=async k=>{const [f]=await Promise.all([p.waitForEvent('download'),p.click(`[data-sv="${k}"]`)]);return fs.readFileSync(await f.path(),'utf8')};
{const j=JSON.parse(await dl('json'));ok(j.line_pressure.some(x=>x.psi===95&&x.requested===120)&&j.line_pressure.some(x=>x.psi===null&&x.err)&&/Trans line pressure/.test(j.report),'JSON has pressure, requests and failed reads ('+j.line_pressure.length+')');
 const l=(await dl('csv')).split('\n').filter(x=>x[0]!=='#'),i=l[0].split(',').findIndex(x=>/line pressure requested/.test(x));ok(i>0&&l.slice(1).some(x=>x.includes(',118,120,')),'CSV has both columns')}
await set(p,{run:0});ok(await until(p,()=>document.getElementById('lpNum').textContent==='–'&&document.getElementById('ttNum').textContent==='–',16000),'engine off: blank');
await set(p,{key:0});ok(await until(p,()=>[...document.querySelectorAll('#ess .num')].every(x=>x.textContent==='–'),35000),'key off: the other phone gauges go blank too');
{const tx=await p.evaluate(()=>window.__elmTx);ok(!tx.some(x=>/^(04|08|ATPP|14|2E|31|27|10)/i.test(x.trim())),'read-only requests only ('+tx.length+')');ok(!p.errs.length,'no page errors '+p.errs.join(' | '))}
};
const poor=async()=>{const q=await open({key:1,run:1,ect:90,tcm:150},{clone:1});
 ok(await until(q,()=>/not answering/.test(document.getElementById('ttMsg').textContent),50000),'a clone that ignores ATSH: '+JSON.stringify(await g(q)));const s=await g(q);ok(s.ttNum==='–'&&s.lpNum==='–','stays blank, no guess');
 ok(await q.evaluate(()=>Date.now()-APP.st.ts.rpm<3000),'and the other sensors keep reading');ok(!q.errs.length,'no page errors '+q.errs.join(' | '))};
await Promise.all([main,poor].map(f=>f().catch(e=>ok(false,'crashed: '+e.message.slice(0,300)))));
console.log(fails?'FAILED '+fails:'ALL PASSED');await b.close();srv.close()})();
