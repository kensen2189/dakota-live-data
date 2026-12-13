const {chromium}=require(require('child_process').execSync('npm root -g').toString().trim()+'/playwright');
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME||undefined});
const http=require('http'),fs=require('fs'),path=require('path');
const srv=http.createServer((q,r)=>{let f=path.join(require('path').join(__dirname,'..'),q.url.split('?')[0].split('#')[0]);if(f.endsWith('/'))f+='index.html';fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html'});r.end(d)})}).listen(8766);
const p=await b.newPage({viewport:{width:1300,height:900}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));
await p.route('**/fonts.g*/**',r=>r.abort());
await p.goto('http://localhost:8766/');await p.waitForTimeout(500);
await p.addScriptTag({content:fs.readFileSync(require('path').join(__dirname,'fake_inn.js'),'utf8')});await p.evaluate(()=>{window.__fake();window.__stale=true});
await p.click("#bleBtn");await p.waitForTimeout(5000);console.log("RPM after 5s:",await p.evaluate(()=>document.body.innerText.match(/Engine RPM\s+(\S+)/)?.[1]));await p.waitForTimeout(200000);
await p.screenshot({path:'/tmp/i1.png'});
await p.evaluate(()=>location.hash='codes');await p.waitForTimeout(800);await p.screenshot({path:'/tmp/i2.png'});
// erase
await p.click('#clrBtn');await p.waitForTimeout(300);await p.click('#dYes');await p.waitForTimeout(6000);
await p.evaluate(()=>location.hash='dash');await p.waitForTimeout(3000);await p.screenshot({path:'/tmp/i3.png'});
console.log(await p.textContent('#clog'));
console.log('WRITES',(await p.evaluate(()=>window.__writes)).length);
console.log('ERR',errs);
await b.close();srv.close()})();
