// v35: reproduces the Dec 15 drive. After the module code scan the fake dongle answers 61 2B 04 with C2 06 until a full hello (E1...),
// and the first 62 after the scan gets C2 02. Checks: the first read happens BEFORE the code scan; a read after the scan uses the
// full hello and recovers with one more full-hello try.
const {chromium}=require(require('child_process').execSync('npm root -g').toString().trim()+'/playwright');
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME||undefined});
const http=require('http'),fs=require('fs'),path=require('path');let fail=0;const ok=(c,m)=>{console.log((c?'ok   ':'FAIL ')+m);if(!c)fail++};
const srv=http.createServer((q,r)=>{let f=path.join(path.join(__dirname,'..'),q.url.split('?')[0].split('#')[0]);if(f.endsWith('/'))f+='index.html';fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html'});r.end(d)})}).listen(8773);
const p=await b.newPage({viewport:{width:390,height:844}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.route('**/fonts.g*/**',r=>r.abort());
await p.goto('http://localhost:8773/');await p.evaluate(()=>{localStorage.setItem('dakTTEvery','30');localStorage.setItem('dakTTAuto','true');localStorage.setItem('dakView','phone')});await p.reload();await p.waitForTimeout(400);
await p.addScriptTag({content:fs.readFileSync(path.join(__dirname,'fake_inn.js'),'utf8')});
await p.evaluate(()=>{window.__fake();window.__fk={tt:9600,ttArm:true,c206AfterScan:true,c202Once:true}});
await p.evaluate(()=>location.hash='setup');await p.click('#bleBtn');await p.waitForTimeout(3000);
let n='–';for(let i=0;i<40&&n==='–';i++){await p.waitForTimeout(500);n=await p.textContent('#ttNum')}
ok(n==='150','first read right after connecting shows 150 °F (got '+n+')');
const w0=await p.evaluate(()=>window.__writes.slice());const i61=w0.findIndex(x=>x.startsWith('ad 61 02 2b 04')),i80=w0.findIndex(x=>x.startsWith('ad 80'));
ok(i61>0&&(i80<0||i61<i80),'first trans temp read comes before the code scan');
// wait for the code scan to finish, then force a read
for(let i=0;i<120;i++){await p.waitForTimeout(1000);if(await p.evaluate(()=>!document.getElementById('codeWhen').textContent.match(/scan|Scanning|running/i)&&window.__writes.some(x=>x.startsWith('ad 80'))))break}
await p.waitForTimeout(2000);
const before=await p.evaluate(()=>window.__writes.length);
await p.evaluate(()=>location.hash='dash');await p.click('#ttNow');
for(let i=0;i<40;i++){await p.waitForTimeout(500);if(!(await p.textContent('#ttAge')).includes('reading'))break}
const w=await p.evaluate(b=>window.__writes.slice(b),before);
const got206=w.filter(x=>x.startsWith('ad 61 02 2b 04')).length;
console.log('frames after scan:',w.filter(x=>!x.startsWith('ad 46')&&!x.startsWith('ad 42')&&!x.startsWith('ad 43')).map(x=>x.slice(0,8)).join(', '));
ok(got206===2&&w.filter(x=>x.startsWith('ad e1')).length===2,'C2 02 on the first try, then a second full-hello try ('+got206+' tries)');
{const i=w.findIndex(x=>x.startsWith('ad 61 02 2b 04'));ok(i>4&&w[i-5].startsWith('ad e1'),'61 comes right after the full hello')}
const age=await p.textContent('#ttAge');ok(/s ago/.test(age)&&(await p.textContent('#ttNum'))==='150','read after the scan recovered: '+age+' / '+(await p.textContent('#ttMsg')));
ok(!errs.length,'no page errors '+errs.join(';'));
console.log(fail?fail+' FAILED':'all passed');await b.close();srv.close();process.exit(fail?1:0)})();
