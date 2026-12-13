const {chromium}=require(require('child_process').execSync('npm root -g').toString().trim()+'/playwright');
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME||undefined});
const http=require('http'),fs=require('fs'),path=require('path');
const srv=http.createServer((q,r)=>{let f=path.join(require('path').join(__dirname,'..'),q.url.split('?')[0].split('#')[0]);if(f.endsWith('/'))f+='index.html';fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html'});r.end(d)})}).listen(8767);
const p=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,acceptDownloads:true});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.route('**/fonts.g*/**',r=>r.abort());
await p.goto('http://localhost:8767/');await p.waitForTimeout(400);
await p.click('#vP');
await p.addScriptTag({content:fs.readFileSync(require('path').join(__dirname,'fake_inn.js'),'utf8')});await p.evaluate(()=>window.__fake());
await p.evaluate(()=>location.hash='setup');await p.click('#bleBtn');await p.waitForTimeout(4000);
await p.evaluate(()=>location.hash='dash');await p.waitForTimeout(500);
await p.screenshot({path:'/tmp/p1.png'});
await p.selectOption('#prof','idle');await p.click('#recBtn');await p.waitForTimeout(45000);await p.screenshot({path:'/tmp/p2.png'});
await p.click('#recBtn');await p.waitForTimeout(800);await p.screenshot({path:'/tmp/p3.png'});
const [dl]=await Promise.all([p.waitForEvent('download'),p.click('[data-sv="csv"]')]);const fp=await dl.path();fs.copyFileSync(fp,'/tmp/out.csv');const t=fs.readFileSync(fp,'utf8').split('\n');
console.log('CSV rows',t.length-1);console.log(t[0]);console.log(t[t.length-1]);
const hdr=t[0].split(','),last=t[t.length-1].split(',');console.log('filled cols',last.filter(x=>x!=='').length,'of',hdr.length);
{const [dj]=await Promise.all([p.waitForEvent('download'),p.click('[data-sv="json"]')]);const j=JSON.parse(fs.readFileSync(await dj.path(),'utf8'));console.log('JSON',dj.suggestedFilename(),j.rows.length,'rows',j.sensors.length,'sensors',JSON.stringify(j.rows[3]),JSON.stringify(j.sensors[0]))}
console.log('ERR',errs);await b.close();srv.close()})();
