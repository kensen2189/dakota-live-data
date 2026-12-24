// Main page trans temp card (v34; full hello since v35) against fake_inn.js: auto-read with the engine running, the value, live data resuming,
// engine off = no read, the CSV/JSON columns, and only allowlisted frames sent. About 2 minutes.
const {chromium}=require(require('child_process').execSync('npm root -g').toString().trim()+'/playwright');
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME||undefined});
const http=require('http'),fs=require('fs'),path=require('path');let fail=0;const ok=(c,m)=>{console.log((c?'ok   ':'FAIL ')+m);if(!c)fail++};
const srv=http.createServer((q,r)=>{let f=path.join(path.join(__dirname,'..'),q.url.split('?')[0].split('#')[0]);if(f.endsWith('/'))f+='index.html';fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html'});r.end(d)})}).listen(8771);
const p=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,acceptDownloads:true});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.route('**/fonts.g*/**',r=>r.abort());
await p.goto('http://localhost:8771/');await p.evaluate(()=>{localStorage.setItem('dakTTEvery','30');localStorage.setItem('dakTTAuto','true')});await p.reload();await p.waitForTimeout(400);
await p.click('#vP');
await p.addScriptTag({content:fs.readFileSync(path.join(__dirname,'fake_inn.js'),'utf8')});
await p.evaluate(()=>{window.__fake();window.__fk={tt:9600,ttArm:true}}); // 9600/64 = 150 °F, only after a fresh hello
await p.evaluate(()=>location.hash='setup');await p.click('#bleBtn');await p.waitForTimeout(4000);
await p.evaluate(()=>location.hash='dash');
ok(!(await p.isHidden('#ttCard')),'trans temp card shows in Innova mode');ok(await p.isVisible('#ttNow'),'the Maddox keeps its Read now button');
await p.click('#recBtn');
for(let i=0;i<400;i++){await p.waitForTimeout(1000);if((await p.textContent('#ttNum'))!=='–')break}
console.log('MSG',await p.textContent('#ttMsg'),await p.textContent('#ttAge'));const n1=await p.textContent('#ttNum');ok(n1==='150','first auto read shows 150 °F (got '+n1+')');
const w=await p.evaluate(()=>window.__writes.slice());
const i61=w.findIndex(x=>x.startsWith('ad 61 02 2b 04'));ok(i61>4&&['ad e1','ad 47','ad 48','ad 40','ad 41'].every((h,k)=>w[i61-5+k].startsWith(h)),'61 2B 04 comes right after the full hello (E1 47 48 40 41)');
const after=w.slice(i61);ok(after.some(x=>x.startsWith('ad 46 01 01')),'live stream restarts after the read');
// v35: the first read happens before the connect-time code scan, so the next timed read can wait for the scan to finish.
let reads=0;for(let i=0;i<300&&reads<2;i++){{await p.waitForTimeout(1000);reads=await p.evaluate(()=>window.__writes.filter(x=>x.startsWith('ad 62')).length)}}ok(reads>=2,'auto-read repeats on the 30 s timer ('+reads+' reads)');
// engine off: no more reads
await p.evaluate(()=>{window.__rpm0=true});await p.waitForTimeout(3000);const r0=await p.evaluate(()=>window.__writes.filter(x=>x.startsWith('ad 62')).length);
await p.waitForTimeout(34000);const r1=await p.evaluate(()=>window.__writes.filter(x=>x.startsWith('ad 62')).length);ok(r1===r0,'no reads while RPM is 0');
await p.evaluate(()=>{window.__rpm0=false});
await p.click('#recBtn');await p.waitForTimeout(800);
const [dl]=await Promise.all([p.waitForEvent('download'),p.click('[data-sv="csv"]')]);const t=fs.readFileSync(await dl.path(),'utf8').split('\n').filter(x=>!x.startsWith('#'));
const hdr=t[0].split(',');const ci=hdr.findIndex(x=>x.includes('Trans temp'));ok(ci>0,'CSV has a trans temp column');
ok(t.slice(1).some(l=>l.split(',').slice(-2)[0]==='150.0'),'CSV rows carry 150.0');
const [dj]=await Promise.all([p.waitForEvent('download'),p.click('[data-sv="json"]')]);const j=JSON.parse(fs.readFileSync(await dj.path(),'utf8'));
ok(Array.isArray(j.trans_temp)&&j.trans_temp.some(x=>x.f===150&&x.raw===9600),'JSON has trans_temp with raw 9600');
ok(/Trans temp °F/.test(j.report),'report has a trans temp line');
const bad=await p.evaluate(()=>window.__writes.filter(h=>{const b=h.split(' ').map(x=>parseInt(x,16));return b[1]!==0x80&&!window.OBD.checkTest('hex '+h).ok}));
ok(!bad.length,'every frame sent is on the read-only list'+(bad.length?' '+bad.slice(0,3):''));
await p.screenshot({path:'/tmp/ttlive.png'});
ok(!errs.length,'no page errors '+errs.join('; '));
await b.close();srv.close();console.log(fail?fail+' FAILED':'all passed');process.exit(fail?1:0)})();
