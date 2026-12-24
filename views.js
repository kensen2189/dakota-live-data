// Phone view (portrait and landscape), the tap-for-details sheet, and the status side of the Tests page.
// The look borrows from FestivaScan's phone dashboard: a big RPM dial, tiles with a plain word for the state, and no old numbers left on screen.
(()=>{
const {st,ls,esc,K,E,fmt,pts,recAll,engineRunning,toast}=window.APP;
const O=window.OBD,$=id=>document.getElementById(id);
const NS='viewBox="0 0 100 24" preserveAspectRatio="none"';
const isInn=()=>!!(st.elm&&st.elm.kind==='innova');
// A number on screen is always a current one. The Maddox reads the full list in turns, so there a reading may be older.
const live=(k,list)=>!!st.elm&&!st.elm.down&&!st.keyOff&&st.vals[k]!=null&&Date.now()-(st.ts[k]||0)<(isInn()?(list?90000:20000):10000);

// Same limits the Garage "At a glance" table uses. No limit here means no verdict: the page does not guess.
function state(k){
 const v=st.vals[k],run=engineRunning()===true;
 if(k==='ect')return v>230?['bad','Hot']:v<160?['','Warming up']:['ok','Normal'];
 if(k==='volt')return !run?['','Engine off']:v<13.2?['warn','Low']:v>15?['warn','High']:['ok','Charging'];
 const m=/^([sl]tft)([12])$/.exec(k);if(m){const a='stft'+m[2],b='ltft'+m[2];if(!live(a,1)||!live(b,1))return null;const t=st.vals[a]+st.vals[b];return Math.abs(t)>10?['warn',t>0?'Adding fuel':'Cutting fuel']:['ok','Normal']}
 return null}

const HELP={
 rpm:'How fast the engine is turning.',spd:'Road speed from the speed sensor.',load:'How hard the engine is working, as a share of what it could do at this RPM.',aload:'Air going into the cylinders compared with a full fill.',
 adv:'How early the spark fires before the piston reaches the top. The computer moves it all the time.',run:'How long since the engine was started.',
 ect:'Engine coolant temperature. Fully warm is about 195 to 220 °F. Over 230 is running hot.',iat:'Temperature of the air going into the engine.',amb:'Outside air temperature.',
 cat1:'Catalytic converter temperature. The computer works it out; there is no sensor.',cat2:'Catalytic converter temperature. The computer works it out; there is no sensor.',
 map:'Pressure in the intake. Low at idle, and close to outside pressure with the gas floored.',baro:'Outside air pressure. It drops as you climb.',maf:'Air flow. This truck has no sensor for it.',
 tps:'How far the throttle is open. It never reads 0, even with your foot off the gas.',rtps:'Throttle opening compared with its closed position.',ctps:'The throttle opening the computer is asking for.',app:'Gas pedal position.',app2:'Second gas pedal sensor, a cross-check on the first.',tpsb:'Second throttle sensor, a cross-check on the first.',
 egr:'Exhaust gas recirculation command. This engine has no EGR valve.',egre:'EGR error. This engine has no EGR valve.',
 stft1:'Fuel the computer is adding (+) or cutting (−) right now on bank 1. Short and long trim together should stay within ±10%.',stft2:'Fuel the computer is adding (+) or cutting (−) right now on bank 2. Short and long trim together should stay within ±10%.',
 ltft1:'Fuel correction the computer has learned over time for bank 1.',ltft2:'Fuel correction the computer has learned over time for bank 2.',
 fss:'Closed loop means the oxygen sensors are steering the fuel. Open loop is normal on a cold start or hard throttle.',lam:'The air/fuel mix the computer is asking for. 1.00 is the ideal mix, lower is richer.',fuel:'Fuel level from the tank sender.',
 o2b1:'Oxygen sensor before the converter, bank 1. When warm it should swing up and down quickly.',o2b2:'Oxygen sensor before the converter, bank 2. When warm it should swing up and down quickly.',
 o2b1s2:'Oxygen sensor after the converter, bank 1. It should be steadier than the one before it.',o2b2s2:'Oxygen sensor after the converter, bank 2. It should be steadier than the one before it.',
 purge:'How far the valve that burns fuel-tank vapor is open.',evap:'Fuel vapor system pressure. Not on this truck.',mil:'Miles driven with the check engine light on.',dclr:'Miles since codes were last cleared.',warm:'Warm-ups since codes were last cleared.',
 volt:'Voltage at the engine computer. With the engine running, 13.8 to 14.8 V is normal.'};

// ---------- trans readings that come from the extra requests ----------
// 21 10: engine RPM, turbine (input) speed, probably output speed, two bytes each. Read by the automatic trip while driving. Not confirmed yet.
function extras(){const T=st.rec&&st.rec.trip,l=T&&T.live;if(!l||!st.elm)return null;
 for(let i=l.length-1;i>=0;i--){const x=l[i];if(Date.now()-(st.rec.start+x[0])>10000)return null;if(x[1]!=='2110')continue;
  const b=x[2].split(' ').map(h=>parseInt(h,16));if(b.length<8)return null;const w=n=>b[n]*256+b[n+1];return {turb:w(4),out:w(6),slip:w(2)-w(4)}}return null}
const X=[['turb','Trans input (turbine) speed','rpm','Speed of the shaft going into the transmission. Strong match, waiting on the shift test.'],['slip','Converter slip','rpm','Engine RPM minus turbine speed. Near 0 means the converter is locked.'],['out','Trans output speed','rpm','Speed of the shaft leaving the transmission. Only a lead until a drive confirms it.']];

// ---------- gauges ----------
const TILES=E.filter(k=>k!=='rpm'&&k!=='spd'),MAX=6000,ARC=251.3; // arc: half circle, radius 80
$('hero').innerHTML=`<svg viewBox="0 0 200 118" aria-hidden="true"><path class="ht" d="M20 100A80 80 0 0 1 180 100"/><path class="hv" id="hArc" d="M20 100A80 80 0 0 1 180 100" stroke-dasharray="${ARC}" stroke-dashoffset="${ARC}"/>${[0,1,2,3,4,5,6].map(i=>{const a=Math.PI*(1-i/6);return `<text x="${(100+64*Math.cos(a)).toFixed(1)}" y="${(104-64*Math.sin(a)).toFixed(1)}">${i}</text>`}).join('')}</svg><span class="hn"><b class="num" id="hRpm">–</b><span class="u">rpm</span></span><span class="hs"><b class="num" id="hSpd">–</b><span class="u">mph</span></span>`;
$('ess').innerHTML=TILES.map(k=>`<button type="button" class="cell" data-sk="${k}" id="e_${k}"><span class="lab">${K(k).label}</span><span class="vl"><span class="num">–</span><span class="u">${K(k).unit}</span></span><span class="pl"></span><svg ${NS}></svg></button>`).join('');
const set=(e,t)=>{if(e.textContent!==t)e.textContent=t};
// Rows are built once and then only their text changes, so a tap never lands on a row that was just replaced.
let built='';
function build(){const keys=recAll(),sig=keys.join();if(sig===built)return;built=sig;const gs=[...new Set(O.PIDS.map(p=>p.group))];
 const row=(id,k,label,u)=>`<button type="button" class="sr" data-sk="${k}" id="${id}"><span class="lab">${esc(label)}</span><span class="pl"></span><span class="vl"><b class="num">–</b><span class="u">${u}</span></span></button>`;
 $('allS').innerHTML=gs.map(g=>{const l=O.PIDS.filter(p=>p.group===g&&keys.includes(p.key));return l.length?`<div class="sg"><h3>${g}</h3>${l.map(p=>row('s_'+p.key,p.key,p.label,p.unit)).join('')}</div>`:''}).join('')+
  `<div class="sg"><h3>Transmission extras</h3><p class="sub">Read during a recorded drive with the black scanner. Not confirmed yet.</p>${X.map(x=>row('s_x_'+x[0],'x_'+x[0],x[1],x[2])).join('')}</div>`}
function paint(e,k,on){const s=on?state(k):null;const v=on?fmt(k,st.vals[k]):'–';set(e.querySelector('.num'),v);e.classList.toggle('txt',typeof st.vals[k]==='string'&&on);e.dataset.s=s?s[0]:'';set(e.querySelector('.pl'),s?s[1]:'')}
function draw(){
 const r=live('rpm')?st.vals.rpm:null;$('hArc').style.strokeDashoffset=ARC*(1-Math.min(1,(r||0)/MAX));set($('hRpm'),r==null?'–':String(Math.round(r)));set($('hSpd'),live('spd')?fmt('spd',st.vals.spd):'–');
 $('hero').setAttribute('aria-label',`Engine ${$('hRpm').textContent} rpm, ${$('hSpd').textContent} mph`);
 for(const k of TILES){const e=$('e_'+k),has=!st.sup||st.sup.has(K(k).pid),on=has&&live(k),h=on?st.hist[k]||[]:[];paint(e,k,on);if(!has)set(e.querySelector('.pl'),'Not on this truck');
  e.querySelector('svg').innerHTML=h.length>1?`<polyline points="${pts(h,100,24,Math.min(...h),Math.max(...h))}"/>`:''}
 build();for(const k of recAll()){const e=$('s_'+k);if(e)paint(e,k,live(k,1))}
 const x=extras();for(const [k] of X)set($('s_x_'+k).querySelector('.num'),x?String(x[k]):'–');
 if(open)sheet()}

// ---------- tap a reading ----------
let open=null;
function sheet(){const k=open;
 if(k.startsWith('x_')){const x=X.find(x=>'x_'+x[0]===k),v=extras();set($('sdT'),x[1]);$('sdB').innerHTML=`<p class="sdv"><b class="num">${v?v[x[0]]:'–'}</b><span class="u">${x[2]}</span></p><p>${esc(x[3])}</p><p class="sub">Comes from request 21 10.</p>`;return}
 const p=K(k),on=live(k,1),h=(st.hist[k]||[]),s=on?state(k):null,age=st.ts[k]?Math.round((Date.now()-st.ts[k])/1000):null;set($('sdT'),p.label);
 $('sdB').innerHTML=`<p class="sdv"><b class="num">${on?esc(fmt(k,st.vals[k])):'–'}</b><span class="u">${p.unit}</span>${s?` <span class="pl" data-s="${s[0]}">${s[1]}</span>`:''}</p>`+
  (on||age==null?'':`<p class="sub">Last reading ${esc(fmt(k,st.vals[k]))} ${p.unit}, ${age<90?age+' s':Math.round(age/60)+' min'} ago.</p>`)+
  (h.length>1?`<svg viewBox="0 0 100 40" preserveAspectRatio="none"><polyline points="${pts(h,100,40,Math.min(...h),Math.max(...h))}"/></svg><p class="sub">Recent low ${Math.min(...h).toFixed(p.dp)}, high ${Math.max(...h).toFixed(p.dp)} ${p.unit}</p>`:'')+
  `<p>${esc(HELP[k]||'')}</p><p class="sub">${esc({measured:'A sensor reading',calculated:'The computer works it out',commanded:'What the computer is asking for',status:'A state or counter'}[p.kind]||'')}. ${esc(p.src||'')}.</p>`}
document.addEventListener('click',e=>{const b=e.target.closest('[data-sk]');if(!b)return;open=b.dataset.sk;sheet();$('sdlg').showModal()});
$('sdX').addEventListener('click',()=>$('sdlg').close());$('sdlg').addEventListener('close',()=>{open=null});
$('sdlg').addEventListener('click',e=>{if(e.target===$('sdlg'))$('sdlg').close()});

// The full list only needs the Maddox's time while it is on screen.
let seeT;new IntersectionObserver(x=>{clearTimeout(seeT);const v=x[x.length-1].isIntersecting;seeT=setTimeout(()=>{st.allSeen=v},800)},{rootMargin:'0px 0px -80px 0px'}).observe($('allS'));

// ---------- sideways ----------
// Turning the phone is enough. The button is for phones with rotation locked: it goes full screen, which Chrome requires before it can turn the page.
const wide=()=>matchMedia('(orientation:landscape)').matches;
$('wideBtn').addEventListener('click',async()=>{
 if(document.fullscreenElement){try{screen.orientation.unlock()}catch(e){}await document.exitFullscreen();return}
 try{await document.documentElement.requestFullscreen()}catch(e){toast('Full screen is not allowed here. Turn the phone instead.');return}
 try{await screen.orientation.lock('landscape')}catch(e){toast('Turn the phone sideways')}});
const wideTxt=()=>set($('wideBtn'),document.fullscreenElement?'Leave full screen':wide()?'Full screen':'Turn sideways');
document.addEventListener('fullscreenchange',wideTxt);matchMedia('(orientation:landscape)').addEventListener('change',wideTxt);wideTxt();

// ---------- Tests page ----------
const day=t=>new Date(t).toLocaleDateString([],{month:'short',day:'numeric'});
const G=k=>{const r=ls.get('dakGuide_'+k,null);return r&&{at:r.at,ok:r.ok!==undefined?r.ok:!/^Not finished/.test(r.text)}};
const last=(k,f)=>{const a=ls.get(k,null),r=Array.isArray(a)?a[a.length-1]:a;return r&&r.at?{at:r.at,ok:f?f(r):true}:null};
const DRIVE=10; // miles that count as the drive test
const ST={lever:()=>G('lever'),shift:()=>G('shift'),what:()=>G('what'),btns:()=>G('btns'),rpm:()=>G('rpm'),
 drv:()=>{const r=ls.get('dakDrive',null);return r&&{at:r.at,ok:r.miles>=DRIVE&&!!r.post,part:r.miles<DRIVE?`${r.miles.toFixed(0)} of ${DRIVE} miles`:'Still needs the readings after you park'}},
 cold:()=>{const r=ls.get('dakSnap',{}).cold;return r&&{at:r.on||r.off,ok:!!(r.off&&r.on>r.off&&r.on-r.off<30*60000),part:'Half done'}},
 batt:()=>last('dakBatt'),m06:()=>last('dakM06',r=>!!r.answered),alt:()=>last('dakAlt'),idle:()=>last('dakIdle'),sweep:()=>last('dakSweep'),qual:()=>last('dakQual'),svc:()=>last('dakSvc'),tt:()=>last('dakTT')};
const MYS=[['lever','Shift lever, engine off'],['shift','Shift test, engine running'],['what','One change at a time'],['btns','Buttons and pedals'],['rpm','Steady engine speeds'],['drv','Before and after a drive'],['cold','Cold start']];
function tests(){
 const T=st.rec&&st.rec.trip;if(T&&T.elm&&!st.demo&&T.miles>=1){const o=ls.get('dakDrive',null),id=st.rec.id,post=(T.tests.findsP||{}).state==='ok';
  // Keep the best drive: a finished one is not replaced by a shorter or unfinished one.
  if(!o||(o.id===id?T.miles>o.miles+.2||post&&!o.post:!(o.miles>=DRIVE&&o.post)&&T.miles>o.miles))ls.set('dakDrive',{id,at:Date.now(),miles:T.miles,post})}
 if(st.cur!=='tests')return;
 document.querySelectorAll('.tst').forEach(e=>{const f=ST[e.dataset.st],r=f&&f();set(e,!f?'':!r?'Not done yet':r.ok?'Done '+day(r.at):r.part||'Not finished');e.dataset.s=!r?'':r.ok?'ok':'warn'});
 const kind=!st.elm||st.demo?'':isInn()?'inn':'elm';document.querySelectorAll('.tcard[data-need]').forEach(c=>c.classList.toggle('na',!!kind&&c.dataset.need!==kind));
 const left=MYS.filter(([k])=>{const r=ST[k]();return !r||!r.ok}),n=MYS.length-left.length,h=left.length?`<div><b>${n} of ${MYS.length} mystery tests done.</b> <span class="sub">Next: ${left[0][1]}</span></div><button class="pri" type="button" data-jump="${left[0][0]}">Show me how</button>`:`<div><b>All ${MYS.length} mystery tests are done.</b> <span class="sub">Download the recording from Logs and send it to me.</span></div><button type="button" data-go="logs">Logs</button>`;
 if($('tnext').dataset.h!==h){$('tnext').dataset.h=h;$('tnext').innerHTML=h}}
$('tnext').addEventListener('click',e=>{const b=e.target.closest('[data-jump]');if(b)$(b.dataset.jump).scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',block:'start'})});
// From projects/DakotaScan/READABLE_ITEMS.md in the workshop repo (Dec 24 2026).
$('knownB').innerHTML=`<table><thead><tr><th>Reading</th><th>How sure</th><th>What settles it</th></tr></thead><tbody>${[
 ['Transmission temperature','Confirmed','A fully hot reading on the drive'],['Engine RPM, coolant, intake air, time since start (second copies)','Confirmed','Nothing left'],
 ['Catalyst temperature (second copy)','Confirmed','Nothing left'],['Transmission input (turbine) speed','Strong','Shift test'],['Transmission temp sensor voltage','Strong','The drive'],['System voltage','Lead','One change at a time'],['Distance counter','Lead','The drive'],['Transmission pressure and requested pressure','Strong','The drive'],['Pressure solenoid duty','Strong','The drive'],
 ['Lifetime counts by transmission temperature','Strong','Temperature ranges still unknown'],['Transmission output speed','Lead','The drive'],['Clutch wear numbers','Strong','A published source for the order'],
 ['Gear or Park','Not found yet','Shift lever test, part 1A'],['Converter lockup','Not found yet','The drive']].map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>
 <p class="sub">Of the 103 extra requests, 14 always read zero, 40 never changed and 49 changed. All of that was in Park. Two hold private numbers (part of the VIN and a serial number), so the page no longer asks for them.</p>`;
setInterval(tests,700);addEventListener('hashchange',()=>setTimeout(tests,0));tests();
window.VIEWS={draw};draw();
})();
