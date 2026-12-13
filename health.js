// Truck health: plain checks built only from the standard sensors the truck already sends.
// Each one waits until it has enough fresh readings in the right conditions, then gives a verdict.
// They fill in fastest while recording, because then every sensor is read in the background.
(()=>{
const {st,ls,loc,esc,job,log}=window.APP;
const HV={};             // last timestamp used per sensor, so each reading is counted once
const fresh0=()=>({clSecs:0,o2:{b1:[],b1d:[],b2:[],b2d:[]},vac:[],mapIdle:[],idle:[],dips:[],ect:{first:null,firstRun:null,warmRun:null,minWarmMoving:null,max:null},mpg:{gal:0,mi:0,secs:0,inst:null},status:null,since:Date.now()});
let H=fresh0();window.H=H;
// New connection or new recording = new evidence. Nothing carries over from an earlier drive or the demo truck.
window.healthReset=why=>{H=fresh0();window.H=H;for(const k in HV)delete HV[k];if(why)log('Truck health reset: '+why)};
const fresh=(k,ms=6000)=>st.ts[k]&&Date.now()-st.ts[k]<ms;
const isNew=k=>{if(!st.ts[k]||st.ts[k]===HV[k])return false;HV[k]=st.ts[k];return true};
const v=k=>st.vals[k];
const push=(a,x,n=240)=>{a.push(x);if(a.length>n)a.shift()};
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const sd=a=>{const m=mean(a);return Math.sqrt(mean(a.map(x=>(x-m)**2)))};
const med=a=>{const b=a.slice().sort((x,y)=>x-y);return b[Math.floor(b.length/2)]};
function tick(){
 if(!st.elm||st.demo&&!st.elm)return;
 const now=Date.now(),rpm=v('rpm'),run=fresh('rpm')&&rpm>400,warm=fresh('ect',30000)&&v('ect')>=160;
 const stopped=fresh('spd',8000)&&v('spd')<1;
 // thermostat
 if(fresh('ect',30000)&&run){const e=H.ect,t=v('ect'),rt=fresh('run',60000)?v('run'):null;
  if(e.first==null){e.first=t;e.firstRun=rt}
  if(e.warmRun==null&&t>=190&&e.first<120)e.warmRun=rt!=null?rt:(now-H.since)/1000;
  if(e.max==null||t>e.max)e.max=t;
  if(t>=185||e.warmRun!=null){if(fresh('spd',8000)&&v('spd')>25&&e.max>=190&&(e.minWarmMoving==null||t<e.minWarmMoving))e.minWarmMoving=t}}
 if(!run)return;
 // catalyst: in closed loop and warm, compare how much the upstream and downstream O2 sensors move
 const closed=fresh('fss',30000)&&/^Closed/.test(v('fss')); // unknown loop status counts as not closed
 if(warm&&closed&&v('ect')>=175){H.clSecs++;
  [['o2b1','b1'],['o2b1s2','b1d'],['o2b2','b2'],['o2b2s2','b2d']].forEach(([k,a])=>{if(isNew(k)&&typeof v(k)==='number')push(H.o2[a],v(k),120)})}
 // idle: in Park or stopped, warm, foot off the gas
 const offGas=fresh('app',8000)?v('app')<3:(fresh('rtps',8000)?v('rtps')<5:true);
 if(warm&&stopped&&offGas&&rpm<1100){
  if(isNew('rpm')){const m=H.idle.length>=8?med(H.idle):null;push(H.idle,rpm,120);
   if(m&&(rpm<m-120||rpm<500))push(H.dips,{t:now,rpm:Math.round(rpm),med:Math.round(m)},50)}
  if(isNew('map')){const hb=fresh('baro',1800000);H.baroSrc=hb?'measured '+Math.round(v('baro'))+' kPa':'assumed 96 kPa (not read yet)';push(H.vac,(hb?v('baro'):96)-v('map'),60);push(H.mapIdle,v('map'),60)}}
 // fuel use estimate (speed-density): air mass from MAP, RPM and intake temp on a 4.7 L engine, at 85% volumetric efficiency
 if(fresh('map',5000)&&fresh('spd',5000)){
  const T=(fresh('iat',60000)?(v('iat')-32)*5/9:30)+273.15,lam=fresh('lam',60000)&&v('lam')>0.6?v('lam'):1;
  const trim=1+((fresh('stft1',10000)?v('stft1'):0)+(fresh('ltft1',120000)?v('ltft1'):0)+(fresh('stft2',10000)?v('stft2'):0)+(fresh('ltft2',120000)?v('ltft2'):0))/200;
  const air=v('map')*1000*0.028964/(8.314*T)*0.0047*rpm/120*0.85*1000; // g/s
  const gph=air/14.7/lam*trim*3600/2799;                                // 2799 g per gallon of gasoline
  const dt=Math.min((now-(H.mpg.last||now))/1000,3);H.mpg.last=now;
  H.mpg.gal+=gph*dt/3600;H.mpg.mi+=v('spd')*dt/3600;H.mpg.secs+=dt;H.mpg.inst=v('spd')>3?v('spd')/gph:null;H.mpg.gph=gph}
 else H.mpg.last=now;
}
setInterval(tick,1000);window.__healthTick=tick;

function verdicts(){
 const out=[],o=H.o2,f1=x=>x.toFixed(1),f2=x=>x.toFixed(2);
 // battery and charging come from the Tests tab and the live voltage
 const b=ls.get('dakBatt',[]).slice(-1)[0];
 if(b)out.push(['Battery',b.rest>=12.4&&b.crank>=9.6?'good':b.rest<12.2||b.crank<9.6?'bad':'watch',`rest ${f2(b.rest)} V, cranking low ${f2(b.crank)} V (${loc(b.at).slice(5,16)})`]);
 else out.push(['Battery','wait','Run the battery check on the Tests tab']);
 if(fresh('volt',20000)&&v('rpm')>400){const x=v('volt');out.push(['Charging',x>=13.5&&x<=14.8?'good':'bad',`${f2(x)} V with the engine running (13.5-14.8 is normal)`])}
 else out.push(['Charging','wait','Needs the engine running']);
 // thermostat
 const e=H.ect;
 if(e.max==null)out.push(['Thermostat','wait','Needs coolant readings with the engine running']);
 else{const p=[];let s='good';
  if(e.warmRun!=null)p.push(`warmed to 190°F in ${f1(e.warmRun/60)} min`);
  if(e.max<185){s='wait';p.push(`still warming, ${Math.round(e.max)}°F so far`)}
  else if(e.minWarmMoving==null&&e.max<=230){s='wait';p.push('needs a few minutes above 25 mph to check it stays warm')}
  else if(e.warmRun==null&&e.first>=160&&s==='good'){p.push('warm-up not seen (engine was already warm), so only the warm part is checked')}
  else p.push(`highest ${Math.round(e.max)}°F`);
  if(e.minWarmMoving!=null){p.push(`lowest while driving ${Math.round(e.minWarmMoving)}°F`);if(e.minWarmMoving<180)s='watch'}
  if(e.max>230)s='bad';
  if(e.warmRun!=null&&e.warmRun>900&&s==='good')s='watch';
  out.push(['Thermostat',s,p.join(', ')+(s==='watch'&&e.minWarmMoving<180?'. Dropping below 180°F at speed can mean it is stuck open':s==='bad'?'. Running hot':'')])}
 // catalyst
 const cat=(u,d,n)=>{if(u.length<40||d.length<40||H.clSecs<300)return [`Catalyst bank ${n}`,'wait',`Needs at least 5 minutes warm in closed loop and 40 readings from each O2 sensor (so far ${Math.floor(H.clSecs/60)} min of confirmed closed loop, ${Math.min(u.length,d.length)} readings)`];
  const su=sd(u),sdn=sd(d),r=sdn/Math.max(su,0.01),md=mean(d),cross=u.slice(1).filter((x,i)=>(x-0.45)*(u[i]-0.45)<0).length;
  if(su<0.15||cross<8)return [`Catalyst bank ${n}`,su<0.05?'watch':'wait',`The upstream O2 sensor is not switching enough to judge the converter (swing ${f2(su)} V, ${cross} crossings of 0.45 V; need 0.15 V and 8).${su<0.05?' A flat upstream sensor in closed loop is itself worth checking.':''}`];
  const s=r<0.5&&md>0.45?'good':'watch'; // a proxy can't prove a bad converter; a P0420/P0430 code would
  return [`Catalyst bank ${n}`,s,`upstream O2 swings ${f2(su)} V, downstream ${f2(sdn)} V (ratio ${f2(r)}), downstream average ${f2(md)} V. ${s==='good'?'Downstream stays steady, so the converter is storing oxygen':s==='watch'?'Downstream moves more than ideal. Worth watching over more drives':''}. This is a rough check from slow samples; the engine computer's own catalyst monitor and codes P0420/P0430 are the real test`]};
 out.push(cat(o.b1,o.b1d,1),cat(o.b2,o.b2d,2));
 // vacuum
 if(H.vac.length<5)out.push(['Idle vacuum','wait','Needs a warm idle, stopped, foot off the gas']);
 else{const kp=med(H.vac),inhg=kp*0.2953,fl=sd(H.mapIdle);
  const s=H.vac.length<20?'wait':inhg>=17&&fl<2?'good':'watch';
  out.push(['Idle vacuum',s,`about ${f1(inhg)} inHg (${Math.round(kp)} kPa below outside air), steadiness ±${f1(fl)} kPa, outside pressure ${H.baroSrc}. ${s==='wait'?'Needs 20 idle readings, '+H.vac.length+' so far':s==='good'?'Healthy':inhg<15?'Low. Can mean a vacuum leak, late timing or worn rings; confirm with a real vacuum gauge':'Slightly low or unsteady'}`])}
 // idle quality
 if(H.idle.length<30)out.push(['Idle quality','wait','Needs a warm idle, stopped, foot off the gas']);
 else{const m=med(H.idle),n=H.dips.length,s=n===0?'good':'watch';
  out.push(['Idle quality',s,`idle about ${Math.round(m)} rpm, ${n} dip${n===1?'':'s'} of 120+ rpm${n?' (latest '+loc(H.dips[n-1].t).slice(11)+' at '+H.dips[n-1].rpm+' rpm)':''}. RPM is read every few seconds, so short stumbles can be missed, and a smooth idle does not rule out misfires (the Monitors page shows the engine computer's misfire monitor)`])}
 // fuel economy
 if(H.mpg.mi<0.5)out.push(['Fuel economy (estimate)','wait','Needs half a mile of driving with manifold pressure and speed being read']);
 else out.push(['Fuel economy (estimate)','info',`about ${f1(H.mpg.mi/H.mpg.gal)} mpg over ${f1(H.mpg.mi)} mi. Experimental estimate from airflow (assumes 85% volumetric efficiency), not calibrated against real fuel use yet`]);
 // codes
 const c=st.codes;if(c&&c.items){const sc=c.scan||[],to=sc.filter(r=>r.status==='timeout').map(r=>r.name),sk=sc.filter(r=>r.status==='skipped'||r.status==='absent').map(r=>r.name);
  const st2=c.items.length?'watch':to.length?'wait':'good';
  out.push(['Trouble codes',st2,(c.items.length?c.items.map(i=>i.d+' '+i.lab.toLowerCase()).join(', '):to.length?'no codes in the modules that answered, but the scan is INCOMPLETE':'none in the '+sc.filter(r=>r.status==='clean'||r.status==='codes').length+' modules that answered')+(to.length?'. No reply from: '+to.join(', '):'')+(sk.length?'. Not on this truck or skipped: '+sk.join(', '):'')])}
 else out.push(['Trouble codes','wait','Not scanned yet in this session']);
 if(st.mon)out.push(['Emissions monitors',st.mon.list.every(m=>m.status!=='Not ready')?'good':'watch',(st.mon.mil?'check engine light ON · ':'check engine light off · ')+(st.mon.list.filter(m=>m.status==='Not ready').map(m=>m.name).join(', ')||'all ready')]);
 if(H.status)out.push(['Other info','info',H.status]);
 return out;
}
window.healthNow=()=>verdicts().map(([n,s,t])=>({name:n,status:s,text:t}));
window.healthLines=()=>verdicts().map(([n,s,t])=>`${n}: ${{good:'OK',watch:'WATCH',bad:'PROBLEM',wait:'NOT ENOUGH DATA',info:''}[s]}${s==='info'?'':' · '}${t}`);
const lab={good:'OK',watch:'Watch',bad:'Problem',wait:'Not enough data',info:'Info'};
function draw(){const el=document.getElementById('health');if(!el||document.hidden)return;
 el.innerHTML=`<div class="row" style="justify-content:space-between"><h2 style="margin:0">Truck health</h2><span class="sub">${st.rec?'Recording, so every sensor is being read':'Fills in fastest while recording'}</span></div>`+
  verdicts().map(([n,s,t])=>`<div class="hrow"><span class="hpill h-${s}">${lab[s]}</span><b>${esc(n)}</b><span class="sub">${esc(t)}</span></div>`).join('')}
setInterval(draw,3000);setTimeout(draw,500);

// One-time read of the status sensors after connecting: 13 (which O2 sensors exist), 1C (OBD standard), 41 (monitors this drive)
const OBDSTD={1:'OBD-II (California ARB)',2:'OBD (federal EPA)',3:'OBD and OBD-II',4:'OBD-I',5:'not OBD compliant',6:'EOBD (Europe)',7:'EOBD and OBD-II',9:'EOBD, OBD and OBD-II'};
window.readStatusPids=async()=>{const e=st.elm;if(!e||!e.send)return;const parts=[];
 await job(async()=>{for(const p of ['13','1C','41']){try{const r=await e.send('01'+p,3000),l=(r[0]||'').replace(/\s/g,'');
   if(!l.startsWith('41'+p)||l.length<6){parts.push(`PID ${p}: no answer`);continue}
   const b=l.slice(4).match(/../g).map(x=>parseInt(x,16));
   if(p==='13')parts.push('O2 sensors present: '+['B1S1','B1S2','B1S3','B1S4','B2S1','B2S2','B2S3','B2S4'].filter((n,i)=>b[0]&(1<<i)).join(', '));
   if(p==='1C')parts.push('OBD standard: '+(OBDSTD[b[0]]||'code '+b[0]));
   if(p==='41')parts.push(b.length>=4?'Monitors this drive: '+monitors41(b):'Monitors this drive: dongle sent '+b.length+' byte(s)');
  }catch(x){parts.push(`PID ${p}: ${x.message}`)}}},'status sensors');
 H.status=parts.join(' · ');log('Status sensors: '+H.status);
};
function monitors41(b){const done=[],nd=[];
 [['misfire',0],['fuel system',1],['components',2]].forEach(([n,i])=>{if(b[1]&(1<<i))(b[1]&(1<<(i+4))?nd:done).push(n)});
 [['catalyst',0],['heated catalyst',1],['EVAP',2],['secondary air',3],['A/C',4],['O2 sensor',5],['O2 heater',6],['EGR',7]].forEach(([n,i])=>{if(b[2]&(1<<i))(b[3]&(1<<i)?nd:done).push(n)});
 return (done.length?'complete: '+done.join(', '):'none complete')+(nd.length?'; not yet: '+nd.join(', '):'')}
})();
