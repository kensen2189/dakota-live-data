// Proves every packet the experiments page may send matches the reviewed test table (rev 2) byte for byte,
// and that nothing outside that table is allowed. Run: node tests/exp_packets.test.js
const fs=require('fs'),vm=require('vm'),path=require('path');
const ctx={window:{}};vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(__dirname,'..','exp_packets.js'),'utf8'),ctx);
const P=ctx.window.EXP_PACKETS,A=ctx.window.EXP_ALLOWED;
const build=k=>{const [c,d]=k.split(':');const data=d?d.split(' ').map(x=>parseInt(x,16)):[];const f=[0xad,parseInt(c,16),data.length,...data];let s=0;for(const x of f)s+=x;f.push(s&255);return f.map(x=>x.toString(16).padStart(2,'0').toUpperCase()).join(' ')};
// Exact frames from the review table (the ones it writes out with checksums).
const TABLE={
 'E1:':'AD E1 00 8E','E7:':'AD E7 00 94','47:':'AD 47 00 F4','48:':'AD 48 00 F5','40:':'AD 40 00 ED','41:':'AD 41 00 EE',
 '43:':'AD 43 00 F0','45:':'AD 45 00 F2','46:00':'AD 46 01 00 F4','42:32 00 00 0D':'AD 42 04 32 00 00 0D 32','42:32 00 00 05':'AD 42 04 32 00 00 05 2A',
'61:01':'AD 61 01 01 10','61:2B 04':'AD 61 02 2B 04 3F','61:2F 04':'AD 61 02 2F 04 43',
 '4B:':'AD 4B 00 F8','01:':'AD 01 00 AE','4A:06 00':'AD 4A 02 06 00 FF','03:':'AD 03 00 B0','3F:':'AD 3F 00 EC',
 // Baseline rows: the table gives the bytes but not the checksum; these are the frames DakotaScan already sends on the truck.
 '46:01':'AD 46 01 01 F5','42:64 00 01 0C 05 0D 0B 11 06 07 42':'AD 42 0B 64 00 01 0C 05 0D 0B 11 06 07 42 E8','3C:01':'AD 3C 01 01 EB','3C:02':'AD 3C 01 02 EC'};
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
const keys=Object.keys(P).sort(),want=Object.keys(TABLE).sort();
ok(JSON.stringify(keys)===JSON.stringify(want),'allowlist has exactly the '+want.length+' reviewed packets (plus 62 with a returned reference)');
for(const k of want)ok(P[k]&&build(k)===TABLE[k],'byte for byte: '+TABLE[k]+'  ('+(P[k]||'missing')+')');
const no=[[0x06,[]],[0x06,[0x01]],[0x4a,[0x07,0x00]],[0x4a,[0x01]],[0x49,[]],[0x3e,[]],[0x70,[]],[0x72,[]],[0x73,[]],[0x75,[]],[0xfb,[]],[0x8c,[]],[0x8d,[]],[0x8e,[]],
 [0xe2,[]],[0xe3,[]],[0xe4,[]],[0xe5,[]],[0xe6,[]],[0xee,[]],[0xf0,[]],[0xf3,[]],[0x80,[4,0,0,0,0x65,0,0,0,4,0,6,0,0,1,0]],[0x3c,[0x05]],[0x3c,[0x03]],
 [0x05,[]],[0x04,[]],[0x61,[0x19,0x04]],[0x61,[0x2b,0x04,0x00]],[0x62,[0,0]],[0x62,[0x25]],[0x62,[0x25,0,0]],[0x46,[0x02]],[0x42,[0x32,0x00,0x01,0x0c]]];
for(const [c,d] of no)ok(!A(c,d),'refused: '+c.toString(16).toUpperCase()+' ['+d.map(x=>x.toString(16)).join(' ')+']');
const refs=new Set(['25 00']);ok(A(0x62,[0x25,0x00],refs)&&!A(0x62,[0x2f,0x04],refs)&&!A(0x62,[0x25,0x00])&&!A(0x62,[0x25,0x00],new Set()),'62 allowed only with a reference a validated 61 returned on this connection');
console.log(fail?'FAILED '+fail:'ALL PASSED');process.exit(fail?1:0);
