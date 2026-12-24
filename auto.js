// Automatic trip: works out from the live sensors what the truck is doing (key on, engine running, driving, parked again) and runs the
// matching tests by itself. Pre-drive tests when parked, sensors only while driving, post-drive tests after parking. Every part can also
// be started or skipped by hand. Sensors keep reading between the steps of every test, and a test gives up its turn when the truck moves.
// Read-only: nothing here clears codes, writes, or runs Mode 08.
(()=>{
const {st,ls,loc,esc,job,log,toast,tl,tracked,reqLog,recStart,recStop,readCodes,readCodesInn,TT,ttRead,alertDone,K}=window.APP;
const O=window.OBD,$=id=>document.getElementById(id);
const clk=()=>performance.now()*(window.__autoScale||1);           // tests run the schedule faster with this
const wait=ms=>new Promise(r=>setTimeout(r,ms/(window.__autoScale||1)));
const hx=n=>n.toString(16).toUpperCase().padStart(2,'0'),f2=v=>v==null?'–':v.toFixed(2);
const MIN=60000,PARKED=45000,LEG=.2;                                // stopped this long counts as parked; a drive is at least this many miles
// Service 21 ids the engine computer answered on Dec 23 2026. The 69 MOVED ones changed between a cold and a hot engine. Most are not identified yet.
// 21 26 (start of the VIN) and 21 E1 (looks like the computer's serial number) also answer. They are left out on purpose: they are private.
// KEY ones matter for the gear. 21 10: engine RPM, turbine speed and probably output speed (2 bytes each, raw rpm). 21 72: trans temp and pressures.
const FOUND='01 02 03 04 05 06 07 08 09 0A 0B 0C 0D 0E 0F 10 11 12 13 14 15 16 17 18 19 1A 1D 1E 1F 20 22 23 25 27 2B 2C 2D 2E 2F 30 31 32 35 36 37 38 39 3A 3B 3C 3D 3F 42 43 44 45 46 47 48 49 4A 4B 4C 4D 4E 4F 50 51 52 53 54 55 56 57 58 59 5A 5B 5C 5D 5E 5F 60 61 64 66 67 6C 6D 6E 6F 70 71 72 75 77 79 7B E0 E5 EA'.split(' ').map(x=>'21'+x);
const MOVED='01 02 03 04 05 06 07 08 09 0A 0B 0C 0D 0E 0F 10 11 13 17 18 1A 1D 20 27 2C 2D 2F 3A 3B 3C 3D 42 43 44 45 46 47 48 49 4A 4B 4C 4D 4F 50 52 53 54 55 56 57 58 59 5A 5B 5F 60 61 64 66 6D 6E 6F 70 71 72 79 7B EA'.split(' ').map(x=>'21'+x);

const KEY='10 17 43 44 45 46 53 13 42 2C 0F'.split(' ').map(x=>'21'+x);
// Replies can come back longer or shorter from one version of the page to the next, so compare only the part both have.
const moved=x=>{const r=x.reads.map(r=>r.raw),n=Math.min(...r.map(s=>s.length));return new Set(r.map(s=>s.slice(0,n))).size>1};

const elm=()=>!!(st.elm&&st.elm.live);
const A=window.AUTO={hold:false,phase:'off',since:0,recId:0,running:null,force:null,skipPre:false,leg:0,low:null,sawOff:false,engineAt:0,lastMove:0,away:null,
 // On by default with an ELM327 adapter. The Maddox is slower and shares one stream with its tests, so there it is opt-in.
 want(){return !st.demo&&ls.get(elm()?'dakAuto':'dakAutoInn',elm())},
 async connected(){A.hold=false;A.phase='off';A.runs=A.stops=0;A.sawOff=false;A.engineAt=0;A.force=null;$('autoOn').checked=A.want();if((A.want()||st.wantRec)&&!st.rec&&!st.demo)await recStart();draw()},
 lines};
const trip=()=>st.rec&&st.rec.trip;
const fresh=(k,ms=10000)=>Date.now()-(st.ts[k]||0)<ms?st.vals[k]:null;
const mark=note=>{if(st.rec)(st.rec.marks=st.rec.marks||[]).push({t:Date.now(),note})};
class Later extends Error{}

// ---------- the tests ----------
// Between the steps of a long test: let the sensors read for a moment, and stop here if the truck has moved on.
async function breathe(ctx,ms=700){await O.sleep(ms);check(ctx)}
function check(ctx){if(st.elm!==ctx.e||st.rec!==ctx.rec||st.elm.down||st.keyOff)throw new Later('connection');if(ctx.cancel)throw new Later('skipped');if(!ctx.any&&(fresh('spd',6000)||0)>3)throw new Later('moving')}
async function peek(req){const b=O.isoTpBytes(await st.elm.send(req,3000));
 return b[0]===parseInt(req.slice(0,2),16)+0x40&&b[1]===parseInt(req.slice(2,4),16)?b:null}
const hexs=b=>b.map(hx).join(' ');
async function readFinds(ctx,list){const T=ctx.rec.trip;T.found=T.found||[];let n=0;
 for(let i=0;i<list.length;i+=4){ctx.say(`${i} of ${list.length}`);
  await job(async()=>{for(const req of list.slice(i,i+4)){let b=null;try{b=await peek(req)}catch(x){if(st.elm.down)throw new Later('connection')}
   if(b){n++;let x=T.found.find(x=>x.req===req);if(!x)T.found.push(x={req,reads:[]});x.reads.push({t:Date.now()-ctx.rec.start,raw:hexs(b),rpm:fresh('rpm'),ect:st.vals.ect??null,spd:fresh('spd')})}}},'extra readings','7E0');
  await breathe(ctx)}
 if(!n)throw new Error('none of them answered');
 const ch=T.found.filter(moved).length;return `${n} of ${list.length} answered, ${ch} have changed so far. Their meaning is still unknown`}
// Every self-test group the engine computer lists, a few at a time.
async function mode06(ctx){const e=st.elm,ids=[],recs=[],cut=[],raw=[];
 await job(async()=>{for(let b=0;b<=0xE0;b+=0x20){const l=O.isoTpBytes(await e.send('06'+hx(b),4000));if(l[0]!==0x46||l[1]!==b||l.length<6)break;
  const bits=l[2]*2**24+l[3]*65536+l[4]*256+l[5];for(let i=0;i<32;i++)if(Math.floor(bits/2**(31-i))%2)ids.push(b+1+i);if(!ids.includes(b+0x20))break}},'Mode 06','7E0');
 let m=ids.filter(x=>x%0x20);if(!m.length)m=[0xa1,0xa2,0xa3,0xa4,0xa5,0xa6,0xa7,0xa8,0xa9];
 for(let i=0;i<m.length;i+=3){await breathe(ctx);ctx.say(`${i} of ${m.length}`);
  await job(async()=>{for(const id of m.slice(i,i+3)){const l=await e.send('06'+hx(id),4000),r=O.mode06Reply(O.isoTpBytes(l),id);raw.push(hx(id)+': '+l.join(' '));recs.push(...r.recs);if(r.cut)cut.push(id)}},'Mode 06','7E0')}
 if(!recs.length)throw new Error('no results in the standard format');
 (ctx.rec.trip.mode06=ctx.rec.trip.mode06||[]).push({t:Date.now()-ctx.rec.start,recs,cut:cut.map(hx)});
 const mis=recs.filter(x=>x.confirmed),bad=recs.filter(x=>x.pass===false),hit=mis.filter(x=>x.val);
 const text=(mis.length?'Misfire counts: '+(hit.length?hit.map(x=>`cylinder ${x.mid-0xa1}: ${x.val}`).join(', ')+', the rest 0':'0 on all '+new Set(mis.map(x=>x.mid)).size+' cylinders that answered')+'. ':'No misfire counts came back. ')+
  `${recs.length} self-test results, ${bad.length?bad.length+' OUTSIDE LIMITS: '+[...new Set(bad.map(x=>O.MID_NAME(x.mid)))].join(', '):'none outside limits'}`+(cut.length?`. The scanner cut off part of ${cut.length} long answer${cut.length>1?'s':''}`:'');
 recs.forEach(x=>tl(`Mode 06 ${O.MID_NAME(x.mid)} (MID ${hx(x.mid)} TID ${hx(x.tid)}): ${x.pass===null?'unknown unit':`${x.scaled} ${x.unit} (limits ${x.smin} to ${x.smax}) ${x.pass?'pass':'OUTSIDE LIMITS'}`} [raw ${x.raw}]`));
 ls.set('dakM06',{at:Date.now(),answered:1,text,raw:raw.join(' | ')});$('m06Txt').textContent=text;
 reqLog({what:'Mode 06 (all self-tests)',addr:'7E0',req:'06 xx',ok:true,raw:raw.join(' | ').slice(0,1500),formula:'SAE J1979 Mode 06 records'});return text}
async function codes(ctx){
 if(elm()){if(!await readCodes(true))throw new Error('the engine computer did not answer')}
 else{while(st.scanning)await breathe(ctx,1000);if(!st.codes||Date.now()-st.codes.at>5*MIN)await readCodesInn(true,false)}
 const c=st.codes;if(!c)throw new Error('no answer');if(elm()&&c.missed&&c.missed.length===3)throw new Error('no answer');
 (ctx.rec.trip.codes=ctx.rec.trip.codes||[]).push({t:Date.now()-ctx.rec.start,stored:c.stored,pending:c.pending,permanent:c.perm});
 const all=c.items?c.items.map(i=>i.d):[...new Set([...c.stored,...c.pending,...c.perm])];
 return (all.length?all.join(', '):c.items?'No codes':'No engine codes')+(st.mon?`, check engine light ${st.mon.mil?'ON':'off'}`:'')}
async function keyVolts(ctx){if(!(fresh('rpm')<100))throw new Later('engine running');await breathe(ctx,3000);const v=fresh('volt',4000);if(v==null)throw new Error('no voltage reading');
 ctx.rec.trip.keyOn=+v.toFixed(2);return `${f2(v)} V with the key on`+(v<11.8?'. Low: the battery has drained':v<12.2?'. A little low':'')}
// Nothing extra is asked: this looks at 45 seconds of the normal recording.
async function idle(ctx){const t0=Date.now()-ctx.rec.start,end=clk()+45000;
 while(clk()<end){const r=fresh('rpm');if(r!=null&&r<300)throw new Error('the engine is off, so there is no idle to check');ctx.say(Math.max(0,Math.ceil((end-clk())/1000))+' s left, foot off the gas');await breathe(ctx,300)}
 const s=k=>ctx.rec.samples.filter(x=>x[1]===k&&x[0]>=t0).map(x=>x[2]).sort((a,b)=>a-b),r=s('rpm'),v=s('volt');if(r.length<10)throw new Error('not enough RPM readings');
 const med=r[r.length>>1];return `about ${Math.round(med)} rpm, ${Math.round(r[0])} to ${Math.round(r[r.length-1])}`+(v.length?`, ${f2(v[v.length>>1])} V`:'')+`, from ${r.length} readings`}
async function tt(ctx){await ttRead(true);if(!(TT.at&&Date.now()-TT.at<20000))throw new Error(TT.msg||'no answer');return `${TT.f.toFixed(0)} °F${st.vals.ect!=null?', coolant '+Math.round(st.vals.ect)+' °F':''}`}
const ITEMS={
 volts:['Battery, key on',keyVolts],codes:['Trouble codes',codes],m6:['Misfire counts and self-tests',mode06,1],finds:['Unknown readings that move',c=>readFinds(c,MOVED),1],
 idleP:['Idle check',idle],codesP:['Trouble codes',codes],m6P:['Misfire counts and self-tests',mode06,1],ttP:['Transmission temp, hot',tt],findsP:['All 101 unknown readings, hot',c=>readFinds(c,FOUND),1]};
const LIST={pre:['volts','codes','m6','finds'],post:['codesP','ttP','m6P','idleP','findsP']};
const list=p=>LIST[p].filter(id=>elm()||!st.elm&&(!st.rec||!st.rec.trip||st.rec.trip.elm)||!ITEMS[id][2]);
const res=id=>trip()&&trip().tests[id],done=id=>{const r=res(id);return !!r&&['ok','bad','skip'].includes(r.state)};
const left=p=>trip()?list(p).filter(id=>!done(id)):[];
function put(T,id,state,text){T.tests[id]={name:ITEMS[id][0],state,text:text||'',at:Date.now(),tries:(T.tests[id]&&T.tests[id].tries||0)+(state==='run'?1:0)}}
async function item(id){
 const rec=st.rec,T=rec.trip,ctx={e:st.elm,rec,say:t=>{if(T.tests[id])T.tests[id].text=t;draw()}};A.running={id,ctx};put(T,id,'run');draw();
 try{const r=await ITEMS[id][1](ctx);check({...ctx,any:true,cancel:false});put(T,id,'ok',r);tl(ITEMS[id][0]+': '+r)}
 catch(e){const off=st.elm!==ctx.e||st.elm&&(st.elm.down||st.keyOff);
  if(e instanceof Later&&e.message==='engine running')put(T,id,'skip','the engine was already running');
  else if(T.tests[id].state==='skip'){}
  else if((e instanceof Later||off)&&T.tests[id].tries<4)put(T,id,'wait','paused, will finish later');
  else{put(T,id,'bad',e instanceof Later?'interrupted 4 times':e.message);tl(ITEMS[id][0]+': No: '+e.message)}}
 A.running=null;A.last=clk();draw()}

// ---------- what is the truck doing? ----------
const NAMES={off:'Waiting for the truck',pre:'Key on, engine off',warm:'Engine running, parked',drive:'Driving',post:'Parked after the drive'};
function enter(p){if(A.phase===p)return;const was=A.phase;A.phase=p;A.since=clk();mark('Trip: '+NAMES[p]);log('Trip: '+NAMES[p]);
 if(p==='drive'){A.leg=0;A.force=null;A.parkHits=0;A.inGear=false;const T=trip();if(T&&was!=='post')T.drove=true}
 if(p==='post'){const T=trip();A.told=false;if(T){if(T.postRuns)for(const id of LIST.post)if(done(id)){(T.earlier=T.earlier||[]).push({id,...T.tests[id]});delete T.tests[id]}T.postRuns=(T.postRuns||0)+1}}}
function follow(){
 const r0=st.rec;if(r0&&r0.id!==A.recId){A.recId=r0.id;r0.trip={elm:elm(),started:Date.now(),tests:{},starts:[],miles:0,found:[],restPlug:st.restPlug&&Date.now()-st.restPlug.at<10*MIN?+st.restPlug.v.toFixed(2):null};A.skipPre=false;A.force=null;A.told=false;A.done=false}
 if(!st.elm||st.demo){if(A.phase!=='off'&&!st.relinking)A.phase='off';return}
 const c=clk(),T=trip(),r=fresh('rpm'),rt=st.ts.rpm;
 if(st.keyOff){A.offAt=A.offAt||c;if(A.phase!=='off')enter('off');
  // Key off after a drive: the trip is over. Save it by itself, at once if the tests finished, otherwise after 3 minutes in case the key comes back.
  if(T&&T.drove&&!A.running&&c-A.offAt>(left('post').length?3*MIN:10000)&&ls.get('dakAuto',true)){A.over=true;log('Key off after the drive. Saving the recording.');recStop();alertDone(true,'Trip saved. Download it, then unplug the scanner.')}
  return}
 A.offAt=0;
 if(A.over&&!st.rec&&r!=null&&!A.hold&&A.want()){A.over=false;recStart();return}
 if(r==null)return;
 if(A.phase==='off'||A.phase==='pre'||r===0){const v=fresh('volt',2000);if(v!=null&&!(A.runs>=2))A.low=Math.min(A.low??99,v)}
 if(rt!==A.rt){A.rt=rt;A.runs=r>400?(A.runs||0)+1:0;A.stops=r===0?(A.stops||0)+1:0;
  if(A.runs===2){if(A.sawOff&&T){T.starts.push({t:Date.now()-st.rec.start,low:A.low});log(`Engine started. Lowest voltage caught: ${f2(A.low)} V`)}A.sawOff=false;A.engineAt=c;A.low=null}
  if(A.stops===3){A.sawOff=true;A.low=null}}
 const v=fresh('spd',8000),dt=Math.min(5000,c-(A.tick||c));A.tick=c;
 if(v!=null&&r>400){A.leg+=v*dt/3600000;if(T)T.miles+=v*dt/3600000}
 if(v>3&&r>400){A.lastMove=c;if(A.phase!=='drive')enter('drive');return}
 if(A.phase==='drive'){
  if(A.manualDrive&&r>400){if(v===0&&!A.lastMove)A.lastMove=c}
  const off=A.stops>=3,still=v===0&&!A.inGear&&c-A.lastMove>(A.parkHits>=2?0:PARKED);
  if(off||still){A.manualDrive=false;enter(A.leg>=LEG||T&&T.miles>=LEG&&T.drove&&A.leg>.02?'post':off?'pre':'warm')}
  return}
 if(A.phase==='post')return;
 if(A.stops>=3)enter('pre');else if(A.runs>=2)enter('warm')}
// Which list is due right now, if any.
function due(){
 if(G||snapping||!trip()||!st.elm||st.elm.down||st.keyOff||st.busy||st.scanning||st.pause||(fresh('spd',8000)||0)>3)return null;const c=clk();
 if(A.force)return left(A.force).length?A.force:(A.force=null);
 if(!A.want()||c-(A.last||0)<1500)return null;
 if(A.phase==='post')return left('post').length?'post':null;
 if(A.skipPre)return null;
 const low=A.phase==='pre'&&((fresh('volt')??99)<11.7||c-A.since>5*MIN);
 // After a start the first minute is sensors only: that is when they show the most.
 if(A.phase==='pre'&&!low&&c-A.since>3000||A.phase==='warm'&&c-Math.max(A.engineAt,A.since-MIN)>MIN)return left('pre').length?'pre':null;
 return null}
setInterval(()=>{try{follow();if(!A.running){const p=due();if(p){A.list=p;item(left(p)[0])}}
 const T=trip();if(T&&!A.done&&T.postRuns&&!left('post').length&&A.phase==='post'){A.done=true;alertDone(true,'Post-drive tests are done. Turn the truck off whenever you like.')}if(A.phase==='drive')A.done=false;
 parkWatch();driveFinds()}catch(e){console.error(e)}},250);
setInterval(draw,700);

// ---------- by hand ----------
const moving=()=>(fresh('spd',8000)||0)>3;
async function needRec(){if(!st.elm){toast('Connect first');return false}if(!st.rec){A.hold=false;await recStart();follow()}return !!trip()}
async function startPre(){if(moving()){toast('The truck is moving. These tests run parked.');return}if(!await needRec())return;
 for(const id of LIST.pre)if(done(id))delete trip().tests[id];A.skipPre=false;A.force='pre';draw()}
async function startDrive(){if(!await needRec())return;skip('pre');A.force=null;A.manualDrive=true;A.lastMove=clk();enter('drive');toast('Recording the drive. Sensors and trans temp only.');draw()}
async function startPost(){if(moving()){toast('Still moving. Tap this once you are parked.');return}if(!await needRec())return;
 if(A.running&&A.list==='pre')A.running.ctx.cancel=true;A.manualDrive=false;if(A.phase==='post'){for(const id of LIST.post)if(done(id))delete trip().tests[id]}else enter('post');A.force='post';draw()}
function skip(p){const T=trip();if(!T)return;if(A.running&&LIST[p].includes(A.running.id)){A.running.ctx.cancel=true;put(T,A.running.id,'skip','skipped')}
 for(const id of list(p))if(!done(id))put(T,id,'skip','skipped');if(p==='pre')A.skipPre=true;if(A.force===p)A.force=null;draw()}
$('autoCard').addEventListener('click',e=>{const b=e.target.closest('[data-au]');if(!b)return;({pre:startPre,drive:startDrive,post:startPost,skpre:()=>skip('pre'),skpost:()=>skip('post')})[b.dataset.au]()});
$('autoOn').addEventListener('change',e=>{ls.set(st.elm&&!elm()?'dakAutoInn':'dakAuto',e.target.checked);if(e.target.checked&&st.elm&&!st.rec&&!st.demo){A.hold=false;recStart()}draw()});
$('autoOn').checked=ls.get('dakAuto',true);

// ---------- screen ----------
const ICON={ok:'✓',bad:'✗',run:'⏳',wait:'…',skip:'–'};
function rows(p){return list(p).map(id=>{const r=res(id);return `<div class="aut ${r?r.state:''}"><i>${r?ICON[r.state]:'○'}</i><span><b>${esc(ITEMS[id][0])}</b>${r&&r.text?' '+esc(r.text):''}</span></div>`}).join('')}
const mmss=ms=>`${Math.floor(ms/60000)}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}`;
function now(){
 if(!st.elm)return st.waitKey?'Scanner connected. Turn the key to ON for the pre-drive tests, or just start the truck and go.':st.busy?'Connecting…':'Connect any time: key off, key on, or engine running. It works out the rest.';
 if(st.demo)return 'Not used with the demo truck.';if(st.relinking)return 'The scanner dropped out. Reconnecting by itself.';
 if(!st.rec)return A.over?'Trip saved below.':'Not recording. Tap Start recording, or start a part below.';
 if(A.running)return 'Testing: '+ITEMS[A.running.id][0]+'. Sensors keep recording in between.';const c=clk();
 if(st.keyOff)return left('post').length&&trip()&&trip().drove?'Key off. Turn it back ON to finish the post-drive tests, or tap Stop to save.':'Waiting for the key.';
 if(A.phase==='pre')return (fresh('volt')??99)<11.7||c-A.since>5*MIN?'Start the truck or turn the key off, so the battery does not drain.':left('pre').length&&!A.skipPre?'Pre-drive tests are starting. You can start the truck any time.':'Pre-drive tests are done. Start the truck whenever you like.';
 if(A.phase==='warm')return left('pre').length&&!A.skipPre&&A.want()?(c-A.engineAt<MIN?'Recording the start, sensors only for the first minute. Drive off any time.':'Next test in a moment. Drive off any time.'):'Ready. Drive whenever you like.';
 if(A.phase==='drive'){const s=c-A.lastMove;return fresh('spd')===0&&A.leg>=LEG&&s>4000&&A.want()?A.inGear?'Stopped, still in gear. The post-drive tests wait until you shift into Park.':`Stopped. Post-drive tests start in ${Math.max(0,Math.ceil((PARKED-s)/1000))} s if you stay parked, or tap Start now.`:'Recording the drive. No need to touch the phone.'}
 if(A.phase==='post')return left('post').length?'Running the post-drive tests. Leave the engine running.':'All done. Turn the truck off. It saves by itself.';
 return 'Reading the truck…'}
// Buttons and test lines are replaced only when they change, each on their own: replacing a button while a finger is on it loses the tap.
const seen={};const fill=(id,h)=>{if(seen[id]!==h){seen[id]=h;$(id).innerHTML=h}};
for(const p of ['pre','drive','post'])$('autoBody').insertAdjacentHTML('beforeend',`<div class="aup" id="au_${p}"><div class="auh"><div id="au_${p}_t"></div><div class="row" id="au_${p}_b"></div></div><div id="au_${p}_r"></div></div>`);
function draw(){
 const T=trip(),on=p=>A.phase===p||p==='pre'&&A.phase==='warm';$('autoNow').textContent=now();$('autoAway').hidden=!A.away;if(A.away)$('autoAway').textContent=A.away;
 const sec=(p,t,sub,body,btn)=>{$('au_'+p).classList.toggle('on',!!on(p));fill(`au_${p}_t`,`<b>${t}</b> <span class="sub">${sub}</span>`);fill(`au_${p}_b`,btn);fill(`au_${p}_r`,body)};
 const n=T?Object.keys(T.tests).filter(id=>LIST.pre.includes(id)&&done(id)).length:0,tts=st.rec&&st.rec.tt?st.rec.tt.filter(x=>x.f!=null):[];
 const preOpen=T&&(on('pre')||n);sec('pre','1. Pre-drive','key on or idling',preOpen?rows('pre'):'',(T&&left('pre').length&&(on('pre')||A.force==='pre')?'<button data-au="skpre">Skip</button>':'')+`<button data-au="pre">${n?'Run again':'Start now'}</button>`);
 sec('drive','2. Drive',T&&T.miles>.05?`${T.miles.toFixed(1)} miles`+(tts.length?` · trans temp ${tts[0].f.toFixed(0)} to ${tts[tts.length-1].f.toFixed(0)} °F`:''):'sensors and trans temp only','',A.phase==='drive'?'':'<button data-au="drive">Skip to the drive</button>');
 sec('post','3. Post-drive','right after you park',T&&(T.postRuns||A.force==='post')?rows('post'):'',(T&&T.postRuns&&left('post').length?'<button data-au="skpost">Skip</button>':'')+`<button data-au="post"${A.phase==='drive'?' class="pri"':''}>${T&&T.postRuns&&!left('post').length?'Run again':A.phase==='drive'?"I'm parked, start now":'Start now'}</button>`);}

// ---------- away from the page: say from the readings themselves what was recorded meanwhile ----------
let gone=0;
document.addEventListener('visibilitychange',()=>{if(document.hidden){gone=Date.now();return}const r=st.rec;if(!gone||!r||!r.samples){gone=0;return}const from=gone,to=Date.now();gone=0;if(to-from<5000)return;
 const ts=[from];for(let i=r.samples.length-1;i>=0&&r.start+r.samples[i][0]>=from;i--)ts.push(r.start+r.samples[i][0]);ts.push(to);ts.sort((a,b)=>a-b);let lost=0;for(let i=1;i<ts.length;i++)if(ts[i]-ts[i-1]>5000)lost+=ts[i]-ts[i-1];
 A.away=lost?`You were away for ${mmss(to-from)}. No readings for ${mmss(lost)} of that, and the recording shows it as a gap. Phones pause a hidden page after about a minute.`:`You were away for ${mmss(to-from)}. It kept recording the whole time.`;mark(A.away);draw()});

// ---------- guided comparisons: read all 101 unknown items in each position and list exactly what changed ----------
// key: items read five more times in each position, with RPM, speed, coolant and voltage beside them. lab: the name of each change in the result.
const idling=()=>fresh('rpm')>400?'':'Start the engine first and let it idle.',ids=s=>s.split(' ').map(x=>'21'+x);
const engOff=()=>{const r=fresh('rpm');return r==null?'No engine reading yet. Key ON, then try again in a few seconds.':r>100?'The engine must be OFF for this one. Turn it off, then the key back to ON without starting.':''};
const GUIDES={
 // Factory manual (2010 Dakota): the computer reads the shift lever through five switches whenever the key is on, so Park should show with the engine off.
 // They could be in any item, so every item is read, once per position. Lever positions 2 and 1 are left out to keep the key-on time under 3 minutes.
 lever:{name:'Shift lever test',box:'lever',key:[],off:1,ready:engOff,
  intro:'Key ON, engine OFF the whole time. Level ground, nobody in front or behind. Parking brake ON and your foot firmly on the brake the whole time.',
  steps:[['P','Leave it in PARK.'],['R','Move the shifter to REVERSE.'],['N','Move the shifter to NEUTRAL.'],['D','Move the shifter to DRIVE.'],['P2','Move the shifter back to PARK.']]},
 shift:{name:'Shift test',box:'shift',key:KEY,ready:idling,
  intro:'Engine idling, level ground, nobody in front or behind. Parking brake ON and your foot firmly on the brake the whole time.',
  steps:[['P','Leave it in PARK.'],['R','Move the shifter to REVERSE.'],['N','Move the shifter to NEUTRAL.'],['D','Move the shifter to DRIVE.'],['N2','Move the shifter back to NEUTRAL.'],['P2','Move the shifter back to PARK.']]},
 what:{name:'One change at a time',box:'what',key:ids('10 11 17 45 46 4C'),ready:idling,
  intro:'Engine idling and warm, in PARK, parking brake on.',
  steps:[['base','A/C, blower and lights OFF. Feet off the pedals, hands off the wheel.'],['ac','Turn the A/C ON.'],['acoff','Turn the A/C OFF again.'],['lights','Turn the headlights ON and the blower on high.'],['steer','Headlights and blower OFF. Turn the wheel most of the way to one side and hold it, not hard against the stop.'],['base2','Wheel straight. Hands off, everything off.']],lab:{ac:'A/C on',lights:'headlights and blower',steer:'steering'}},
 btns:{name:'Buttons and pedals',box:'btns',key:ids('43 2C 0F 5A 59'),off:1,ready:engOff,
  intro:'Key ON, engine OFF the whole time, in PARK. Do not start the engine during this test. If your truck has no such button, leave everything alone and tap Done.',
  steps:[['base','Feet off the pedals, hands off the buttons.'],['brake','Press the BRAKE pedal and hold it.'],['cruise','Foot off the brake. Turn CRUISE control on.'],['od','Cruise off. Press the overdrive-off or TOW/HAUL button on the shifter.'],['half','Press that button again to turn it off. Then press the GAS about halfway and hold it.'],['full','Press the GAS all the way down and hold it.'],['base2','Feet off, everything off.']],lab:{brake:'brake pedal',cruise:'cruise switch',od:'overdrive or tow/haul button',half:'gas halfway',full:'gas to the floor'}},
 rpm:{name:'Steady engine speeds',box:'rpm',key:ids('10 45 46 47 48 53'),ready:idling,
  intro:'Engine fully warm, in PARK, parking brake on, A/C and lights off. Hold each speed as steady as you can.',
  steps:[['base','Foot off the gas. Let it idle.'],['r15','Hold the gas at about 1,500 RPM.'],['r20','Hold the gas at about 2,000 RPM.'],['r25','Hold the gas at about 2,500 RPM.'],['base2','Foot off the gas. Let it idle.']],lab:{r15:'1,500 RPM',r20:'2,000 RPM',r25:'2,500 RPM'}}};
let G=null;
async function guide(k){
 const g=GUIDES[k],txt=$(g.box+'Txt'),btn=$(g.box+'Btn'),box=$(g.box);if(!st.elm||!elm()){toast(st.elm?'This needs the ELM327 scanner':'Connect first');return}
 if(moving()){toast('Stop the truck first');return}const no=g.ready();if(no){txt.textContent=no;tl(g.name+': Not run. '+no);return}
 if(!await needRec())return;
 const rec=st.rec,ctx={e:st.elm,rec},out={kind:k,at:Date.now(),steps:[]};G={k,cancel:false};btn.textContent='Stop';box.classList.add('busy');box.scrollIntoView({block:'start'});let err=null;
 try{for(let i=0;i<g.steps.length;i++){const [id,say]=g.steps[i];
   await new Promise((ok,bad)=>{G.next=ok;G.stop=()=>bad(new Error('stopped'));txt.innerHTML=`<div class="gd"><span class="sub">${esc(g.intro)}</span><b>Step ${i+1} of ${g.steps.length}: ${esc(say)}</b><button class="pri" data-gn>Done, read it</button></div>`});G.next=null;
   if(g.off&&fresh('rpm')>100)throw new Error('the engine is running, and this test is only for engine off');
   const s={id,t:Date.now()-rec.start,rpm:null,raw:{}};mark(`${g.name}: ${id}`);
   for(let j=0;j<FOUND.length;j+=6){if(G.cancel)throw new Error('stopped');txt.innerHTML=`<div class="gd"><b>Hold it there. Reading ${j} of ${FOUND.length}…</b></div>`;
    await job(async()=>{for(const req of FOUND.slice(j,j+6)){try{const b=await peek(req);if(b)s.raw[req]=hexs(b)}catch(x){if(st.elm!==ctx.e||st.elm.down)throw x}}},g.name,'7E0');
    if(g.off&&fresh('rpm')>100)throw new Error('the engine is running, and this test is only for engine off');await breathe(ctx,window.__autoScale?50:150)}
   s.key=[];s.cols='ms since start, request, raw reply, rpm, mph, coolant F, volts';for(let j=0;j<5&&g.key.length;j++){txt.innerHTML=`<div class="gd"><b>Keep holding. Almost done…</b></div>`;await job(async()=>{for(const req of g.key){const b=await peek(req);if(b)s.key.push([Date.now()-rec.start,req,hexs(b),fresh('rpm'),fresh('spd'),fresh('ect',60000),fresh('volt')])}},g.name,'7E0');await breathe(ctx,window.__autoScale?80:300)}
   s.rpm=fresh('rpm');if(!Object.keys(s.raw).length)throw new Error('nothing answered');out.steps.push(s);navigator.vibrate&&navigator.vibrate(200)}}
 catch(e){err=e instanceof Later?({moving:'the truck moved',connection:'the connection dropped'})[e.message]||e.message:e.message}
 G=null;btn.textContent='Start';box.classList.remove('busy');out.err=err;(rec.trip.guides=rec.trip.guides||[]).push(out);
 let t;if(err)t=`Not finished: ${err}. ${out.steps.length} of ${g.steps.length} positions are saved in the recording.`;
 else if(k==='lever'){const c=parkBytes(out.steps);ls.set('dakLever',c.map(x=>({req:x.req,i:x.i})));
  t=c.length?`Found ${c.length} value${c.length>1?'s':''} that ${c.length>1?'are':'is'} different only in Park. The best is ${where(c[0])}: P ${hx(c[0].P)}, R ${hx(c[0].R)}, N ${hx(c[0].N)}, D ${hx(c[0].D)}. Part B checks it with the engine running.`:'No value was different in Park only. Part B can still tell Park from a red light by turbine speed.'}
 else if(k==='shift'){const L=ls.get('dakLever',[]),both=x=>L.some(l=>l.req===x.req&&l.i===x.i)?1:0,tb=turbine(out.steps),c=parkBytes(out.steps).sort((a,b)=>both(b)-both(a)); // a value part A also found comes first
  out.turbine=tb;ls.set('dakPark',tb.ok||c.length?{at:Date.now(),turb:tb.ok,c}:null);
  t=tb.ok?`It works. Turbine speed by position: ${tb.text}. From now on the page can tell Park or Neutral from sitting in gear at a red light, so the post-drive tests start within seconds of shifting into Park and never at a light in Drive.`:c.length?`Turbine speed did not settle it (${tb.text}). `+`Found ${c.length} value${c.length>1?'s':''} that differ only in Park. The best is ${where(c[0])}: P ${hx(c[0].P)}, R ${hx(c[0].R)}, N ${hx(c[0].N)}, D ${hx(c[0].D)}. From now on the post-drive tests can start as soon as you shift into Park. It is checked against your speed while you drive and dropped if it turns out wrong.`:`Turbine speed did not settle it (${tb.text}) and no value was different in Park only. This truck may not report the gear here, so the post-drive tests keep waiting for 45 seconds at a stop.`}
 else{const d=changed(out.steps,g.lab);t=d.length?'Changed and came back: '+d.join('; ')+'. Send me the recording to work out what they are.':'Nothing changed with these switches and also came back afterwards.'}
 txt.textContent=t;tl(g.name+': '+t);ls.set('dakGuide_'+k,{at:Date.now(),text:t,ok:!err});if(st.rec===rec)window.APP.saveRec(rec)}
const bytes=(s,req)=>s.raw[req]?s.raw[req].split(' ').map(x=>parseInt(x,16)):null;
// 21 10 holds engine RPM and turbine speed. In Park and Neutral the turbine spins with the engine; in gear with the brakes on it stands still.
const ratio=b=>{const r=b[2]<<8|b[3],t=b[4]<<8|b[5];return b.length>=6&&r>400&&r<8000?{r,t,x:t/r}:null};
function turbine(steps){const o={};for(const s of steps){const v=(s.key||[]).filter(x=>x[1]==='2110').map(x=>ratio(x[2].split(' ').map(h=>parseInt(h,16)))).filter(Boolean);o[s.id]=v.length>=2?v:null}
 const all=(id,f)=>!!o[id]&&o[id].every(v=>f(v.x)),up=x=>x>.6&&x<1.2,down=x=>x<.25;
 return {ok:['P','N','N2','P2'].every(i=>all(i,up))&&['R','D'].every(i=>all(i,down)),text:steps.map(s=>`${s.id==='P2'?'P again':s.id==='N2'?'N again':s.id} ${o[s.id]?o[s.id].at(-1).t+' rpm':'no reading'}`).join(', ')}}
const where=c=>`${c.req.slice(0,2)} ${c.req.slice(2)}, byte ${c.i-1}`;
// Bytes that are the same both times in Park and different in R, N and D. Best first: all four positions distinct.
function parkBytes(steps){const [P,R,N,D,P2]=['P','R','N','D','P2'].map(id=>steps.find(s=>s.id===id)),o=[];
 for(const req of FOUND){const a=[P,R,N,D,P2].map(s=>bytes(s,req));if(a.some(x=>!x))continue;
  for(let i=2;i<Math.min(...a.map(x=>x.length));i++){const [p,r,n,d,p2]=a.map(x=>x[i]);if(p===p2&&![r,n,d].includes(p))o.push({req,i,P:p,R:r,N:n,D:d,score:new Set([p,r,n,d]).size})}}
 return o.sort((a,b)=>b.score-a.score).slice(0,8)}
// For each change: bytes equal in both quiet readings but different in that position.
function changed(steps,lab){const base=steps[0],end=steps[steps.length-1],o=[];
 for(const s of steps)if(lab[s.id]){const l=[];for(const req of FOUND){const a=bytes(base,req),b=bytes(end,req),x=bytes(s,req);if(!a||!b||!x)continue;const d=[];for(let i=2;i<Math.min(a.length,b.length,x.length);i++)if(a[i]===b[i]&&x[i]!==a[i])d.push(i-1);if(d.length)l.push(`21 ${req.slice(2)} byte ${d.join(',')}`)}if(l.length)o.push(`${lab[s.id]}: ${l.slice(0,12).join(', ')}${l.length>12?` and ${l.length-12} more`:''}`)}
 return o}
for(const k in GUIDES){const g=GUIDES[k],run=tracked(g.name,()=>guide(k));
 $(g.box+'Btn').addEventListener('click',()=>{if(G&&G.k===k){G.cancel=true;G.stop&&G.next&&G.stop();return}if(G||snapping){toast('Finish the other test first');return}run()});
 $(g.box+'Txt').addEventListener('click',e=>{if(e.target.closest('[data-gn]')&&G&&G.next)G.next()});
 const old=ls.get('dakGuide_'+k,null);if(old)$(g.box+'Txt').textContent=loc(old.at)+': '+old.text}
// One read of all the unknown items, to compare before and after something: a start, or a drive.
let snapping=false;
async function snap(box){
 const txt=$(box+'Txt'),btn=$(box+'Btn');if(!st.elm||!elm()){toast(st.elm?'This needs the black scanner':'Connect first');return}
 if(G||snapping){toast('Finish the other test first');return}if(moving()){toast('Stop the truck first');return}
 const rp=fresh('rpm');if(rp==null){txt.textContent='No engine reading yet. Try again in a few seconds.';tl('Read everything: Not run. No engine reading yet.');return}
 if(!await needRec())return;const rec=st.rec,ctx={e:st.elm,rec},on=rp>100,s={id:on?'engine running':'engine off',t:Date.now()-rec.start,rpm:rp,ect:st.vals.ect??null,volt:fresh('volt'),raw:{}};snapping=btn.disabled=true;let t;
 try{mark('Read everything: '+s.id);for(let j=0;j<FOUND.length;j+=6){txt.textContent=`Reading ${j} of ${FOUND.length}…`;
   await job(async()=>{for(const req of FOUND.slice(j,j+6)){try{const b=await peek(req);if(b)s.raw[req]=hexs(b)}catch(x){if(st.elm!==ctx.e||st.elm.down)throw x}}},'read everything','7E0');await breathe(ctx,window.__autoScale?50:150)}
  const n=Object.keys(s.raw).length;if(!n)throw new Error('nothing answered');(rec.trip.guides=rec.trip.guides||[]).push({kind:'snap',box,at:Date.now(),steps:[s],err:null});window.APP.saveRec(rec);
  const o=ls.get('dakSnap',{});o[box]=Object.assign(o[box]||{},{[on?'on':'off']:Date.now()});ls.set('dakSnap',o);
  t=box==='drv'?`Saved ${n} readings. Drive whenever you like.`:on?`Saved ${n} readings with the engine running.`+(o.cold.off>Date.now()-30*MIN?' Both halves are done.':' Next time, read once before the start too.'):`Saved ${n} readings with the engine off. Now start the engine, wait until it reconnects, and tap this again.`}
 catch(e){t='Not finished: '+(e instanceof Later?({moving:'the truck moved',connection:'the connection dropped'})[e.message]||e.message:e.message)+'. Tap to try again.'}
 snapping=btn.disabled=false;txt.textContent=t;tl('Read everything: '+t)}
for(const b of ['drv','cold'])$(b+'Btn').addEventListener('click',tracked('Read everything',()=>snap(b)));
// With the shift test passed on turbine speed: at a stop, 21 10 tells Park or Neutral from sitting in gear. Otherwise it
// uses the Park value found by the shift test: read it every 2 s while stopped, and test it against real driving once a minute.
let parkBusy=false,parkAt=0;
async function parkWatch(){
 const P=ls.get('dakPark',null),c=P&&P.c&&P.c[0];if(!P||!P.turb&&!c||parkBusy||A.phase!=='drive'||!elm()||st.elm.down||st.pause||st.keyOff)return;
 const v=fresh('spd',5000);if(v==null||v>0&&(v<10||P.turb)){if(v>0){A.parkHits=0;A.inGear=false}return}const t=clk();if(t-parkAt<(v?MIN:2000))return;parkAt=t;parkBusy=true;
 try{if(P.turb){const b=await job(()=>peek('2110'),'park check','7E0'),q=b&&ratio(b);if(q){A.inGear=q.x<.25;A.parkHits=q.x>.6&&q.x<1.2?(A.parkHits||0)+1:0}parkBusy=false;return}
  const b=await job(()=>peek(c.req),'park check','7E0');if(b&&b[c.i]!=null){const is=b[c.i]===c.P;
  if(v>=10){A.parkHits=0;if(is){P.c.shift();ls.set('dakPark',P.c.length?P:null);log(`Park check: ${where(c)} reads the same while driving, so it is not the gear. Dropped.`)}}
  else A.parkHits=is?(A.parkHits||0)+1:0}}catch(e){}
 parkBusy=false}

// While driving: turbine speed (21 10) and transmission temp and pressures (21 72) every 2 seconds, and three of the unknown readings every
// 10 seconds, taking turns, so there is something to compare with speed and RPM.
// (On Dec 23 all of them were read standing still only.) About half a second each time.
let dfAt=0,dfN=0,dfBusy=false,liveAt=0;
async function driveFinds(){
 if(dfBusy||A.phase!=='drive'||!elm()||!trip()||st.elm.down||st.pause||st.keyOff||Date.now()-liveAt<2000)return;liveAt=Date.now();dfBusy=true;const T=trip(),rec=st.rec;
 try{await job(async()=>{for(const req of ['2110','2172']){const b=await peek(req);if(b)(T.live=T.live||[]).push([Date.now()-rec.start,req,hexs(b),fresh('rpm'),fresh('spd')])}},'extra readings','7E0');
  if(clk()-dfAt>10000&&(fresh('spd',5000)||0)>3){dfAt=clk();await job(async()=>{for(let i=0;i<3;i++){const req=FOUND[dfN++%FOUND.length],b=await peek(req);if(!b)continue;let x=T.found.find(x=>x.req===req);if(!x)T.found.push(x={req,reads:[]});
  x.reads.push({t:Date.now()-rec.start,raw:hexs(b),rpm:fresh('rpm'),ect:st.vals.ect??null,spd:fresh('spd')})}},'extra readings','7E0')}}catch(e){}
 dfBusy=false}

// ---------- for the summary and downloads ----------
function lines(l){const T=l.trip,o=[];if(!T)return o;if(T.restPlug)o.push(`Battery at rest, key off: ${f2(T.restPlug)} V at the scanner (Ken's black clone read about 0.23 V low on Dec 23)`);
 for(const s of T.starts||[])o.push(`Engine start: lowest voltage caught ${f2(s.low)} V (a quick dip can be missed)`);if(T.miles>.05)o.push(`Driven: ${T.miles.toFixed(1)} miles (from the speed readings)`);
 for(const [p,n] of [['pre','Pre-drive'],['post','Post-drive']])for(const id of LIST[p]){const t=(T.tests||{})[id];if(t)o.push(`${n} · ${t.name}: ${({ok:'',bad:'FAILED, ',skip:'not run, ',wait:'not finished, ',run:'not finished, '})[t.state]}${t.text}`)}
 for(const g of T.guides||[])o.push(`${g.kind==='snap'?'Read everything ('+g.steps.map(s=>s.id).join()+')':GUIDES[g.kind].name}: ${g.err?'not finished ('+g.err+'), ':''}${g.steps.length} positions read`);
 if((T.found||[]).length)o.push(`Unknown readings: ${T.found.length} answered, ${T.found.filter(moved).length} changed over time (raw values are in the JSON download)`);return o}
draw();
})();
