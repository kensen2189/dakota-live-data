// Offline regression tests: no browser, no truck. Run with: node tests/unit.test.js
const fs=require('fs'),vm=require('vm'),path=require('path'),assert=require('assert');
const root=path.join(__dirname,'..');let fails=0;
const pending=[];const test=(name,fn)=>{const bad=e=>{fails++;console.log('FAIL '+name+'\n     '+e.message)};try{const r=fn();if(r&&r.then)pending.push(r.then(()=>console.log('ok   '+name),bad));else console.log('ok   '+name)}catch(e){bad(e)}};

// --- load obd.js and health.js in a fake page ---
function page(){
 const store={},logs=[];
 const ctx={console,setTimeout,clearTimeout,setInterval:()=>0,clearInterval(){},performance:{now:()=>Date.now()},
  TextEncoder,TextDecoder,navigator:{},localStorage:{getItem:k=>k in store?store[k]:null,setItem:(k,v)=>store[k]=v},
  document:{getElementById:()=>null,hidden:false,addEventListener(){}},log:t=>logs.push(t)};
 ctx.window=ctx;vm.createContext(ctx);
 vm.runInContext(fs.readFileSync(path.join(root,'obd.js'),'utf8'),ctx);
 const st={elm:{},vals:{},ts:{},codes:null,mon:null};
 const ls={get:(k,d)=>k in store?JSON.parse(store[k]):d,set:(k,v)=>store[k]=JSON.stringify(v)};
 ctx.APP={st,ls,loc:t=>new Date(t).toISOString().replace('T',' ').slice(0,19),esc:String,job:f=>f(),log:t=>logs.push(t)};
 vm.runInContext(fs.readFileSync(path.join(root,'health.js'),'utf8'),ctx);
 return {ctx,st,ls,O:ctx.OBD,get H(){return ctx.H},health:()=>ctx.healthNow(),logs};
}
const pick=(list,name)=>list.find(x=>x.name===name);

// --- health: no false reassurance ---
test('flat O2 sensors (both 0.70 V) are never OK',()=>{const p=page();const H=p.H;H.clSecs=600;
 H.o2.b1=Array(80).fill(0.7);H.o2.b1d=Array(80).fill(0.7);
 const c=pick(p.health(),'Catalyst bank 1');assert.notStrictEqual(c.status,'good',c.text)});
test('switching upstream with steady downstream is OK',()=>{const p=page();const H=p.H;H.clSecs=600;
 H.o2.b1=Array.from({length:80},(_,i)=>i%2?0.8:0.1);H.o2.b1d=Array.from({length:80},(_,i)=>0.68+(i%3)*0.01);
 assert.strictEqual(pick(p.health(),'Catalyst bank 1').status,'good')});
test('catalyst needs 5 minutes of confirmed closed loop',()=>{const p=page();const H=p.H;H.clSecs=60;
 H.o2.b1=Array.from({length:80},(_,i)=>i%2?0.8:0.1);H.o2.b1d=Array(80).fill(0.68);
 assert.strictEqual(pick(p.health(),'Catalyst bank 1').status,'wait')});
test('unknown fuel loop status does not count as closed loop',()=>{const p=page();const now=Date.now();
 Object.assign(p.st.vals,{rpm:800,ect:195,o2b1:0.8,o2b1s2:0.7});Object.assign(p.st.ts,{rpm:now,ect:now,o2b1:now,o2b1s2:now});
 assert.ok(p.ctx.__healthTick,'tick hook missing');p.ctx.__healthTick();assert.strictEqual(p.H.clSecs,0)});
test('a code scan with a timeout is not "no codes"',()=>{const p=page();
 p.st.codes={items:[],stored:[],pending:[],perm:[],scan:[{name:'PCM',status:'clean',codes:[]},{name:'ABS brakes',status:'timeout',codes:[]}]};
 const c=pick(p.health(),'Trouble codes');assert.notStrictEqual(c.status,'good');assert.match(c.text,/INCOMPLETE/)});
test('thermostat with only a 190°F maximum is not OK',()=>{const p=page();p.H.ect.max=190;p.H.ect.first=190;
 assert.notStrictEqual(pick(p.health(),'Thermostat').status,'good')});
test('health resets on a new connection',()=>{const p=page();p.H.idle.push(800);p.H.clSecs=500;p.ctx.healthReset('test');
 assert.strictEqual(p.H.idle.length,0);assert.strictEqual(p.H.clSecs,0)});
test('fuel economy makes no accuracy claim',()=>{const p=page();p.H.mpg.mi=10;p.H.mpg.gal=0.6;
 const m=pick(p.health(),'Fuel economy (estimate)');assert.doesNotMatch(m.text,/15%/);assert.match(m.text,/[Ee]xperimental/)});

// --- protocol safety ---
test('airbag module (ORC, id 4) is never in the erase list',()=>{const p=page();assert.ok(p.O.NO_ERASE.has(4))});
test('INN.moduleErase refuses the airbag module',async()=>{const p=page();const inn=Object.create(p.O.INN.prototype);
 let sent=false;inn.cmd=()=>{sent=true;return Promise.resolve({d:[0,0,0,0,0xaa]})};
 await inn.moduleErase({sys:1,id:4}).then(()=>{throw new Error('erase went through')},e=>assert.match(e.message,/airbag/));assert.ok(!sent)});
const chk=t=>page().O.checkTest(t);
test('test box: firmware read is allowed',()=>assert.ok(chk('hex ad e1 00 8e').ok));
test('test box: 0x80 module tunnel is refused',()=>{let s=0xad+0x80+0x01+0x04;assert.ok(!chk('hex ad 80 01 04 '+(s&255).toString(16)).ok)});
test('test box: bad checksum is refused',()=>assert.ok(!chk('hex ad e1 00 8f').ok));
test('test box: unknown Innova command is refused',()=>assert.ok(!chk('hex ad 99 00 46').ok));
test('test box: ELM clear codes (04) is refused',()=>assert.ok(!chk('04').ok));
test('test box: ELM actuator/write services are refused',()=>{for(const c of ['2F 01 02','31 01','3B 01','2E F1 90 00','14 FF FF','10 03'])assert.ok(!chk(c).ok,c)});
test('test box: read-only ELM requests are allowed',()=>{for(const c of ['ATZ','AT SH 7E0','010C','0902','03','22 B0 10','21 18'])assert.ok(chk(c).ok,c)});

test('test box: Mode 06 read (AD 05) is allowed, Mode 08 (AD 06) is not',()=>{assert.ok(chk('hex ad 05 00 b2').ok);assert.ok(!chk('hex ad 06 00 b3').ok)});
test('Mode 06 records parse (46 prefix, misfire MIDs A2-A9)',()=>{const p=page();const b=[0x46,0xa2,0x0c,0x24,0,5,0,0,0xff,0xff,0xa3,0x0c,0x24,0,0,0,0,0xff,0xff];
 const r=p.O.parseMode06(b);assert.strictEqual(r.length,2);assert.strictEqual(r[0].mid,0xa2);assert.strictEqual(r[0].val,5);assert.strictEqual(p.O.MID_NAME(0xa3),'Misfire cylinder 2');
 const two=[0x46,...b.slice(1,10),0x46,0x21,0x80,1,0,0x40,0,0x20,0xff,0xff];assert.strictEqual(p.O.parseMode06(two).length,2);assert.strictEqual(p.O.parseMode06(two)[1].mid,0x21)});
test('dongle C2 codes use the RS2 meanings (06 = process not ready, only 04 = not supported)',()=>{const p=page();
 assert.match(p.O.dongleErr([0xc2,0x06]),/not ready/);assert.doesNotMatch(p.O.dongleErr([0xc2,0x06]),/not supported/);assert.match(p.O.dongleErr([0xc2,0x04]),/not supported/);assert.match(p.O.dongleErr([0xc2,0x02]),/no vehicle data/)});
test('test box: ATPP (writes adapter memory) and odd 42 payloads are refused',()=>{
 assert.ok(!chk('AT PP 0C SV 23').ok);assert.ok(!chk('ATMA').ok);
 const f=(c,d)=>{const b=[0xad,c,d.length,...d];let s=0;for(const x of b)s+=x;b.push(s&255);return 'hex '+b.map(x=>x.toString(16)).join(' ')};
 assert.ok(chk(f(0x42,[0x32,0,1,0x0c])).ok);assert.ok(!chk(f(0x42,[0x32,0,6,0x00])).ok);assert.ok(!chk(f(0x3c,[0x05])).ok);assert.ok(!chk(f(0x61,[1])).ok);assert.ok(!chk(f(0x06,[])).ok)});
test('Mode 06: records with an unknown unit ID are rejected, signed units decode negative, raw is kept',()=>{const p=page();
 assert.strictEqual(p.O.parseMode06([0xa2,0x0c,0x60,0,1,0,0,0,9]).length,0);
 const r=p.O.parseMode06([0x01,0x85,0x8a,0xff,0xf6,0xff,0x00,0x00,0x64])[0];assert.strictEqual(r.val,-10);assert.ok(r.raw.startsWith('01 85 8A'));assert.ok(!r.confirmed);
 const m=p.O.parseMode06([0xa4,0x0c,0x24,0,2,0,0,0xff,0xff])[0];assert.ok(m.confirmed);assert.strictEqual(m.unit,'counts')});
test('OEM values: 10-byte records of LE16 id + LE double, named from RS2 list',()=>{const p=page();const inn=Object.create(p.O.INN.prototype);
 const b=new ArrayBuffer(8);new DataView(b).setFloat64(0,32.5,true);const d=[1067&255,1067>>8,...new Uint8Array(b)];
 const v=inn.oemVals(d)[0];assert.strictEqual(v.id,1067);assert.strictEqual(v.value,32.5);assert.strictEqual(v.name,'Transmission fluid temp')});
test('C2 06 is retried twice, then reported as not ready',async()=>{const p=page();const inn=Object.create(p.O.INN.prototype);let n=0;
 inn.cmd=async()=>{n++;return {type:0xdd,d:[0xc2,0x06]}};const r=await inn.svc(0x2b);assert.strictEqual(n,3);assert.match(r.text,/not ready/)});
test('trans temp definitions stay separate: each checks its own echo and uses its own formula',()=>{const p=page();const E=id=>p.O.ENH.find(d=>d.id===id);
 const a=p.O.decodeEnh(E('tt_7e1_2118'),['61 18 1E 78 04']);assert.ok(a.ok);assert.strictEqual(+a.value.toFixed(1),81.9);
 const b=p.O.decodeEnh(E('tt_7e0_2118'),['61 18 1E 78 04']);assert.strictEqual(+b.value.toFixed(1),121.9);
 const c=p.O.decodeEnh(E('tt_7e1_2172'),['61 18 1E 78 04']);assert.ok(!c.ok,'a 21 18 reply must not decode as 21 72');
 const d=p.O.decodeEnh(E('tt_7e1_2172'),['61 72 1E']);assert.ok(!d.ok&&/too short/.test(d.err));
 const n=p.O.decodeEnh(E('tt_7e1_2172'),['7F 21 12']);assert.ok(!n.ok&&/sub-function not supported/.test(n.err));
 assert.strictEqual(new Set(p.O.ENH.map(d=>d.id)).size,p.O.ENH.length)});
test('Mode 06 answers from the truck (Dec 23 2026): long ones are cut by the clone, records stay aligned',()=>{const O=page().O;
 const m=(raw,mid)=>O.mode06Reply(Array.from(O.isoTpBytes(raw.split(' | '))),mid);
 let r=m('01B | 0:4602070B0188 | 1:0000018802080B | 2:034B0287FFFF02 | 3:81040000000000 | 4:00028201000000',2);
 assert.strictEqual(r.recs.map(x=>x.tid).join(),[7,8,0x81].join());assert(r.cut&&r.recs.every(x=>x.mid===2&&x.pass));
 r=m('01B | 0:463C85340000 | 1:000000003C8634 | 2:0000000000003C | 3:9034000C000C10 | 4:CC',0x3c);assert(r.recs.length===3&&!r.cut&&r.recs.every(x=>x.pass));
 r=m('013 | 0:46A50B240000 | 1:0000FFFFA50C24 | 2:00010000FFFF',0xa5);assert(r.recs.length===2&&r.recs[1].confirmed&&r.recs[1].val===1&&!r.cut)});
test('multi-frame ELM replies are joined',()=>{const p=page();assert.deepStrictEqual(Array.from(p.O.isoTpBytes(['00B','0: 46 A2 0C 24 00','1: 03 00 00 FF FF'])),[0x46,0xa2,0x0c,0x24,0,3,0,0,0xff,0xff])});
// --- Innova frame reassembly from captured replies ---
test('frames split across notifications are reassembled, bad checksum resyncs',()=>{const p=page();
 const got=[];const inn=new p.O.INN({writeBytes:async()=>{}},()=>{});inn.frame=f=>got.push(f.slice());
 const fr=(t,c,d)=>{const f=[t,c,d.length&255,d.length>>8,...d];let s=0;for(const x of f)s+=x;f.push(s&255);return f};
 const a=fr(0xda,0x46,[1,0x0c,0x0d,0x80]),b=fr(0xdd,0x44,[0xc1,0]);const junk=[0xda,0x46,0x01,0x00,0x01,0x99];
 inn.feed(a.slice(0,3));inn.feed([...a.slice(3),...junk,...b]);
 assert.strictEqual(got.length,2);assert.deepStrictEqual(Array.from(got[0]),a);assert.deepStrictEqual(Array.from(got[1]),b)});
test('mode 01 decodes match the truck (cat temp raw 0A BE = 455°F, PID 00 list = BFBEB993)',()=>{const p=page();
 assert.strictEqual(Math.round(p.O.BY_PID['3C'].dec(0x0a,0xbe)),455);assert.strictEqual(Math.round(p.O.BY_PID['0C'].dec(0x0d,0x80)),864)});

Promise.all(pending).then(()=>{console.log(fails?fails+' failed':'all passed');process.exitCode=fails?1:0});
