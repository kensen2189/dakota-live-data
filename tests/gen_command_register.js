// Writes COMMAND_REGISTER.md from the code itself (exp_packets.js and the PHASES/TESTS in exp.js), so it can't drift.
// node tests/gen_command_register.js          → rewrite the file
// node tests/gen_command_register.js --check  → exit 1 if the committed file is out of date
const fs=require('fs'),vm=require('vm'),path=require('path');const root=path.join(__dirname,'..');
const ctx={window:{}};vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(root,'exp_packets.js'),'utf8'),ctx);
const P=ctx.window.EXP_PACKETS;const js=fs.readFileSync(path.join(root,'exp.js'),'utf8');
const ver=js.match(/const VER='([^']+)'/)[1];
const frame=k=>{const [c,d]=k.split(':');const data=d?d.split(' ').map(x=>parseInt(x,16)):[];const f=[0xad,parseInt(c,16),data.length,...data];let s=0;for(const x of f)s+=x;f.push(s&255);return f.map(x=>x.toString(16).padStart(2,'0').toUpperCase()).join(' ')};
const ph=js.slice(js.indexOf('const PHASES={'),js.indexOf('};',js.indexOf('const PHASES={')));
const phases=[...ph.matchAll(/ (\w):\{n:(\d),name:'([^']+)',need:'(\w+)'(?:,list:\[([^\]]*)\])?(?:,tt:\[([^\]]*)\])?(?:,list2:\[([^\]]*)\])?/g)];
const tests={};for(const m of js.matchAll(/\n (\w+):\{name:'([^']+)',pre:\[([^\]]*)\]/g))tests[m[1]]={name:m[2],pre:m[3].replace(/'/g,'').split(',').filter(Boolean)};
const ids=s=>(s||'').replace(/'/g,'').split(',').filter(Boolean);
const L=[];
L.push('# Maddox experiments: exact command register','');
L.push('Generated from the code by `node tests/gen_command_register.js` for **'+ver+'**. Source of truth: `exp_packets.js` (the allowlist) and `exp.js` (buttons and tests). `tests/exp_packets.test.js` checks every frame byte for byte and checks that refused commands stay refused; `--check` on the generator fails if this file is out of date.','');
L.push('## The guard','');
L.push('Every transmission goes through one guard (`connect()` wraps `tr.writeBytes`). Before each frame it checks the header, length and checksum, that the frame is on the list below, and, for 62, that the reference was returned by a validated 61 reply on this connection. It also refuses after a stop, an unstable link, a damaged reply or bytes outside a frame; after a stop only the stream cleanup frames 46 00 and 43 may go out.','');
L.push('## Allowed frames','','| Exact frame | Used by |','|---|---|');
for(const k of Object.keys(P))L.push('| `'+frame(k)+'` | '+P[k]+' |');
L.push('| `AD 62 02 r0 r1 sum` | T5, T10: only the 2-byte non-zero reference a validated 61 reply returned on this connection (truck, Dec 13: `25 00`). T4 never sends 62. |','');
L.push('## Buttons','');
for(const m of phases){const list=ids(m[5]),tt=ids(m[6]),list2=ids(m[7]);
 const parts=[...list,...tt.map(x=>m[2]==='2'?'trans temp at '+x+' min after button 2 (no re-init)':'trans temp (retry after a fresh hello if empty)'),...list2];
 L.push('**'+m[3]+'** (engine must be '+(m[4]==='off'?'OFF, key ON':'running')+'): '+parts.join(', ')+'.','')}
L.push('- Engine check before each button: plug voltage (3C 02) and RPM (3C 01, then the stream as a fallback). Only measured RPM confirms the engine state. If RPM can\'t be read, the voltage is recorded as a hint and Ken confirms on screen; no answer means nothing runs.');
L.push('- Button 2 (warm-up watch) never re-initializes: each reading is BQ (10 s live data) then T5 on the existing discovery, labeled `warm-up watch (no re-init)`.');
L.push('- Button 3 and "Read trans temp now": BQ then T5; if T5 has no value, one fresh hello (I1) and one retry, labeled `retry after fresh hello (re-init)`.');
L.push('- After button 1 the page polls 3C 01 every 2 s (up to 30 min, only while no test runs) to record the real engine start time, separate from the button 2 press.','');
L.push('## Tests','','| Id | Test | Runs first |','|---|---|---|');
for(const k of Object.keys(tests))L.push('| '+k+' | '+tests[k].name+' | '+(tests[k].pre.join(', ')||'–')+' |');
L.push('','## Not on the list (refused before Bluetooth)','');
L.push('- AD 05 (Mode 06) and AD 04 (Mode 05): removed in 2.0 after the truck refused both with C2 04 (Dec 13, three times). Recorded as physically rejected.');
L.push('- Never sent: AD 06 (Mode 08 and actuations), 4A subs other than 06, 49, 3E, 70-75, FB, 8C-8E, E2-E6 (E5 = chip id), EE, F0-F3, the 0x80 module tunnel, 3C subs other than 01/02, and any erase, reset, flash or mode-switch command.');
const out=L.join('\n')+'\n';const f=path.join(root,'COMMAND_REGISTER.md');
if(process.argv.includes('--check')){const cur=fs.existsSync(f)?fs.readFileSync(f,'utf8'):'';if(cur!==out){console.log('FAIL COMMAND_REGISTER.md is out of date: run node tests/gen_command_register.js');process.exit(1)}console.log('PASS COMMAND_REGISTER.md matches the code');}
else{fs.writeFileSync(f,out);console.log('wrote COMMAND_REGISTER.md ('+Object.keys(P).length+' frames, '+phases.length+' buttons, '+Object.keys(tests).length+' tests)')}
