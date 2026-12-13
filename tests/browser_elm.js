// DakotaScan with a generic BLE ELM327 (the black v1.5 clones): connect paths and the read-only adapter check,
// against fake_elm.js. Also checks that nothing writes adapter memory (ATPP) or erases codes.
const {chromium}=require(require('child_process').execSync('npm root -g').toString().trim()+'/playwright');
const http=require('http'),fs=require('fs'),path=require('path');
(async()=>{const b=await chromium.launch();const root=path.join(__dirname,'..');
const srv=http.createServer((q,r)=>{let f=path.join(root,q.url.split('?')[0].split('#')[0]);if(f.endsWith('/'))f+='index.html';fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html'});r.end(d)})}).listen(8769);
const fail=[];const ok=(c,m)=>{if(!c)fail.push(m);console.log((c?'PASS ':'FAIL ')+m)};
const run=async(ek,btn)=>{const p=await b.newPage({viewport:{width:420,height:900}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.route('**/fonts.g*/**',r=>r.abort());await p.goto('http://localhost:8769/');await p.waitForTimeout(400);
 await p.addScriptTag({content:fs.readFileSync(path.join(__dirname,'fake_elm.js'),'utf8')});await p.evaluate(ek=>{window.__ek=ek;window.__fakeElm()},ek);
 await p.evaluate(()=>location.hash='setup');await p.waitForTimeout(200);await p.click(btn);
 await p.waitForFunction(()=>/Connected ·|not answering/.test(document.getElementById('connTxt').textContent),null,{timeout:60000}).catch(()=>{});await p.waitForTimeout(1500);
 return {p,errs}};
const qual=async p=>{await p.evaluate(()=>location.hash='tests');await p.waitForTimeout(300);await p.click('#qualBtn');
 await p.waitForFunction(()=>!document.getElementById('qualBtn').disabled&&!/Checking/.test(document.getElementById('qualTxt').textContent),null,{timeout:120000});
 return p.evaluate(()=>JSON.parse(localStorage.getItem('dakQual')))};
// 1. good adapter, Generic ELM327 button (no Innova hello sent)
let {p,errs}=await run({},'#elmBtn');
ok(/Connected/.test(await p.textContent('#connTxt')),'Generic ELM327 button connects: '+await p.textContent('#connTxt'));
let tx=await p.evaluate(()=>window.__elmTx);ok(tx.some(x=>x==='AT@1'),'AT@1 asked and logged at connect');
let q=await qual(p);console.log(q.checks.map(c=>c.name+': '+c.result+' · '+c.detail).join('\n'));
ok(q.checks.filter(c=>c.result==='fail').length===0&&/real ELM327/.test(q.verdict),'good adapter: no fails · '+q.verdict);
ok(q.checks.find(c=>/ATSH/.test(c.name)).result==='pass'&&q.checks.find(c=>/ATCAF0/.test(c.name)).result==='pass'&&q.checks.find(c=>/Multi/.test(c.name)).result==='pass','headers, one module, raw frames, multi-frame all verified by behavior');
tx=await p.evaluate(()=>window.__elmTx);{const i=tx.lastIndexOf('ATH0');ok(tx.slice(i,i+3).join(',')==='ATH0,ATCAF1,ATSH7DF'&&tx.lastIndexOf('ATH1')<i,'settings restored after the check ('+tx.slice(i,i+3).join(',')+')')}
await p.waitForTimeout(2500);tx=await p.evaluate(()=>window.__elmTx);ok(tx.slice(-5).some(x=>/^01/.test(x)),'live data resumes after the check');
ok(!tx.some(x=>/^ATPP|^04$|^ATMA|^ATBRD|^STP/i.test(x.replace(/\s/g,''))),'nothing writes adapter memory or clears codes ('+tx.length+' commands)');
ok(!errs.length,'no page errors '+errs.join(' | '));await p.close();
// 2. a clone that fakes ATCAF0/ATSH and multi-frame, through the normal Bluetooth button (Innova hello first)
({p,errs}=await run({clone:1},'#bleBtn'));
ok(/Connected/.test(await p.textContent('#connTxt')),'normal Bluetooth button: Innova hello fails, ELM327 connects: '+await p.textContent('#connTxt'));
q=await qual(p);console.log(q.verdict);
ok(['Ask one module (ATSH 7E0)','Raw CAN frames (ATCAF0)','Multi-frame reply (09 04)'].every(n=>q.checks.find(c=>c.name===n).result==='fail')&&/enhanced reads/.test(q.verdict),'fake clone caught: ATSH, ATCAF0 and multi-frame fail, verdict warns about trans temp');
ok(/not supported/.test(q.checks.find(c=>/AT@1/.test(c.name)).detail),'AT@1 unsupported reported');
ok(!errs.length,'no page errors '+errs.join(' | '));await p.close();
// 3. clone whose automatic protocol search fails: falls back to protocol 6
({p,errs}=await run({noAuto:1},'#elmBtn'));
tx=await p.evaluate(()=>window.__elmTx);ok(/Connected/.test(await p.textContent('#connTxt'))&&tx.includes('ATSP6'),'failed auto search falls back to ATSP6 and connects');
ok(!errs.length,'no page errors '+errs.join(' | '));await p.close();
console.log(fail.length?'FAILED '+fail.length:'ALL PASSED');await b.close();srv.close()})();
