'use strict';
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const VAL = {p:1,n:3,b:3,r:5,q:9,k:100};
const NAME = {p:'pawn',n:'knight',b:'bishop',r:'rook',q:'queen',k:'king'};
const TITLES = {lessons:'Lessons',games:'My games',puzzles:'Puzzles',settings:'Settings'};

/* ================= lesson content ================= */
const LESSONS = {
  hang: {label:'Unprotected pieces', short:'Left a piece unprotected', puz:['hangingPiece'],
    idea:'Most club games are decided by a piece that was simply left where it could be taken. The fix is a two-question check you do before letting go of any piece: "Can it be captured on this square?" and "If it is, can I take back with something worth the same or less?" Also look at what your moved piece was protecting. When a defender walks away, the piece it guarded can become loose.',
    habit:'Before every move: can it be taken there, and who takes back?', yt:'chess how to stop hanging pieces'},
  fork: {label:'Double attacks (forks)', short:'Walked into a double attack', puz:['fork'],
    idea:'A fork is one enemy piece attacking two of yours at once, so you can only save one. Knights are the usual forkers because their jumps are hard to see. Warning signs: your king and queen (or two rooks) a knight-jump apart, two pieces with no defender, or pieces lined up where their queen can hit both.',
    habit:'Look at every square their knights and queen can reach next move.', yt:'chess forks double attack beginner'},
  mate: {label:'King safety', short:'Left the king unsafe', puz:['mateIn1','mateIn2'],
    idea:'Some of your losses come from your king being exposed: pawns in front of it moved or traded, defenders taken away, or enemy pieces lined up against it. Solving mating puzzles trains you to see these attacks coming, for your opponent and for you. In your own games, keep the pawns in front of your castled king where they are unless you have a clear reason.',
    habit:'Each move, check which enemy pieces could reach the squares around your king.', yt:'chess king safety for beginners'},
  missed: {label:'Spotting tactics', short:'Missed a strong move', puz:['pin','skewer','discoveredAttack'],
    idea:'In these moments you had a winning blow and played something else. Strong players do not see more moves; they look in a fixed order: checks first, then captures, then threats. Pins, skewers and discovered attacks are the patterns that hide most often, so these puzzles focus on them.',
    habit:'Before you move, list every check and capture, for both sides.', yt:'chess checks captures threats'},
  slip: {label:'Quiet moves and defence', short:'Drifted without a plan', puz:['quietMove','defensiveMove'],
    idea:'Here nothing was lost on the spot, but the move made your position clearly worse. Often the best move is a quiet one: improving a badly placed piece, defending a weak point in advance, or taking away a square from the opponent. These puzzles have no flashy captures, and that is exactly what makes them good training.',
    habit:'When nothing is attacked, improve your worst piece.', yt:'chess how to find a plan beginner'}
};
const PUZ_THEMES = {mixed:{label:'Mixed',puz:['hangingPiece','fork','mateIn1','mateIn2','pin','skewer','discoveredAttack']}};
for (const k in LESSONS) PUZ_THEMES[k] = LESSONS[k];

/* ================= storage ================= */
const LS = {get(k,d){try{const v=localStorage.getItem('cc.'+k);return v==null?d:JSON.parse(v)}catch(e){return d}},
            set(k,v){try{localStorage.setItem('cc.'+k,JSON.stringify(v))}catch(e){}}};
const DB = {p:null,
  open(){return this.p||(this.p=new Promise((res,rej)=>{const r=indexedDB.open('chesscoach',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}))},
  async get(k){try{const d=await this.open();return await new Promise(res=>{const q=d.transaction('kv').objectStore('kv').get(k);q.onsuccess=()=>res(q.result);q.onerror=()=>res(undefined)})}catch(e){return undefined}},
  async set(k,v){try{const d=await this.open();await new Promise(res=>{const t=d.transaction('kv','readwrite');t.objectStore('kv').put(v,k);t.oncomplete=res;t.onerror=res})}catch(e){}}};

const S = {user:LS.get('user','Crasher1984'), max:LS.get('max',300), rating:LS.get('rating',null), prating:LS.get('prating',null),
  puz:LS.get('puz',{solved:{},stats:{}}), rev:LS.get('rev',{}), lines:LS.get('lines',{}), bestU:LS.get('bestU',{}), lastSync:LS.get('lastSync',null), repPrac:LS.get('repPrac',{}), repeats:[], fullMax:LS.get('fullMax',0), games:[], mistakes:[], evals:{}, part:{}, puzzles:null,
  engine:{busy:false,failed:false}, sync:{busy:false,msg:''}};

/* ================= PGN + analysis ================= */
const winPct = cp => {cp=Math.max(-1000,Math.min(1000,cp));return 50+50*(2/(1+Math.exp(-0.00368208*cp))-1)};
async function parsePGNAsync(text,onProg){
  const parts=String(text).replace(/\r/g,'').split(/\n(?=\[Event )/).map(x=>x.trim()).filter(x=>x.startsWith('['));
  const out=[];let t0=Date.now();
  for(let i=0;i<parts.length;i++){
    const g=parseGame(parts[i]);if(g&&g.plies.length)out.push(g);
    if(Date.now()-t0>60){if(onProg)onProg(i+1,parts.length);await new Promise(r=>setTimeout(r,0));t0=Date.now()}
  }
  return out;
}
// Only the parsed game itself is stored; mistakes (ms) point back at the game and are rebuilt on load.
const saveParsed=games=>DB.set('parsed',JSON.stringify({v:3,games},(k,v)=>k==='ms'||k==='engine'?undefined:v));
const gameTime=g=>{const d=(g.h.UTCDate||'').replace(/\./g,'-'),t=g.h.UTCTime||'00:00:00';const x=Date.parse(`${d}T${t}Z`);return isNaN(x)?0:x};
function loadingView(msg){$('v-lessons').innerHTML=`<div class="empty"><div class="spinner"></div><p style="margin-top:14px">${esc(msg)}</p></div>`}
function parsePGN(text){
  return String(text).replace(/\r/g,'').split(/\n(?=\[Event )/).map(s=>s.trim()).filter(s=>s.startsWith('[')).map(parseGame).filter(g=>g&&g.plies.length);
}
function parseGame(t){
  const h={};t.replace(/^\[(\w+)\s+"(.*)"\]\s*$/gm,(_,k,v)=>{h[k]=v;return ''});
  if(h.Variant&&!/^(standard|from position)$/i.test(h.Variant))return null;
  const body=t.split('\n').filter(l=>!l.startsWith('[')).join(' ');
  let c;try{c=h.FEN?new Chess(h.FEN):new Chess()}catch(e){return null}
  const plies=[];let depth=0,hasEval=false,vOwner=null,vBuf=null;
  for(const tk of body.match(/\{[^}]*\}|\(|\)|[^\s(){}]+/g)||[]){
    if(tk==='('){depth++;if(depth===1){vOwner=plies[plies.length-1]||null;vBuf=[]}continue}
    if(tk===')'){depth--;if(depth===0&&vOwner&&vBuf&&vBuf.length&&!vOwner.varSan)vOwner.varSan=vBuf;if(depth===0){vOwner=null;vBuf=null}continue}
    if(depth>0){if(depth===1&&vBuf&&tk[0]!=='{'){const v=tk.replace(/^\d+\.+/,'').replace(/[?!]+$/,'');if(v&&!/^(1-0|0-1|1\/2-1\/2|\*)$/.test(v)&&v[0]!=='$')vBuf.push(v)}continue}
    if(tk[0]==='{'){const p=plies[plies.length-1];if(!p)continue;const cm=tk.slice(1,-1);
      const e=cm.match(/\[%eval\s+([^\]\s]+)/);
      if(e){hasEval=true;p.ev=e[1][0]==='#'?(e[1].includes('-')?-1:1)*(10000-Math.abs(parseInt(e[1].slice(1),10))*10):Math.round(parseFloat(e[1])*100)}
      const j=cm.match(/(\S+) was best\./);if(j)p.bestSan=j[1];
      continue}
    let s=tk.replace(/^\d+\.+/,'');
    if(!s||/^(1-0|0-1|1\/2-1\/2|\*)$/.test(s)||s[0]==='$')continue;
    s=s.replace(/[?!]+$/,'');
    const fb=c.fen(),mv=c.move(s,{sloppy:true});if(!mv)break;
    plies.push({san:mv.san,from:mv.from,to:mv.to,piece:mv.piece,captured:mv.captured,color:mv.color,flags:mv.flags,promotion:mv.promotion,fb,fa:c.fen(),ev:null,check:c.in_check()});
  }
  const last=plies[plies.length-1];
  if(last&&last.ev==null&&hasEval){if(c.in_checkmate())last.ev=last.color==='w'?10000:-10000;else if(c.in_draw())last.ev=0}
  const id=(h.Site||'').split('/').pop()||(h.White+h.Black+h.UTCDate+h.UTCTime);
  return {h,plies,hasEval,id,white:h.White||'?',black:h.Black||'?',date:(h.UTCDate||h.Date||'').replace(/\./g,'-'),url:h.Site&&/^https:\/\/lichess\.org\//.test(h.Site)?h.Site:null};
}
function myColor(g,me){me=me.toLowerCase();return g.white.toLowerCase()===me?'w':g.black.toLowerCase()===me?'b':null}
function bestMove(p){
  const c=new Chess(p.fb);let mv=null;
  if(p.bestSan)mv=c.move(p.bestSan.replace(/[?!]+$/,''),{sloppy:true});
  else if(p.bestUci)mv=c.move({from:p.bestUci.slice(0,2),to:p.bestUci.slice(2,4),promotion:p.bestUci[4]||'q'});
  if(!mv||mv.san===p.san)return null;
  mv.fb=p.fb;mv.fa=c.fen();return mv;
}
function forkTargets(r){
  const parts=r.fa.split(' ');parts[1]=r.color;parts[3]='-';
  const c=new Chess();if(!c.load(parts.join(' ')))return [];
  const t=c.moves({square:r.to,verbose:true}).filter(x=>x.captured&&VAL[x.captured]>=3).map(x=>({sq:x.to,p:x.captured}));
  if(r.check&&!t.some(x=>x.p==='k')){
    let ks=null;new Chess(r.fa).board().forEach((row,ri)=>row.forEach((q,fi)=>{if(q&&q.type==='k'&&q.color!==r.color)ks='abcdefgh'[fi]+(8-ri)}));
    const bb=new Chess(r.fa);bb.remove(r.to);if(ks&&!bb.in_check())t.push({sq:ks,p:'k'});
  }
  return t;
}
function hanging(fa,r){
  const c=new Chess(fa);let best=null;
  for(const x of c.moves({verbose:true})){
    if(!x.captured||x.captured==='p')continue;
    const v=VAL[x.captured],a=VAL[x.piece];c.move(x);
    const def=c.moves({verbose:true}).some(y=>y.to===x.to);c.undo();
    const gain=def?v-a:v,isReply=r&&r.to===x.to&&r.from===x.from;
    if(!best||gain>best.gain||(gain===best.gain&&isReply))best={sq:x.to,p:x.captured,by:x.piece,from:x.from,gain,free:!def};
  }
  return best;
}
function classify(m){
  const g=m.g,p=g.plies[m.i],r=g.plies[m.i+1],sg=g.col==='w'?1:-1;
  m.reply=r||null;
  if((r&&r.san.includes('#'))||(p.ev!=null&&sg*p.ev<=-9000)){m.theme='mate';return}
  if(r){const f=forkTargets(r);if(f.length>=2){m.theme='fork';m.targets=f;return}}
  const h=hanging(p.fa,r);if(h&&h.gain>=2){m.theme='hang';m.hang=h;return}
  if(m.best&&(m.best.san.includes('#')||(m.best.captured&&VAL[m.best.captured]>=3))){m.theme='missed';return}
  m.theme='slip';
}
function findMistakes(g){
  g.col=myColor(g,S.user);if(!g.col)return [];
  const sg=g.col==='w'?1:-1,out=[];
  g.plies.forEach((p,i)=>{
    if(p.color!==g.col)return;
    const b=i?g.plies[i-1].ev:20,a=p.ev;if(b==null||a==null)return;
    const wa=winPct(sg*a),d=winPct(sg*b)-wa;if(d<20||wa>=90)return;
    const m={g,i,drop:d,kind:d>=30?'Blunder':'Mistake'};m.best=bestMove(p)||bestMove({fb:p.fb,san:p.san,bestUci:S.bestU[g.id+':'+i]});classify(m);out.push(m);
  });
  return out;
}
function applyEvals(g){
  const e=S.evals[g.id];if(!e||g.hasEval)return;
  e.ev.forEach((v,i)=>{if(g.plies[i])g.plies[i].ev=v});
  for(const k in e.b)if(g.plies[k])g.plies[k].bestUci=e.b[k];
  g.engine=true;
}
function rebuild(){
  S.mistakes=[];
  for(const g of S.games){g.col=myColor(g,S.user);g.ms=findMistakes(g);S.mistakes.push(...g.ms)}
  S.repeats=findRepeats();
}
const analysed=g=>g.hasEval||g.engine;
const opp=g=>g.col==='w'?g.black:g.white;
const oppElo=g=>g.col==='w'?g.h.BlackElo:g.h.WhiteElo;
/* Repeated mistakes: the same position (pieces, side to move, castling rights) where you played the same
   losing move in two or more different games. A smaller drop counts here than for a normal mistake,
   because doing it again and again is what makes it worth fixing. */
const REP_MIN=12;
const posKey=fen=>fen.split(' ').slice(0,3).join(' ');
function findRepeats(){
  const map=new Map();
  for(const g of S.games){
    if(!g.col||!analysed(g))continue;
    const sg=g.col==='w'?1:-1;
    g.plies.forEach((p,i)=>{
      if(p.color!==g.col)return;
      const b=i?g.plies[i-1].ev:20,a=p.ev;if(b==null||a==null)return;
      const wa=winPct(sg*a),d=winPct(sg*b)-wa;if(d<REP_MIN||wa>=90)return;
      const k=posKey(p.fb)+'|'+p.from+p.to+(p.promotion||'');
      let e=map.get(k);if(!e)map.set(k,e={key:k,fen:p.fb,col:g.col,hits:[]});
      if(!e.hits.some(h=>h.g.id===g.id))e.hits.push({g,i,drop:d});
    });
  }
  const out=[...map.values()].filter(e=>e.hits.length>=2);
  for(const e of out){
    e.hits.sort((a,b)=>gameTime(b.g)-gameTime(a.g));
    const h=e.hits[0];e.mv=h.g.plies[h.i];e.move=Math.floor(h.i/2)+1;
    e.drop=e.hits.reduce((s,x)=>s+x.drop,0)/e.hits.length;
    e.lost=e.hits.filter(x=>{const r=x.g.h.Result;return (r==='1-0'&&x.g.col==='b')||(r==='0-1'&&x.g.col==='w')}).length;
  }
  return out.sort((a,b)=>b.hits.length-a.hits.length||b.drop-a.drop);
}
// Best move for a repeated mistake: from any of the games that has one, else from the engine on demand.
function repBest(e){
  if(e.best!==undefined)return e.best;
  e.best=null;
  for(const h of e.hits){const bm=bestMove(h.g.plies[h.i]);if(bm){e.best=bm;break}}
  return e.best;
}
async function repBestEngine(e){
  if(repBest(e))return e.best;
  await getEngine();const r=await evalFen(e.fen,1200);
  const c=new Chess(e.fen),mv=c.move({from:r.best.slice(0,2),to:r.best.slice(2,4),promotion:r.best[4]||undefined});
  if(mv&&mv.from+mv.to!==e.mv.from+e.mv.to){mv.fb=e.fen;mv.fa=c.fen();e.best=mv}
  return e.best;
}
const themeCount=()=>{const c={};for(const k in LESSONS)c[k]=0;S.mistakes.forEach(m=>c[m.theme]++);return c};

/* ================= words ================= */
function moveWords(mv,who){
  const yours=who==='they'?'their':'your',other=who==='they'?'your':'their';
  let s;
  if(mv.flags&&mv.flags.includes('k'))s='castled on the king’s side';
  else if(mv.flags&&mv.flags.includes('q'))s='castled on the queen’s side';
  else s=`moved ${yours} ${NAME[mv.piece]} from <b>${mv.from}</b> to <b>${mv.to}</b>`;
  if(mv.captured)s+=`, taking ${other} ${NAME[mv.captured]}`;
  if(mv.promotion)s+=`, and it became a ${NAME[mv.promotion]}`;
  if(mv.san.includes('#'))s+='. That’s checkmate';else if(mv.san.includes('+'))s+=', giving check';
  return s;
}
function lessonWords(m){
  const r=m.reply;
  switch(m.theme){
    case 'mate':return r&&r.san.includes('#')?'That move let them checkmate you straight away.':'This opened a path to your king, and now they can force checkmate.';
    case 'fork':{const l=m.targets.map(t=>t.p==='k'?'your king':`your ${NAME[t.p]} on ${t.sq}`);return `Their ${NAME[r.piece]} now hits ${l.slice(0,-1).join(', ')} and ${l[l.length-1]} at the same time. You can only save one.`}
    case 'hang':{const h=m.hang,tail=h.free?', and nothing of yours could take back.':'. Even if you take back, their piece is worth less.';
      return (h.sq===m.g.plies[m.i].to?`You put your ${NAME[h.p]} on ${h.sq}, where their ${NAME[h.by]} could take it`:`Your ${NAME[h.p]} on ${h.sq} was left where their ${NAME[h.by]} could take it`)+tail}
    case 'missed':return m.best.san.includes('#')?'You had a checkmate here!':`You could have captured their ${NAME[m.best.captured]}.`;
    default:return 'No piece was lost straight away, but this move made your position clearly worse.';
  }
}
function mistakeSteps(m){
  const g=m.g,p=g.plies[m.i],r=m.reply,mn=Math.floor(m.i/2)+1;
  const st=[{n:'Your turn',c:'var(--acc2)',fen:p.fb,try:true,last:m.i?g.plies[m.i-1]:null,txt:`<b>Move ${mn}.</b> You’re playing ${g.col==='w'?'White':'Black'}, and this is where it went wrong in the game. What would you play now? Tap a piece, then the square you want.`}];
  st.push({n:'In the game',c:'var(--bad)',from:p.fb,mv:p,fen:p.fa,ar:[[p.from,p.to,'bad']],txt:`You ${moveWords(p,'you')}.`+(r?'':`<div class="lesson">${lessonWords(m)}</div>`)});
  if(r)st.push({n:'Their answer',c:'var(--rep)',from:p.fa,mv:r,fen:r.fa,ar:[[p.from,p.to,'bad'],[r.from,r.to,'rep']],txt:`They ${moveWords(r,'they')}.<div class="lesson">${lessonWords(m)}</div>`});
  if(m.best)st.push({n:'Better',c:'var(--good)',from:p.fb,mv:m.best,fen:m.best.fa,ar:[[m.best.from,m.best.to,'good']],txt:betterTxt(m,null)});
  else st.push({n:'Better',c:'var(--good)',fen:p.fb,wait:true,txt:`<p class="mut small">Asking the engine for a better move\u2026</p><div class="lesson"><b>Habit:</b> ${LESSONS[m.theme].habit}</div>`});
  return st;
}
// Plain-words reason why the engine's move beats the one you played.
function whyBetter(m){
  const b=m.best,r=m.reply,out=[];
  const c=new Chess(b.fa);
  if(c.in_checkmate())return 'It is checkmate on the spot.';
  if(b.captured)out.push(`it wins their ${NAME[b.captured]}`);
  if(r){
    const t=new Chess(b.fa),x=t.move({from:r.from,to:r.to,promotion:r.promotion||'q'});
    if(!x)out.push(`their ${NAME[r.piece]} can no longer go to ${r.to}`);
    else if(r.san.includes('#')&&!t.in_checkmate())out.push('their checkmate no longer works');
    else if(r.captured&&!x.captured)out.push(`they can no longer take your ${NAME[r.captured]}`);
  }
  if(m.theme==='hang'){const h=hanging(b.fa,null);if(!h||h.gain<2)out.push('none of your pieces is left hanging')}
  if(m.theme==='mate'&&!out.some(x=>x.includes('checkmate')))out.push('your king stays protected');
  if(!out.length&&b.san.includes('+'))out.push('it gives check and keeps them busy');
  if(!out.length)out.push('it keeps your position solid instead of giving them a chance');
  return 'Why it’s better: '+out.join(', and ')+'.';
}
function betterTxt(m,line){
  const p=m.g.plies[m.i];
  return `<b>Better move:</b> instead of moving your ${NAME[p.piece]} from ${p.from} to ${p.to} (red arrow), you could have ${moveWords(m.best,'you')} (green arrow).`+
    `<div class="lesson">${whyBetter(m)}</div>`+(line?`Here is how it could go on:${lineHtml(line)}`:'')+
    `<div class="lesson"><b>Habit:</b> ${LESSONS[m.theme].habit}</div>`;
}
// No best move known (Lichess gave none, or the engine has not stored one): ask the engine now and remember it.
async function ensureBest(m){
  if(m.best)return m.best;
  const p=m.g.plies[m.i];await getEngine();
  const r=await evalFen(p.fb,1200);
  if(!r.best||r.best.slice(0,4)===p.from+p.to)return null;
  S.bestU[mkey(m)]=r.best;LS.set('bestU',S.bestU);
  m.best=bestMove({fb:p.fb,san:p.san,bestUci:r.best});
  if(m.best&&r.pv&&r.pv.length>3&&r.pv[0]===r.best){S.lines[mkey(m)]=r.pv.slice(0,8);LS.set('lines',S.lines)}
  return m.best;
}

/* ================= board ================= */
const board = {
  svg:$('board'), orient:'w', tok:0, onTap:null,
  reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,
  xy(sq){const f=sq.charCodeAt(0)-97,r=+sq[1]-1;return this.orient==='b'?[(7-f)*100,r*100]:[f*100,(7-r)*100]},
  draw(fen,o={}){
    const bd=new Chess(fen).board();let s='<defs>';
    for(const k of ['bad','rep','good'])s+=`<marker id="m-${k}" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto"><path d="M0,0L10,5L0,10z" fill="var(--${k})"/></marker>`;
    s+='</defs>';
    for(let r=0;r<8;r++)for(let f=0;f<8;f++){const sq='abcdefgh'[f]+(8-r),[x,y]=this.xy(sq);s+=`<rect x="${x}" y="${y}" width="100" height="100" fill="${(r+f)%2?'var(--dk)':'var(--lt)'}" data-sq="${sq}"/>`}
    for(const sq of o.hl||[]){const [x,y]=this.xy(sq);s+=`<rect x="${x}" y="${y}" width="100" height="100" fill="rgba(155,199,0,.42)" pointer-events="none"/>`}
    if(o.sel){const [x,y]=this.xy(o.sel);s+=`<rect x="${x}" y="${y}" width="100" height="100" fill="rgba(20,85,30,.5)" pointer-events="none"/>`}
    for(let i=0;i<8;i++){
      const file=this.orient==='b'?'hgfedcba'[i]:'abcdefgh'[i],rank=this.orient==='b'?i+1:8-i;
      s+=`<text class="coord" x="${i*100+94}" y="794" text-anchor="end" fill="${i%2?'var(--dk)':'var(--lt)'}">${file}</text>`;
      s+=`<text class="coord" x="4" y="${i*100+19}" fill="${i%2?'var(--lt)':'var(--dk)'}">${rank}</text>`;
    }
    bd.forEach((row,ri)=>row.forEach((q,fi)=>{if(!q)return;const sq='abcdefgh'[fi]+(8-ri),[x,y]=this.xy(sq);
      s+=`<image class="pc" data-p="${sq}" href="${PIECES[q.color+q.type]}" width="100" height="100" style="transform:translate(${x}px,${y}px)"/>`}));
    for(const sq of o.dots||[]){const [x,y]=this.xy(sq);s+=`<circle cx="${x+50}" cy="${y+50}" r="15" fill="rgba(20,85,30,.55)" pointer-events="none"/>`}
    for(const [a,b,k] of o.ar||[]){const [x1,y1]=this.xy(a),[x2,y2]=this.xy(b),dx=x2-x1,dy=y2-y1,L=Math.hypot(dx,dy)||1;
      s+=`<line x1="${x1+50}" y1="${y1+50}" x2="${x2+50-dx/L*30}" y2="${y2+50-dy/L*30}" stroke="var(--${k})" stroke-width="15" stroke-linecap="round" opacity=".85" marker-end="url(#m-${k})" pointer-events="none"/>`}
    this.svg.innerHTML=s;
  },
  animate(from,mv,to,o={},done){
    const tok=++this.tok;this.draw(from,{hl:o.hlFrom});
    if(this.reduce){this.draw(to,o);if(done)done();return}
    const el=this.svg.querySelector(`.pc[data-p="${mv.from}"]`),cap=this.svg.querySelector(`.pc[data-p="${mv.to}"]`);
    requestAnimationFrame(()=>requestAnimationFrame(()=>{if(tok!==this.tok)return;const [x,y]=this.xy(mv.to);if(el)el.style.transform=`translate(${x}px,${y}px)`;if(cap)cap.style.opacity=0}));
    setTimeout(()=>{if(tok===this.tok){this.draw(to,o);if(done)done()}},420);
  }
};
board.svg.addEventListener('click',e=>{const r=e.target.closest('[data-sq]');if(r&&board.onTap)board.onTap(r.dataset.sq)});

/* ================= navigation ================= */
let tab='lessons',stack=[];
function display(view,title){
  for(const s of document.querySelectorAll('.view'))s.hidden=s.id!=='v-'+view;
  $('title').textContent=title||TITLES[view]||'';
  document.body.classList.toggle('sub',stack.length>0);
  $('back').hidden=!stack.length;
  for(const b of document.querySelectorAll('#tabs button'))b.classList.toggle('on',b.dataset.v===tab);
  $('main').scrollTop=0;
}
function showTab(t){tab=t;stack=[];stopPlay();renderTab(t);display(t)}
function push(view,title,key){stack.push({view,title,key});display(view,title)}
function stopPlay(){board.onTap=null;board.tok++;P=null;R=null;Q=null}
function goBack(){
  if(!stack.length)return false;
  stack.pop();stopPlay();
  const top=stack[stack.length-1];
  if(top){if(top.view==='lesson')renderLesson(top.key);if(top.view==='repeat')renderRepeats();display(top.view,top.title)}
  else{renderTab(tab);display(tab)}
  return true;
}
$('back').onclick=goBack;
$('tabs').onclick=e=>{const b=e.target.closest('button');if(b)showTab(b.dataset.v)};
function renderTab(t){({lessons:renderLessons,games:renderGames,puzzles:renderPuzzles,settings:renderSettings})[t]()}
function refreshVisible(){if(!stack.length)renderTab(tab)}
let toastT;function toast(msg){const t=$('toast');t.textContent=msg;t.hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>t.hidden=true,2600)}

/* ================= screens ================= */
function engineBanner(){
  const mine=S.games.filter(g=>g.col),done=mine.filter(analysed).length,todo=mine.length-done;
  if(S.sync.busy)return `<div class="banner">${esc(S.sync.msg)}</div>`;
  if(S.engine.busy)return `<div class="banner">The engine is checking games that haven’t been checked yet: ${done} of ${mine.length} games done, ${todo} to go. Checked games are saved and never checked again. Lessons update as it goes.<div class="prog"><span style="width:${mine.length?done/mine.length*100:0}%"></span></div></div>`;
  if(S.engine.failed&&todo)return `<div class="banner">${todo} games have no analysis and the engine couldn’t start. On Lichess you can press "Request a computer analysis" on a game, then download again.</div>`;
  return '';
}
function syncForm(id){
  return `<label for="${id}">Your Lichess username</label><input id="${id}" value="${esc(S.user)}" autocapitalize="off" autocomplete="off" spellcheck="false">
  <div style="height:12px"></div><button class="btn pri wide" data-sync="${id}" ${S.sync.busy?'disabled':''}>${S.games.length?'Download my latest games':'Download my games'}</button>
  <p class="mut small syncmsg" style="margin-top:8px">${esc(S.sync.msg)}</p>`;
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-sync]');if(b)syncGames($(b.dataset.sync).value.trim())});

function renderLessons(){
  const v=$('v-lessons');
  if(!S.games.length){
    v.innerHTML=`<h2>Welcome</h2><p>Chess Coach downloads your Lichess games, finds the mistakes you repeat, and turns each one into a lesson: the idea in plain words, your own examples replayed on the board, and Lichess puzzles on that exact theme.</p>${syncForm('obUser')}`;
    return;
  }
  const mine=S.games.filter(g=>g.col),done=mine.filter(analysed).length,cnt=themeCount();
  const order=Object.keys(LESSONS).sort((a,b)=>cnt[b]-cnt[a]),max=Math.max(1,...Object.values(cnt));
  const nw={};S.mistakes.forEach(m=>{if(!isRev(m))nw[m.theme]=(nw[m.theme]||0)+1});
  v.innerHTML=engineBanner()+`<h2>Your lessons</h2><p class="mut small">From ${done} checked game${done===1?'':'s'} of ${mine.length}: ${S.mistakes.length} serious mistakes. Most frequent first.</p>`+repeatCard()+
    order.map((k,i)=>{const st=S.puz.stats[k]||{ok:0,n:0};return `<button class="card" data-l="${k}"><div class="spread"><div><h3>${i===0&&cnt[k]?'★ ':''}${esc(LESSONS[k].label)}</h3><span class="mut small">${cnt[k]} time${cnt[k]===1?'':'s'} in your games${nw[k]?` \u00b7 <b style="color:var(--acc2)">${nw[k]} new</b>`:''} \u00b7 puzzles ${st.ok}/${st.n}</span></div><span class="count">${cnt[k]}</span></div><div class="bar2"><span style="width:${cnt[k]/max*100}%"></span></div></button>`}).join('');
  v.querySelectorAll('[data-l]').forEach(b=>b.onclick=()=>{renderLesson(b.dataset.l);push('lesson',LESSONS[b.dataset.l].label,b.dataset.l)});
  if($('repOpen'))$('repOpen').onclick=()=>{renderRepeats();push('repeat','Repeated mistakes')};
}
const repDone=e=>!!(S.repPrac[e.key]&&S.repPrac[e.key].ok);
function repeatCard(){
  const n=S.repeats.length;if(!n)return '';
  const times=S.repeats.reduce((s,e)=>s+e.hits.length,0),left=S.repeats.filter(e=>!repDone(e)).length;
  return `<button class="card rep" id="repOpen"><div class="spread"><div><h3>🔁 Repeated mistakes</h3><span class="mut small">${n} spot${n===1?'':'s'} where you made the same bad move in different games (${times} times in all)${left?` · <b style="color:var(--acc2)">${left} to practise</b>`:' · all practised'}</span></div><span class="count">${n}</span></div></button><h3 style="margin:16px 0 8px">By theme</h3>`;
}
function renderRepeats(){
  const v=$('v-repeat'),L=S.repeats;
  if(!L.length){v.innerHTML='<div class="empty mut">No repeated mistakes found yet.</div>';return}
  v.innerHTML=`<p class="mut small">Each one is a position you reached in several games and made the same bad move every time. Fix it once and it stops costing you games. Most frequent first.</p>
  ${L.some(e=>!repDone(e))?`<button class="btn pri wide" id="repAll">Practise all ${L.filter(e=>!repDone(e)).length}</button><div style="height:12px"></div>`:''}`+
  L.map((e,i)=>{const g=e.hits[0].g,pr=S.repPrac[e.key];
    return `<button class="card${repDone(e)?' done':''}" data-r="${i}"><div class="spread"><div><h3>${e.hits.length} times · move ${e.move}</h3>
    <div class="mut small">As ${e.col==='w'?'White':'Black'}${g.h.Opening?' · '+esc(g.h.Opening):''}</div>
    <div class="small" style="margin-top:4px">${e.lost?`Lost ${e.lost} of these ${e.hits.length} games`:`${e.hits.length} games`}${pr&&pr.ok?' · <span class="ok">✓ practised</span>':''}</div></div><span class="count">${e.hits.length}×</span></div></button>`}).join('');
  v.querySelectorAll('[data-r]').forEach(b=>b.onclick=()=>startRepeat(L,+b.dataset.r));
  if($('repAll'))$('repAll').onclick=()=>startRepeat(L.filter(e=>!repDone(e)),0);
}
function renderLesson(k){
  const L=LESSONS[k],ms=S.mistakes.filter(m=>m.theme===k),newN=ms.filter(m=>!isRev(m)).length,st=S.puz.stats[k]||{ok:0,n:0},v=$('v-lesson');
  v.innerHTML=`<div class="stats"><div><b>${ms.length}</b><span>in your games</span></div><div><b>${newN}</b><span>to review</span></div><div><b>${st.ok}/${st.n}</b><span>puzzles</span></div></div>
  <div class="lesson" style="margin:0 0 12px"><b>Habit:</b> ${esc(L.habit)}</div>
  ${newN?`<button class="btn pri wide" id="lNew">Review ${newN} new mistake${newN===1?'':'s'}</button>`:(ms.length?'<p class="ok" style="margin:0">✓ All mistakes reviewed</p>':'')}
  <div style="height:8px"></div><button class="btn pri wide" id="lTrain">Start 10 puzzles · level ${level()}</button>
  <details class="idea"><summary>The idea behind this lesson</summary><p>${esc(L.idea)}</p><a class="btn" href="https://www.youtube.com/results?search_query=${encodeURIComponent(L.yt)}" target="_blank" rel="noopener">▶ Videos on this</a></details>
  ${ms.length?`<div class="spread" style="margin-top:16px"><h3 style="margin:0">From your games</h3><button class="link" id="lAll">Replay all</button></div>
  <div class="examples">${ms.slice(0,15).map((m,i)=>`<button class="card${isRev(m)?' done':''}" data-x="${i}"><span class="chip ${m.kind}">${m.kind}</span>${isRev(m)?' <span class="ok">✓</span>':''}<div style="font-weight:700;margin-top:4px">Move ${Math.floor(m.i/2)+1}</div><span class="mut small">vs ${esc(opp(m.g))}<br>${esc(m.g.date)}</span></button>`).join('')}</div>`:'<p class="mut" style="margin-top:16px">No examples from your games yet.</p>'}`;
  v.querySelectorAll('[data-x]').forEach(b=>b.onclick=()=>startReview(ms,+b.dataset.x,L.label));
  if($('lAll'))$('lAll').onclick=()=>startReview(ms,0,L.label);
  if($('lNew'))$('lNew').onclick=()=>{const l=ms.filter(m=>!isRev(m));startReview(l,0,L.label)};
  $('lTrain').onclick=()=>startPuzzles(k);
}
let gamesShown=60,gFilter='all';
function revLine(g){const r=g.ms.filter(isRev).length,n=g.ms.length;
  return r===n?`<span class="ok">\u2713 Reviewed</span> \u00b7 ${n} mistake${n===1?'':'s'}`:`${n} serious mistake${n===1?'':'s'}${r?` \u00b7 ${r} reviewed`:''}`}
function renderGames(){
  const v=$('v-games'),all=S.games.filter(g=>g.col),mine=gFilter==='todo'?all.filter(g=>g.ms.some(m=>!isRev(m))):all;
  if(!all.length){v.innerHTML=`<div class="empty mut">No games yet.</div>${syncForm('gUser')}`;return}
  const todoN=all.filter(g=>g.ms.some(m=>!isRev(m))).length;
  v.innerHTML=engineBanner()+`<div class="spread"><h2>${all.length} games</h2><button class="btn" data-sync="gHidden">↻ Refresh</button></div><input type="hidden" id="gHidden" value="${esc(S.user)}">
    <div class="chips"><button data-f="all" class="${gFilter==='all'?'on':''}">All</button><button data-f="todo" class="${gFilter==='todo'?'on':''}">To review (${todoN})</button></div>`+
    (mine.length?'':'<div class="empty mut">\u2713 Nothing left to review.</div>')+
    mine.slice(0,gamesShown).map((g,i)=>{const res=g.h.Result,won=(res==='1-0'&&g.col==='w')||(res==='0-1'&&g.col==='b'),draw=res==='1/2-1/2';
      return `<button class="card" data-g="${i}"><div class="spread"><h3>vs ${esc(opp(g))}${oppElo(g)?` <span class="mut small">(${esc(oppElo(g))})</span>`:''}</h3><span class="chip ${won?'win':draw?'':'loss'}">${won?'Won':draw?'Draw':'Lost'}</span></div>
      <div class="mut small">${esc(g.date)} · ${esc(g.h.Speed||g.h.Event||'')}${g.h.Opening?' · '+esc(g.h.Opening):''}</div>
      <div class="small" style="margin-top:4px">${analysed(g)?(g.ms.length?revLine(g):'<span class="ok">No serious mistakes</span>'):'<span class="mut">Waiting for the engine…</span>'}</div></button>`}).join('')+
    (mine.length>gamesShown?`<button class="btn wide" id="gMore">Show more</button>`:'');
  v.querySelectorAll('[data-g]').forEach(b=>b.onclick=()=>{const g=mine[+b.dataset.g];if(g.ms.length)startReview(g.ms,firstNew(g.ms),'vs '+opp(g));else toast(analysed(g)?'No serious mistakes in this game.':'The engine hasn’t checked this game yet.')});
  if($('gMore'))$('gMore').onclick=()=>{gamesShown+=60;renderGames()};
  v.querySelectorAll('[data-f]').forEach(b=>b.onclick=()=>{gFilter=b.dataset.f;renderGames()});
}
let puzPick='mixed';
function renderPuzzles(){
  const v=$('v-puzzles'),n=S.puzzles?Object.values(S.puzzles).reduce((a,b)=>a+b.length,0):0;
  v.innerHTML=`<h2>Puzzle training</h2><p class="mut small">Your level: <b>${level()}</b>. It goes up and down as you solve. Puzzles come from the Lichess puzzle database${n?` (${n.toLocaleString()} in the app)`:', loaded online'}.</p>
  <div class="chips">${Object.keys(PUZ_THEMES).map(k=>`<button data-p="${k}" class="${k===puzPick?'on':''}">${esc(PUZ_THEMES[k].label)}</button>`).join('')}</div>
  <button class="btn pri wide" id="pGo">Start 10 puzzles</button>
  <h2 style="margin-top:22px">Your results</h2>`+Object.keys(PUZ_THEMES).map(k=>{const s=S.puz.stats[k]||{ok:0,n:0};return `<div class="card"><div class="spread"><span>${esc(PUZ_THEMES[k].label)}</span><span class="mut">${s.ok}/${s.n}${s.n?` · ${Math.round(s.ok/s.n*100)}%`:''}</span></div><div class="bar2"><span style="width:${s.n?s.ok/s.n*100:0}%"></span></div></div>`}).join('');
  v.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>{puzPick=b.dataset.p;renderPuzzles()});
  $('pGo').onclick=()=>startPuzzles(puzPick);
}
function renderSettings(){
  const v=$('v-settings');
  v.innerHTML=`<h2>Account</h2>${syncForm('sUser')}
  <label for="sMax">How many recent games to download</label>
  <select id="sMax">${[100,300,1000].map(n=>`<option value="${n}" ${n===S.max?'selected':''}>${n} games</option>`).join('')}</select>
  <p class="mut small" style="margin-top:8px">${S.lastSync?'Last download: '+esc(new Date(S.lastSync).toLocaleString()):''}</p>
  <h2 style="margin-top:22px">Puzzles</h2><p>Your level: <b>${level()}</b>${S.rating?` (your Lichess rating was ${S.rating})`:''}.</p>
  <button class="btn" id="sReset">Reset puzzle progress</button>
  <h2 style="margin-top:22px">Engine</h2><p class="mut small">Games without Lichess analysis are checked on your phone with Stockfish. ${Object.keys(S.evals).length} games checked so far.</p>
  <button class="btn" id="sRe">Check all games again</button>
  <h2 style="margin-top:22px">Reviewed mistakes</h2><p class="mut small">${Object.keys(S.rev).length} mistakes marked as reviewed.</p><button class="btn" id="sRev">Clear reviewed marks</button>
  <h2 style="margin-top:22px">About</h2><p class="mut small">Chess Coach 1.1, made for Crasher1984. Games and puzzles come from Lichess.org (the puzzle database is free, CC0). Engine: Stockfish (GPL). Piece set: cburnett.</p>`;
  $('sMax').onchange=e=>{S.max=+e.target.value;LS.set('max',S.max)};
  $('sReset').onclick=()=>{if($('sReset').dataset.sure){S.puz={solved:{},stats:{}};S.prating=S.rating;LS.set('puz',S.puz);LS.set('prating',S.prating);toast('Puzzle progress reset');renderSettings()}else{$('sReset').dataset.sure=1;$('sReset').textContent='Tap again to confirm'}};
  $('sRev').onclick=()=>{if($('sRev').dataset.sure){S.rev={};LS.set('rev',S.rev);toast('Reviewed marks cleared');renderSettings()}else{$('sRev').dataset.sure=1;$('sRev').textContent='Tap again to confirm'}};
  $('sRe').onclick=async()=>{S.evals={};S.part={};await DB.set('evals',{});await DB.set('evalsPart',{});for(const g of S.games){if(g.engine){g.engine=false;g.plies.forEach(p=>{p.ev=null;p.bestUci=null})}}rebuild();runEngine();toast('Checking all games again');renderSettings()};
}
const level=()=>Math.round(S.prating||S.rating||1200);

/* ================= sync ================= */
async function syncGames(user){
  if(S.sync.busy)return;
  if(!user){toast('Enter your Lichess username');return}
  const changed=user.toLowerCase()!==S.user.toLowerCase();
  S.user=user;LS.set('user',user);S.sync={busy:true,msg:'Connecting to Lichess…'};refreshVisible();
  const setMsg=m=>{S.sync.msg=m;document.querySelectorAll('.syncmsg,.banner').forEach(el=>{if(el.classList.contains('syncmsg')||S.sync.busy)el.textContent=m})};
  try{
    try{const u=await fetch(`https://lichess.org/api/user/${encodeURIComponent(user)}`,{headers:{Accept:'application/json'}});
      if(u.status===404)throw new Error(`Lichess has no user called "${user}".`);
      if(u.ok){const j=await u.json(),pf=j.perfs||{};const r=(pf.puzzle&&pf.puzzle.games>20&&pf.puzzle.rating)||(pf.rapid&&pf.rapid.rating)||(pf.blitz&&pf.blitz.rating)||null;
        if(r){S.rating=r;LS.set('rating',r);if(!S.prating||changed){S.prating=r;LS.set('prating',r)}}}
    }catch(e){if(/no user/.test(e.message))throw e}
    // Same user and no bigger download limit than before: ask Lichess only for games newer than the newest one we have.
    const latest=Math.max(0,...S.games.map(gameTime));
    const inc=!changed&&S.games.length>0&&latest>0&&S.max<=S.fullMax;
    const res=await fetch(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?max=${S.max}${inc?`&since=${latest+1000}`:''}&evals=true&literate=true&clocks=false&opening=true`,{headers:{Accept:'application/x-chess-pgn'}});
    if(res.status===429)throw new Error('Lichess says too many requests. Wait a minute and try again.');
    if(!res.ok)throw new Error(`Lichess answered with error ${res.status}.`);
    let text='';
    if(res.body&&res.body.getReader){const rd=res.body.getReader(),dec=new TextDecoder();let n=0;
      for(;;){const {done,value}=await rd.read();if(done)break;const ch=dec.decode(value,{stream:true});text+=ch;const k=(ch.match(/\[Event /g)||[]).length;if(k){n+=k;setMsg(`Downloading… ${n} games`)}}
      text+=dec.decode();
    }else text=await res.text();
    setMsg('Reading your games…');
    const fresh=await parsePGNAsync(text,(i,n)=>setMsg(`Reading your games… ${i} of ${n}`));
    let games,added;
    if(inc){
      const have=new Set(S.games.map(g=>g.id)),nw=fresh.filter(g=>!have.has(g.id));added=nw.length;
      games=nw.concat(S.games).slice(0,S.max);
      if(added){const old=await DB.get('pgn');await DB.set('pgn',text+(old?'\n\n'+old:''))}
    }else{
      if(!fresh.length)throw new Error('No standard chess games found for this user.');
      games=fresh;added=fresh.length;await DB.set('pgn',text);
      S.fullMax=S.max;LS.set('fullMax',S.max);
    }
    for(const g of games){delete g.ms;delete g.engine}
    await saveParsed(games);
    S.games=games;S.games.forEach(applyEvals);rebuild();
    S.lastSync=Date.now();LS.set('lastSync',S.lastSync);
    const mine=S.games.filter(g=>g.col),todo=mine.filter(g=>!analysed(g)).length;
    S.sync={busy:false,msg:inc?(added?`Done: ${added} new game${added===1?'':'s'}. ${todo?`${todo} still to check.`:'All games checked.'}`:'No new games since your last download.')
      :`Done: ${mine.length} games, ${mine.filter(g=>g.hasEval).length} with Lichess analysis.`};
    toast(S.sync.msg);
    if(!stack.length)showTab('lessons');
    runEngine();
  }catch(e){
    S.sync={busy:false,msg:(e&&e.message&&!/fetch|network/i.test(e.message))?e.message:'Couldn’t reach Lichess. Check your internet connection and try again.'};
    refreshVisible();toast(S.sync.msg);
  }
}

/* ================= engine ================= */
let eng=null,engRun=0;
function startWorker(file){return new Promise((res,rej)=>{
  let w;try{w=new Worker(file)}catch(e){rej(e);return}
  const t=setTimeout(()=>{w.terminate();rej(new Error('timeout'))},30000);
  w.onmessage=e=>{const l=String(e.data);if(l.includes('uciok'))w.postMessage('isready');if(l.includes('readyok')){clearTimeout(t);res(w)}};
  w.onerror=()=>{clearTimeout(t);w.terminate();rej(new Error('load'))};
  w.postMessage('uci');
})}
async function getEngine(){
  if(eng)return eng;
  for(const f of ['engine/stockfish-19-lite-single.js','engine/stockfish-19-asm.js']){try{eng=await startWorker(f);return eng}catch(e){}}
  throw new Error('no engine');
}
let engLock=Promise.resolve();
function evalFen(fen,ms){
  const job=()=>new Promise((res,rej)=>{let cp=0,mate=null,pv=[];const w=eng;if(!w){rej(new Error('no engine'));return}
    const stuck=setTimeout(()=>{w.onmessage=null;rej(new Error('stuck'))},ms+15000);
    w.onmessage=e=>{const l=String(e.data),m=l.match(/score (cp|mate) (-?\d+)/);
      if(m){if(m[1]==='cp'){cp=+m[2];mate=null}else mate=+m[2]}
      const q=l.match(/ pv (.+)$/);if(q)pv=q[1].trim().split(/\s+/);
      if(l.startsWith('bestmove')){clearTimeout(stuck);const s=fen.split(' ')[1]==='w'?1:-1,v=mate!=null?(mate>0?1:-1)*(10000-Math.abs(mate)*10):cp;res({ev:s*v,best:l.split(' ')[1],pv})}};
    w.postMessage('position fen '+fen);w.postMessage('go movetime '+ms)});
  const p=engLock.then(job);engLock=p.catch(()=>{});return p;
}
// Checks only games that have no result yet. Results are saved per game (S.evals), and a game in progress
// is saved every few moves (S.part), so closing the app never throws finished work away.
async function runEngine(){
  if(S.engine.busy)return;
  const pending=()=>S.games.filter(g=>g.col&&!analysed(g)&&!S.evals[g.id]);
  if(!pending().length)return;
  S.engine={busy:true,failed:false};$('engineDot').hidden=false;refreshVisible();
  const run=++engRun;let errors=0;
  for(let g;(g=pending()[0]);){
    if(run!==engRun)return;
    try{
      await getEngine();
      const pt=S.part[g.id]&&S.part[g.id].n===g.plies.length?S.part[g.id]:{n:g.plies.length,ev:[],b:{},i:0};
      let unsaved=0;
      for(let i=pt.i;i<g.plies.length;i++){
        if(run!==engRun)return;
        const p=g.plies[i],c=new Chess(p.fa);
        pt.ev[i]=c.in_checkmate()?(p.color==='w'?10000:-10000):c.game_over()?0:(await evalFen(p.fa,200)).ev;
        if(p.color===g.col)pt.b[i]=(await evalFen(p.fb,200)).best;
        pt.i=i+1;
        if(++unsaved>=10){unsaved=0;S.part[g.id]=pt;DB.set('evalsPart',S.part)}
      }
      S.evals[g.id]={ev:pt.ev,b:pt.b};delete S.part[g.id];
      await DB.set('evals',S.evals);DB.set('evalsPart',S.part);
      errors=0;
    }catch(e){
      // Engine stalled or crashed: restart it and carry on from the last saved point.
      try{if(eng)eng.terminate()}catch(_){}
      eng=null;engLock=Promise.resolve();
      if(++errors>=3){S.engine={busy:false,failed:true};$('engineDot').hidden=true;refreshVisible();return}
      continue;
    }
    // A download may have replaced S.games meanwhile, so update the current copy of this game.
    for(const x of S.games)if(x.id===g.id){applyEvals(x);x.ms=findMistakes(x)}
    S.mistakes=[];S.games.forEach(x=>S.mistakes.push(...(x.ms||[])));S.repeats=findRepeats();
    refreshVisible();
  }
  S.engine.busy=false;$('engineDot').hidden=true;refreshVisible();
}

/* ================= play view helpers ================= */
function setInfo(meta,steps,say,btns){
  $('meta').innerHTML=meta||'';$('stepsBar').innerHTML=steps||'';$('say').innerHTML=say||'';
  const B=$('btns');B.innerHTML='';
  for(const b of btns||[]){
    const el=document.createElement(b.href?'a':'button');el.className='btn'+(b.pri?' pri':'');el.textContent=b.t;
    if(b.href){el.href=b.href;el.target='_blank';el.rel='noopener'}else el.onclick=b.fn;
    if(b.dis)el.disabled=true;B.appendChild(el);
  }
}

/* ================= better line ================= */
const mkey=m=>m.g.id+':'+m.i;
const isRev=m=>!!S.rev[mkey(m)];
function markRev(m){if(!S.rev[mkey(m)]){S.rev[mkey(m)]=1;LS.set('rev',S.rev)}}
function buildLine(m){
  const p=m.g.plies[m.i],c=new Chess(p.fb),out=[];
  const src=S.lines[mkey(m)]||null;
  let list=null,uci=false;
  if(p.varSan&&m.best){const t=new Chess(p.fb),f=t.move(p.varSan[0],{sloppy:true});if(f&&f.san===m.best.san)list=p.varSan}
  if(!list&&src){list=src;uci=true}
  if(!list)return null;
  for(const x of list.slice(0,8)){const fb=c.fen();const mv=uci?c.move({from:x.slice(0,2),to:x.slice(2,4),promotion:x[4]||undefined}):c.move(x,{sloppy:true});if(!mv)break;mv.fb=fb;mv.fa=c.fen();out.push(mv)}
  return out.length>1?out:null;
}
async function fetchLine(m){
  const p=m.g.plies[m.i];
  await getEngine();
  let r=await evalFen(p.fb,900),pv=r.pv||[];
  if(m.best&&(!pv.length||pv[0].slice(0,4)!==m.best.from+m.best.to)){
    const c=new Chess(p.fb);c.move({from:m.best.from,to:m.best.to,promotion:m.best.promotion});
    const r2=await evalFen(c.fen(),800);pv=[m.best.from+m.best.to+(m.best.promotion||'')].concat(r2.pv||[]);
  }
  if(pv.length>1){S.lines[mkey(m)]=pv.slice(0,8);LS.set('lines',S.lines)}
}
let lineTok=0;
function playLine(line){
  const tok=++lineTok;let k=0;
  const next=()=>{if(tok!==lineTok||!R||k>=line.length)return;
    const mv=line[k];document.querySelectorAll('.ln').forEach((el,j)=>el.classList.toggle('on',j===k));
    board.animate(mv.fb,mv,mv.fa,{hl:[mv.from,mv.to],ar:[[mv.from,mv.to,k%2?'rep':'good']]},()=>{k++;setTimeout(next,900)})};
  next();
}
function lineHtml(line){
  return '<ol class="line">'+line.map((mv,k)=>`<li class="ln"><b>${k%2?'They':'You'}</b> ${moveWords(mv,k%2?'they':'you')}</li>`).join('')+'</ol>';
}

/* ================= judging a move you try ================= */
const TRY_GOOD=5,TRY_CLOSE=10,TRY_BAD=20; // win% given up compared with the best move
// What a tried move leads to: how it compares with the best move, their strongest answer, and the reason in plain words.
async function judgeTry(col,mv,fa,baseFen){
  const sg=col==='w'?1:-1,p=Object.assign({},mv,{fa});
  if(new Chess(fa).in_checkmate())return {level:'good',reply:null,why:''};
  await getEngine();
  const [a,b]=await Promise.all([evalFen(fa,700),evalFen(baseFen,700)]);
  const mine=winPct(sg*a.ev),gap=winPct(sg*b.ev)-mine;p.ev=a.ev;
  const level=gap<=TRY_GOOD?'good':gap<=TRY_CLOSE?'close':'bad';
  let reply=null;
  if(/^[a-h][1-8][a-h][1-8]/.test(a.best||'')){const c=new Chess(fa);reply=uciMove(c,a.best);if(reply){reply.fb=fa;reply.fa=c.fen();reply.check=c.in_check()}}
  return {level,reply,why:level==='bad'?tryWhy(col,p,reply,gap,mine):''};
}
function tryWhy(col,p,reply,gap,mine){
  if(gap>=TRY_BAD){
    const t={g:{col,plies:reply?[p,reply]:[p]},i:0,best:null};classify(t);
    // Only name a hanging piece when it is the one their answer on the board really takes.
    if(t.theme==='mate'||t.theme==='fork'||(t.theme==='hang'&&reply&&t.hang.sq===reply.to&&t.hang.from===reply.from))return lessonWords(t);
  }
  return mine>=50?'You’re still fine after this, but there is a clearly stronger move here.':'After this your position is clearly worse than it had to be.';
}
// Plays a tried move and their answer on the board and leaves the result there.
function showTry(fen,mv,fa,reply,alive,done){
  const mine=[mv.from,mv.to,'bad'];
  board.animate(fen,mv,fa,{ar:[mine]},()=>{
    if(!reply){done();return}
    setTimeout(()=>{if(alive())board.animate(fa,reply,reply.fa,{ar:[mine,[reply.from,reply.to,'rep']]},done)},600);
  });
}

/* ================= mistake review ================= */
let R=null;
const CLUE={
  hang:'Check every piece of yours: which one can they take, and what is guarding it?',
  fork:'Look at where their pieces can jump next. Is there a square from which they hit two of yours at once?',
  mate:'Think about your king first. Which of their pieces can reach the squares around it?',
  missed:'You have something strong here. Go through your checks first, then your captures.',
  slip:'There is no quick win here. Which of your pieces is doing the least, or which weak spot needs guarding?'};
const nextMistake=()=>{if(R.i<R.list.length-1)openReview(R.i+1);else goBack()};
const tryAlive=cur=>!!R&&R.cur===cur;
function tryMeta(m){return `<span class="chip ${m.kind}">${m.kind}</span><span class="chip">${esc(LESSONS[m.theme].short)}</span>${isRev(m)?'<span class="chip">\u2713 Reviewed</span>':''}<span class="mut small">${R.i+1}/${R.list.length} · vs ${esc(opp(m.g))} · ${esc(m.g.date)}</span>`}
function trySteps(){
  setTimeout(()=>$('stepsBar').querySelectorAll('[data-s]').forEach(b=>b.onclick=()=>showStep(+b.dataset.s)),0);
  return R.steps.map((x,j)=>`<button data-s="${j}" class="${j===R.step?'on':''}"><i style="background:${x.c}"></i>${j+1}. ${x.n}</button>`).join('');
}
function openTry(s){
  const m=R.list[R.i],p=m.g.plies[m.i];
  const cur=R.cur={m,p,c:new Chess(p.fb),hl:s.last?[s.last.from,s.last.to]:[],sel:null,busy:false,shown:false,done:false,hints:0,tries:0};
  board.onTap=tryTap;tryReset(s.txt);
  if(!m.best)tryBest(cur).catch(()=>{});
}
// The best move may still be unknown; once found, the later steps need rebuilding too.
async function tryBest(cur){
  if(cur.m.best)return cur.m.best;
  const b=await ensureBest(cur.m);if(tryAlive(cur))R.steps=mistakeSteps(cur.m);return b;
}
function trySay(txt,again){
  const cur=R.cur;
  setInfo(tryMeta(cur.m),trySteps(),txt,[...(again?[{t:'↩ Try again',pri:true,fn:()=>tryReset('Try another move.')}]:[]),
    {t:'Hint',fn:tryHint},{t:'Show me',fn:()=>showStep(1)},...(R.i>0?[{t:'◀ Back',fn:()=>openReview(R.i-1)}]:[])]);
}
function tryReset(txt){
  const cur=R.cur;cur.sel=null;cur.busy=false;cur.shown=false;board.tok++;board.draw(cur.p.fb,{hl:cur.hl});trySay(txt);
}
function trySelect(sq,ar){
  const cur=R.cur;cur.sel=sq;board.draw(cur.p.fb,{hl:cur.hl,sel:sq,ar,dots:cur.c.moves({square:sq,verbose:true}).map(x=>x.to)});
}
function tryTap(sq){
  const cur=R&&R.cur;if(!cur||cur.done||cur.busy)return;
  if(cur.shown){tryReset('Try another move.');return}
  const {c,p,m}=cur,pc=c.get(sq);
  if(pc&&pc.color===c.turn()&&sq!==cur.sel){trySelect(sq);return}
  if(!cur.sel)return;
  const from=cur.sel,b=m.best;cur.sel=null;
  const isBest=!!b&&b.from+b.to===from+sq;
  const mv=c.move({from,to:sq,promotion:isBest&&b.promotion||'q'});
  if(!mv){board.draw(p.fb,{hl:cur.hl});return}
  const fa=c.fen();c.undo();cur.busy=true;
  if(isBest){tryWin(cur,mv,fa,true);return}
  if(from+sq===p.from+p.to){
    cur.tries++;
    tryFail(cur,mv,p.fa,m.reply,'<span class="no">That’s the move you played in the game.</span>',m.theme==='missed'?CLUE.missed:lessonWords(m));return;
  }
  board.animate(p.fb,mv,fa,{hl:[from,sq]});trySay('Checking your move…');
  (async()=>{
    let r=null;
    try{const best=await tryBest(cur);r=await judgeTry(m.g.col,mv,fa,best?best.fa:p.fb)}catch(e){}
    if(!tryAlive(cur))return;
    if(!r){tryReset('Couldn’t start the engine to check that move. You can try again or tap Show me.');return}
    if(r.level==='good'){const best=m.best;tryWin(cur,mv,fa,!!best&&best.from+best.to===from+sq);return}
    cur.tries++;
    if(r.level==='close'){cur.busy=false;cur.shown=true;board.draw(fa,{ar:[[from,sq,'good']]});
      trySay('<b>Good idea.</b> This is close to the best, but there is an even stronger move. Can you find it?',true);return}
    tryFail(cur,mv,fa,r.reply,'<span class="no">Not this one.</span>',r.why);
  })();
}
function tryFail(cur,mv,fa,reply,head,why){
  trySay(`${head} You ${moveWords(mv,'you')}.`+(reply?` Then they ${moveWords(reply,'they')}.`:'')+`<div class="lesson">${why}</div>`+(cur.tries>=2&&!cur.hints?'<p class="mut small" style="margin-top:8px">Stuck? Tap Hint.</p>':''),true);
  const n=cur.tries,live=()=>tryAlive(cur)&&cur.busy&&cur.tries===n;
  showTry(cur.p.fb,mv,fa,reply,live,()=>{if(live()){cur.busy=false;cur.shown=true}});
}
function tryWin(cur,mv,fa,isBest){
  const m=cur.m,b=m.best;cur.done=true;board.onTap=null;markRev(m);
  board.animate(cur.p.fb,mv,fa,{ar:[[mv.from,mv.to,'good']],hl:[mv.from,mv.to]});
  const head=cur.tries||cur.hints?'✓ Found it.':'✓ Right first time!';
  mv.fa=fa;
  setInfo(tryMeta(m),trySteps(),`<span class="ok">${head}</span> You ${moveWords(mv,'you')}.`+
    `<div class="lesson">${whyBetter({g:m.g,i:m.i,theme:m.theme,reply:m.reply,best:mv})}</div>`+
    (!isBest&&b?`<p style="margin-top:10px">Another strong choice: you could have ${moveWords(b,'you')}.</p>`:'')+
    `<div class="lesson"><b>Habit:</b> ${LESSONS[m.theme].habit}</div>`,
    [{t:R.i===R.list.length-1?'Done ✓':'Next mistake ▶',pri:true,fn:nextMistake},
     {t:'See how it goes on',fn:()=>showStep(R.steps.length-1)},{t:'What I played',fn:()=>showStep(1)}]);
}
// Three hints, each one telling a little more: what to look for, which piece, which square.
async function tryHint(){
  const cur=R.cur;if(cur.done||cur.busy)return;
  if(cur.shown)tryReset('');
  if(!cur.hints){cur.hints=1;trySay(`<b>Hint 1 of 3:</b> ${CLUE[cur.m.theme]}`);return}
  let b=cur.m.best;
  if(!b){
    cur.busy=true;trySay('Asking the engine…');let failed=false;
    try{b=await tryBest(cur)}catch(e){failed=true}
    if(!tryAlive(cur))return;
    cur.busy=false;
    if(!b){trySay(failed?'Couldn’t start the engine to get a hint.':'The engine thinks there was no clearly better move here. Tap Show me to see what happened.');return}
  }
  cur.hints=Math.min(3,cur.hints+1);
  trySelect(b.from,cur.hints===3?[[b.from,b.to,'good']]:[]);
  trySay(`<b>Hint ${cur.hints} of 3:</b> move your ${NAME[b.piece]} on <b>${b.from}</b>${cur.hints===3?` to <b>${b.to}</b>. Play it on the board`:''}.`);
}
function startReview(list,i,title){stopPlay();R={list,i,step:0,steps:[]};push('play',title);openReview(i)}
function firstNew(list){const k=list.findIndex(m=>!isRev(m));return k<0?0:k}
function openReview(i){
  R.i=i;const m=R.list[i];board.orient=m.g.col;R.steps=mistakeSteps(m);showStep(0);
}
function showStep(k){
  const m=R.list[R.i];R.step=Math.max(0,Math.min(R.steps.length-1,k));const s=R.steps[R.step];
  R.cur=null;board.onTap=null;lineTok++;
  if(s.try){openTry(s);return}
  const lastStep=R.step===R.steps.length-1,lastM=R.i===R.list.length-1;
  const wasRev=isRev(m);if(lastStep)markRev(m);
  let txt=s.txt,line=null;
  if(s.wait){const st=R.step,ri=R.i,rr=R;
    ensureBest(m).then(b=>{if(R!==rr||R.i!==ri)return;R.steps=mistakeSteps(m);
      if(b){if(R.step===st)showStep(st)}else if(R.step===st)$('say').innerHTML=`The engine thinks there was no clearly better move here.<div class="lesson"><b>Habit:</b> ${LESSONS[m.theme].habit}</div>`})
    .catch(()=>{if(R===rr&&R.i===ri&&R.step===st)$('say').innerHTML='Couldn’t start the engine to find a better move.'})}
  else if(s.n==='Better'){line=buildLine(m);
    if(line)txt=betterTxt(m,line);
    else{txt=s.txt.replace('<div class="lesson">','<p class="mut small" id="lnWait">Working out the next moves\u2026</p><div class="lesson">');
      const key=mkey(m),st=R.step,ri=R.i,rr=R;fetchLine(m).then(()=>{if(R===rr&&R.i===ri&&R.step===st&&S.lines[key])showStep(st);else{const w=$('lnWait');if(w)w.remove()}}).catch(()=>{const w=$('lnWait');if(w)w.remove()})}}
  setInfo(`<span class="chip ${m.kind}">${m.kind}</span><span class="chip">${esc(LESSONS[m.theme].short)}</span>${wasRev?'<span class="chip">\u2713 Reviewed</span>':''}<span class="mut small">${R.i+1}/${R.list.length} · vs ${esc(opp(m.g))} · ${esc(m.g.date)}</span>`,
    R.steps.map((x,j)=>`<button data-s="${j}" class="${j===R.step?'on':''}"><i style="background:${x.c}"></i>${j+1}. ${x.n}</button>`).join(''),
    txt,
    [{t:'◀ Back',fn:()=>{if(R.step>0)showStep(R.step-1);else if(R.i>0){openReview(R.i-1);showStep(R.steps.length-1)}},dis:R.step===0&&R.i===0},
     {t:lastStep?(lastM?'Done ✓':'Next mistake ▶'):'Next ▶',pri:true,fn:()=>{if(!lastStep)showStep(R.step+1);else if(!lastM)openReview(R.i+1);else goBack()}},
     {t:'↻ Replay',fn:()=>showStep(R.step)},
     ...(m.g.url?[{t:'On Lichess ↗',href:`${m.g.url}${m.g.col==='b'?'/black':''}#${m.i+1}`}]:[])]);
  $('stepsBar').querySelectorAll('[data-s]').forEach(b=>b.onclick=()=>showStep(+b.dataset.s));
  if(s.n==='Better'&&m.best){const p=m.g.plies[m.i],tok=++board.tok;
    board.draw(p.fb,{ar:[[p.from,p.to,'bad'],[m.best.from,m.best.to,'good']],hl:[m.best.from]});
    setTimeout(()=>{if(tok!==board.tok||!R||R.list[R.i]!==m||R.steps[R.step]!==s)return;
      if(line)playLine(line);else board.animate(s.from,s.mv,s.fen,{ar:s.ar,hl:[s.mv.from,s.mv.to]})},1800)}
  else if(line)playLine(line);
  else if(s.mv)board.animate(s.from,s.mv,s.fen,{ar:s.ar,hl:[s.mv.from,s.mv.to]});
  else{board.tok++;board.draw(s.fen,{hl:s.last?[s.last.from,s.last.to]:[]})}
}

/* ================= repeated-mistake practice ================= */
let Q=null;
function startRepeat(list,i){stopPlay();Q={list,i};push('play','Repeated mistake');openRepeat()}
function repMeta(e){return `<span class="chip Blunder">${e.hits.length} times</span><span class="chip">Move ${e.move}</span><span class="mut small">${Q.i+1}/${Q.list.length} · you play ${e.col==='w'?'White':'Black'}</span>`}
function repGames(e){
  return '<div style="margin-top:12px"><b>Your games from this position:</b><ul class="line">'+e.hits.map(h=>{const g=h.g,r=g.h.Result,won=(r==='1-0'&&g.col==='w')||(r==='0-1'&&g.col==='b'),dr=r==='1/2-1/2';
    return `<li>vs ${esc(opp(g))} · ${esc(g.date)} · ${won?'won':dr?'draw':'lost'}${g.url?` · <a href="${g.url}${g.col==='b'?'/black':''}#${h.i+1}" target="_blank" rel="noopener">open ↗</a>`:''}</li>`}).join('')+'</ul></div>';
}
function openRepeat(){
  const e=Q.list[Q.i],c=new Chess(e.fen);board.orient=e.col;
  Q.cur={e,c,sel:null,tries:0,done:false,busy:false};
  repBest(e);
  board.tok++;board.draw(e.fen);board.onTap=repTap;
  repAsk(`You reached this exact position in <b>${e.hits.length} different games</b>, and every time you made the same bad move. Find a better move.`);
  if(!e.best)repBestEngine(e).catch(()=>{});
}
function repAsk(say){
  setInfo(repMeta(Q.cur.e),'',say,[{t:'Hint',fn:repHint},{t:'Show answer',fn:()=>repSolve(false)},{t:'What I played',fn:repShowMine}]);
}
function repTap(sq){
  const cur=Q&&Q.cur;if(!cur||cur.done||cur.busy)return;
  const c=cur.c,e=cur.e,pc=c.get(sq);
  if(cur.shown){cur.shown=false;board.draw(e.fen);return}
  if(pc&&pc.color===c.turn()&&sq!==cur.sel){cur.sel=sq;board.draw(e.fen,{sel:sq,dots:c.moves({square:sq,verbose:true}).map(x=>x.to)});return}
  if(!cur.sel)return;
  const from=cur.sel;cur.sel=null;
  const mv=c.move({from,to:sq,promotion:'q'});if(!mv){board.draw(e.fen);return}
  const fa=c.fen();c.undo();
  if(from+sq===e.mv.from+e.mv.to){
    cur.tries++;cur.busy=true;
    board.animate(e.fen,mv,fa,{ar:[[from,sq,'bad']]},()=>setTimeout(()=>{if(Q&&Q.cur===cur){board.draw(e.fen);cur.busy=false}},700));
    repAsk('<span class="no">That’s the move you played in those games.</span> It’s the mistake. Try something else.');return;
  }
  if(e.best&&from+sq===e.best.from+e.best.to){board.animate(e.fen,mv,fa,{ar:[[from,sq,'good']]});repSolve(true);return}
  // Another move: ask the engine whether it is just as good, and if not, show what they would answer.
  cur.busy=true;board.animate(e.fen,mv,fa,{hl:[from,sq]});repAsk('Checking your move…');
  (async()=>{
    let r=null;
    try{await repBestEngine(e);r=await judgeTry(e.col,mv,fa,e.best?e.best.fa:e.fen)}catch(_){}
    if(!Q||Q.cur!==cur)return;
    if(!r){cur.busy=false;board.draw(e.fen);repAsk('Couldn’t start the engine to check that move. Try again.');return}
    if(r.level==='good'){repSolve(true,mv);return}
    cur.tries++;
    const reply=r.level==='bad'?r.reply:null;
    repAsk(r.level==='close'?'<b>Good idea.</b> This is close to the best, but there is an even stronger move. Tap the board to try again.'
      :`<span class="no">Not this one.</span> You ${moveWords(mv,'you')}.${reply?` Then they ${moveWords(reply,'they')}.`:''}<div class="lesson">${r.why}</div><p class="mut small" style="margin-top:8px">Tap the board to try again.</p>`);
    const shown=()=>{if(Q&&Q.cur===cur){cur.busy=false;cur.shown=true}};
    if(r.level==='close'){board.draw(fa,{ar:[[from,sq,'good']]});shown()}
    else showTry(e.fen,mv,fa,reply,()=>Q&&Q.cur===cur,shown);
  })();
}
async function repHint(){
  const cur=Q.cur;if(cur.done||cur.busy)return;cur.tries++;cur.shown=false;
  let b=cur.e.best;if(!b){repAsk('Asking the engine…');try{b=await repBestEngine(cur.e)}catch(_){}}
  if(!b||!Q||Q.cur!==cur){if(Q&&Q.cur===cur)repAsk('Couldn’t get a hint right now.');return}
  cur.sel=b.from;board.draw(cur.e.fen,{sel:b.from,dots:cur.c.moves({square:b.from,verbose:true}).map(x=>x.to)});
  repAsk(`Hint: move your ${NAME[b.piece]}.`);
}
function repShowMine(){
  const cur=Q.cur;if(cur.busy)return;cur.shown=false;const e=cur.e,h=e.hits[0],p=h.g.plies[h.i],r=h.g.plies[h.i+1],after=cur.done;
  if(!after)cur.tries++;cur.busy=true;
  board.animate(p.fb,p,p.fa,{ar:[[p.from,p.to,'bad']]},()=>{
    if(!Q||Q.cur!==cur)return;
    const done=()=>setTimeout(()=>{if(Q&&Q.cur===cur){if(after&&e.best)board.draw(e.best.fa,{ar:[[e.best.from,e.best.to,'good']]});else board.draw(e.fen);cur.busy=false}},1600);
    if(r)setTimeout(()=>{if(Q&&Q.cur===cur)board.animate(p.fa,r,r.fa,{ar:[[p.from,p.to,'bad'],[r.from,r.to,'rep']]},done)},700);else done();
  });
  if(after)return;
  const m=S.mistakes.find(x=>x.g===h.g&&x.i===h.i);
  repAsk(`In your games you ${moveWords(p,'you')}.`+(r?` They ${moveWords(r,'they')}.`:'')+(m?`<div class="lesson">${lessonWords(m)}</div>`:'')+' Now find a better move.');
}
async function repSolve(byYou,mine){
  const cur=Q.cur;if(cur.done)return;cur.done=true;cur.busy=false;board.onTap=null;
  const e=cur.e;let b=e.best;
  if(!b){setInfo(repMeta(e),'','Asking the engine for the better move…',[]);try{b=await repBestEngine(e)}catch(_){}}
  if(!Q||Q.cur!==cur)return;
  const ok=byYou&&cur.tries===0;
  if(byYou){const pr=S.repPrac[e.key]||(S.repPrac[e.key]={ok:0,n:0});pr.n++;if(ok)pr.ok++;LS.set('repPrac',S.repPrac)}
  if(!byYou&&b)board.animate(e.fen,b,b.fa,{ar:[[b.from,b.to,'good']]});
  const h=e.hits[0],p=h.g.plies[h.i];
  let head=byYou?(ok?'<span class="ok">✓ Right first time!</span> ':'<span class="ok">✓ Found it.</span> Try it again later to make it stick. '):'';
  if(mine&&b&&mine.from+mine.to!==b.from+b.to)head+=`Your move is fine too. The engine’s choice: ${moveWords(b,'you').replace(/^moved/,'move').replace(/^castled/,'castle')}.`;
  else if(b)head+=`Better: ${moveWords(b,'you').replace(/^moved/,'move').replace(/^castled/,'castle')}.`;
  else head+='The engine could not be reached right now.';
  const last=Q.i===Q.list.length-1;
  setInfo(repMeta(e),'',`${head}<div class="lesson">Next time you reach this position, remember: <b>not</b> ${moveWords(p,'you').replace(/^moved/,'moving').replace(/^castled/,'castling')}.</div>${repGames(e)}`,
    [{t:last?'Done ✓':'Next ▶',pri:true,fn:()=>{if(last)goBack();else{Q.i++;openRepeat()}}},
     {t:'Try again',fn:()=>openRepeat()},
     {t:'What I played',fn:repShowMine}]);
}

/* ================= puzzles ================= */
let P=null;
function uciMove(c,u){return c.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]||undefined})}
function pickPuzzles(key,n){
  const themes=PUZ_THEMES[key].puz,seen=new Set(),pool=[];
  for(const t of themes)for(const a of (S.puzzles&&S.puzzles[t])||[]){if(seen.has(a[0])||S.puz.solved[a[0]])continue;seen.add(a[0]);pool.push({id:a[0],fen:a[1],moves:a[2].split(' '),rating:a[3]})}
  const target=level();
  pool.forEach(p=>p.k=Math.abs(p.rating-target)+Math.random()*180);pool.sort((a,b)=>a.k-b.k);
  const out=pool.slice(0,n);
  while(out.length<n)out.push({api:themes[out.length%themes.length]});
  return out;
}
async function apiPuzzle(theme){
  const r=await fetch(`https://lichess.org/api/puzzle/next?angle=${encodeURIComponent(theme)}`,{headers:{Accept:'application/json'}});
  if(!r.ok)throw new Error('api '+r.status);
  const j=await r.json(),sans=String(j.game.pgn).trim().split(/\s+/).filter(x=>!/^\d+\.+$/.test(x));
  const c=new Chess();for(let i=0;i<sans.length-1;i++)if(!c.move(sans[i],{sloppy:true}))throw new Error('pgn');
  const fen=c.fen(),mv=c.move(sans[sans.length-1],{sloppy:true});if(!mv)throw new Error('pgn');
  return {id:j.puzzle.id,fen,moves:[mv.from+mv.to+(mv.promotion||''),...j.puzzle.solution],rating:j.puzzle.rating};
}
function startPuzzles(key){
  stopPlay();P={key,list:pickPuzzles(key,10),i:0,res:[],start:level()};
  push('play',PUZ_THEMES[key].label+' puzzles');playPuzzle();
}
async function playPuzzle(){
  const run=P;let p=P.list[P.i];
  if(p.api){
    board.tok++;board.draw(new Chess().fen());setInfo('', '', 'Loading a puzzle from Lichess…',[]);
    try{p=await apiPuzzle(p.api);if(P!==run)return;P.list[P.i]=p}
    catch(e){if(P!==run)return;setInfo('','','Couldn’t load more puzzles. The app’s built-in puzzles for this theme are used up or missing, and Lichess couldn’t be reached.',[{t:'Back',pri:true,fn:goBack}]);return}
  }
  const c=new Chess(p.fen),before=c.fen(),first=uciMove(c,p.moves[0]);
  if(!first){P.i++;if(P.i<P.list.length)playPuzzle();else finishSet();return}
  board.orient=c.turn();
  P.cur={p,c,idx:1,failed:false,sel:null,busy:true,done:false,last:[first.from,first.to]};
  puzInfo(`Find the best move for <b>${c.turn()==='w'?'White':'Black'}</b>.`);
  board.animate(before,first,c.fen(),{hl:P.cur.last},()=>{if(P&&P.cur&&P.cur.p===p)P.cur.busy=false});
  board.onTap=puzTap;
}
function puzInfo(say,doneBtns){
  const c=P.cur;
  setInfo(`<span class="chip">Puzzle ${P.i+1} of ${P.list.length}</span><span class="chip">Rating ${c.p.rating}</span><span class="mut small">Your level ${level()}</span>`,'',say,
    doneBtns||[{t:'Hint',fn:puzHint},{t:'Solution',fn:puzSolution}]);
}
function puzTap(sq){
  const cur=P&&P.cur;if(!cur||cur.done||cur.busy)return;
  const c=cur.c,pc=c.get(sq);
  if(pc&&pc.color===c.turn()&&sq!==cur.sel){cur.sel=sq;board.draw(c.fen(),{hl:cur.last,sel:sq,dots:c.moves({square:sq,verbose:true}).map(x=>x.to)});return}
  if(!cur.sel)return;
  const from=cur.sel,exp=cur.p.moves[cur.idx];cur.sel=null;
  const promo=exp&&exp.slice(0,4)===from+sq?(exp[4]||'q'):'q';
  const before=c.fen(),mv=c.move({from,to:sq,promotion:promo});
  if(!mv){board.draw(before,{hl:cur.last});return}
  const uci=from+sq+(mv.promotion||'');
  if(uci===exp||c.in_checkmate()){
    cur.idx++;cur.last=[from,sq];
    if(cur.idx>=cur.p.moves.length||c.in_checkmate()){board.animate(before,mv,c.fen(),{hl:cur.last});puzDone();return}
    cur.busy=true;
    board.animate(before,mv,c.fen(),{hl:cur.last},()=>setTimeout(()=>{
      if(!P||P.cur!==cur)return;const b2=c.fen(),om=uciMove(c,cur.p.moves[cur.idx]);cur.idx++;cur.last=[om.from,om.to];
      board.animate(b2,om,c.fen(),{hl:cur.last},()=>{cur.busy=false});puzInfo('<span class="ok">Good move!</span> Keep going: what’s next?')},250));
    puzInfo('<span class="ok">Good move!</span>');
  }else{
    c.undo();cur.failed=true;cur.busy=true;
    board.animate(before,mv,(()=>{const t=new Chess(before);t.move({from,to:sq,promotion:promo});return t.fen()})(),{ar:[[from,sq,'bad']]},()=>setTimeout(()=>{if(P&&P.cur===cur){board.draw(before,{hl:cur.last});cur.busy=false}},500));
    puzInfo('<span class="no">Not the best move.</span> Try again, or tap Hint.');
  }
}
function puzHint(){const cur=P.cur;if(cur.done||cur.busy)return;cur.failed=true;const u=cur.p.moves[cur.idx];cur.sel=u.slice(0,2);
  board.draw(cur.c.fen(),{hl:cur.last,sel:cur.sel,dots:cur.c.moves({square:cur.sel,verbose:true}).map(x=>x.to)});puzInfo('Hint: move this piece.')}
function puzSolution(){
  const cur=P.cur;if(cur.done)return;cur.failed=true;cur.busy=true;cur.sel=null;
  const step=()=>{if(!P||P.cur!==cur)return;if(cur.idx>=cur.p.moves.length){puzDone();return}
    const b=cur.c.fen(),mv=uciMove(cur.c,cur.p.moves[cur.idx]);cur.idx++;cur.last=[mv.from,mv.to];
    board.animate(b,mv,cur.c.fen(),{hl:cur.last,ar:cur.idx%2===0?[[mv.from,mv.to,'good']]:[]},()=>setTimeout(step,450))};
  step();
}
function puzDone(){
  const cur=P.cur;cur.done=true;board.onTap=puzTap;
  const ok=!cur.failed,key=P.key,exp=1/(1+Math.pow(10,(cur.p.rating-level())/400));
  S.prating=Math.max(400,Math.min(3000,level()+Math.round(32*((ok?1:0)-exp))));LS.set('prating',S.prating);
  const st=S.puz.stats[key]||(S.puz.stats[key]={ok:0,n:0});st.n++;if(ok){st.ok++;S.puz.solved[cur.p.id]=1}LS.set('puz',S.puz);
  P.res.push(ok);
  const last=P.i===P.list.length-1;
  puzInfo(ok?'<span class="ok">✓ Solved!</span>':'<span class="no">Missed this one.</span> Look at the solution again, then move on.',
    [{t:last?'See results':'Next puzzle ▶',pri:true,fn:()=>{if(last)finishSet();else{P.i++;playPuzzle()}}},
     {t:'On Lichess ↗',href:`https://lichess.org/training/${encodeURIComponent(cur.p.id)}`}]);
}
function finishSet(){
  const ok=P.res.filter(Boolean).length,d=level()-P.start,key=P.key;board.onTap=null;
  setInfo('','',`<h2>${ok} of ${P.res.length} solved</h2><p>Your puzzle level is now <b>${level()}</b> (${d>=0?'+':''}${d}).</p>${ok<P.res.length*0.6&&LESSONS[key]?`<div class="lesson">${esc(LESSONS[key].habit)}</div>`:''}`,
    [{t:'Another 10',pri:true,fn:()=>{P={key,list:pickPuzzles(key,10),i:0,res:[],start:level()};playPuzzle()}},{t:'Back',fn:goBack}]);
}

/* ================= boot ================= */
try{const C=window.Capacitor;if(C&&C.Plugins&&C.Plugins.App){C.Plugins.App.addListener('backButton',()=>{if(!goBack())C.Plugins.App.exitApp()})}}catch(e){}
document.addEventListener('keydown',e=>{if(e.key==='Escape')goBack()});
(async()=>{
  board.draw(new Chess().fen());
  fetch('puzzles.json').then(r=>r.ok?r.json():{themes:{}}).then(j=>{S.puzzles=j.themes||{};if(tab==='puzzles'&&!stack.length)renderPuzzles()}).catch(()=>{S.puzzles={}});
  loadingView('Opening your games…');
  const [parsed,evals,part]=await Promise.all([DB.get('parsed'),DB.get('evals'),DB.get('evalsPart')]);
  S.evals=evals||{};S.part=part||{};
  let games=null;
  try{const j=parsed&&JSON.parse(parsed);if(j&&j.v===3)games=j.games}catch(e){}
  if(!games){const pgn=await DB.get('pgn');
    if(pgn){games=await parsePGNAsync(pgn,(i,n)=>loadingView(`Reading your games… ${i} of ${n}`));saveParsed(games)}}
  if(games){S.games=games;S.games.forEach(applyEvals);loadingView('Finding your mistakes…');await new Promise(r=>setTimeout(r,0));rebuild()}
  showTab('lessons');
  if(S.games.length)runEngine();
})();
window.__cc={S,board,parsePGN,findMistakes,rebuild,pickPuzzles};
})();
