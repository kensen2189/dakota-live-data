// Injected into the page: replaces OBD.BLE with a simulated generic BLE ELM327 adapter on a CAN 11-bit 500k truck.
// window.__ek knobs: clone (says OK to ATCAF0/ATSH but ignores them, answers multi-frame with one frame, no AT@1),
// noAuto (the automatic protocol search fails until ATSP6), slow (ms added to every reply).
window.__fakeElm=()=>{
 const O=window.OBD;window.__elmTx=[];
 const H=s=>s.trim().split(/\s+/).map(x=>parseInt(x,16));const hx=b=>b.toString(16).toUpperCase().padStart(2,'0');
 const ascii=s=>[...s].map(c=>c.charCodeAt(0));
 // what each module answers (service + data bytes)
 const PCM={'0100':H('41 00 BE 3F A8 13'),'0120':H('41 20 90 15 B0 15'),'0140':H('41 40 7A DC 00 00'),'0101':H('41 01 00 07 E5 00'),
  '010C':H('41 0C 0D 20'),'010D':H('41 0D 00'),'0105':H('41 05 7B'),'010C0D05':H('41 0C 0D 20 0D 00 05 7B'),'0142':H('41 42 36 B0'),
  '0902':[0x49,0x02,0x01,...ascii('1FAKEVIN000000000')],'0904':[0x49,0x04,0x01,...ascii('05150650AB      ')],'03':H('43 00'),'07':H('47 00'),'0A':H('4A 00')};
 // Misfire results: two records for cylinder 1, one for cylinder 2 (multi-frame, so the last frame carries padding).
 PCM['06A2']=H('46 A2 0B 24 00 00 00 00 FF FF A2 0C 24 00 03 00 00 FF FF');PCM['06A3']=H('46 A3 0C 24 00 05 00 00 FF FF');
 const TCM={'0100':H('41 00 80 00 00 00'),'2118':H('61 18 1E 78 04'),'2172':H('7F 21 12')};
 O.BLE=class{
  async open(log){this.log=log;window.__fakeDrop=()=>{this.dead=true;this.onClose&&this.onClose()};log('FAKE ELM327 linked');this.mode='resp';this.st={e:1,h:0,s:1,caf:1,sh:'7DF',sp:0,auto:0,l:0};this.buf=''}
  modes(){return['resp','fast']}
  async rearm(){}
  // window.__fakeDrop() cuts the link and power-cycles the adapter (what cranking can do); reconnect brings it back with default settings.
  async reconnect(){if(window.__dropTries>0){window.__dropTries--;throw new Error('GATT connect failed')}this.dead=false;this.buf='';this.st={e:1,h:0,s:1,caf:1,sh:'7DF',sp:0,auto:0,l:0}}
  async writeBytes(b){this.buf+=String.fromCharCode(...b)}  // Innova hello bytes: garbage to an ELM, kept until the next CR
  async write(s){if(this.dead)throw new Error('GATT Server is disconnected');this.buf+=s;let i;while((i=this.buf.search(/[\r\n]/))>=0){const line=this.buf.slice(0,i);this.buf=this.buf.slice(i+1);if(line.length||i===0)this.cmd(line)}}
  out(txt){const K=window.__ek||{};const s=txt+'\r\r>';setTimeout(()=>{if(this.dead)return;for(let i=0;i<s.length;i+=20){const c=s.slice(i,i+20);this.onData&&this.onData(c,new Uint8Array(ascii(c)))}},30+(K.slow||0))}
  fmt(id,bytes){const S=this.st,sp=S.s?' ':'';const j=a=>a.map(hx).join(sp);
   if(bytes.length<=7||(window.__ek||{}).clone&&!S.h){if(bytes.length>7&&(window.__ek||{}).clone)bytes=bytes.slice(0,6);
    const body=S.caf?(S.h?[bytes.length,...bytes]:bytes):[bytes.length,...bytes];return [(S.h?id+sp:'')+j(body)]}
   // multi-frame
   const fr=[[0x10|(bytes.length>>8),bytes.length&255,...bytes.slice(0,6)]];for(let k=6,n=1;k<bytes.length;k+=7,n++){const f=[0x20|(n&15),...bytes.slice(k,k+7)];while(f.length<8)f.push(0);fr.push(f)}
   if(S.h||!S.caf)return fr.map(f=>(S.h?id+sp:'')+j(f));
   return [hx(bytes.length).padStart(3,'0'),...fr.map((f,n)=>n.toString(16).toUpperCase()+':'+sp+j(n?f.slice(1):f.slice(2)))]}
  // window.__late = ms: the next reply comes that late (once)
  cmd(raw){window.__elmTx.push(raw);if(window.__late){const ms=window.__late;window.__late=0;setTimeout(()=>{this.cmd(raw);window.__elmTx.pop()},ms);return}const K=window.__ek||{},S=this.st;const c=raw.replace(/\s/g,'').toUpperCase();const echo=S.e?raw+'\r':'';
   if(!/^[A-Z0-9@]*$/.test(c)||!c)return this.out(echo+'?');
   if(c.startsWith('AT')){const a=c.slice(2);let r='OK';
    if(a==='Z'){Object.assign(S,{e:1,h:0,s:1,caf:1,sh:'7DF',sp:0,auto:0});r='\r\rELM327 v1.5'}
    else if(a==='I')r='ELM327 v1.5';else if(a==='@1')r=K.clone?'?':'OBDII to RS232 Interpreter';
    else if(a==='RV')r='12.4V';else if(a==='DPN')r=S.sp===6?'6':'A6';else if(a==='DP')r='AUTO, ISO 15765-4 (CAN 11/500)';
    else if(/^E[01]$/.test(a))S.e=+a[1];else if(/^H[01]$/.test(a))S.h=+a[1];else if(/^S[01]$/.test(a))S.s=+a[1];else if(/^L[01]$/.test(a))S.l=+a[1];
    else if(/^CAF[01]$/.test(a)){if(!K.clone)S.caf=+a[3]}
    else if(/^SH[0-9A-F]{3}$/.test(a)){if(!K.clone)S.sh=a.slice(2)}
    else if(/^SP[0-9A-C]$/.test(a))S.sp=parseInt(a[2],16);
    else if(/^(AT[0-2]|D|WS|ST[0-9A-F]{2}|CRA.*|AR|DP)$/.test(a)){}
    else r='?';
    return this.out(echo+r)}
   if(c.startsWith('ST'))return this.out(echo+'?');
   if(K.noAuto&&S.sp===0)return this.out(echo+'SEARCHING...\rUNABLE TO CONNECT');
   let req=c;if(!S.caf){const n=parseInt(c.slice(0,2),16);req=c.slice(2,2+n*2)}
   const lines=[];const tgt=S.sh;
   // window.__ekDyn(request, address) can answer for a truck that changes over time: a list of [reply id, bytes], or nothing
   const dyn=window.__ekDyn&&window.__ekDyn(req,tgt);if(dyn){for(const [id,b] of dyn)lines.push(...this.fmt(id,b));return this.out(echo+(lines.length?lines.join('\r'):'NO DATA'))}
   if((tgt==='7DF'||tgt==='7E0')&&PCM[req])lines.push(...this.fmt('7E8',PCM[req]));
   if((tgt==='7DF'||tgt==='7E1'||K.clone)&&TCM[req])lines[K.tcmFirst?'unshift':'push'](...this.fmt('7E9',TCM[req]));
   return this.out(echo+(lines.length?lines.join('\r'):'NO DATA'))}
  async close(){this.onClose&&this.onClose()}
 };
};
