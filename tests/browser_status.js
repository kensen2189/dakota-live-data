// Tests tab status bar: every test button shows what is running, what is waiting, and how it ended (Ken, Dec 13).
const {chromium}=require(require('child_process').execSync('npm root -g').toString().trim()+'/playwright');
const http=require('http'),fs=require('fs'),path=require('path');
(async()=>{const b=await chromium.launch();const root=path.join(__dirname,'..');
const srv=http.createServer((q,r)=>{let f=path.join(root,q.url.split('?')[0].split('#')[0]);if(f.endsWith('/'))f+='index.html';fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html'});r.end(d)})}).listen(8771);
const fail=[];const ok=(c,m)=>{if(!c)fail.push(m);console.log((c?'PASS ':'FAIL ')+m)};
const p=await b.newPage({viewport:{width:390,height:844}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.route('**/fonts.g*/**',r=>r.abort());await p.goto('http://localhost:8771/');await p.click('#vP');
const bar=()=>p.evaluate(()=>{const b=document.getElementById('tsBar');return b.hidden?'(hidden)':b.className+' | '+b.textContent});
await p.evaluate(()=>{location.hash='tests';document.querySelectorAll('#tests details').forEach(d=>d.open=true)});await p.waitForTimeout(300);
await p.click('#oemBtn');await p.waitForTimeout(300);let t=await bar();ok(/bad/.test(t)&&/Not run: OEM items · not connected/.test(t),'not connected: '+t);
await p.addScriptTag({content:fs.readFileSync(path.join(__dirname,'fake_inn.js'),'utf8')});await p.evaluate(()=>window.__fake());
await p.evaluate(()=>location.hash='setup');await p.click('#bleBtn');await p.waitForTimeout(3500);await p.evaluate(()=>{location.hash='tests';document.querySelectorAll('#tests details').forEach(d=>d.open=true)});await p.waitForTimeout(300);
await p.evaluate(()=>{window.__fk={late05:3000}});await p.click('#m06Btn');await p.waitForTimeout(150);t=await bar();ok(/run/.test(t)&&/Testing: Mode 06/.test(t),'running shown at once: '+t);
await p.click('#svcBtn');await p.waitForTimeout(150);t=await bar();ok(/waiting: Service checks/.test(t),'second test shows as waiting: '+t);
await p.screenshot({path:'/tmp/ts_run.png'});
await p.waitForFunction(()=>/Done|Problem/.test(document.getElementById('tsBar').textContent),null,{timeout:120000});
await p.waitForFunction(()=>!/Testing/.test(document.getElementById('tsBar').textContent),null,{timeout:120000});
t=await bar();ok(/(ok|bad)/.test(t)&&/Service checks/.test(t)&&/\d+ s\)/.test(t),'last result shown with time: '+t);
// a refused test ends red
await p.evaluate(()=>{window.__fk={}});
await p.click('#ttBtn');await p.waitForFunction(()=>!/Testing/.test(document.getElementById('tsBar').textContent)&&!document.getElementById('tsBar').hidden,null,{timeout:60000});
t=await bar();ok(/bad/.test(t)&&/Problem: Trans temp probe/.test(t),'failed probe shown red: '+t);
await p.screenshot({path:'/tmp/ts_bad.png'});
// Stop really stops the idle profile (Ken, Dec 15: Stop only said "already running" and kept recording)
await p.evaluate(()=>{window.__idleSecs=120;window.__rpmv=850});await p.click('#idleBtn');await p.waitForTimeout(4000);
ok((await p.textContent('#idleBtn'))==='Stop','idle profile running, button says Stop');
await p.click('#idleBtn');await p.waitForFunction(()=>document.getElementById('idleBtn').textContent==='Start idle profile',null,{timeout:5000}).catch(()=>{});
ok((await p.textContent('#idleBtn'))==='Start idle profile','Stop ended the idle profile within 5 s: '+await p.textContent('#idleTxt'));
await p.waitForTimeout(500);t=await bar();ok(!/Testing: Idle profile/.test(t),'status bar no longer says idle profile running: '+t);
ok(!errs.length,'no page errors '+errs.join(' | '));
console.log(fail.length?'FAILED '+fail.length:'ALL PASSED');await b.close();srv.close()})();
