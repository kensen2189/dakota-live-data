// Injected into the page: replaces OBD.BLE with a fake Innova dongle built from the captured replies.
window.__fake=()=>{
 const O=window.OBD;
 const fr=(t,c,d)=>{const f=[t,c,d.length&255,d.length>>8,...d];let s=0;for(const x of f)s+=x;f.push(s&255);return f};
 const H=s=>s.trim().split(/\s+/).map(x=>parseInt(x,16));
 const pad=(arr,n)=>{const a=[...arr];while(a.length<n)a.push(0);return a};
 const modRes={
  '1':H('00 01 00 00 aa 01 00 01 00 10 1d 00 e8 07 00 00 1c 00 02'),
  '3':H('00 01 00 00 aa 03 00 02 00 02 1d 00 85 07 00 00 1c 00 02'),
  '4':H('00 01 00 00 aa 04 00 03 00 04 1d 00 1c 05 00 00 1c 00 02'),
  '17':H('00 01 00 00 aa 11 00 03 00 40 1d 00 00 05 00 00 1c 02 02 55 02 20 55 04 e0'),
  '9':H('00 01 00 00 aa 09 00 03 00 ff 1d 00 14 05 00 00 1c 01 02 a2 13 60'),
  '339':H('00 01 00 00 aa 53 01 03 00 ff 1d 00 04 05 00 00 1c 02 02 96 2c 20 96 30 20'),
  '178':H('00 01 00 00 aa b2 00 03 00 ff 1d 00 11 05 00 00 1c 00 02'),
  '306':H('00 01 00 00 aa 32 01 03 00 ff 1d 00 16 05 00 00 1c 00 02')};
 const vals={'13':[0x33],'1C':[1],'41':[0,7,0x65,0],'00':[191,190,185,147],'20':[128,31,160,25],'40':[254,208,0,0],'03':[1,1],'05':[0x80],'06':[0x80],'08':[0x80],'0F':[0x53],'14':[0xfe,0x80],'42':[0x36,0x77],'0C':[0x0d,0x80],'0D':[0],'04':[0x31],'11':[0x2a],'01':[0x00,0x07,0x65,0x00]};
 window.__writes=[];
 O.BLE=class{
  async open(log){this.log=log;log('FAKE dongle linked');this.mode='resp';this.list=[];this.on=false}
  modes(){return['resp','fast']}
  async write(s){/* ELM text: ignore, like the real thing mostly does */}
  send(f){const ch=[];for(let i=0;i<f.length;i+=20)ch.push(f.slice(i,i+20));let d=30;for(const c of ch){setTimeout(()=>this.onData&&this.onData('',new Uint8Array(c)),d);d+=15}}
  async writeBytes(b){b=[...b];window.__writes.push(b.map(x=>x.toString(16).padStart(2,'0')).join(' '));const c=b[1],d=b.slice(3,3+b[2]);if(window.__mute)return;const K=window.__fk||{};
   if(K.badsum&&c===K.badsum){const f=fr(0xda,c+1,[1,2,3]);f[f.length-1]^=0xff;return this.send(f)}
   if(K.junk&&c===K.junk)return this.send([0x11,0x22,0x33]);
   const ok=()=>this.send(fr(0xdd,c+1,[0xc1,0]));
   switch(c){
    case 0xe1:this.scanned=false;return this.send(fr(0xda,0xe2,pad([...'V01.00.18'].map(x=>x.charCodeAt(0)),16).concat(pad([...'V01.05.22'].map(x=>x.charCodeAt(0)),16))));
    case 0x47:return ok();
    case 0x48:this.armed=true;this.armedOnce=true;return setTimeout(()=>K.fail48?this.send(fr(0xdd,0x49,[0xc2,0x05])):ok(),1500);
    case 0x40:return this.send(fr(0xda,0x41,[...'1FAKEVIN000000000'].map(x=>x.charCodeAt(0))));
    case 0x41:return this.send(fr(0xda,0x42,H('01 03 04 05 06 07 08 09 0b 0c 0d 0e 0f 11 13 14 15 18 19 1c 1f 21 2c 2d 2e 2f 30 31 33 3c 3d 41 42 43 44 45 46 47 49 4a 4c')));
    case 0x43:return ok();
    case 0x42:this.list=d.slice(3).map(x=>x.toString(16).toUpperCase().padStart(2,'0'));return ok();
    case 0x45:{const p=this.list[0];return this.send(fr(0xda,0x46,[1,parseInt(p,16),...(vals[p]||[0])]))}
    case 0x46:ok();if(d[0]===1){if(K.streamDisarms)this.armed=false;this.on=true;let i=0;clearInterval(this.iv);this.iv=setInterval(()=>{if(!this.on)return;const p=this.list[i++%this.list.length];if((window.__fk||{}).no0c&&p==='0C')return;const v=(vals[p]||[0]).slice();if(p==='0C'){if(window.__rpm0){v[0]=0;v[1]=0}else v[1]=(v[1]+Math.floor(Math.random()*40))&255}if(p==='42'&&window.__crank){const t=(Date.now()-window.__crank)/1000;const mv=t<10?12550:t<12?9800:14100;v[0]=mv>>8;v[1]=mv&255}this.send(fr(0xda,0x46,[1,parseInt(p,16),...v]))},330)}else{this.on=false;clearInterval(this.iv)}return;
    case 0x05:{if(K.late05&&!this.l05){this.l05=1;return setTimeout(()=>{const b=[0x46];for(let c=0;c<8;c++)b.push(0xa2+c,0x0c,0x24,0,0,0,0,0xff,0xff);this.send(fr(0xda,0x06,b))},K.late05)}if(K.empty05)return this.send(fr(0xda,0x06,[]));const b=[0x46];for(let c=0;c<8;c++)b.push(0xa2+c,0x0c,0x24,0,c===4?3:0,0,0,0xff,0xff);b.push(0x46,0x21,0x80,0x01,0,0x40,0,0x20,0xff,0xff);return this.send(fr(0xda,0x06,b))}
    case 0xe7:return this.send(fr(0xda,0xe8,[0x25,0x04]));
    case 0x04:return setTimeout(()=>this.send(fr(0xdd,0x05,[0xc2,0x04])),400);
    case 0x4b:return this.send(fr(0xda,0x4c,[0x00,0x07,0x65,0x00,0x01]));
    case 0x01:{const v=[...'1FAKEVIN000000000'].map(x=>x.charCodeAt(0));const buf=[];for(let i=0;i<2491;i++)buf.push((i*7)&255);buf.splice(100,17,...v);if(K.late01&&!this.l01){this.l01=1;return setTimeout(()=>this.send(fr(0xda,0x02,buf)),K.late01)}this.send(fr(0xdd,0xc3,[0,0]));return setTimeout(()=>this.send(fr(0xda,0x02,buf)),800)}
    case 0x4a:return this.send(fr(0xda,0x4b,[1,0,...[...'1FAKEVIN000000000'].map(x=>x.charCodeAt(0)),0x44,0x41,0x4b,1,2,3,4]));
    case 0x03:return this.send(fr(0xdd,0x04,[0xc2,0x02]));
    case 0x3f:return this.send(fr(0xda,0x40,[0,0,0,0]));
    case 0x3c:{if(d[0]===1){if(K.no3c01||(K.rpmAfterHello&&!this.armedOnce))return;const r=window.__rpmv??850;return this.send(fr(0xda,0x3d,[r&255,r>>8]))}if(d[0]===2){let mv=window.__mv??13940;if(window.__crank){const t=(Date.now()-window.__crank)/1000;mv=t<10?12550:t<11.5?9450+Math.round(Math.random()*400):14100}return this.send(fr(0xda,0x3d,[mv&255,mv>>8]))}return ok()}
    case 0x61:{if(K.c206AfterScan&&this.scanned&&d[0]===0x2b)return this.send(fr(0xdd,0x62,[0xc2,0x06]));if(d.length===1&&d[0]===1){if(K.list61)return this.send(fr(0xda,0x62,K.list61));return this.send(fr(0xdd,0x62,[0xc2,0x04]))}if(d[0]===0x2b){if(K.ttArm){if(K.ttArm==='first'&&!this.armUsed){this.armed=false;this.armUsed=1}const slow=this.armed;this.armed=false;this.ttok=slow;return setTimeout(()=>this.send(fr(0xda,0x62,[0x25,0])),slow?1200:100)}return this.send(fr(0xda,0x62,[0x25,0]))}if(d[0]===0x2f){this.send(fr(0xdd,0xc3,[0,0]));return setTimeout(()=>this.send(fr(0xda,0x62,[0,0])),1500)}return this.send(fr(0xda,0x62,[0,0]))}
    case 0x62:{if(K.c202Once&&this.scanned2&&!this.did202){this.did202=1;return this.send(fr(0xdd,0x63,[0xc2,0x02]))}if(K.tt&&(!K.ttArm||this.ttok)){const v=new Uint8Array(new Float64Array([K.tt]).buffer);return this.send(fr(0xda,0x63,[d[0],d[1],...v]))}return this.send(fr(0xdd,0x63,[0xc2,0x02]))}
    case 0x80:{this.scanned=true;this.scanned2=true;const fn=d[4],sub=d[10];
     if(fn===0x64)return this.send(fr(0xda,0x81,pad([0xaa],512)));
     if(sub===3)return this.send(fr(0xda,0x81,H('20 00 00 00 aa 03 01 00 01 01 00 02 00 01 03 00 03 00 09 04 00 11 00 08 00 09 00 31 00 53 01 0b 00 b2 00 32 01')));
     const id=d[13]|d[14]<<8;
     if(sub===5){this.send(fr(0xdd,0xc3,[0,0]));if(id===0x153&&window.__stale)this.send(fr(0xda,0x81,pad(modRes['9'],261)));const r=modRes[String(id)];setTimeout(()=>this.send(r?fr(0xda,0x81,pad(r,261)):fr(0xda,0x81,H('02 00 00 00 11 00 00'))),300);return}
     if(sub===6){if(modRes[String(id)])modRes[String(id)]=modRes[String(id)].slice(0,17).concat([0,2]);return setTimeout(()=>this.send(fr(0xda,0x81,H('01 00 00 00 aa aa'))),300)}
    }}
  }
  async rearm(){}async reconnect(){}async close(){this.on=false;clearInterval(this.iv)}
 };
};
