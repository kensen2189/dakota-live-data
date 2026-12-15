// v35: the dashboard status button goes red (not connected) -> green (live), the record button turns green while recording,
// and the phone gauges are only the essentials. About 40 seconds. Screenshots in /tmp/shots.
const {chromium}=require(require('child_process').execSync('npm root -g').toString().trim()+'/playwright');
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME||undefined});
const http=require('http'),fs=require('fs'),path=require('path');let fail=0;const ok=(c,m)=>{console.log((c?'ok   ':'FAIL ')+m);if(!c)fail++};
const srv=http.createServer((q,r)=>{let f=path.join(path.join(__dirname,'..'),q.url.split('?')[0].split('#')[0]);if(f.endsWith('/'))f+='index.html';fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html'});r.end(d)})}).listen(8772);
const p=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.route('**/fonts.g*/**',r=>r.abort());
await p.goto('http://localhost:8772/#dash');await p.waitForTimeout(400);
await p.click('#vP');await p.evaluate(()=>location.hash='dash');await p.waitForTimeout(700);
ok(await p.evaluate(()=>document.getElementById('liveBtn').classList.contains('s-off')),'red before connecting');
await p.screenshot({path:'/tmp/shots/1-off.png'});
await p.addScriptTag({content:fs.readFileSync(path.join(__dirname,'fake_inn.js'),'utf8')});await p.evaluate(()=>window.__fake());
await p.click('#liveBtn');await p.waitForTimeout(300);
const mid=await p.evaluate(()=>document.getElementById('liveBtn').className);console.log('during connect:',mid);
let green=false;for(let i=0;i<20&&!green;i++){await p.waitForTimeout(500);green=await p.evaluate(()=>document.getElementById('liveBtn').classList.contains('s-ok'))}
ok(green,'green once live data arrives');
await p.waitForTimeout(1500);await p.screenshot({path:'/tmp/shots/2-live.png',fullPage:true});
const labs=await p.$$eval('#ess .lab',l=>l.map(x=>x.textContent));console.log('phone gauges:',labs.join(' | '));
ok(labs.length===6&&!labs.some(x=>/cat/i.test(x)),'six essential phone gauges, no catalyst');
ok(await p.isHidden('#health'),'health card (catalyst checks) hidden on phone');
await p.click('#recBtn');await p.waitForTimeout(1200);
ok(await p.evaluate(()=>document.getElementById('recBtn').classList.contains('on')),'record button green while recording');
await p.screenshot({path:'/tmp/shots/3-rec.png'});
await p.click('#recBtn');await p.waitForTimeout(500);
await p.click('#vG');await p.evaluate(()=>location.hash='dash');await p.waitForTimeout(600);ok(!(await p.isHidden('#health')),'health card still in Garage view');
ok(!errs.length,'no page errors '+errs.join(';'));
console.log(fail?fail+' FAILED':'all passed');await b.close();srv.close();process.exit(fail?1:0)})();
