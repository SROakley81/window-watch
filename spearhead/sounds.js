/* Sounds and theme music, taken from the Spearhead soundboard. Everything plays on a button push.
   Audio lives here, outside the page's own redraws, so the music carries on from screen to screen. */
window.SB=(()=>{
const store={get(k,d){try{return localStorage.getItem('sc-'+k)??d}catch{return d}},set(k,v){try{localStorage.setItem('sc-'+k,v)}catch{}}};
const TRACKS=[['eve','Eve of battle','Quiet and tense, for setup',87.272727],['temple','Temple city','Drums and flute for the Seraphon',87.272727],['clawpack','Under-empire','Skittering strings for the Skaven',83.478254],['battle','Clash of claws','War drums and brass',80]];
// [label, clips (one is picked each tap)]
const PADS=[[['Carnosaur roar','carnosaur1,carnosaur2'],['Carnosaur bite','bite1'],['Saurus war cry','warcry1,warcry2'],['Shield wall','shields1'],['Sunbolt','sunbolt1'],['Sotek’s gaze','sotek1'],['March','march1'],['Oldblood speaks','lizvoice1,lizvoice2,lizvoice3'],['Rat slain','lizslay1'],['Lizard falls','lizdown1'],['Seraphon win','winseraphon']],
[['Skaven boss speaks','clawlord1,clawlord2,clawlord3'],['Clanrat swarm','swarm1,swarm2'],['Rat Ogors','ratogor1,ratogor2'],['Ratling guns','ratling1'],['Warpfire','warpfire1'],['Skitterleap','skitter1'],['Gnawhole','gnawhole1'],['Run-run!','ratrun1,ratrun2'],['Rat dies','ratdown1,ratdown2'],['Misfire!','misfire1'],['Screaming bell','bell1'],['Skaven win','winskaven']],
[['Charge!','charge1'],['Clash','clash1,clash2'],['Shoot','shots1'],['Dice rattle','dice1'],['Draw card','card1'],['Critical hit','crit1'],['Saved!','save1'],['Missed','miss1'],['Objective','objective1'],['General slain','general1']]];
try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch{} // plays even with the ring switch on silent
let ac,sfx,mus,duck;const vol={vm:+store.get('vm',55),vs:+store.get('vs',100)};
const level=k=>(vol[k]/100)**1.6*(k==='vm'?1.3:1.15);
function init(){if(ac)return true;const C=window.AudioContext||window.webkitAudioContext;if(!C)return false;ac=new C();
  const lim=ac.createDynamicsCompressor();lim.threshold.value=-8;lim.ratio.value=8;lim.attack.value=.003;lim.release.value=.2;lim.connect(ac.destination);
  sfx=ac.createGain();mus=ac.createGain();duck=ac.createGain();sfx.gain.value=level('vs');mus.gain.value=level('vm');sfx.connect(lim);mus.connect(duck);duck.connect(lim);return true}
const cache={};
const load=n=>cache[n]??=fetch(`audio/${n}.mp3`).then(r=>{if(!r.ok)throw Error(r.status);return r.arrayBuffer()}).then(b=>new Promise((y,x)=>ac.decodeAudioData(b,y,x))).catch(e=>{delete cache[n];throw e});
let old,lock,warmed=false;
function wake(){if(!init())return false;if(ac.state!=='running')ac.resume().catch(()=>{});
  if(!navigator.audioSession&&!old){ // older iPhones: a silent media element unmutes Web Audio
    const n=800,b=new Uint8Array(44+n).fill(128),d=new DataView(b.buffer),s=(o,t)=>[...t].forEach((c,i)=>b[o+i]=c.charCodeAt(0));
    s(0,'RIFF');d.setUint32(4,36+n,true);s(8,'WAVEfmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,8000,true);d.setUint32(28,8000,true);d.setUint16(32,1,true);d.setUint16(34,8,true);s(36,'data');d.setUint32(40,n,true);
    old=new Audio(URL.createObjectURL(new Blob([b],{type:'audio/wav'})));old.loop=true;old.play().catch(()=>{old=null})}
  return true}
const stay=async()=>{try{if(!lock||lock.released)lock=await navigator.wakeLock.request('screen')}catch{}};
const live=new Set(),last={};let duckT,job=0,cur=null,on=false,note='',timer,due=0,ti=+store.get('track',0)%4||0;
const api={TRACKS,PADS,vol,change:()=>{},get on(){return on},get track(){return ti},get note(){return note},get live(){return live.size},get state(){return ac?.state}};
async function fire(list){if(!wake())return;stay();const clips=list.split(',');
  let c=clips[Math.random()*clips.length|0];if(clips.length>1&&c===last[list])c=clips[(clips.indexOf(c)+1)%clips.length];last[list]=c;
  let b;try{b=await load(c)}catch{note='That sound did not load. Tap it again.';api.change();return}
  const s=ac.createBufferSource();s.buffer=b;if(!/round|win|crit/.test(c))s.playbackRate.value=.96+Math.random()*.08;
  s.connect(sfx);s.start();live.add(s);s.onended=()=>live.delete(s);
  duck.gain.setTargetAtTime(.4,ac.currentTime,.04);clearTimeout(duckT);duckT=setTimeout(()=>duck.gain.setTargetAtTime(1,ac.currentTime,.35),b.duration*800)}
function hush(){if(!ac)return;for(const s of live)try{s.stop()}catch{}live.clear();clearTimeout(duckT);duck.gain.setTargetAtTime(1,ac.currentTime,.1)}
// music: each track loops twice, then fades into the next, until someone pauses it
const PAD=.25;
const fade=(c,t)=>{if(!c)return;c.g.gain.cancelScheduledValues(ac.currentTime);c.g.gain.setTargetAtTime(0,ac.currentTime,t/4);c.s.stop(ac.currentTime+t*1.5)};
async function play(i=ti){if(!wake())return;stay();ti=(i+4)%4;on=true;store.set('track',ti);store.set('on',1);const id=++job,[k,,,len]=TRACKS[ti];clearTimeout(timer);note='Loading';api.change();
  let b;try{b=await load('m_'+k)}catch{if(id===job){on=!!cur;note='Music did not load. Tap play again.';api.change()}return}
  if(id!==job)return;fade(cur,2);for(const m of TRACKS)if(m[0]!==k)delete cache['m_'+m[0]]; // keep one decoded track in memory
  const s=ac.createBufferSource(),g=ac.createGain();s.buffer=b;s.loop=true;s.loopStart=PAD/2;s.loopEnd=Math.min(b.duration,PAD/2+len);
  g.gain.value=0;g.gain.setTargetAtTime(1,ac.currentTime,.4);s.connect(g);g.connect(mus);s.start(0,PAD);cur={s,g};note='';api.change();
  due=ac.currentTime+len*2;const chk=()=>{if(!on||id!==job)return;if(ac.currentTime>=due)play(ti+1);else timer=setTimeout(chk,2000)};timer=setTimeout(chk,2000)}
function pause(){on=false;job++;store.set('on',0);clearTimeout(timer);fade(cur,.6);cur=null;note='';api.change()}
function setVol(k,v){vol[k]=+v;store.set(k,v);if(ac)(k==='vm'?mus:sfx).gain.setTargetAtTime(level(k),ac.currentTime,.02)}
// if music was on last time, it comes back with the first tap (phones only allow sound after a tap)
let again=store.get('on','0')==='1';
document.addEventListener('click',e=>{const own=e.target.closest?.('#mus');if(again){again=false;if(!own&&!on)play()}else if(ac)wake();
  if(ac&&!warmed){warmed=true;const q=PADS.flat().flatMap(p=>p[1].split(','));[0,1,2].forEach(async()=>{while(q.length)await load(q.shift()).catch(()=>{})})}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&ac){wake();if(on)stay()}});
return Object.assign(api,{fire,hush,play,pause,setVol})})();
