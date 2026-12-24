// First night page (firstnight.html) against fake_elm.js with a simulated truck: cold start with the scanner dropping out while
// cranking, warm-up, drive, cool down, download. Then a weak battery, a poor clone, and picking up after a page reload.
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
  if(q==='2118'&&to==='7E1'){const r=Math.round((T.tcm+40)*64);return [['7E9',[0x61,0x18,r>>8,r&255,4]]]}
  if(q==='2130'&&to==='7E1')return [['7E9',[0x61,0x30,Math.round(T.tcm),1]]];if(q==='22B011'&&to==='7E0')return [['7E8',[0x62,0xb0,0x11,5]]];if(b[0]===0x21&&to==='7E0')return [['7E8',[0x7f,0x21,0x11]]];
  if(q==='2201AE'&&to==='7E0')return [['7E8',[0x62,1,0xae,T.run?7:0]]];
  if(b[0]===0x22||b[0]===0x21)return [[to==='7E1'?'7E9':'7E8',[0x7f,b[0],0x31]]];
  return null}};
(async()=>{const b=await chromium.launch();
const open=async(ek,scale=20)=>{const c=await b.newContext({viewport:{width:412,height:900},acceptDownloads:true}),p=await c.newPage();p.errs=[];p.on('pageerror',e=>p.errs.push(e.message));await p.route('**/fonts.g*/**',r=>r.abort());await load(p,ek,scale);return p};
const load=async(p,ek,scale=20)=>{await p.goto('http://localhost:8774/firstnight.html');await p.addScriptTag({content:fs.readFileSync(path.join(__dirname,'fake_elm.js'),'utf8')});await p.evaluate(([ek,s])=>{window.__ek=ek;window.__fnScale=s;window.__fakeElm()},[ek,scale]);await p.evaluate(truck)};
const now=p=>p.evaluate(()=>[...document.querySelectorAll('.step.now')].map(e=>e.id).join());
const go=(p,i)=>p.click(`[data-go="${i}"]`);const done=(p,id,ms=90000)=>p.waitForFunction(id=>window.__fn.D.status[id]==='done'&&!window.__fn.S.running,id,{timeout:ms}).then(()=>true,()=>false);
const shot=(p,n)=>process.env.SHOTS&&p.screenshot({path:process.env.SHOTS+'/'+n+'.png'});
const D=p=>p.evaluate(()=>window.__fn.export());
const main=async()=>{const p=await open({});
 ok(await now(p)==='c_connect','starts with Connect lit up');await shot(p,'1');
 await go(p,0);ok(await done(p,'connect'),'connects with the key off');let d=await D(p);ok(d.rest===12.4&&await now(p)==='c_s1','rest voltage saved, Step 1 lights up');
 await p.evaluate(()=>{__T.key=1});await go(p,1);await p.waitForFunction(()=>window.__fn.S.prog>.3);await shot(p,'2');ok(await done(p,'s1'),'Step 1 finishes');
 d=await D(p);ok(/real ELM327/.test(d.adapter.verdict)&&d.codes.length===1&&d.enh.tt_7e1_2118.length===1&&d.modules.join()==='7E0,7E1','Step 1: adapter check, codes, trans temp try, other computers');
 ok(await p.evaluate(()=>window.__fn.S.multi),'grouped reads on after the check');ok(await now(p)==='c_s2','Step 2 lights up');
 await go(p,2);await p.waitForSelector('#shout:not([hidden])');await p.waitForTimeout(500);await shot(p,'3');ok(/START THE TRUCK/.test(await p.textContent('#shout')),'says START THE TRUCK NOW');
 await p.evaluate(()=>{__T.crank=1});await p.waitForTimeout(400);await p.evaluate(()=>{window.__dropTries=1;window.__fakeDrop();__T.crank=0;__T.run=1});
 await p.waitForFunction(()=>window.__fn.D.startAt,null,{timeout:20000}).catch(()=>{});await p.waitForTimeout(3000);await shot(p,'4');
 ok(await done(p,'s2'),'Step 2 finishes by itself after a dropout while cranking');d=await D(p);
 ok(d.startAt&&d.crankLow<10.5&&d.marks.some(m=>m[1]==='reconnected'),'start recorded: low '+d.crankLow+' V, reconnected by itself');
 ok(d.enh.tt_7e1_2118.length>=4&&/climbed/.test(d.summary.find(x=>/7E1 21 18/.test(x))),d.summary.find(x=>/7E1 21 18/.test(x)));
 ok(/raw changed/.test(d.summary.find(x=>/01 AE/.test(x))),d.summary.find(x=>/01 AE/.test(x)));
 ok(d.mode06&&d.mode06[0].recs.some(x=>x.confirmed&&x.val===3),'Mode 06 misfire counts read');
 ok(d.found&&d.found.length===4&&d.found.filter(x=>new Set(x.reads.map(r=>r.raw)).size>1).map(x=>x.req).join()==='2118,2130','search: 4 found, the two that moved are the transmission ones; '+JSON.stringify((d.found||[]).map(x=>x.req+'x'+x.reads.length)));
 const ts=d.samples.filter(s=>s[1]==='rpm').map(s=>s[0]).filter(t=>t>d.startAt);const gap=Math.max(...ts.slice(1).map((t,i)=>t-ts[i]));ok(gap<4000,'longest RPM gap after the start '+gap+' ms');
 ok(await now(p)==='c_drive','offers the drive');await shot(p,'5');await go(p,3);await p.evaluate(()=>{__T.spd=70});await p.waitForFunction(()=>window.__fn.D.longDrive,null,{timeout:60000}).catch(()=>{});
 await p.evaluate(()=>{window.__late=2700});await p.waitForTimeout(6000);{const a=await p.evaluate(()=>[window.__fn.S.running,window.__fn.D.samples.length,window.__fn.D.marks.filter(m=>/missed/.test(m[1])).length]);await p.waitForTimeout(700);ok(a[0]==='drive'&&a[2]===1&&await p.evaluate(()=>window.__fn.D.samples.length)>a[1],'one late reply: the drive keeps recording ('+a+')')}
 d=await D(p);ok(d.longDrive&&!d.mode06[1]&&d.codes.length===2&&!d.raw.some(r=>r[0]>d.marks.find(m=>m[1]==='start: Drive (optional)')[0]&&r[2]==='2101'),'long enough drive noticed; no code or Mode 06 reads while driving');
 await p.evaluate(()=>{__T.spd=0});await p.click('[data-fin="3"]');ok(await done(p,'drive'),'drive ends on Finish');ok(await now(p)==='c_cool','offers the cool down');
 await go(p,4);ok(await done(p,'cool'),'cool down finishes');await shot(p,'6');
 const [f]=await Promise.all([p.waitForEvent('download'),p.click('#dlBtn')]);const j=JSON.parse(fs.readFileSync(await f.path()));ok(/first-night/.test(f.suggestedFilename())&&j.samples.length>200&&j.summary.length>6,'one download, '+j.samples.length+' readings');
 const tx=await p.evaluate(()=>window.__elmTx);ok(!tx.some(x=>/^(04|08|0902|ATPP|14|2E|31|27|10)/i.test(x.trim())&&x.trim()!=='100'),'nothing clears codes, writes, runs Mode 08 or asks for the VIN ('+tx.length+' commands)');
 ok(!p.errs.length,'no page errors '+p.errs.join(' | '))};
const weak=async()=>{const p=await open({});await go(p,0);await done(p,'connect');await p.evaluate(()=>{__T.key=1;__T.rest=11950});await go(p,1);ok(await done(p,'s1'),'weak battery: Step 1 finishes');const d=await D(p);
 ok(!d.adapter&&d.todo.includes('qual')&&!d.enh.tt_7e1_2118,'weak battery: Step 1 cut short, the rest is saved for Step 2');
 await go(p,2);await p.waitForTimeout(500);await p.evaluate(()=>{__T.run=1});ok(await done(p,'s2')&&(await D(p)).adapter,'weak battery: the scanner check ran in Step 2');
 await p.click('[data-skip="3"]');ok(/All done/.test(await p.textContent('#nowTxt'))&&await now(p)==='dlCard','no drive: goes straight to Download');ok(!p.errs.length,'no page errors '+p.errs.join(' | '))};
const poor=async()=>{const p=await open({clone:1});await go(p,0);await done(p,'connect');await go(p,1);await p.waitForTimeout(1500);await p.evaluate(()=>{__T.key=1});ok(await done(p,'s1'),'poor clone: Step 1 waits for the key, then finishes');
 ok(await p.evaluate(()=>!window.__fn.S.multi&&window.__fn.S.base==='7DF'),'poor clone: one sensor at a time');await p.waitForTimeout(300);
 await load(p,{clone:1});await p.waitForFunction(()=>window.__fn.D.step===2,null,{timeout:5000}).catch(()=>{});ok(await now(p)==='c_connect','after a reload: Connect lights up, session kept');
 await p.evaluate(()=>{__T.key=1;__T.run=1});await go(p,0);await p.waitForFunction(()=>!window.__fn.S.running&&document.querySelector('.step.now').id==='c_s2',null,{timeout:20000}).catch(()=>{});ok(await now(p)==='c_s2','then carries on at Step 2');
 await go(p,2);await p.waitForTimeout(3000);await p.click('[data-fin="2"]');ok(await done(p,'s2',20000),'Finish ends Step 2 early');ok((await D(p)).samples.length>30,'sensors recorded');ok(!p.errs.length,'no page errors '+p.errs.join(' | '))};
const jump=async()=>{const p=await open({});await go(p,0);await done(p,'connect');await p.click('[data-jump="1"]');ok(await now(p)==='c_drive','Skip to the drive: Drive lights up right after Connect');await shot(p,'7');
 await p.evaluate(()=>{__T.key=1;__T.run=1;__T.spd=60});await p.click('[data-go="3"]');await p.waitForTimeout(2500);ok(await p.evaluate(()=>window.__fn.S.running==='drive'&&window.__fn.D.samples.length>50),'drive records without Step 1 or 2');
 await p.waitForTimeout(500);const n=await p.evaluate(async()=>{window.__fn.S.finish=true;return window.__fn.D.samples.length});ok(await done(p,'drive'),'drive finishes');
 await load(p,{});await p.waitForFunction(()=>window.__fn.D.step===4,null,{timeout:5000}).catch(()=>{});ok((await D(p)).samples.length>=n,'saved drive survives a reload');ok(!p.errs.length,'no page errors '+p.errs.join(' | '))};
await Promise.all([main(),weak(),poor(),jump()].map(x=>x.catch(e=>ok(false,'crashed: '+e.message.slice(0,300)))));
console.log(fails?'FAILED '+fails:'ALL PASSED');await b.close();srv.close()})();
