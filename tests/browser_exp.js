// Experiments page against the fake dongle: runs phase A, B, C with short timeouts, checks classes, masking, the safety list and the export.
const {chromium}=require(require('child_process').execSync('npm root -g').toString().trim()+'/playwright');
const http=require('http'),fs=require('fs'),path=require('path');
(async()=>{const b=await chromium.launch();const root=path.join(__dirname,'..');
const srv=http.createServer((q,r)=>{let f=path.join(root,q.url.split('?')[0]);if(f.endsWith('/'))f+='index.html';fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html'});r.end(d)})}).listen(8767);
const p=await b.newPage({viewport:{width:420,height:900}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&!/fonts|ERR_FAILED|404/.test(m.text())&&errs.push(m.text()));
await p.route('**/fonts.g*/**',r=>r.abort());
await p.goto('http://localhost:8767/experiments.html');await p.waitForTimeout(300);
await p.addScriptTag({content:fs.readFileSync(path.join(__dirname,'fake_inn.js'),'utf8')});
await p.evaluate(()=>{window.__fake();window.__rpmv=0;window.__rpm0=1;window.__expBaseSecs=3;localStorage.removeItem('dakExp')});
await p.click('#connBtn');await p.waitForTimeout(300);
const fail=[];const ok=(c,m)=>{if(!c)fail.push(m);console.log((c?'PASS ':'FAIL ')+m)};
// safety list
ok(await p.evaluate(()=>!window.__expAllowed(0x06,[])&&!window.__expAllowed(0x80,[4,0,0,0,0x65])&&!window.__expAllowed(0xee,[])&&!window.__expAllowed(0x61,[0x19,0x04])&&window.__expAllowed(0x05,[])&&!window.__expAllowed(0x62,[0,0])),'safety list');
await p.click('[data-ph="A"]');await p.waitForFunction(()=>document.querySelector('#prog').hidden,null,{timeout:120000});
let res=await p.evaluate(()=>JSON.parse(localStorage.getItem('dakExp')));
console.log(res.map(r=>r.id+':'+r.cls).join(' '));
ok(res.find(r=>r.id==='B0').cls==='answered'&&res.find(r=>r.id==='B0').decoded.stream_frames>3,'B0 stream baseline: '+JSON.stringify(res.find(r=>r.id==='B0').decoded.readings.rpm));ok(res.find(r=>r.id==='H').decoded.versions.firmware==='V01.05.22','H firmware');ok(res.find(r=>r.id==='T10').cls==='unsupported','T10 key-on');
ok(res.find(r=>r.id==='T9').cls==='answered','T9 answered (3F)');
ok(res.find(r=>r.id==='T7').steps[0].reply_hex.length>2491*2,'T7 buffer kept');
const txt=JSON.stringify(res);ok(!/FAKEVIN/.test(txt)&&!/46 41 4B 45 56 49 4E/.test(txt),'VIN masked in results');
// phase B with engine running
await p.evaluate(()=>{window.__rpmv=780;window.__rpm0=0});
await p.click('[data-ph="B"]');await p.waitForFunction(()=>document.querySelector('#prog').hidden,null,{timeout:200000});
res=await p.evaluate(()=>JSON.parse(localStorage.getItem('dakExp')));
const t5=res.find(r=>r.id==='T5');ok(t5&&t5.cls==='inconclusive'&&/C2 02/.test(t5.why),'T5 C2 02 = inconclusive: '+(t5&&t5.why));
const t10=res.filter(r=>r.id==='T10').pop();ok(t10&&t10.cls==='unsupported'&&t10.keepalive>=1,'T10 positive 00 00 after keep-alive: '+(t10&&t10.why));
// phase C
await p.click('[data-ph="C"]');await p.waitForFunction(()=>document.querySelector('#prog').hidden,null,{timeout:300000});
res=await p.evaluate(()=>JSON.parse(localStorage.getItem('dakExp')));
const t1=res.find(r=>r.id==='T1');ok(t1&&t1.cls==='answered'&&t1.decoded.misfire.length===8&&t1.decoded.misfire[4].value===3,'T1 Mode 06 misfire decode');
ok(res.find(r=>r.id==='T3')&&res.find(r=>r.id==='T3').cls==='unsupported','T3 C2 04 = unsupported');
ok(res.find(r=>r.id==='B1').cls==='answered'&&res[res.length-1].id==='H','B1 answered, H last');ok(res.find(r=>r.id==='T4').cls==='unsupported','T4 in phase B');
console.log(res.slice(-9).map(r=>r.id+':'+r.cls+' '+(r.elapsed_ms/1000).toFixed(1)+'s').join('\n'));
// stop rule: three timeouts in a row -> stop and mark the rest not run
await p.evaluate(()=>{window.__mute=1});
await p.click('[data-ph="C"]');await p.waitForFunction(()=>document.querySelector('#prog').hidden,null,{timeout:400000});
const res2=await p.evaluate(()=>JSON.parse(localStorage.getItem('dakExp')));const tail=res2.slice(res.length);
console.log(tail.map(r=>r.id+':'+r.cls).join(' '));
ok(tail.some(r=>r.cls==='not run')&&tail.some(r=>/stopped/.test(r.why)),'silent dongle stops the run and marks the rest not run');
await p.evaluate(()=>{window.__mute=0});
// writes all on allowlist
const w=await p.evaluate(()=>window.__writes);ok(w.every(x=>!/^ad (06|80|ee|3e|49|4a 01|e[2-6]|f[0-3]|8[c-e]|7[0-5]|fb) /.test(x)),'no forbidden writes ('+w.length+' sent)');
// export
const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#dlBtn')]);const fp=await dl.path();const ex=JSON.parse(fs.readFileSync(fp,'utf8'));
ok(ex.results.length===res2.length&&ex.timeline.length>50&&ex.hardware&&ex.dongle_versions.firmware==='V01.05.22','export complete: '+dl.suggestedFilename());
ok(!/FAKEVIN/.test(JSON.stringify(ex)),'VIN masked in export');
await p.screenshot({path:'/tmp/exp.png',fullPage:true});
console.log('ERR',errs);console.log(fail.length?'FAILED '+fail.length:'ALL PASSED');
await b.close();srv.close()})();
