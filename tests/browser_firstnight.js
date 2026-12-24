// First night page (firstnight.html) against fake_elm.js with a simulated truck: one tap on Connect, then the page follows the truck by
// itself. Key on, a start with the scanner dropping out, warm-up tests, a late reply mid-drive, parked again, download. Then: started
// before the key-on tests finish, connecting with the engine running, a poor clone, a reload with v2 data, and older recordings.
const {chromium}=require(require('child_process').execSync('npm root -g').toString().trim()+'/playwright');
const http=require('http'),fs=require('fs'),path=require('path');const root=path.join(__dirname,'..');
const srv=http.createServer((q,r)=>{const f=path.join(root,q.url.split('?')[0]);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return}r.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html'});r.end(d)})}).listen(8774);
let fails=0;const ok=(c,m)=>{if(!c)fails++;console.log((c?'PASS ':'FAIL ')+m)};
// The truck: key, engine, coolant and transmission warming up, battery voltage.
const truck=()=>{const T=window.__T={key:0,run:0,rest:12300,ect:12,tcm:55,spd:0};
 setInterval(()=>{if(T.run){T.ect=Math.min(95,T.ect+.9);T.tcm=Math.min(190,T.tcm+1)}},100);
 const H={'0C':()=>{const r=T.crank?200:T.run?800:0;return [r*4>>8,r*4&255]},'0D':()=>[T.spd],'05':()=>[Math.round(T.ect)+40],'0B':()=>[T.run?30:97],'11':()=>[36],'42':()=>{const v=T.crank?10100:T.run?14200:T.rest-200;return [v>>8,v&255]},'06':()=>[130],'08':()=>[127],'0F':()=>[52],'01':()=>[0,7,0xe5,0]};
 const pids=Object.keys(H),bits=[0,0,0,0,0,0,0,0,0,0,0,0];
 const list=b=>{let x=0n;for(let i=0;i<32;i++){const p=(b+1+i).toString(16).toUpperCase().padStart(2,'0');if(pids.includes(p)||(p==='20'||p==='40')&&b<64)x|=1n<<BigInt(31-i)}return [24,16,8,0].map(s=>Number(x>>BigInt(s)&255n))};
 window.__ekDyn=(q,to)=>{if(!T.key)return [];const pcm=to==='7DF'||to==='7E0',tcm=to==='7DF'||to==='7E1',o=[];const b=q.match(/../g).map(x=>parseInt(x,16));
  if(b[0]===1){if(pcm){if([0,32,64].includes(b[1])&&b.length===2)o.push(['7E8',[0x41,b[1],...list(b[1])]]);else{const d=[0x41];for(const p of q.slice(2).match(/../g))if(H[p])d.push(parseInt(p,16),...H[p]());if(d.length>1)o.push(['7E8',d])}}
   if(tcm&&q==='0100')o.push(['7E9',[0x41,0,0x80,0,0,0]]);return o}
  if(q==='0600')return pcm?[['7E8',[0x46,0,0,0,0,1]]]:[];if(/^06[2468]0$/.test(q))return [['7E8',[0x46,b[1],0,0,0,1]]];
  if(q==='06A0')return [['7E8',[0x46,0xa0,0x60,0,0,0]]];
  if(q==='2118'&&to==='7E0'){const r=Math.round(T.tcm*64);return [['7E8',[0x61,0x18,r>>8,r&255,0x82]]]}
  if(q==='2110')return [['7E8',[0x61,0x10,T.run?3:0,Math.round(T.ect)]]];if(q==='2112')return [['7E8',[0x61,0x12,1]]];
  if(q==='2201AE'&&to==='7E0')return [['7E8',[0x62,1,0xae,T.run?7:0]]];
  if(b[0]===0x22||b[0]===0x21)return [[to==='7E1'?'7E9':'7E8',[0x7f,b[0],0x31]]];
  return null}};
(async()=>{const b=await chromium.launch();
const open=async(ek,scale=20)=>{const c=await b.newContext({viewport:{width:412,height:900},acceptDownloads:true}),p=await c.newPage();p.errs=[];p.on('pageerror',e=>p.errs.push(e.message));await p.route('**/fonts.g*/**',r=>r.abort());await load(p,ek,scale);return p};
const load=async(p,ek,scale=20)=>{await p.goto('http://localhost:8774/firstnight.html');await p.addScriptTag({content:fs.readFileSync(path.join(__dirname,'fake_elm.js'),'utf8')});await p.evaluate(([ek,s])=>{window.__ek=ek;window.__fnScale=s;window.__fakeElm()},[ek,scale]);await p.evaluate(truck)};
const go=p=>p.click('#goBtn');
const phase=(p,id,ms=40000)=>p.waitForFunction(id=>window.__fn.S.phase===id&&window.__fn.S.running,id,{timeout:ms}).then(()=>true,()=>false);
const jobs=(p,ids,ms=60000)=>p.waitForFunction(ids=>ids.every(i=>{const t=window.__fn.D.tests[i];return t&&(t.state==='ok'||t.state==='bad')}),ids,{timeout:ms}).then(()=>true,()=>false);
const end=async p=>{await p.click('#finBtn');return p.waitForFunction(()=>!window.__fn.S.running,null,{timeout:15000}).then(()=>true,()=>false)};
const shot=async(p,n,o)=>{if(process.env.SHOTS){await p.waitForTimeout(450);await p.screenshot({path:process.env.SHOTS+'/'+n+'.png',...o})}};
const D=p=>p.evaluate(()=>window.__fn.export());const set=(p,o)=>p.evaluate(o=>Object.assign(__T,o),o);
const main=async()=>{const p=await open({});await shot(p,'1');await go(p);
 await p.waitForFunction(()=>window.__fn.D.rest,null,{timeout:20000}).catch(()=>{});let d=await D(p);ok(d.rest===12.4&&!d.samples.length,'key off: battery at rest measured');
 await set(p,{key:1});ok(await phase(p,'key'),'key on noticed by itself');ok(await jobs(p,['sup','all','codes']),'key-on tests run by themselves');await shot(p,'2');
 await set(p,{crank:1});await p.waitForTimeout(500);await p.evaluate(()=>{window.__dropTries=1;window.__fakeDrop();__T.crank=0;__T.run=1});
 ok(await phase(p,'warm'),'engine start noticed by itself, after the scanner dropped out');await p.waitForFunction(()=>window.__fn.D.tests.m6&&window.__fn.D.tests.m6.state==='run',null,{timeout:30000}).catch(()=>{});await shot(p,'3',{fullPage:true});
 ok(await jobs(p,['m6list','m6','finds','qual','enhAll','mods','info','again']),'all parked tests finish');await p.waitForTimeout(1500);d=await D(p);await shot(p,'4');
 ok(d.starts.length===1&&d.starts[0].low<10.5&&d.marks.some(m=>m[1]==='reconnected'),'start recorded: low '+d.starts[0].low+' V');
 const st=d.starts[0].t,first=d.raw.find(r=>r[0]>st&&/^06/.test(r[2]));ok(first&&first[0]-st>2500,'first minute is sensors only (tests from '+(first&&first[0]-st)+' ms at 20x)');
 ok(d.mode06[0].recs.length===3&&d.mode06[0].recs.every(x=>x.pass)&&d.mode06[0].recs.some(x=>x.confirmed&&x.val===3),'Mode 06: 3 results, misfires read, none outside limits');
 const f=d.found.filter(x=>new Set(x.reads.map(r=>r.raw)).size>1).map(x=>x.req).join();ok(d.found.length===3&&f==='2110,2118','finds: 3 answered, movers are '+f);
 {const by={};for(const [t,k] of d.samples)if(t>st)(by[k]=by[k]||[]).push(t);const g=Object.entries(by).map(([k,v])=>[k,Math.max(...v.slice(1).map((t,i)=>t-v[i]))]).sort((a,b)=>b[1]-a[1]);ok(g[0][1]<4000,'longest gap of any sensor after the start: '+g[0])}
 await set(p,{spd:70});ok(await phase(p,'drive'),'driving noticed by itself');const n0=(await D(p)).raw.length;await p.waitForTimeout(9000);
 await p.evaluate(()=>{window.__late=2700});await p.waitForTimeout(6000);{const a=await p.evaluate(()=>[window.__fn.S.phase,window.__fn.D.samples.length,window.__fn.D.marks.filter(m=>/missed/.test(m[1])).length]);await p.waitForTimeout(700);ok(a[0]==='drive'&&a[2]<=1&&await p.evaluate(()=>window.__fn.D.samples.length)>a[1],'one late reply: the drive keeps recording ('+a+')')}
 await shot(p,'5');ok(/miles tonight/.test(await p.textContent('#p_drive .pt')),await p.textContent('#p_drive .pt'));
 d=await D(p);ok(!d.raw.slice(n0+5).some(r=>/^(06|03|07|0A)/.test(r[2]))&&d.miles>3,'no code or self-test reads while driving; '+d.miles.toFixed(1)+' miles');
 await set(p,{spd:0});ok(await phase(p,'cool'),'parked again noticed by itself');ok(await jobs(p,['codesC','m6C','againC']),'last tests run');await shot(p,'6',{fullPage:true});
 ok(/climbed/.test((await D(p)).summary.find(x=>/7E0 21 18/.test(x))),(await D(p)).summary.find(x=>/7E0 21 18/.test(x)));
 await set(p,{run:0});ok(await phase(p,'key'),'engine off noticed');await set(p,{key:0});ok(await phase(p,'off'),'key off noticed');
 ok(await end(p),'Finish');const [f2]=await Promise.all([p.waitForEvent('download'),p.click('#dlBtn')]);const j=JSON.parse(fs.readFileSync(await f2.path()));ok(/first-night/.test(f2.suggestedFilename())&&j.samples.length>1000&&j.summary.length>5,'one download, '+j.samples.length+' readings');
 ok(await p.isVisible('#newBtn2'),'after a download: Start a new recording is right there');await p.click('#newBtn2');await p.waitForFunction(()=>!window.__fn.D.samples.length,null,{timeout:4000}).catch(()=>{});await set(p,{key:1,run:1});await go(p);ok(await phase(p,'warm')&&await p.evaluate(()=>document.querySelectorAll('#old button').length)===1,'and it records again, old one kept');await end(p);
 const tx=await p.evaluate(()=>window.__elmTx);ok(!tx.some(x=>/^(04|08|0902|ATPP|14|2E|31|27|10)/i.test(x.trim())),'nothing clears codes, writes, runs Mode 08 or asks for the VIN ('+tx.length+' commands)');ok(!p.errs.length,'no page errors '+p.errs.join(' | '))};
const early=async()=>{const p=await open({});await set(p,{key:1});await go(p);await phase(p,'key');await set(p,{run:1});ok(await phase(p,'warm'),'started early: moves on at once');ok(await jobs(p,['sup','all','codes']),'started early: key-on tests finish later');
 await p.waitForFunction(()=>window.__fn.D.tests.finds&&window.__fn.D.tests.finds.state==='run',null,{timeout:40000}).catch(()=>{});await set(p,{spd:40});await phase(p,'drive',8000);ok(await p.waitForFunction(()=>window.__fn.D.tests.finds.state==='wait',null,{timeout:3000}).then(()=>true,()=>false),'drove off mid-test: the test waits');
 await end(p);const n=(await D(p)).samples.length;await load(p,{});await p.waitForFunction(()=>window.__fn.D.samples.length,null,{timeout:5000}).catch(()=>{});ok((await D(p)).samples.length===n,'recording survives a reload');
 await set(p,{key:1,run:1});await p.evaluate(()=>{window.__fn.D.start-=3*3600e3});await go(p);ok(await phase(p,'warm'),'connects with the engine already running');await p.waitForTimeout(800);
 const s=await p.evaluate(()=>[document.querySelectorAll('#old button').length,window.__fn.D.samples.length]);ok(s[0]===1&&s[1]<n+50,'a later outing starts a new recording, the old one is kept');
 await end(p);const [f]=await Promise.all([p.waitForEvent('download'),p.click('#old button')]);ok(JSON.parse(fs.readFileSync(await f.path())).samples.length===n,'old recording downloads complete');ok(!p.errs.length,'no page errors '+p.errs.join(' | '))};
// Away from the page while driving: once with readings still arriving, once with the page frozen by the phone. Then a restart mid-drive.
const away=async()=>{const p=await open({});await set(p,{key:1,run:1,spd:50});await go(p);await phase(p,'drive');await p.waitForTimeout(700);
 const vis=h=>p.evaluate(h=>{Object.defineProperty(document,'hidden',{value:h,configurable:true});document.dispatchEvent(new Event('visibilitychange'))},h);
 ok(/Readings are arriving/.test(await p.textContent('#health')),'status: '+await p.textContent('#health'));
 await vis(true);await p.waitForTimeout(3500);await vis(false);await p.waitForTimeout(100);ok(/kept recording the whole time/.test(await p.textContent('#away')),await p.textContent('#away'));
 await vis(true);await p.evaluate(()=>{const t=Date.now();while(Date.now()-t<7000);});await vis(false);await p.waitForTimeout(100);ok(/No readings for 0:0[67]/.test(await p.textContent('#away')),await p.textContent('#away'));
 await p.waitForTimeout(1500);await shot(p,'8');const n=(await D(p)).samples.length,links=await p.evaluate(()=>window.__elmTx.filter(x=>x==='ATD').length);await p.click('#newBtn');await p.waitForFunction(n=>window.__fn.D.samples.length>5&&window.__fn.D.samples.length<n,n,{timeout:8000}).catch(()=>{});await p.waitForTimeout(500);
 const s=await p.evaluate(()=>[window.__fn.S.phase,window.__fn.D.samples.length,document.querySelectorAll('#old button').length,window.__elmTx.filter(x=>x==='ATD').length]);ok(s[0]==='drive'&&s[1]>5&&s[1]<n&&s[2]===1&&s[3]===links,'new recording mid-drive, still connected, old one kept ('+s+')');
 await p.evaluate(()=>{window.__dropTries=1e6;window.__fakeDrop()});await p.waitForTimeout(900);ok(/disconnected/.test(await p.textContent('#health'))&&await p.isVisible('#relinkBtn'),'status: '+await p.textContent('#health')+', and a button to pick it again');
 await p.evaluate(()=>{window.__dropTries=0});await p.waitForFunction(()=>/Readings are arriving/.test(document.getElementById('health').textContent)&&document.getElementById('relinkBtn').hidden,null,{timeout:9000}).catch(()=>{});ok(/Readings are arriving/.test(await p.textContent('#health'))&&!await p.isVisible('#relinkBtn'),'and back to recording by itself');
 await end(p);ok(!p.errs.length,'no page errors '+p.errs.join(' | '))};
const poor=async()=>{const p=await open({clone:1});
 // tonight's v2 recording, as it is stored on Ken's phone
 await p.evaluate(()=>new Promise(ok=>{const r=indexedDB.open('dakFirstNight',1);r.onsuccess=()=>{const t=r.result.transaction('s','readwrite');t.objectStore('s').put({page:'DakotaScan first night',ver:'firstnight-2',start:Date.now()-2e6,step:4,status:{s1:'done'},samples:[[1990000,'rpm',800],[1990100,'ect',150]],raw:[],feed:[[Date.now(),'✓','v2 line']],enh:{},marks:[],sup:['0C','42'],codes:[{t:1,stored:[],pending:[],permanent:[]}],mode06:[{t:1,recs:[]}],crankLow:10.69,startAt:67819,rest:11.91,found:[{hdr:'7E0',req:'2101',reads:[{t:1,raw:'61 01 00'}]}]},'cur');t.oncomplete=()=>{r.result.close();ok()}}}));
 await load(p,{clone:1});await p.waitForFunction(()=>window.__fn.D.samples.length===2,null,{timeout:5000}).catch(()=>{});let d=await D(p);ok(d.samples.length===2&&d.summary.some(x=>/10\.69/.test(x)),'v2 recording opens in v3');
 await set(p,{key:1,run:1});await go(p);ok(await phase(p,'warm'),'poor clone: connects');await p.waitForTimeout(3000);d=await D(p);ok(d.samples.length>30&&d.samples[0][2]===800,'poor clone: adds to the v2 recording');ok(await end(p),'poor clone: finish');ok(!p.errs.length,'no page errors '+p.errs.join(' | '))};
await Promise.all([main(),early(),poor(),away()].map(x=>x.catch(e=>ok(false,'crashed: '+e.message.slice(0,300)))));
console.log(fails?'FAILED '+fails:'ALL PASSED');await b.close();srv.close()})();
