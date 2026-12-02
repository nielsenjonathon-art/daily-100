/* Daily 100 — installable web app.
   Workout rules are ported unchanged from prototype/index.html.
   Storage: this device (localStorage). Cloud sync (Supabase) plugs into save()/load later. */
{
const APP_VERSION=15; // keep in step with VERSION in sw.js
const STEPS={reps:[10,20,30,40,50],sec:[15,30,45,60,90]},LS='daily100-state';
// Exercises each person can pick. Fixed ids keep badges like "Push 1,000" working for everyone.
const PRESETS=[['p','Push-ups','reps'],['s','Sit-ups','reps'],['sq','Squats','reps'],['lu','Lunges','reps'],['bu','Burpees','reps'],
  ['pu','Pull-ups','reps'],['cr','Crunches','reps'],['dip','Dips','reps'],['pl','Plank','sec'],['ws','Wall sit','sec']];
const DEF_REQ=[['p',100],['s',100]];
const FLAME='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 23c-4.3 0-7-2.9-7-6.6 0-3.3 2.2-5.6 3.8-7.4.4 1.6 1.3 2.6 2.4 3 .2-3.6 1.5-6.9 4.3-9.5.3 3.6 2.2 5.6 3.7 7.6 1 1.4 1.8 3 1.8 5.1C21 20.1 16.4 23 12 23z"/></svg>';
const ICEP='<path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9 4l3 2 3-2M9 20l3-2 3 2"/>';
const ICE=`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">${ICEP}</svg>`;
const STAR='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 21l1.6-7L2 9.2l7.1-.6z"/></svg>';
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const key=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const parse=k=>{const[y,m,d]=k.split('-').map(Number);return new Date(y,m-1,d)};
const add=(k,n)=>{const d=parse(k);d.setDate(d.getDate()+n);return key(d)};
const today=()=>key(new Date());
const isDay=k=>/^\d{4}-\d{2}-\d{2}$/.test(k);
const dow=k=>(parse(k).getDay()+6)%7;
const lastOf=k=>{const d=parse(k);return key(new Date(d.getFullYear(),d.getMonth()+1,0))};
const fmt=n=>n.toLocaleString('en-US');
const dayName=(k,o)=>parse(k).toLocaleDateString('en-US',o);
const span=(a,b)=>Math.round((parse(b)-parse(a))/864e5)+1;
const plural=(n,w)=>`${fmt(n)} ${w}${n===1?'':'s'}`;
const calm=matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Exercises live in each person's own log document:
   ex:   { id: {name, unit:'reps'|'sec', hide?} }  every exercise ever used (hidden ones keep their history)
   plan: [ {from:'YYYY-MM-DD', req:[[id,dailyTarget],...]} ]  required exercises, dated so past days keep their rules
   Exercises in ex that aren't hidden and aren't required are extras: logged for XP only.
   setup: false until the person finishes the setup page (older logs are push-ups + sit-ups at 100). */
const defEx=()=>({p:{name:'Push-ups',unit:'reps'},s:{name:'Sit-ups',unit:'reps'}});
const fresh=()=>({v:1,start:today(),log:{},freezes:0,frozen:{},refunded:{},awarded:{},proc:null,seen:{},lvl:1,cal:{on:false,time:'06:30',calId:null,calName:null,series:{}},notify:{nudge:'19:00',last:'21:30',lastOn:true},ex:defEx(),plan:[],setup:false});
const goodPlan=(p,ex)=>Array.isArray(p)&&p.length&&p.every(x=>x&&isDay(x.from||'')&&Array.isArray(x.req)&&x.req.length&&x.req.every(r=>Array.isArray(r)&&ex[r[0]]&&r[1]>0));
function norm(o){const f=fresh();if(!o||typeof o!=='object')o={setup:false};const s=Object.assign(f,o);s.cal=Object.assign(fresh().cal,o.cal||{});s.cal.series=s.cal.series||{};s.notify=Object.assign(fresh().notify,o.notify||{});
  s.ex=Object.assign(defEx(),o.ex&&typeof o.ex==='object'?o.ex:{});
  // Logs from before exercises were configurable: push-ups + sit-ups, 100 each, since the start date.
  if(o.setup==null)s.setup=!!(o.log&&Object.keys(o.log).length)||goodPlan(o.plan,s.ex);
  if(!goodPlan(s.plan,s.ex))s.plan=[{from:s.start,req:DEF_REQ.map(r=>r.slice())}];
  s.plan=[...s.plan].sort((a,b)=>a.from<b.from?-1:1);
  return s}
let S=norm((()=>{try{return JSON.parse(localStorage.getItem(LS))}catch(e){return null}})());
let view=today(),lastToday=today(),sel='p',memo={},saveT=null,allBadges=false;

/* ---------- workout rules ---------- */
// Required exercises and their base targets on day k (the plan in force that day; before the first plan, the first one).
const reqMaps=new WeakMap();
function planOn(k){let r=S.plan[0];for(const p of S.plan)if(p.from<=k)r=p;return r}
function baseOf(k,e){const p=planOn(k);let m=reqMaps.get(p);if(!m){m=Object.fromEntries(p.req);reqMaps.set(p,m)}return m[e]}
const reqOn=k=>planOn(k).req.map(r=>r[0]);
const exOf=e=>S.ex[e]||{name:e,unit:'reps'};
const unitOf=e=>exOf(e).unit==='sec'?'sec':'reps';
const extras=k=>Object.keys(S.ex).filter(e=>!S.ex[e].hide&&baseOf(k,e)==null);
const shown=k=>[...reqOn(k),...extras(k)];
const sets=(k,e)=>(S.log[k]&&S.log[k][e])||[];
const done=(k,e)=>sets(k,e).reduce((a,s)=>a+s[0],0);
// Only the shortfall carries over, per exercise, Monday to Sunday, and only while the exercise stays required.
function target(k,e){const id=k+'|'+e;if(memo[id]!=null)return memo[id];const b=baseOf(k,e);if(b==null)return memo[id]=0;let c=0;
  if(dow(k)>0){const p=add(k,-1);if(p>=S.start&&baseOf(p,e)!=null)c=Math.max(0,target(p,e)-done(p,e))}
  return memo[id]=b+c}
const complete=k=>reqOn(k).every(e=>done(k,e)>=target(k,e));
// Progress share: each required exercise weighs the same, whatever its unit.
const frac=k=>{const r=reqOn(k);return r.reduce((a,e)=>a+Math.min(1,done(k,e)/target(k,e)),0)/r.length};
const leftOn=k=>{const o={reps:0,sec:0};for(const e of reqOn(k))o[unitOf(e)]+=Math.max(0,target(k,e)-done(k,e));return o};
const mmss=v=>`${Math.floor(v/60)}:${pad(v%60)}`;
const fmtV=(v,u)=>u==='sec'?(v>=60?mmss(v):`${v}s`):fmt(v);
const xpOf=(v,u)=>u==='sec'?Math.floor(v/2):v;   // timed exercises: 1 XP per 2 seconds
// A freeze spent on a day (frozen) counts unless it was handed back because the day got finished anyway (refunded).
const isFrozen=k=>!!(S.frozen[k]&&!S.refunded[k]);
function streakFrom(k){let n=0;while(k>=S.start){if(complete(k))n++;else if(!isFrozen(k))break;k=add(k,-1)}return n}
const streakNow=()=>{const t=today();return(complete(t)?1:0)+streakFrom(add(t,-1))};
// Freezes are used by hand (tap the snowflake) before midnight; a missed day without one breaks the streak.
// This only records which days have been looked at.
function processMissed(){const y=add(today(),-1);const ch=y>=S.start&&S.proc!==y;if(ch)S.proc=y;return ch}
// Monthly challenge: the required rep exercises' daily base targets added up over the month (100 + 100 = 200 a day),
// prorated from the start date. Counts the reps of exercises that were required on the day they were done.
const repBase=k=>planOn(k).req.reduce((a,r)=>a+(unitOf(r[0])==='reps'?r[1]:0),0);
const repDone=k=>reqOn(k).reduce((a,e)=>a+(unitOf(e)==='reps'?done(k,e):0),0);
function monthOf(m){const m0=m+'-01',from=S.start>m0?S.start:m0,end=lastOf(m0);let goal=0,reps=0;
  for(let k=from;k<=end;k=add(k,1))goal+=repBase(k);
  for(const k in S.log)if(k.startsWith(m))reps+=repDone(k);
  return{from,goal,reps,days:span(from,end)}}
function monthInfo(){const t=today(),mo=monthOf(t.slice(0,7));let pace=0;
  for(let k=mo.from;k<t;k=add(k,1))pace+=repBase(k);
  return{goal:mo.goal,reps:mo.reps,pace,daysLeft:span(t,lastOf(t))}}

function stats(){const t=today(),tot={};let reps=0,xp=0,maxS=0,cur=0,full=0,buster=false,early=false,weeks=0,best=0,any=false;
  for(const k in S.log)for(const e in S.log[k]){const d=done(k,e),u=unitOf(e);tot[e]=(tot[e]||0)+d;xp+=xpOf(d,u);if(u==='reps')reps+=d;if(d)any=true}
  for(let k=S.start;k<=t;k=add(k,1)){best=Math.max(best,frac(k));
    if(complete(k)){cur++;full++;xp+=50;const r=reqOn(k),c=r.map(e=>target(k,e)-baseOf(k,e));
      if(c.some(x=>x>0))xp+=25;if(r.some((e,i)=>unitOf(e)==='reps'&&c[i]>=100))buster=true;
      const last=Math.max(...r.map(e=>{const a=sets(k,e);return a.length?a[a.length-1][1]:0}));if(last<480)early=true}
    else if(!isFrozen(k)&&k<t)cur=0;
    maxS=Math.max(maxS,cur);
    if(dow(k)===6&&add(k,-6)>=S.start){let ok=true;for(let i=0;i<7;i++)if(!complete(add(k,-i)))ok=false;if(ok)weeks++}}
  xp+=weeks*100;
  const months=new Set(Object.keys(S.log).map(k=>k.slice(0,7)));
  let champ=false;for(const m of months){const mo=monthOf(m);if(mo.days>=7&&mo.goal>0&&mo.reps>=mo.goal)champ=true}
  const mon=add(t,-dow(t));let wk=0,wkOk=true;for(let i=0;i<7;i++){const k=add(mon,i);if(k<S.start){wkOk=false;break}if(k<=t&&complete(k))wk++;else if(k<t)wkOk=false}
  const mi=monthInfo();
  return{p:tot.p||0,s:tot.s||0,reps,any,xp,maxS,full,buster,early,weeks,champ,best,streak:streakNow(),wk:wkOk?wk:0,mon:mi.goal?mi.reps/mi.goal:0}}
function level(xp){let L=1,acc=0,need=500;while(xp>=acc+need){acc+=need;L++;need+=100}return{L,into:xp-acc,need}}
const TITLES=[[30,'Legend'],[20,'Machine'],[15,'Iron'],[10,'Grinder'],[5,'Regular'],[1,'Rookie']];
const title=L=>TITLES.find(t=>L>=t[0])[1];
/* id, medal, name, how, earned(s), progress(s) 0..1 */
const BADGES=[
  ['first','1st','First set','Log any set',s=>s.any,s=>0],
  ['day','DAY','Full day','Finish every required workout',s=>s.full>0,s=>s.best],
  ['early','AM','Early bird','Finish a day before 8 AM',s=>s.early,s=>0],
  ['s7','7','On fire','7-day streak',s=>s.maxS>=7,s=>s.streak/7],
  ['week','WK','Perfect week','Every day, Mon–Sun',s=>s.weeks>0,s=>s.wk/7],
  ['bust','2X','Backlog buster','Clear a 100+ rep backlog',s=>s.buster,s=>0],
  ['p1k','1K','Push 1,000','1,000 total push-ups',s=>s.p>=1000,s=>s.p/1000],
  ['s1k','1K','Sit 1,000','1,000 total sit-ups',s=>s.s>=1000,s=>s.s/1000],
  ['s30','30','Locked in','30-day streak',s=>s.maxS>=30,s=>s.streak/30],
  ['champ','MO','Month champ','Hit a monthly challenge',s=>s.champ,s=>s.mon],
  ['r10k','10K','10K club','10,000 total reps',s=>s.reps>=1e4,s=>s.reps/1e4],
  ['s100','100','Centurion','100-day streak',s=>s.maxS>=100,s=>s.streak/100]];

/* ---------- actions ---------- */
function logSet(n){const k=view,e=sel,ex=exOf(e);
  const wasEx=done(k,e)>=target(k,e),wasDay=complete(k),wasStreak=streakNow();
  const now=new Date();S.log[k]=S.log[k]||{};(S.log[k][e]=S.log[k][e]||[]).push([n,now.getHours()*60+now.getMinutes()]);memo={};
  const isEx=done(k,e)>=target(k,e),isDay=complete(k);
  if(isDay&&!wasDay){
    // Finished a day that had a freeze on it: hand the freeze back.
    if(isFrozen(k)){S.refunded[k]=1;S.freezes=Math.min(2,S.freezes+1);memo={};toast('<b>Freeze returned.</b> You finished the day after all.')}
    const st=streakNow();let fz='';
    if(k===today()&&st>0&&st%7===0&&!S.awarded[k]&&S.freezes<2){S.freezes++;S.awarded[k]=1;fz='You earned a streak freeze.'}
    celebrate(wasStreak,st,fz)}
  else if(isEx&&!wasEx){const left=reqOn(k).filter(x=>done(k,x)<target(k,x));
    toast(`<b>${esc(ex.name)} done.</b> `+left.map(x=>`${esc(exOf(x).name)} left: ${fmtV(target(k,x)-done(k,x),unitOf(x))}`).join(' · '));
    if(left.length)sel=left[0]}
  after();save();render()}
function undo(){const a=S.log[view]&&S.log[view][sel];if(!a||!a.length)return;a.pop();memo={};save();render()}
function after(){const s=stats();
  for(const b of BADGES)if(b[4](s)&&!S.seen[b[0]]){S.seen[b[0]]=1;toast(`<b>Badge unlocked:</b> ${b[2]}`)}
  const L=level(s.xp).L;if(L>S.lvl){S.lvl=L;toast(`<b>Level ${L}!</b> You're a ${title(L)}.`)}}

/* ---------- rendering ---------- */
function ring(d,t,u){const r=52,C=2*Math.PI*r,f=Math.min(1,d/t),v=x=>u==='sec'?mmss(x):x,fs=u==='sec'&&d>=600?30:36;
  if(d>=t)return `<svg class="ring" viewBox="0 0 130 130" aria-hidden="true"><g class="done"><circle class="solid" cx="65" cy="65" r="58"/><path d="M50 44l10 10 20-20" fill="none" style="stroke:var(--onAct)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><text class="n" x="65" y="86" font-size="${fs-2}" font-weight="800">${v(d)}</text><text x="65" y="104" font-size="14" font-weight="600" opacity=".85">done</text></g></svg>`;
  return `<svg class="ring" viewBox="0 0 130 130" aria-hidden="true"><circle class="tr" cx="65" cy="65" r="${r}"/><circle class="pr" cx="65" cy="65" r="${r}" transform="rotate(-90 65 65)" stroke-dasharray="${C}" stroke-dashoffset="${C*(1-f)}"/><text class="n" x="65" y="68" font-size="${fs}" font-weight="800">${v(d)}</text><text x="65" y="90" font-size="15" font-weight="600" opacity=".7">of ${v(t)}</text></svg>`}
function mini(k,t){const r=11,C=2*Math.PI*r,f=frac(k);
  const arc=(cls)=>f>0?`<circle class="${cls}" cx="15" cy="15" r="${r}" transform="rotate(-90 15 15)" stroke-dasharray="${C}" stroke-dashoffset="${C*(1-f)}"/>`:'';
  if(complete(k))return `<svg class="mini" viewBox="0 0 30 30"><circle class="ok" cx="15" cy="15" r="14"/><path d="M9.5 15.5l3.8 3.8 7.2-7.6" fill="none" style="stroke:var(--onAct)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  if(isFrozen(k))return `<svg class="mini" viewBox="0 0 30 30"><g class="ice" transform="translate(4 4) scale(.92)" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">${ICEP}</g></svg>`;
  if(k<t)return `<svg class="mini" viewBox="0 0 30 30"><circle class="miss" cx="15" cy="15" r="14"/>${arc('mpr')}</svg>`;
  return `<svg class="mini" viewBox="0 0 30 30"><circle class="tr" cx="15" cy="15" r="${r}"/>${arc('pr')}</svg>`}
function dayLabel(k,t){if(complete(k))return 'done';if(isFrozen(k))return 'streak freeze used';
  return `${Math.round(frac(k)*100)}% done${k<t?', missed':''}`}
const leftHTML=l=>[l.reps?`<span>${fmt(l.reps)}</span> rep${l.reps===1?'':'s'}`:'',l.sec?`<span>${mmss(l.sec)}</span> timed`:''].filter(Boolean).join(' + ');

function render(){memo={};const t=today(),s=stats(),lv=level(s.xp),left=leftOn(t);
  $('date').textContent=dayName(t,{weekday:'long',month:'long',day:'numeric'});
  $('left').innerHTML=left.reps||left.sec?`${leftHTML(left)} left today`:'Today’s done. See you tomorrow.';
  $('chips').innerHTML=`<span class="chip" title="Current streak"><span style="color:var(--butcherLight)">${FLAME}</span>${s.streak?`<b>${s.streak}</b> day${s.streak===1?'':'s'}`:'Start your streak today'}</span><button class="chip tap${isFrozen(t)?' on':''}" id="fzChip" aria-label="Streak freezes: ${S.freezes} of 2${isFrozen(t)?', one used today':''}. Show details"><span style="color:var(--sky)">${ICE}</span><b>${S.freezes}</b>${isFrozen(t)?'<small>today frozen</small>':''}</button><span class="chip" title="Level"><span style="color:var(--bongo)">${STAR}</span>Lv <b>${lv.L}</b></span>`;
  $('fzChip').onclick=freezeSheet;
  $('banner').innerHTML=!S.setup?`<div class="banner"><span>Choose your exercises to start your streak.</span><button id="goSetup">Set up</button></div>`:view!==t?`<div class="banner"><span>Logging for <strong>${dayName(view,{weekday:'long',month:'short',day:'numeric'})}</strong></span><button id="back">Back to today</button></div>`:'';
  if(!S.setup)$('goSetup').onclick=()=>openSetup();
  else if(view!==t)$('back').onclick=()=>{view=t;render()};
  const list=shown(view);if(!list.includes(sel))sel=list[0];
  $('cards').innerHTML=list.map(e=>{const x=exOf(e),u=unitOf(e),d=done(view,e),tg=target(view,e),nm=esc(x.name);
    if(!tg)return `<button class="ex extra" data-e="${e}" aria-pressed="${sel===e}" aria-label="${nm}, extra: ${fmtV(d,u)} today"><div class="lbl">${nm}</div><div class="xnum">${fmtV(d,u)}</div><div class="carry">Extra · ${d?`+${fmt(xpOf(d,u))} XP`:'XP only'}</div></button>`;
    const c=tg-baseOf(view,e);
    return `<button class="ex" data-e="${e}" aria-pressed="${sel===e}" aria-label="${nm}: ${fmtV(d,u)} of ${fmtV(tg,u)}"><div class="lbl">${nm}</div>${ring(d,tg,u)}<div class="carry${c&&d<tg?' on':''}">${d>=tg?(d>tg?`${fmtV(d-tg,u)} extra`:'Target hit'):c?`+${fmtV(c,u)} carried over`:`${fmtV(tg-d,u)} to go`}</div></button>`}).join('');
  document.querySelectorAll('.ex').forEach(b=>b.onclick=()=>{sel=b.dataset.e;render()});
  $('seg').innerHTML=list.map(e=>{const u=unitOf(e),d=done(view,e),tg=target(view,e);return `<button data-e="${e}" aria-pressed="${sel===e}">${esc(exOf(e).name)}<small>${!tg?'Extra':d>=tg?'Done':`${fmtV(tg-d,u)} to go`}</small></button>`}).join('');
  document.querySelectorAll('#seg button').forEach(b=>b.onclick=()=>{sel=b.dataset.e;render()});
  const ex=exOf(sel),su=unitOf(sel),a=sets(view,sel);
  $('steps').innerHTML=STEPS[su].map(n=>`<button data-n="${n}" aria-label="Add ${su==='sec'?n+' seconds of':n} ${esc(ex.name.toLowerCase())}">+${su==='sec'?n+'s':n}</button>`).join('');
  document.querySelectorAll('#steps button').forEach(b=>b.onclick=()=>logSet(+b.dataset.n));
  $('setlist').textContent=a.length?`${ex.name} sets: ${a.map(x=>fmtV(x[0],su)).join(', ')}`:`No ${ex.name.toLowerCase()} logged yet`;
  $('undo').disabled=!a.length;
  const mon=add(t,-dow(t));
  $('week').innerHTML=[0,1,2,3,4,5,6].map(i=>{const k=add(mon,i),ok=k>=S.start&&k<=t,dl=dayName(k,{weekday:'short'}),dn=parse(k).getDate();
    if(ok)return `<button class="day${k===view?' sel':''}" data-k="${k}" aria-label="${dayName(k,{weekday:'long'})}: ${dayLabel(k,t)}"><span class="dl">${dl}</span>${mini(k,t)}<span class="dn">${dn}</span></button>`;
    return `<button class="day" disabled aria-label="${dayName(k,{weekday:'long'})}"><span class="dl">${dl}</span><svg class="mini" viewBox="0 0 30 30"><circle class="tr" cx="15" cy="15" r="11"/></svg><span class="dn">${dn}</span></button>`}).join('');
  document.querySelectorAll('.day[data-k]').forEach(b=>b.onclick=()=>{view=b.dataset.k;memo={};pickOpen();render()});
  $('lvl').innerHTML=`<h2>Level ${lv.L}: ${title(lv.L)}</h2><div class="big">${fmt(s.xp)} <small>XP</small></div><div class="bar"><i style="width:${lv.into/lv.need*100}%"></i></div><div class="muted">${fmt(lv.need-lv.into)} XP to level ${lv.L+1}. Every rep earns XP, plus bonuses.</div><details><summary>How XP works</summary>1 XP per rep (timed exercises: 1 XP per 2 seconds), extras included. +50 for a full day. +25 when that day cleared a carry-over. +100 for a perfect week (every day, Monday to Sunday).</details>`;
  const mi=monthInfo(),diff=mi.reps-mi.pace,pp=Math.min(100,mi.pace/mi.goal*100);
  if(!mi.goal)$('month').innerHTML=`<h2>${dayName(t,{month:'long'})} challenge</h2><div class="muted">The monthly challenge counts reps. Add a required rep exercise to take part.</div>`;else
  $('month').innerHTML=`<h2>${dayName(t,{month:'long'})} challenge</h2><div class="big">${fmt(mi.reps)} <small>/ ${fmt(mi.goal)} reps</small></div><div class="bar" title="The line marks where you should be by the start of today"><i style="width:${Math.min(100,mi.reps/mi.goal*100)}%"></i>${mi.pace>0?`<span class="pace" style="left:${pp}%"></span>`:''}</div><div class="muted">${mi.reps>=mi.goal?'Challenge complete. Month champ!':mi.pace===0?`${fmt(mi.goal-mi.reps)} reps to go. The line on the bar will show your pace.`:diff>0?`${plural(diff,'rep')} ahead of pace.`:diff<0?`${plural(-diff,'rep')} behind pace. The line shows where you should be.`:'Right on pace.'} ${plural(mi.daysLeft,'day')} left.</div>`;
  const earned=BADGES.filter(b=>b[4](s)),locked=BADGES.filter(b=>!b[4](s));
  const next=[...locked].sort((x,y)=>y[5](s)-x[5](s)).slice(0,2);
  const show=allBadges?BADGES:[...earned,...next];
  $('badges').innerHTML=show.map(b=>{const on=b[4](s),pg=Math.min(1,b[5](s));return `<div class="bd${on?'':' lock'}"><div class="md">${b[1]}</div><b>${b[2]}</b><small>${b[3]}</small>${!on&&pg>0?`<div class="pg"><i style="width:${pg*100}%"></i></div>`:''}</div>`}).join('');
  $('more').textContent=allBadges?'Show fewer badges':`See all ${BADGES.length} badges (${earned.length} earned)`;
  }

function toast(html){const d=document.createElement('div');d.className='toast';d.innerHTML=html;$('toasts').append(d);setTimeout(()=>d.remove(),3800)}
function sheet(html,full){$('modal').classList.toggle('full',!!full);$('sheet').innerHTML=html;$('modal').classList.add('on');const b=$('sheet').querySelector('button');if(b)b.focus()}
const closeSheet=()=>$('modal').classList.remove('on','full');
// Streak freezes: earned every 7 days of streak (hold 2), used by hand before midnight on a day you can't finish.
function freezeSheet(){const t=today(),prev=streakFrom(add(t,-1)),st=streakNow(),next=(Math.floor(st/7)+1)*7;
  let status,btn='';
  if(isFrozen(t))status='Today is frozen. Your streak is safe, and today’s missed reps carry over to tomorrow. If you finish today anyway, you get the freeze back.';
  else if(complete(t))status='Today’s done, so there’s nothing to freeze.';
  else if(S.frozen[t])status='You already used and got back a freeze today. Finish today to keep your streak.';
  else if(prev<1)status='There’s no streak to protect yet. Finish today to start one.';
  else if(!S.freezes)status=`You don’t have a freeze. Finish today to keep your ${prev}-day streak.`;
  else{status=`Not going to finish today? Use a freeze before midnight to keep your ${prev}-day streak. Today won’t add to it, and today’s missed reps still carry over to tomorrow.`;
    btn='<button class="btn" id="fzUse">Use a freeze today</button>'}
  sheet(`<h3>Streak freezes</h3><div class="fzcount">${[0,1].map(i=>`<span class="fz${i<S.freezes?' have':''}">${ICE}</span>`).join('')}</div>
    <p><strong>You have ${S.freezes} of 2.</strong> ${S.freezes>=2?'That’s the most you can hold.':`Next one at a ${next}-day streak.`}</p>
    <p class="muted">You earn a freeze every 7 days of streak. If a day ends unfinished without one, your streak resets.</p>
    <p>${status}</p><div class="col">${btn}<button class="ghost" id="fzClose">Close</button></div>`);
  $('fzClose').onclick=closeSheet;
  if(btn)$('fzUse').onclick=()=>{if(today()!==t||complete(t)||S.frozen[t]||!S.freezes)return closeSheet();
    S.freezes--;S.frozen[t]=1;memo={};save();closeSheet();render();toast(`<b>Freeze used.</b> Your ${prev}-day streak is safe today.`)}}
function celebrate(from,to,fz){
  sheet(`<div class="win"><div class="flame">${FLAME}</div><div class="count" id="cnt">${calm?to:from}</div><div class="cl">day streak</div><h3>Day complete</h3><p>+50 XP${fz?`. ${fz}`:''}</p><div class="col"><button class="btn" id="ok">Keep it going</button></div></div>`,true);
  $('ok').onclick=closeSheet;
  if(!calm&&to!==from){const el=$('cnt'),t0=performance.now(),dur=900;
    const step=n=>{const p=Math.min(1,(n-t0-350)/dur);if(p>=0)el.textContent=Math.round(from+(to-from)*(1-Math.pow(1-p,3)));if(p<1)requestAnimationFrame(step)};requestAnimationFrame(step)}}
$('modal').onclick=e=>{if(e.target.id==='modal')closeSheet()};
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeSheet()});
$('more').onclick=()=>{allBadges=!allBadges;render()};


/* ---------- saving ---------- */
let storeErr=false,syncSt='off',syncInfo={},newAcct=false,syncBusy=false;
function store(){try{localStorage.setItem(LS,JSON.stringify(S));storeErr=false;return true}catch(e){storeErr=true;foot();return false}}
function save(){if(store()&&window.D100Sync){D100Sync.changed();pubSoon()}foot()}
const note=t=>$('saveNote').textContent=t;

/* ---------- import / export ---------- */
function dataMsg(t,err){const el=$('dataMsg');el.textContent=t||'';el.className='msg'+(err?' err':'')}
const backup=()=>JSON.stringify(S);
function validate(o){
  if(!o||typeof o!=='object'||Array.isArray(o))return 'That isn’t a Daily 100 log.';
  if(o.state&&o.state.log)o=o.state; // tolerate a wrapped export
  if(!o.log||typeof o.log!=='object')return 'That isn’t a Daily 100 log (no workout history found).';
  if(!isDay(o.start||''))return 'That log is missing its start date.';
  for(const k in o.log){if(!isDay(k))return `Unexpected entry “${k}” in the log.`;
    for(const e in o.log[k]){const a=o.log[k][e];if(a==null)continue;if(!/^[a-z0-9]{1,12}$/.test(e))return `Unexpected exercise “${e}” on ${k}.`;
      if(!Array.isArray(a)||a.some(x=>!Array.isArray(x)||typeof x[0]!=='number'||typeof x[1]!=='number'))return `The sets for ${k} look damaged.`}}
  return o}
function summary(o){const days=Object.keys(o.log).filter(k=>Object.values(o.log[k]).some(a=>a&&a.length)).sort();
  let reps=0;for(const k of days)for(const e in o.log[k])if(((o.ex&&o.ex[e])||{}).unit!=='sec')reps+=(o.log[k][e]||[]).reduce((a,s)=>a+s[0],0);
  return{days:days.length,reps,first:days[0],last:days[days.length-1]}}
function applyImport(o){S=norm(JSON.parse(JSON.stringify(o)));memo={};
  if(processMissed()){}
  S.seen={};for(const b of BADGES)if(b[4](stats()))S.seen[b[0]]=1;S.lvl=level(stats().xp).L;
  view=today();save();pickOpen();render()}
function importSheet(){
  sheet(`<h3>Import my log</h3><p class="muted">Paste a backup made with <strong>Copy backup</strong>, or choose a downloaded backup file.</p><textarea id="impTxt" placeholder='{"v":1,"start":"…","log":{…}}' aria-label="Paste your exported log"></textarea><div class="col"><button class="btn" id="impGo">Check and import</button><button class="ghost" id="impFile">Choose a file instead</button><button class="ghost" id="impNo">Cancel</button></div><div class="msg err" id="impErr"></div>`);
  $('impTxt').focus();
  $('impNo').onclick=closeSheet;
  const pick=document.createElement('input');pick.type='file';pick.accept='.json,application/json,text/plain';
  pick.onchange=async()=>{const f=pick.files[0];if(f)$('impTxt').value=await f.text()};
  $('impFile').onclick=()=>pick.click();
  $('impGo').onclick=()=>{let o;try{o=JSON.parse($('impTxt').value.trim())}catch(e){$('impErr').textContent='That text isn’t valid JSON. Make sure you pasted all of it.';return}
    o=validate(o);if(typeof o==='string'){$('impErr').textContent=o;return}
    const n=summary(o),cur=summary(S);
    sheet(`<h3>Replace your log?</h3><p>The backup has <strong>${plural(n.days,'day')}</strong> and <strong>${plural(n.reps,'rep')}</strong>${n.days?`, ${dayName(n.first,{month:'short',day:'numeric'})} to ${dayName(n.last,{month:'short',day:'numeric',year:'numeric'})}`:''}. Start date: ${dayName(o.start,{month:'short',day:'numeric',year:'numeric'})}.</p>${cur.days?`<p class="muted">This replaces what’s on this device now (${plural(cur.days,'day')}, ${plural(cur.reps,'rep')}).</p>`:''}<div class="col"><button class="btn" id="impYes">Import</button><button class="ghost" id="impNo2">Cancel</button></div>`);
    $('impNo2').onclick=closeSheet;
    $('impYes').onclick=()=>{applyImport(o);closeSheet();dataMsg(`Imported ${plural(n.days,'day')} of history.`);toast('<b>Log imported.</b> Welcome back.')}}}
$('imp').onclick=importSheet;
$('exp').onclick=async()=>{try{await navigator.clipboard.writeText(backup());dataMsg('Backup copied. Paste it somewhere safe, like a note.')}
  catch(e){sheet(`<h3>Your backup</h3><p class="muted">Copy all of this text.</p><textarea readonly id="expTxt">${esc(backup())}</textarea><div class="col"><button class="ghost" id="expOk">Done</button></div>`);$('expOk').onclick=closeSheet;$('expTxt').select()}};
$('dl').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([backup()],{type:'application/json'}));a.download=`daily100-backup-${today()}.json`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);dataMsg('Backup downloaded.')};

/* ---------- exercises page (first-time setup, and the button at the top left) ---------- */
// Required workouts (at least 2) with a daily target each, plus optional extras that only earn XP.
// After setup, changes to required workouts start tomorrow so today's goal and the streak rules don't shift
// mid-day (on the day of setup itself they apply straight away).
let su=null;   // draft while the page is open: {first, req:[[id,target]], extra:[id], ex:{id:{name,unit}}, adding:null|'req'|'extra'}
const SLIDERS='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2.2"/><circle cx="10" cy="17" r="2.2"/></svg>';
function openSetup(){const first=!S.setup,t=today(),cur=first?DEF_REQ:planOn(add(t,1)).req;
  su={first,req:cur.map(r=>r.slice()),extra:first?[]:extras(t),ex:JSON.parse(JSON.stringify(S.ex)),adding:null};
  $('setup').hidden=false;document.body.classList.add('paged');renderSetup();$('setup').scrollTop=0;const h=$('setupH');if(h)h.focus()}
function closeSetup(){su=null;$('setup').hidden=true;document.body.classList.remove('paged');$('exBtn').focus()}
const used=()=>[...su.req.map(r=>r[0]),...su.extra];
const unitWord=u=>u==='sec'?'seconds':'reps';
function renderSetup(){const el=$('setup'),f=su.first,sameDay=!f&&planOn(today()).from===today();
  const row=(id,i,req)=>{const x=su.ex[id],u=x.unit==='sec'?'sec':'reps';
    return `<div class="exrow"><span class="exn">${esc(x.name)}<small>${unitWord(u)}</small></span>${req?`<input type="number" inputmode="numeric" min="1" max="10000" step="1" value="${su.req[i][1]}" data-i="${i}" aria-label="${esc(x.name)} per day (${unitWord(u)})"><span class="unit">${u==='sec'?'sec a day':'a day'}</span>`:''}<button class="ghost x" data-rm="${req?'req':'extra'}" data-i="${i}" aria-label="Remove ${esc(x.name)}">✕</button></div>`};
  const picker=()=>{const free=PRESETS.filter(p=>!used().includes(p[0]));
    return `<div class="picker"><p class="muted" style="margin:0 0 8px">${su.adding==='req'?'Add a required workout':'Add an extra'}</p><div class="chiprow">${free.map(p=>`<button class="ghost" data-pre="${p[0]}">${p[1]}${p[2]==='sec'?' <small>timed</small>':''}</button>`).join('')}</div>
      <div class="custom"><input type="text" id="cuName" maxlength="24" placeholder="Or type your own" aria-label="Exercise name"><select id="cuUnit" aria-label="Counted in"><option value="reps">Reps</option><option value="sec">Seconds</option></select><button class="btn" id="cuAdd">Add</button></div>
      <button class="ghost" id="pkCancel">Cancel</button></div>`};
  el.innerHTML=`<div class="wrap pagewrap">
    <div class="pagetop">${f?'':`<button class="ghost" id="suBack" aria-label="Back to today">‹ Back</button>`}<h1 id="setupH" tabindex="-1">${f?'Set up your streak':'Your exercises'}</h1></div>
    <p class="muted">${f?'Pick at least two required workouts and how many to do each day. Any shortfall carries over to the next day, and it all resets every Monday. Extras are optional and just earn XP.':sameDay?'Required workouts and daily targets count from today, since you set up today. Extras change right away.':'Changes to required workouts and daily targets start tomorrow, so today’s goal stays the same. Extras change right away.'}</p>
    <h2>Required every day</h2>
    <div class="exlist">${su.req.map((r,i)=>row(r[0],i,true)).join('')}</div>
    ${su.adding==='req'?picker():`<button class="ghost add" id="addReq">+ Add a required workout</button>`}
    <h2>Extras <small class="muted">XP only</small></h2>
    <div class="exlist">${su.extra.length?su.extra.map((id,i)=>row(id,i,false)).join(''):'<p class="muted" style="margin:0">None yet. Extras show up next to your workouts so you can log them when you feel like it.</p>'}</div>
    ${su.adding==='extra'?picker():`<button class="ghost add" id="addExtra">+ Add an extra</button>`}
    <div class="msg err" id="suErr"></div>
    <div class="col"><button class="btn big" id="suSave">${f?'Start my streak':'Save'}</button></div>
    ${f?`<p class="muted center">Already use Daily 100 on another device? <button class="linkbtn" id="suSignIn">Sign in instead</button></p>`:''}
  </div>`;
  if(!f)$('suBack').onclick=closeSetup;
  if(f)$('suSignIn').onclick=()=>{closeSetup();$('syncBox').scrollIntoView({behavior:calm?'auto':'smooth'});const em=$('authEmail');if(em)em.focus({preventScroll:true})};
  el.querySelectorAll('.exrow input').forEach(inp=>inp.onchange=()=>{su.req[+inp.dataset.i][1]=Math.round(+inp.value)||0});
  el.querySelectorAll('[data-rm]').forEach(b=>b.onclick=()=>{keepTargets();if(b.dataset.rm==='req')su.req.splice(+b.dataset.i,1);else su.extra.splice(+b.dataset.i,1);renderSetup()});
  const open=m=>()=>{keepTargets();su.adding=m;renderSetup();const n=$('cuName');if(n)n.scrollIntoView({block:'center',behavior:calm?'auto':'smooth'})};
  if($('addReq'))$('addReq').onclick=open('req');
  if($('addExtra'))$('addExtra').onclick=open('extra');
  if(su.adding){
    $('pkCancel').onclick=()=>{su.adding=null;renderSetup()};
    el.querySelectorAll('[data-pre]').forEach(b=>b.onclick=()=>{const p=PRESETS.find(x=>x[0]===b.dataset.pre);su.ex[p[0]]=Object.assign(su.ex[p[0]]||{},{name:p[1],unit:p[2]});addPicked(p[0])});
    $('cuAdd').onclick=()=>{const name=$('cuName').value.trim().replace(/\s+/g,' '),unit=$('cuUnit').value;
      if(!name){$('cuName').focus();return}
      const lc=name.toLowerCase();
      // Reuse an exercise with the same name (keeps its history); otherwise make a new id.
      let id=Object.keys(su.ex).find(k=>su.ex[k].name.toLowerCase()===lc)||(PRESETS.find(p=>p[1].toLowerCase()===lc)||[])[0];
      if(id&&used().includes(id)){$('suErr').textContent=`${name} is already on your list.`;return}
      if(!id){id='c'+Date.now().toString(36).slice(-7);su.ex[id]={name,unit}}
      else if(!su.ex[id]){const p=PRESETS.find(x=>x[0]===id);su.ex[id]={name:p[1],unit:p[2]}}
      addPicked(id)};
    $('cuName').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('cuAdd').click()}}}
  $('suSave').onclick=saveSetup}
function keepTargets(){document.querySelectorAll('#setup .exrow input').forEach(inp=>{su.req[+inp.dataset.i][1]=Math.round(+inp.value)||0})}
function addPicked(id){keepTargets();const x=su.ex[id];delete x.hide;$('suErr').textContent='';
  if(su.adding==='req')su.req.push([id,x.unit==='sec'?60:100]);else su.extra.push(id);su.adding=null;renderSetup()}
function saveSetup(){keepTargets();const err=t=>{$('suErr').textContent=t};
  if(su.req.length<2)return err('Pick at least two required workouts.');
  const bad=su.req.find(r=>!(r[1]>=1&&r[1]<=10000));if(bad)return err(`Set a daily target for ${su.ex[bad[0]].name} (1 to 10,000).`);
  const t=today(),keep=new Set(used());
  for(const id in su.ex){if(keep.has(id))delete su.ex[id].hide;else su.ex[id].hide=true}
  S.ex=su.ex;const req=su.req.map(r=>[r[0],r[1]]);
  if(su.first){if(!Object.keys(S.log).length)S.start=t;S.plan=[{from:S.start<t?S.start:t,req}];S.setup=true}
  else{const same=(a,b)=>a.length===b.length&&a.every((r,i)=>r[0]===b[i][0]&&r[1]===b[i][1]);
    const from=planOn(t).from===t?t:add(t,1);
    if(!same(planOn(from).req,req)){S.plan=S.plan.filter(p=>p.from<from);S.plan.push({from,req})}}
  const first=su.first;memo={};closeSetup();pickOpen();save();render();if(typeof renderRem==='function')renderRem();
  toast(first?'<b>You’re set.</b> Your streak starts today.':'<b>Exercises saved.</b>')}
$('exBtn').innerHTML=SLIDERS;$('exBtn').onclick=openSetup;
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&su&&!su.first&&!$('modal').classList.contains('on'))closeSetup()});

/* ---------- start ---------- */
const pickOpen=()=>{const x=reqOn(view).find(e=>done(view,e)<target(view,e));if(x)sel=x;else if(!shown(view).includes(sel))sel=reqOn(view)[0]};
$('undo').onclick=undo;
function tick(){const t=today();if(t!==lastToday){if(view===lastToday)view=t;lastToday=t;if(processMissed())save();pickOpen();render();pubSoon();if(fr.list)renderFriends()}}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()});setInterval(tick,60000);
// Another tab or window changed the log: pick it up.
addEventListener('storage',e=>{if(e.key===LS&&e.newValue){try{S=norm(JSON.parse(e.newValue));memo={};render()}catch(err){}}});
const net=()=>{$('offline').hidden=navigator.onLine};addEventListener('online',net);addEventListener('offline',net);net();
if(processMissed())save();
for(const b of BADGES)if(b[4](stats()))S.seen[b[0]]=1;S.lvl=Math.max(S.lvl,level(stats().xp).L);
pickOpen();render();foot();
if(!S.setup)openSetup();

/* ---------- sync across devices ---------- */
// Combine two versions of the log (this device = a, server = b) when both changed.
// Per day and workout: keep the sets both sides share, then the server's extra sets, then this
// device's extra sets, so sets logged on both devices are all kept. Union the day markers.
function mergeSets(x,y){x=x||[];y=y||[];let i=0;const n=Math.min(x.length,y.length);
  while(i<n&&x[i][0]===y[i][0]&&x[i][1]===y[i][1])i++;
  return JSON.parse(JSON.stringify(y.concat(x.slice(i))))}
function mergeDocs(a,b){a=norm(a);b=norm(b);const m=norm(JSON.parse(JSON.stringify(b)));
  m.start=a.start<b.start?a.start:b.start;
  for(const k of new Set([...Object.keys(a.log),...Object.keys(b.log)])){const x=a.log[k]||{},y=b.log[k]||{},out={};
    for(const e of new Set([...Object.keys(x),...Object.keys(y)])){const s=mergeSets(x[e],y[e]);if(s.length)out[e]=s}
    m.log[k]=out}
  const only=(o,p)=>Object.keys(o).filter(k=>!p[k]).length;
  m.freezes=Math.max(0,Math.min(2,b.freezes+only(a.awarded,b.awarded)-only(a.frozen,b.frozen)+only(a.refunded,b.refunded)));
  for(const f of['frozen','refunded','awarded','seen'])m[f]=Object.assign({},b[f],a[f]);
  m.proc=[a.proc,b.proc].filter(Boolean).sort().pop()||null;
  m.lvl=Math.max(a.lvl||1,b.lvl||1);
  // Exercises: a log that was never set up gives way to one that was. Both set up: union the exercises
  // (this device wins on the same id) and the dated plans (this device wins on the same date).
  if(a.setup&&!b.setup){m.ex=a.ex;m.plan=a.plan;m.setup=a.setup}
  else if(a.setup&&b.setup){m.ex=Object.assign({},b.ex,a.ex);const pl={};for(const p of [...b.plan,...a.plan])pl[p.from]=p;m.plan=Object.values(pl).sort((x,y)=>x.from<y.from?-1:1)}
  m.plan=JSON.parse(JSON.stringify(m.plan));m.ex=JSON.parse(JSON.stringify(m.ex));
  return m}
function setFromServer(doc){S=norm(doc);memo={};store();
  if(processMissed())save();
  for(const b of BADGES)if(b[4](stats()))S.seen[b[0]]=1;S.lvl=Math.max(S.lvl,level(stats().xp).L);
  if(view>today()||view<S.start)view=today();pickOpen();render();if(typeof renderRem==='function')renderRem();
  // Signed in from the setup page and the account already has exercises: skip setup.
  if(su&&su.first&&S.setup){closeSetup();toast('<b>Welcome back.</b> Your log is here.')}}
function foot(){if(storeErr)return note('Could not save on this device. Storage may be full or blocked.');
  note({syncing:'Saved on this device. Syncing…',synced:'Saved and synced to your account.',offline:'Saved on this device. It will sync when you’re back online.',error:'Saved on this device. Sync didn’t finish; it will try again.'}[syncSt]||'Saved on this device.')}
function syncMsg(t,err){const el=$('syncMsg');if(el){el.textContent=t||'';el.className='msg'+(err?' err':'')}}
function ago(d){if(!d)return '';const s=Math.round((Date.now()-d)/1000);return s<60?'just now':s<3600?`${Math.round(s/60)} min ago`:d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})}
function renderSync(){const box=$('syncBox'),st=syncSt,i=syncInfo;
  if(st==='unconfigured'||st==='off'){box.innerHTML=`<p class="muted" style="margin:0">Sync isn’t switched on yet. Your log is saved on this device.</p>`;return}
  if(st==='unavailable'){box.innerHTML=`<p class="muted" style="margin:0">Sync couldn’t start because the app was opened offline. It starts the next time you open Daily 100 with a connection.</p>`;return}
  if(st==='signedout'){const mk=newAcct,pk=!mk&&D100Sync.passkeysSupported();pkList=null;
    box.innerHTML=`<p class="muted" style="margin:0 0 12px">${mk?'Create your account once. Your iPhone will offer to save the password, so next time Face ID fills it in.':'Sign in to back up your log and see it on your phone and computer.'}</p>${pk?`<div class="authform"><button class="btn" id="pkGo">Sign in with Face ID</button><p class="muted or">or use your email and password</p></div>`:''}<form id="authForm" class="authform"><label class="muted" for="authEmail">Email</label><input type="email" id="authEmail" name="email" autocomplete="username" required placeholder="you@example.com"><label class="muted" for="authPw">Password</label><input type="password" id="authPw" name="password" autocomplete="${mk?'new-password':'current-password'}" required${mk?' minlength="8" placeholder="At least 8 characters"':''}><button class="btn" id="authGo">${mk?'Create account':'Sign in'}</button></form><div class="datarow"><button class="ghost" id="authSwap">${mk?'I already have an account':'Create an account'}</button></div><div class="msg" id="syncMsg"></div>`;
    $('authSwap').onclick=()=>{const em=$('authEmail').value;newAcct=!newAcct;renderSync();$('authEmail').value=em};
    if(pk)$('pkGo').onclick=async()=>{if(syncBusy)return;syncBusy=true;$('pkGo').disabled=true;syncMsg('Waiting for Face ID…');
      try{await D100Sync.passkeySignIn()}catch(err){syncMsg(pkErr(err,'signin'),true);$('pkGo').disabled=false}finally{syncBusy=false}};
    $('authForm').onsubmit=async e=>{e.preventDefault();if(syncBusy)return;const em=$('authEmail').value.trim(),pw=$('authPw').value;syncBusy=true;$('authGo').disabled=true;syncMsg(mk?'Creating your account…':'Signing in…');
      try{await (mk?D100Sync.createAccount(em,pw):D100Sync.signIn(em,pw));newAcct=false}catch(err){syncMsg(authErr(err),true);$('authGo').disabled=false}finally{syncBusy=false}};return}
  const line={syncing:'Syncing…',synced:`Synced ${ago(i.lastOk)}`,offline:'Offline. Changes will sync when you’re back online.',error:'Sync didn’t finish. It will try again.'}[st]||'';
  box.innerHTML=`<div class="cal"><div><span class="dot${st==='synced'?' on':''}"></span><strong>Signed in</strong><div class="muted">${esc(i.email||'')}</div><div class="muted">${line}</div></div><div class="calrow"><button class="ghost" id="syncNow">Sync now</button><button class="ghost" id="syncOut">Sign out</button></div></div><div class="msg" id="syncMsg"></div>${D100Sync.passkeysSupported()?`<div class="pkrow"><strong>Face ID sign-in</strong><div class="muted" id="pkState"></div><div class="datarow" id="pkBtns"></div><div class="msg" id="pkMsg"></div></div>`:''}`;
  $('syncNow').onclick=()=>D100Sync.sync();
  if(D100Sync.passkeysSupported())renderPk();
  $('syncOut').onclick=()=>{sheet(`<h3>Sign out?</h3><p>Your log stays on this device, and it stops syncing until you sign in again.</p><div class="col"><button class="btn" id="outYes">Sign out</button><button class="ghost" id="outNo">Cancel</button></div>`);
    $('outNo').onclick=closeSheet;$('outYes').onclick=async()=>{closeSheet();await D100Sync.signOut()}}}
// Face ID sign-in panel (shown while signed in). pkList: null = not loaded yet, 'err' = couldn't load.
let pkList=null,pkLoading=false,pkNote='';
async function loadPk(){if(pkLoading)return;pkLoading=true;
  try{pkList=await D100Sync.listPasskeys();pkNote=''}catch(err){pkList='err';pkNote=pkErr(err,'list')}finally{pkLoading=false}
  if(syncSt!=='signedout')renderPk()}
function pkMsg(t,err){const el=$('pkMsg');if(el){el.textContent=t||'';el.className='msg'+(err?' err':'')}}
function renderPk(){const st=$('pkState'),bt=$('pkBtns');if(!st)return;
  if(pkList===null){st.textContent='Checking…';bt.innerHTML='';loadPk();return}
  if(pkList==='err'){st.textContent=pkNote;bt.innerHTML='<button class="ghost" id="pkRetry">Try again</button>';$('pkRetry').onclick=()=>{pkList=null;renderPk()};return}
  if(!pkList.length){st.textContent='Sign in with a glance instead of typing your password. Your email and password keep working as a backup.';
    bt.innerHTML='<button class="btn" id="pkAdd">Set up Face ID sign-in</button>';
    $('pkAdd').onclick=async()=>{if(syncBusy)return;syncBusy=true;$('pkAdd').disabled=true;pkMsg('Waiting for Face ID…');
      try{await D100Sync.addPasskey();pkList=null;pkMsg('Face ID sign-in is set up.');toast('<b>Face ID sign-in is on.</b>')}
      catch(err){pkMsg(pkErr(err,'add'),true);$('pkAdd').disabled=false}finally{syncBusy=false;if(pkList===null)renderPk()}};return}
  st.textContent=`On. ${pkList.length===1?'1 passkey':pkList.length+' passkeys'} saved to your Apple Passwords.`;
  bt.innerHTML='<button class="ghost" id="pkOff">Turn off Face ID sign-in</button>';
  $('pkOff').onclick=()=>{sheet(`<h3>Turn off Face ID sign-in?</h3><p>You’ll sign in with your email and password instead. You can set Face ID up again any time.</p><div class="col"><button class="btn" id="pkOffYes">Turn off</button><button class="ghost" id="pkOffNo">Cancel</button></div>`);
    $('pkOffNo').onclick=closeSheet;
    $('pkOffYes').onclick=async()=>{closeSheet();pkMsg('Turning off…');
      try{for(const p of pkList)await D100Sync.removePasskey(p.id);pkList=null;pkMsg('Face ID sign-in is off. You can also delete the passkey from the Passwords app.')}catch(err){pkMsg(pkErr(err,'remove'),true)}
      finally{if(pkList===null)renderPk()}}}}
function pkErr(e,what){const c=(e&&e.code)||'',n=(e&&e.name)||'',m=((e&&e.message)||'').toLowerCase();
  if(c==='passkey_disabled'||/passkey.*(disabled|not enabled)/.test(m))return 'Face ID sign-in isn’t switched on in Supabase yet (Authentication → Passkeys).';
  if(n==='NotAllowedError'||/notallowed|cancel|abort|timed out|not allowed/.test(m))return what==='signin'?'Face ID sign-in was cancelled, or there’s no Daily 100 passkey on this device yet. Sign in with your email and password below.':'Face ID was cancelled. Tap the button to try again.';
  if(c==='webauthn_credential_exists'||n==='InvalidStateError')return 'This device already has a Daily 100 passkey.';
  if(c==='webauthn_credential_not_found')return 'That passkey isn’t recognized any more. Sign in with your email and password, then set up Face ID sign-in again.';
  if(c==='too_many_passkeys')return 'This account has the most passkeys allowed. Turn Face ID sign-in off and on again to start fresh.';
  if(c==='webauthn_challenge_expired')return 'That took too long. Try again.';
  if(/fetch|network|failed to/.test(m))return 'Couldn’t reach the server. Check your connection and try again.';
  return 'Face ID sign-in didn’t work: '+((e&&e.message)||'unknown error')}
function authErr(e){const m=((e&&e.message)||'').toLowerCase();
  if(e&&e.code==='confirm_on')return 'Supabase is set to require email confirmation. In Supabase, turn off “Confirm email” (Authentication → Sign In / Providers → Email), then tap “I already have an account” and sign in.';
  if(/invalid login credentials/.test(m))return 'That email and password don’t match. Check both and try again.';
  if(/already registered|already exists/.test(m))return 'There’s already an account with this email. Tap “I already have an account” and sign in.';
  if(/email not confirmed/.test(m))return 'This account’s email isn’t confirmed. In Supabase, turn off “Confirm email” (Authentication → Sign In / Providers → Email), then try again.';
  if(/password should|at least/.test(m))return 'Choose a longer password (at least 8 characters).';
  if(/signups? not allowed|signup is disabled|signups are disabled/.test(m))return 'New accounts are switched off for this app. Sign in with your existing account.';
  if(/rate|too many/.test(m))return 'Too many tries in a short time. Wait a few minutes, then try again.';
  if(/fetch|network|failed to/.test(m))return 'Couldn’t reach the server. Check your connection and try again.';
  return 'That didn’t work: '+((e&&e.message)||'unknown error')}
/* ---------- reminders (push notifications) ---------- */
// A nudge at the workout time and a streak alert, sent by the Supabase function daily100-nudge.
// Times live in the log document (S.notify) so they sync; each device registers its own delivery address.
const isIOS=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const pushOK=()=>'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
const signedNow=st=>['syncing','synced','offline','error'].includes(st);
let remSub,remBusy=false,remRefreshed=false;   // remSub: undefined = not checked yet, null = off on this device
const tzNow=()=>{try{return Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'}catch(e){return 'UTC'}};
function keyBytes(s){s=s.replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';const b=atob(s),o=new Uint8Array(b.length);for(let i=0;i<b.length;i++)o[i]=b.charCodeAt(i);return o}
function remMsg(t,err){const el=$('remMsg');if(el){el.textContent=t||'';el.className='msg'+(err?' err':'')}}
async function remCheck(){try{const reg=await navigator.serviceWorker.ready;remSub=await reg.pushManager.getSubscription()}catch(e){remSub=null}
  // Keep the server's copy current (time zone after travel, or a device the server forgot).
  if(remSub&&!remRefreshed&&D100Sync.isSignedIn()){remRefreshed=true;D100Sync.savePushSub(remSub.toJSON(),tzNow()).catch(()=>{remRefreshed=false})}
  renderRem()}
const t12=t=>{let[h,m]=t.split(':').map(Number);const ap=h<12?'AM':'PM';h=h%12||12;return `${h}:${pad(m)} ${ap}`};
function renderRem(){const box=$('remBox'),n=S.notify;if(!box)return;
  const intro=`<p class="muted" style="margin:0 0 12px">A nudge at ${t12(n.nudge)} if today isn’t done${n.lastOn?`, and a streak alert at ${t12(n.last)} if your streak is at risk`:''}. Finished days stay quiet.</p>`;
  const say=t=>{box.innerHTML=intro+`<p style="margin:0">${t}</p>`};
  if(!pushOK()||(isIOS&&!standalone()))return say(isIOS&&!standalone()?'Open Daily 100 from your Home Screen to turn on reminders. iPhone only allows notifications for apps added to the Home Screen.':'This browser can’t show notifications.');
  if(!window.D100Sync||!(window.D100_CONFIG||{}).vapidPublicKey)return say('Reminders need sync, which isn’t available right now.');
  if(!signedNow(syncSt))return say('Sign in under <strong>Sync</strong> first, so reminders know what’s left today.');
  if(Notification.permission==='denied')return say(isIOS?'Notifications are blocked for Daily 100. Turn them on in iPhone <strong>Settings → Notifications → Daily 100</strong>, then come back here.':'Notifications are blocked for this site. Allow them in your browser’s site settings, then reload.');
  if(remSub===undefined){say('Checking…');remCheck();return}
  const on=!!remSub;
  box.innerHTML=intro+`<div><span class="dot${on?' on':''}"></span><strong>${on?'On for this device':'Off on this device'}</strong></div>
    <div class="remtimes"><label class="muted" for="remNudge">Workout nudge</label><input type="time" id="remNudge" value="${n.nudge}">
    <label class="muted" for="remLast">Streak alert</label><input type="time" id="remLast" value="${n.last}"${n.lastOn?'':' disabled'}>
    <label class="chk"><input type="checkbox" id="remLastOn"${n.lastOn?' checked':''}> Send the streak alert</label></div>
    <div class="datarow">${on?'<button class="ghost" id="remTest">Send a test</button><button class="ghost" id="remOff">Turn off</button>':'<button class="btn" id="remOn">Turn on reminders</button>'}</div><div class="msg" id="remMsg"></div>`;
  const setT=(k,v)=>{if(!v||v===S.notify[k])return;S.notify[k]=v;save();renderRem();remMsg('Saved. Changes reach the reminder service within a minute.')};
  $('remNudge').onchange=e=>setT('nudge',e.target.value);
  $('remLast').onchange=e=>setT('last',e.target.value);
  $('remLastOn').onchange=e=>{S.notify.lastOn=e.target.checked;save();renderRem()};
  if(!on)$('remOn').onclick=async()=>{if(remBusy)return;remBusy=true;$('remOn').disabled=true;remMsg('Asking for permission…');
    try{const p=await Notification.requestPermission();   // must be the first step after the tap on iPhone
      if(p!=='granted'){remMsg(p==='denied'?'Notifications were blocked. Turn them on in iPhone Settings → Notifications → Daily 100.':'Permission wasn’t given. Tap Turn on reminders to try again.',true);$('remOn').disabled=false;return}
      const reg=await navigator.serviceWorker.ready;
      const sub=(await reg.pushManager.getSubscription())||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(D100_CONFIG.vapidPublicKey)});
      await D100Sync.savePushSub(sub.toJSON(),tzNow());
      remSub=sub;remRefreshed=true;save();renderRem();remMsg('Reminders are on. Tap “Send a test” to check one arrives.')}
    catch(e){remMsg('Couldn’t turn on reminders: '+((e&&e.message)||'unknown error'),true);const b=$('remOn');if(b)b.disabled=false}
    finally{remBusy=false}};
  if(on){
    $('remTest').onclick=async()=>{if(remBusy)return;remBusy=true;remMsg('Sending…');
      try{const r=await D100Sync.testPush(),bad=(r.results||[]).filter(x=>x.status>=300);
        remMsg(bad.length?`The reminder service couldn’t deliver (${bad.map(x=>x.status+' '+x.host+(x.detail?': '+x.detail:'')).join('; ')}).`:'Sent. It should arrive in a few seconds.',!!bad.length)}
      catch(e){remMsg(e.status===404&&/no devices/.test(e.message)?'This device isn’t registered with the reminder service yet. Turn reminders off and on again.':
        /not found|404/i.test(e.message)?'The reminder service isn’t set up in Supabase yet (Edge Function daily100-nudge).':'Test failed: '+e.message,true)}
      finally{remBusy=false}};
    $('remOff').onclick=async()=>{if(remBusy)return;remBusy=true;remMsg('Turning off…');
      try{const ep=remSub.endpoint;await remSub.unsubscribe();await D100Sync.deletePushSub(ep).catch(()=>{});remSub=null;renderRem();remMsg('Reminders are off on this device.')}
      catch(e){remMsg('Couldn’t turn off: '+e.message,true)}finally{remBusy=false}}}}

/* ---------- friends (see supabase/friends.sql) ---------- */
// Linked friends see a small summary only: name, streak, and today's required workouts as a percent.
// This app publishes that summary a moment after each save. "var" so save() can call in before this runs.
var fr={me:undefined,list:null,err:'',msg:'',code:null,entering:false,editName:false,busy:false,sent:{},pubT:null,loading:false};
function pubSoon(){if(!window.D100Sync||!D100Sync.isSignedIn()||!S.setup)return;clearTimeout(fr.pubT);fr.pubT=setTimeout(publishNow,1500)}
async function publishNow(){if(!D100Sync.isSignedIn()||!S.setup)return;memo={};const t=today();
  try{await D100Sync.publishStats({streak:streakNow(),pct:Math.min(100,Math.round(frac(t)*100)),safe:complete(t)||isFrozen(t),day:t})}catch(e){}}
// What a friend's numbers mean on this device's today: a summary from yesterday still counts if that day was safe.
function friendNow(f){const t=today();
  if(!f.day)return{streak:0,pct:0,note:'Hasn’t shared a workout yet'};
  if(f.day===t)return{streak:f.streak,pct:f.pct,note:f.safe?(f.pct>=100?'Done today':'Streak freeze today'):`${f.pct}% done today`};
  if(f.day===add(t,-1))return{streak:f.safe?f.streak:0,pct:0,note:'Not started today'};
  return{streak:0,pct:0,note:'Not started today'}}
function fring(p,done){const r=11,C=2*Math.PI*r;
  if(done)return `<svg class="mini" viewBox="0 0 30 30" aria-hidden="true"><circle class="ok" cx="15" cy="15" r="14"/><path d="M9.5 15.5l3.8 3.8 7.2-7.6" fill="none" style="stroke:var(--onAct)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return `<svg class="mini" viewBox="0 0 30 30" aria-hidden="true"><circle class="tr" cx="15" cy="15" r="${r}"/>${p>0?`<circle class="pr" cx="15" cy="15" r="${r}" transform="rotate(-90 15 15)" stroke-dasharray="${C}" stroke-dashoffset="${C*(1-p/100)}"/>`:''}</svg>`}
function frMsg(t,err){fr.msg=t||'';fr.msgErr=!!err;const el=$('frMsg');if(el){el.textContent=fr.msg;el.className='msg'+(err?' err':'')}}
async function loadFriends(){if(fr.loading||!D100Sync.isSignedIn())return;fr.loading=true;
  try{if(fr.me===undefined)fr.me=(await D100Sync.myStats())||null;fr.list=await D100Sync.listFriends();fr.err=''}
  catch(e){fr.err=/relation|does not exist|schema cache|not find/i.test(e.message||'')?'Friends isn’t set up in Supabase yet (supabase/friends.sql).':'Couldn’t load friends. Check your connection.'}
  finally{fr.loading=false}renderFriends()}
const fmtCode=c=>c.length===8?c.slice(0,4)+' '+c.slice(4):c;
function renderFriends(){const box=$('frBox');if(!box)return;
  if(!window.D100Sync||!signedNow(syncSt)){box.innerHTML='<p class="muted" style="margin:0">Sign in under <strong>Sync</strong> to see friends’ streaks and share yours.</p>';fr.me=undefined;fr.list=null;return}
  if(fr.err){box.innerHTML=`<p class="muted" style="margin:0">${fr.err}</p><div class="datarow"><button class="ghost" id="frRetry">Try again</button></div>`;$('frRetry').onclick=()=>{fr.err='';fr.me=undefined;renderFriends()};return}
  if(fr.me===undefined||fr.list===null){box.innerHTML='<p class="muted" style="margin:0">Loading friends…</p>';loadFriends();return}
  const name=(fr.me&&fr.me.name)||'',nudgeOk=!fr.me||fr.me.nudges_ok!==false;
  const cards=fr.list.map(f=>{const n=friendNow(f),nm=esc(f.name||'Your friend'),sent=fr.sent[f.user_id];
    return `<div class="friend"><span class="fring">${fring(n.pct,n.pct>=100)}</span><div class="fmain"><b>${nm}</b><span class="fstreak"><span style="color:var(--act)">${FLAME}</span>${n.streak?`${fmt(n.streak)}-day streak`:'No streak right now'}</span><span class="muted">${n.note}</span></div>
      <div class="fbtns"><button class="ghost" data-nudge="${f.user_id}"${sent?' disabled':''}>${sent?'Nudged':'Nudge'}</button><button class="ghost x" data-unfriend="${f.user_id}" aria-label="Remove ${nm}">✕</button></div></div>`}).join('');
  const naming=fr.editName||!name;
  box.innerHTML=`${fr.list.length?`<div class="friends">${cards}</div>`:'<p class="muted" style="margin:0">Invite someone to see each other’s streaks and send a nudge when it helps. Friends see your name, streak and how far along today is, never your sets.</p>'}
    ${naming?`<form class="frname" id="frNameForm"><label class="muted" for="frName">Your name, as friends see it</label><div class="custom"><input type="text" id="frName" maxlength="30" value="${esc(name)}" placeholder="First name" autocomplete="given-name" required><button class="btn">Save</button></div></form>`:
      `<div class="frme"><span class="muted">Friends see you as <strong>${esc(name)}</strong>.</span> <button class="linkbtn" id="frRename">Change</button></div>
      <label class="chk"><input type="checkbox" id="frNudgeOk"${nudgeOk?' checked':''}> Let friends nudge me</label>
      ${fr.code?`<div class="frcode"><p class="muted" style="margin:0">Give your friend this code. It works once, for 24 hours.</p><div class="code">${fmtCode(fr.code)}</div><div class="datarow">${navigator.share?'<button class="btn" id="frShare">Share code</button>':''}<button class="ghost" id="frCopy">Copy code</button><button class="ghost" id="frDone">Done</button></div></div>`:
       fr.entering?`<form class="frname" id="frJoin"><label class="muted" for="frCodeIn">Friend’s code</label><div class="custom"><input type="text" id="frCodeIn" maxlength="12" placeholder="ABCD 2345" autocapitalize="characters" autocomplete="off" required><button class="btn">Add friend</button></div><button type="button" class="ghost" id="frJoinNo">Cancel</button></form>`:
       `<div class="datarow"><button class="btn" id="frInvite">Invite a friend</button><button class="ghost" id="frEnter">Enter a friend’s code</button></div>`}`}
    <div class="msg${fr.msgErr?' err':''}" id="frMsg">${esc(fr.msg)}</div>`;
  if(naming)$('frNameForm').onsubmit=async e=>{e.preventDefault();const v=$('frName').value.trim().replace(/\s+/g,' ');if(!v)return;
    // Names appear in friends' notifications: plain names only (the database enforces the same rule).
    if(v.length>30||!/^[\p{L} '-]+$/u.test(v))return frMsg('Use letters only (spaces, hyphens and apostrophes are fine), up to 30 characters.',true);
    try{await D100Sync.publishStats({name:v});fr.me=Object.assign(fr.me||{},{name:v});fr.editName=false;frMsg('');publishNow();renderFriends()}catch(err){frMsg('Couldn’t save your name: '+err.message,true)}};
  else{
    $('frRename').onclick=()=>{fr.editName=true;renderFriends();$('frName').focus()};
    $('frNudgeOk').onchange=async e=>{const v=e.target.checked;try{await D100Sync.publishStats({nudges_ok:v});fr.me.nudges_ok=v;frMsg(v?'Friends can nudge you.':'Friends can’t nudge you now.')}catch(err){e.target.checked=!v;frMsg('Couldn’t save that: '+err.message,true)}};
    if(fr.code){$('frDone').onclick=()=>{fr.code=null;frMsg('');renderFriends()};
      const text=`Join me on Daily 100: ${location.origin+location.pathname}
My friend code is ${fmtCode(fr.code)}`;
      $('frCopy').onclick=async()=>{try{await navigator.clipboard.writeText(fmtCode(fr.code));frMsg('Code copied.')}catch(e){frMsg('Couldn’t copy. Read the code out instead.',true)}};
      if($('frShare'))$('frShare').onclick=()=>navigator.share({text}).catch(()=>{})}
    else if(fr.entering){$('frJoinNo').onclick=()=>{fr.entering=false;frMsg('');renderFriends()};
      $('frJoin').onsubmit=async e=>{e.preventDefault();if(fr.busy)return;fr.busy=true;frMsg('Adding…');
        try{const id=await D100Sync.acceptInvite($('frCodeIn').value);if(!id)throw new Error('invite not found');fr.entering=false;fr.list=await D100Sync.listFriends();frMsg('Friend added.');renderFriends();toast('<b>Friend added.</b> You can see each other’s streaks now.')}
        catch(err){const m=err.message||'';frMsg(/not found/.test(m)?'That code didn’t work. Check it, or ask for a new one (codes last 24 hours and work once).':/own invite/.test(m)?'That’s your own code. Your friend enters it on their phone.':/too many tries/.test(m)?'Too many wrong codes. Wait an hour, then try again.':/too many friends/.test(m)?'One of you already has 20 friends, the most allowed.':'Couldn’t add your friend: '+m,true)}
        finally{fr.busy=false}}}
    else{$('frEnter').onclick=()=>{fr.entering=true;frMsg('');renderFriends();$('frCodeIn').focus()};
      $('frInvite').onclick=async()=>{if(fr.busy)return;fr.busy=true;frMsg('Making a code…');
        try{fr.code=await D100Sync.createInvite();frMsg('');renderFriends()}catch(err){frMsg('Couldn’t make a code: '+err.message,true)}finally{fr.busy=false}}}}
  box.querySelectorAll('[data-nudge]').forEach(b=>b.onclick=async()=>{const id=b.dataset.nudge,f=fr.list.find(x=>x.user_id===id),nm=(f&&f.name)||'Your friend';
    b.disabled=true;frMsg(`Nudging ${nm}…`);
    try{const r=await D100Sync.nudgeFriend(id);
      if(r.sent){fr.sent[id]=1;frMsg(`Nudge sent. ${nm} will get a little encouragement.`)}
      else{if(r.skipped==='already')fr.sent[id]=1;
        frMsg({done:`${nm} is already done today.`,already:`You already nudged ${nm} today.`,off:`${nm} has nudges turned off.`,'no devices':`${nm} hasn’t turned on reminders yet, so a nudge can’t reach them.`}[r.skipped]||`The nudge didn’t go through. ${nm}’s phone may need reminders turned on again.`);
        if(!fr.sent[id])b.disabled=false}}
    catch(err){frMsg('Couldn’t send the nudge: '+(/unknown action/.test(err.message)?'the reminder function in Supabase needs updating.':err.message),true);b.disabled=false}
    renderFriends()});
  box.querySelectorAll('[data-unfriend]').forEach(b=>b.onclick=()=>{const id=b.dataset.unfriend,f=fr.list.find(x=>x.user_id===id),nm=esc((f&&f.name)||'this friend');
    sheet(`<h3>Remove ${nm}?</h3><p>You’ll stop seeing each other’s streaks and can’t nudge each other. You can invite them again any time.</p><div class="col"><button class="btn" id="unYes">Remove</button><button class="ghost" id="unNo">Cancel</button></div>`);
    $('unNo').onclick=closeSheet;
    $('unYes').onclick=async()=>{closeSheet();try{await D100Sync.removeFriend(id);fr.list=fr.list.filter(x=>x.user_id!==id);frMsg('Friend removed.');renderFriends()}catch(err){frMsg('Couldn’t remove: '+err.message,true)}}})}
// Keep friends' cards current while the app is open.
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&fr.list&&!fr.code&&!fr.entering&&!fr.editName){fr.list=null;renderFriends()}});
setInterval(()=>{if(!document.hidden&&fr.list&&!fr.code&&!fr.entering&&!fr.editName){D100Sync.listFriends().then(l=>{fr.list=l;renderFriends()}).catch(()=>{})}},300000);

if(window.D100Sync){
  D100Sync.init({get:()=>S,set:setFromServer,merge:mergeDocs,
    status:(st,info)=>{const was=syncSt;syncSt=st;syncInfo=info;foot();
      // Leave the sign-in forms alone while the person is typing in them.
      if(!(st==='signedout'&&was==='signedout'))renderSync();
      if(signedNow(st)!==signedNow(was)){renderRem();renderFriends();if(signedNow(st))publishNow()}}});
  setInterval(()=>{if(syncSt==='synced')renderSync()},60000)}
else{syncSt='unavailable';renderSync()}
renderRem();renderFriends();

/* ---------- offline support ---------- */
// When a newer version of the app takes over, reload once so it shows straight away
// (only for updates: on the very first install there was no previous version).
if('serviceWorker' in navigator&&location.protocol!=='file:'){
  const hadOld=!!navigator.serviceWorker.controller;let reloaded=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(hadOld&&!reloaded){reloaded=true;location.reload()}});
  addEventListener('load',()=>navigator.serviceWorker.register('sw.js').then(r=>r.update()).catch(()=>{}))}
$('ver').textContent=`Version ${APP_VERSION}`;
}
