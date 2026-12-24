// Injected into the page with fake_elm.js. 21 30 is the shifter and 21 31 reacts to the A/C; both are made up, for the guided tests only.
// The truck: key, engine, coolant and transmission warming up, battery voltage.
module.exports=()=>{const T=window.__T={key:0,run:0,rest:12300,ect:12,tcm:55,spd:0};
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
  if(q==='2117'&&to==='7E0'){if(T.noLp)return [['7E8',[0x7f,0x21,0x31]]];const w=T.want??(T.spd?120:52),v=T.psi??w-2;return [['7E8',[0x61,0x17,0x38,0x40,v,0,w]]]}
  if(q==='2110'&&T.gear!=null&&!T.noTurb){const r=T.run?800:0,t=T.spd?1500:T.gear%2?r*.95|0:0;return [['7E8',[0x61,0x10,r>>8,r&255,t>>8,t&255,0,T.spd]]]}if(q==='2110')return [['7E8',[0x61,0x10,T.run?3:0,Math.round(T.ect)]]];if(q==='2130')return [['7E8',[0x61,0x30,T.gear??1]]];if(q==='2131')return [['7E8',[0x61,0x31,0xa6,T.ac?1:0]]];if(q==='2112')return [['7E8',[0x61,0x12,1]]];
  if(q==='2201AE'&&to==='7E0')return [['7E8',[0x62,1,0xae,T.run?7:0]]];
  if(b[0]===0x22||b[0]===0x21)return [[to==='7E1'?'7E9':'7E8',[0x7f,b[0],0x31]]];
  return null}};
