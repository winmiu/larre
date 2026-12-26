import {allowedDice, enabledRules, levelInfo, skillRank} from './rpg-rules.js';
import {opposedCheck} from './world-boundary.js';
import {limitedGoal,concession,limits} from './rpg-scene.js';
import {guardTerms} from './rpg-terms.js';
import {stringHash} from './reply-audit.js';
import {poolVerdict} from './story-turn.js';
import {playerName} from './rpg-dossier.js';
import {gameNumber, rollCounts} from './dice-report.js';
import {activeBleeding,cleanLedgerRow,conditionText,normalizeEffect,severity,woundStep,critical} from './condition.js';
import {failedCare} from './rpg-care.js';
import {messageStats} from './rpg-sources.js';
import {actionGate,actionEffect} from './rpg-action.js';
import {floorDice} from './scene-check.js';
import {cardTime,clockValue,timeFields,worldDate} from './story-clock.js';
import {markChange} from './ledger-age.js';

export const RECEIPT = 'larreCampaignReceipt';
const bounded = (n, min, max) => Math.min(max, Math.max(min,n));
function whole(n, min, max, field, fallback) {
 if (n == null && fallback !== undefined) return fallback;
 const value=gameNumber(n);
 if (!Number.isInteger(value) || value<min || value>max) {
  const received=n==null?'缺失':typeof n==='object'?'复合值':String(n).slice(0,24);
  throw Error(field+' 应为 '+min+'～'+max+' 的整数，收到「'+received+'」');
 }
 return value;
}
function word(v, max=64) {
 if (typeof v!=='string' || !v.trim() || v.trim().length>max || /[<>\u0000-\u001f]/.test(v)) throw Error('名称或说明无效');
 return v.trim();
}
const keyOf=(who,field,name)=>JSON.stringify([who,field,name]);
export function newState() {return {head:'start', entries:{}, seconds:0,rest:0};}
export function currentState(chat, end=chat.length, history) {
 const state=newState();
 let player=null;
 for(let i=0;i<end;i++){
  const msg=chat[i];
  if(msg?.is_user){player=msg;continue;}
  if(!msg || msg.is_system) continue;
  const alt=msg.swipe_info?.[msg.swipe_id]?.extra;
  const {clock:native,date}=cardTime(messageStats(msg));
  const dateChanged=date && date!==state.lastDate;
  if(dateChanged)state.date=state.lastDate=date;
  const priorClock=state.clock;
  const changed=native!=null && native!==state.lastNative;
  if(changed)state.clock=state.lastNative=native;
  const receipt=(alt && Object.hasOwn(alt,RECEIPT) ? alt : msg.extra)?.[RECEIPT];
  if(!receipt)continue;
  if(receipt.base!==state.head || receipt.text!==stringHash(String(player?.mes??'')) || receipt.body!==stringHash(String(msg.mes??''))){
   state.unmatched=(state.unmatched??0)+1;
   continue;
  }
  state.previousReceiptFloor=state.lastReceiptFloor;
  state.lastReceiptFloor=i+1;
  for(const change of receipt.changes){
   if(!cleanLedgerRow(change))continue;
   let row=change;
   if(change.field==='伤势' && severity(change.value)!=null && change.since==null)
    row={...change,value:severity(change.value),since:state.seconds+receipt.seconds};
   state.entries[keyOf(row.who,row.field,row.name)]=markChange(row,i+1);
  }
  state.seconds+=receipt.seconds;
  if(!changed){
   const anchor=clockValue(receipt.clock);
   if(anchor!=null)state.clock=anchor;
   else if(state.clock!=null)state.clock=(state.clock+receipt.seconds)%86400;
  }
  state.rest+=receipt.rest||0;
  if(!dateChanged){
   const stamp=worldDate(receipt.date);
   if(stamp)state.date=stamp;
   else if(priorClock!=null && priorClock+receipt.seconds>=86400)state.date='';
  }
  state.head=receipt.id;
  if(history) history.push([i+1,state.seconds,receipt.summary || receipt.changes.filter(cleanLedgerRow).map(c=>c.name+' · '+c.value).join('；') || '日常叙事']);
 }
 return state;
}
export const playerIndex=ctx=>ctx.chat.findLastIndex(m=>m?.is_user);
export function stateBefore(ctx){const i=playerIndex(ctx);return currentState(ctx.chat,i<0?0:i);}
function condition(ref, rolls, field='前置条件 when') {
 ref=whole(ref,-rolls.length,rolls.length,field,0);
 if(ref===0) return true;
 const r=rolls[Math.abs(ref)-1];
 return Boolean(r && !r.skipped && (ref>0 ? r.success : !r.success));
}
function attribute(state,who,name,fallback) {
 return state.entries[keyOf(who,'属性',name)]?.value ?? fallback;
}
const ranges={属性:[1,100],技能:[0,8],风险:[0,5],卫生:[0,100],声望:[-100,100],关系:[-100,100],耐久:[0,100],饱食:[0,100],水分:[0,100],疲劳:[0,100],压力:[0,1000],决心:[0,100],体能:[0,10000]};
export const statRanges={...ranges,经验:[0,10000000],技能经验:[0,10000000]};
const signed=new Set(['关系','声望','冷热']);
Object.assign(ranges,{信任:[0,100],士气:[0,100],维护:[0,100],安全:[0,100],舒适:[0,100],载具耐久:[0,100]});
const pressureResults = [
 ['暂时失控','慌乱','闪回','无力','僵住','动摇'],
 ['坚韧不屈','无畏决意','专注洞察','昂扬战意','舍己守护','沉着自持']
];
export function settle(plan, {state,flags,scope,boundary,readOnly=[],limit=10,random=Math.random,rollDie=sides=>1+Math.floor(random()*sides),pools={},locked=[],onChecks,onResolved}) {
 if(!plan || !Array.isArray(plan.checks) || !Array.isArray(plan.effects) || plan.checks.length>limit || plan.effects.length>36) throw Error('裁判计划格式或检定数量有误');
 const rules=scope?.rules ?? enabledRules(flags), fields=new Set(rules.flatMap(r=>r.fields)), groups=new Set(rules.map(r=>r.id));
 if(scope){
  state=scope.state(state);
  plan={...plan};
  for(const op of ['training','exploration','search','actions','timers','events','reactions']){
   if(!scope.allowsOp(op))delete plan[op];
  }
 }
 const changes=new Map(), rolls=[], notes=[];
 const used={}, extraRolls=[];
 let actionIndex=locked.filter(r=>r.intervention && !r.skipped).length;
 function takeDie(sides) {
  const face=rollDie(sides);
  used[sides]=(used[sides]??0)+1;
  return face;
 }
 const actor=name=>playerName(word(name),state.player);
 const before=(who,field,name)=>changes.get(keyOf(who,field,name)) ?? state.entries[keyOf(who,field,name)];
 function record(who,field,name,value,reason) {
  if(scope && !scope.allowsChange(field))return;
  const next={who,field,name,value,reason};
  const editId=before(who,field,name)?.editId;
  if(editId)next.editId=editId;
  changes.set(keyOf(who,field,name),next);
  return next;
 }
 const readonly=(f,n,who)=>!before(who,f,n)?.editId && !(f==='技能经验' && before(who,'技能',n)?.editId) &&
  (readOnly.includes(JSON.stringify([!who || who===state.player?'玩家':who,f,n])) ||
   readOnly.includes(f)||(!['物品','仓储','伤势','流血','疼痛','状态','关系','信任','同伴','档案'].includes(f)&&readOnly.includes(n)));
 const awards=new Map();
 function earn(who,field,name) {
  if(!fields.has(field) || readonly(field,name,who))return;
  const key=keyOf(who,field,name);
  awards.set(key,{who,field,name,amount:(awards.get(key)?.amount??0)+1});
 }
 const search=groups.has('encounter') ? plan.search : null;
 let canLoot=false;
 if(search){
  const area=word(search.area), site=word(search.site);
  canLoot=before(area,'搜索状态',site)?.value!=='已搜完';
 }
 const checks=[...plan.checks];
 const seconds=gameNumber(plan.seconds??0);
 const now=state.seconds+seconds;
 const rest=plan.rest===true?seconds:0;
 const rested=(state.rest??0)+rest;
 const badTime=!Number.isFinite(seconds)||seconds<0||seconds>31536000;
 if(plan.exploration && groups.has('encounter')){
  if(badTime)throw Error('探索所需的经过时间 seconds 应在 0～31536000 秒之间');
  const {area,risk,stealth=0}=plan.exploration;
  const place=word(area), level=Number(risk);
  if(!Number.isFinite(level)||level<0||level>5)throw Error('区域风险超出范围');
  const tier=level<=1?0:level<=2.5?1:level<=4?2:3;
  const period=[12,8,4,2][tier]*3600;
  const landmark=before(place,'驻留','累计秒数');
  const oldRisk=before(place,'风险','区域风险')?.value;
  const previous=landmark?.value??0, elapsed=previous+seconds;
  const trigger=!landmark || (level>2 && Math.floor(level)>Math.floor(oldRisk??level)) || Math.floor(elapsed/period)>Math.floor(previous/period);
  if(trigger && !checks.some(c=>c.kind==='event' && (!scope || scope.allowsCheck(c)))){
   if(checks.length>=limit)throw Error('区域事件需要一个空余检定位');
   checks.push({page:'world',module:'encounter',kind:'event',who:place,goal:'区域事件',basis:'新区域、驻留周期或风险升级',mod:[-5,0,3,8][tier]-whole(stealth,0,8,'区域潜行 stealth')});
  }
  if(!readonly('驻留','累计秒数'))record(place,'驻留','累计秒数',elapsed,'本楼在该区域经过的剧情时间');
  if(!readonly('风险','区域风险'))record(place,'风险','区域风险',level,'当前区域的风险等级');
 }
 for(const [index,requested] of checks.entries()){
  let c=requested;
  const at='第'+(index+1)+'项检定';
  if(!c || typeof c!=='object')throw Error(at+' 格式有误');
  if(scope && !scope.all && scope.ids.length>1 && !c.page)throw Error('多栏目检定需标明所属栏目');
  if(scope && !scope.allowsCheck(c)){
   // Keep indices until all conditional effects have been evaluated. No die is consumed.
   rolls.push({skipped:true,outOfScope:true});continue;
  }
  if(!groups.has(c.module)) throw Error('检定使用了未启用的规则');
  const name=word(c.goal,100), basis=word(c.basis,160);
  if(!condition(c.when,rolls,at+' when')){rolls.push({name,skipped:true,...(Object.hasOwn(c,'x')?{intervention:true}:{})});continue;}
  const gate=opposedCheck(boundary,c);
  const attempt=actionGate(c,actor(c.who),boundary,state,rolls,locked);
  if(attempt?.blocked && !gate.blocked)gate.blocked=attempt.blocked;
  const pair=gate.contest?.negotiation?gate.contest:null;
  if(pair && rolls.some(r=>r.negotiation && [r.who,r.other].includes(actor(pair.actor)) && [r.who,r.other].includes(actor(pair.other))))
   gate.blocked='同一双方本楼已判，不重复索取让步';
  if(gate.blocked){
   rolls.push({name,who:actor(c.who),skipped:true,blocked:gate.blocked,...(attempt?{intervention:true}:{})});
   notes.push('本机暂缓 · '+(attempt?name+' · ':'')+gate.blocked+'，不耗骰。');
   continue;
  }
  if(attempt && !pair){
   const who=actor(c.who),{proof,other,resistance,rate}=attempt;
   const face=floorDice(pools)[actionIndex++];
   if(!Number.isInteger(face) || face<1 || face>100)throw Error(at+' 缺少本楼干预骰');
   used[100]=(used[100]??0)+1;
   const success=face<=rate;
   rolls.push({name,who,other,basis:proof,kind:'intervention',intervention:true,faces:100,dice:[face],total:face,
    dc:rate,success,applied:proof+' 对 '+other+'（'+resistance+'）',detail:''});
   onChecks?.(rollCounts(rolls,used),rolls.slice());
   continue;
  }
  c=gate.check;
  const left=pair && boundary.leverage?.(pair.actor),right=pair && boundary.leverage?.(pair.other);
  if(pair)c={...c,score:left?.charm??10,mod:left?.mod??0,opponentMod:right?.mod??0};
  const who=actor(c.who);
  const kind=c.kind??'check';
  if(!['check','save','opposed','event','table','reliability'].includes(kind)) throw Error('未知检定');
  const faces=kind==='table'?whole(c.sides,4,100,at+' 骰面 sides'):kind==='reliability'?100:20;
  if(!allowedDice.includes(faces)) throw Error('未知骰型');
  let mode=c.mode??'normal';
  if(!['normal','adv','dis'].includes(mode))throw Error('未知优势条件');
  const attrName=c.attribute?word(c.attribute):'';
  const abilityCheck=['check','save','opposed'].includes(kind);
  const attr=abilityCheck?whole(attribute(state,who,attrName,c.score??10),1,100,at+' 属性 score'):10;
  const skill=c.skill?word(c.skill):'';
  const knownSkill=before(who,'技能',skill)?.value;
  const experience=before(who,'技能经验',skill);
  const rank=knownSkill??(experience?.editId?0:c.rank);
  const prof=skill && abilityCheck?Math.max(whole(rank,0,8,at+' 熟练 rank',0),skillRank(experience?.value??0)):0;
  if(prof%2)throw Error('技能加值须为0、2、4、6或8');
  const mod=abilityCheck || kind==='event'?whole(c.mod,-20,20,at+' 修正 mod',0):0;
  const base=Math.floor((attr-10)/2)+prof+mod;
  let focus=false;
  if(c.focus===true && (before(who,'决心','决心')?.value??0)>0 && !readonly('决心','决心',who) && abilityCheck){
   focus=true;mode='adv'; record(who,'决心','决心',before(who,'决心','决心').value-1,'本次使用决心');
  }
  const dice=[takeDie(faces)];
  if(mode!=='normal' && abilityCheck) dice.push(takeDie(faces));
  const raw=mode==='dis'?Math.min(...dice):Math.max(...dice);
  let dc, total=(focus?Math.max(15,raw):raw)+base,success,detail='',opposing='';
  if(kind==='event'){total=raw+mod;detail=total<=6?'平静':total<=11?'环境事件':total<=17?'实体遭遇':'复合事件';success=total>6;}
  else if(kind==='table'){total=raw;const options=c.options;if(!Array.isArray(options)||options.length<2||options.length>faces)throw Error('随机表缺少本卡候选');detail=word(options[Math.floor((raw-1)*options.length/faces)],95);success=true;}
  else if(kind==='reliability'){dc=whole(before(who,'耐久',c.item)?.value??c.dc,0,100,at+' 装备耐久 dc');total=raw;success=raw<=dc;detail=success?'可用':'故障';}
  else {
   const difficulty=typeof c.dc==='string'?c.dc.normalize('NFKC').trim().replace(/^DC\s*(?=\d)/i,''):c.dc;
   if(kind==='opposed') {
    const other=typeof c.opponent==='string' && c.opponent.trim()?actor(c.opponent):'';
    const opposedAttr=c.opponentAttribute?word(c.opponentAttribute):attrName;
    const score=other?attribute(state,other,opposedAttr,right?.will??null):null;
    const face=takeDie(20);
    if(score!=null) {
     const opposingSkill=c.opponentSkill?word(c.opponentSkill):'';
     const bonus=opposingSkill?Math.max(before(other,'技能',opposingSkill)?.value??0,skillRank(before(other,'技能经验',opposingSkill)?.value??0)):0;
     dc=face+Math.floor((score-10)/2)+bonus+(right?.mod??0);
     opposing='对手 '+other+' d20='+face+' · '+opposedAttr+score+(opposingSkill?' · '+opposingSkill+' +'+bonus:'');
    }else{
     dc=face+whole(c.opponentMod,-20,40,at+' 对手修正 opponentMod',0);
     if(gate.contest)opposing='对手 '+other+' d20='+face+(right?.mod?' · 无属性加值':' · 缺少属性，不加值');
    }
   }else dc=whole(difficulty,1,80,at+' 难度 dc');
   if (kind==='check') dc=bounded(dc+(scope?.house?.difficulty ?? 0),1,80);
   const passed=kind==='opposed' && !scope?.house?.actorWinsTies ? total>dc : total>=dc;
   success=scope?.house?.natural===false ? passed : raw===20 || (raw!==1 && passed);
  }
  const roll={name,who,basis,kind,faces,dice,total,dc,success,detail,mode};
  if(gate.contest){
   roll.social=true;roll.other=actor(c.opponent);
   if(gate.contest.negotiation){
    roll.negotiation=true;
    roll.name=limitedGoal({actor:who,other:roll.other});
    roll.concession=concession(roll);
    notes.push(roll.concession+'。'+limits+'。');
   }else{
    roll.name=who+'向'+roll.other+'施压争取谈判';
    notes.push('双方独立掷骰，仅判能否争取谈判；不自动取得资产、权限或效忠。');
   }
  }
  if(abilityCheck && (attrName || skill || mod || opposing)) {
   const signed=n=>n<0?String(n):'+'+n;
   roll.applied=[attrName && attrName+attr+'（'+signed(Math.floor((attr-10)/2))+'）',
    skill && skill+' '+signed(prof),mod?'临场 '+signed(mod):'',left?.reasons.join('/'),opposing,
    right?.mod?'临场 '+signed(right.mod):'',right?.reasons.join('/')].filter(Boolean).join(' · ');
  }
  if(abilityCheck && state.tracked && who===state.player && scope?.autoGrowth!==false) {
   const xpRow=Object.values(state.entries).find(e=>e.who===who && e.field==='经验');
   earn(who,'经验',xpRow?.name??'经验');
   if(skill)earn(who,'技能经验',skill);
  }
  rolls.push(roll);
  onChecks?.(rollCounts(rolls,used),rolls.slice());
 }
 if(rolls.length)onChecks?.(rollCounts(rolls,used),rolls.slice());
 onResolved?.(rollCounts(rolls,used),rolls.slice());
 if(badTime)throw Error('经过时间 seconds 应在 0～31536000 秒之间');
 const checkTerms=guardTerms(boundary,rolls);
 for(const [index,raw] of plan.effects.entries()){
  const at='第'+(index+1)+'条账本变更';
  const e=normalizeEffect(raw);
  if(!e || typeof e!=='object')throw Error(at+' 格式有误');
  if(!cleanLedgerRow(e) || ((e.value==null || (typeof e.value==='string' && !e.value.trim())) &&
      !(e.field==='伤势' && (e.treated===true || e.stable===true) && e.value==null))){
   notes.push(at+'已跳过 · 操作词错位或缺少实际值');
   continue;
  }
  if(scope && !scope.allowsChange(e.field))continue;
  if(!condition(e.when,rolls,at+' when'))continue;
  if(e.fromSearch===true && (!canLoot || !condition(search?.when,rolls)))continue;
  const who=actor(e.who), field=word(e.field,16), reason=word(e.reason,120);
  let name=word(e.name);
  if(field==='经验' && state.tracked && who===state.player)
   name=Object.values(state.entries).find(r=>r.who===who && r.field===field)?.name??'经验';
  if(!fields.has(field))throw Error('记录项未启用：'+field);
  if(readonly(field,name,who)){notes.push(name+'由原卡记录');continue;}
  const prior=before(who,field,name);
  if(failedCare(rolls,{...e,who,name},state.player,prior)){
   notes.push('救治未成功，不记入对应好转 · '+name);
   if(field!=='伤势'||e.value==null || e.op==='add' && !(Number(e.value)>0))continue;
   // The treatment may fail even though the injury itself is real.
   e.treated=false;e.stable=false;
  }
  const denied=actionEffect({...e,who},rolls) || checkTerms({...e,who});
  if(denied){notes.push('未记入 · '+denied);continue;}
  let value;
  const textSet=e.op==='set' && ['档案','状态','伤势','流血','疼痛','同伴','纪要','线索','承诺','天气','任务'].includes(field) && typeof gameNumber(e.value)==='string';
  if(field==='伤势' && (e.treated===true || e.stable===true) && e.value==null){
   value=severity(prior?.value);
   if(!value){notes.push(name+' · 未匹配原伤，未标记处理');continue;}
  }
  else if(e.op==='note' || textSet){if(ranges[field] || ['经验','技能经验','仓储','燃料','人手','物品','行动时刻'].includes(field))throw Error(at+'「'+field+'/'+name+'」需要数值');value=word(e.value,150);}
  else if(e.op==='add' || e.op==='set'){
   const old=before(who,field,name)?.value??0;
   if(typeof old!=='number' && e.op==='add')throw Error('文字记录不能累加');
   const fractional=['风险','行动时刻','冷热'].includes(field);
   const input=gameNumber(e.value);
   const v=fractional && Number.isFinite(input) && Math.abs(input)<=1000000 ? Math.round(input*10)/10 : whole(e.value,-1000000,1000000,at+'「'+field+'/'+name+'」 value');
   const [lo,hi]=ranges[field]??[signed.has(field)?-1000000:0,10000000];
   const n=e.op==='add'?old+v:v;
   if(n<0 && ['物品','仓储','燃料','人手'].includes(field))throw Error('库存不足：'+name);
   value=bounded(fractional?Math.round(n*10)/10:n,lo,hi);
  }else throw Error('未知记录操作');
  const previous=before(who,field,name)?.value??0;
  if(field==='技能' && value%2)throw Error(at+' 技能加值须为0、2、4、6或8');
  if(field==='伤势'){
   const old=severity(prior?.value),next=severity(value);
   if(typeof value==='number' && next==null)throw Error(at+' 伤势请用 0～100');
   // A model describing the same wound cannot reset its recovery clock each floor.
   if(prior && old==null && next===0){notes.push(name+' · 未知伤情，未直接清除');continue;}
   if(prior && old>0 && (next==null || next<=old)){
    const stable=old>80 && e.stable===true && (e.treated===true || prior.treated);
    if(e.treated===true && !prior.treated || stable && !prior.stable){
     const same=record(who,field,name,old,reason);
     Object.assign(same,{treated:true,since:now,step:prior.step||woundStep(old)});
     if(stable)same.stable=true;
    }
    else if(next!==old)notes.push(name+' · 保留原伤势，按剧情时间恢复');
    continue;
   }
   if(next===0 && !prior)continue;
   const wound=record(who,field,name,value,reason);
   if(next>0)Object.assign(wound,{treated:e.treated===true,since:now,step:woundStep(next)});
   if(next>80 && wound.treated && e.stable===true)wound.stable=true;
  }else {
   const entry=record(who,field,name,value,reason);
   if(field==='状态' && e.duration!=null)entry.until=now+whole(e.duration,1,31536000,at+' 状态持续秒数');
   if(['流血','疼痛'].includes(field))entry.since=now;
   if(['疲劳','压力','体能'].includes(field))entry.rested=rested;
  }
  if(field==='经验'){const info=levelInfo(value);notes.push(who+' 等级 '+info.level+' · 本级经验 '+info.xp+' · 累计可分配属性点 '+info.points);}
  if(field==='技能经验'){notes.push(who+' '+name+' 熟练加值 +'+Math.max(before(who,'技能',name)?.value??0,skillRank(value)));}
  if(field==='声望') {
   const tier=value< -75?'死敌':value< -25?'仇视':value<25?'中立':value<75?'友善':'传奇';
   notes.push(who+' · '+name+' 声望 '+value+'（'+tier+'）');
  }
  if(field==='压力'){const cap=Math.max(10,40+Math.floor((attribute(state,who,'意志',10)-10)/2)*10);
   if(value>=cap && previous<cap){
    const save=takeDie(20)+Math.floor((attribute(state,who,'意志',10)-10)/2);
    const face=takeDie(6), passed=save>=15, result=pressureResults[Number(passed)][face-1];
    extraRolls.push({kind:'save',success:passed},{kind:'table'});
    notes.push(who+' 满压豁免 '+save+'/15 · d6='+face+' · '+result);
    if(passed)record(who,field,name,Math.floor(cap/2),'满压豁免成功');
    if(!readonly('状态','压力反应'))record(who,'状态','压力反应',result,'满压豁免与反应表');
   }
   else if(value>=cap/3) notes.push(who+' 压力阶段 '+(value>=cap*2/3?2:1));
  }
 }
 if(search && condition(search.when,rolls)){
  if(!canLoot)notes.push(search.area+' · '+search.site+' 已搜完，本次不刷新物资。');
  else if(!readonly('搜索状态',search.site))record(search.area,'搜索状态',search.site,'已搜完','本次完成该处搜索');
 }
 for(const c of changes.values()){
  if(!['载重','动力','基地空间'].includes(c.field) || !['已用','上限'].includes(c.name)) continue;
  const used=before(c.who,c.field,'已用')?.value, capacity=before(c.who,c.field,'上限')?.value;
  if(typeof used==='number' && typeof capacity==='number' && used>capacity) throw Error(c.who+'的'+c.field+'超过上限');
 }
 if(plan.actions && groups.has('contest')){
  if(!Array.isArray(plan.actions)||plan.actions.length>limit)throw Error('行动时间轴过长');
  const clock=new Map(), lines=[];
  for(const action of plan.actions){
   if(!condition(action.when,rolls))continue;
   const who=actor(action.who), name=word(action.name), start=gameNumber(action.start), duration=gameNumber(action.duration);
   if(!Number.isFinite(start)||start<0||!Number.isFinite(duration)||duration<=0)throw Error('行动时间无效');
   const end=Math.round((start+duration)*10)/10;
   if(start<(clock.get(who)??0) || end>seconds+.00001)throw Error('行动冲突或超出本楼剧情时间');
   clock.set(who,end);lines.push({who,name,end});
   if(!readonly('行动时刻',name))record(who,'行动时刻',name,Math.round((state.seconds+end)*10)/10,'本轮动作完成');
  }
  for(const a of lines.sort((a,b)=>a.end-b.end))notes.push('+'+a.end+'秒 · '+a.who+' · '+a.name);
 }
 if(plan.training && groups.has('growth')){
  const {who,skill,hours}=plan.training, owner=actor(who), name=word(skill);
  const duration=whole(hours,1,8760,'训练时长 hours');
  if(duration*3600>seconds)throw Error('训练时长超过本楼剧情时间');
  if(!readonly('技能经验',name,owner)){
   const intelligence=attribute(state,owner,'智力',whole(plan.training.score??10,1,100,'训练智力 score'));
   const previous=before(owner,'技能经验',name)?.value??0;
   if(previous<155){
    const next=Math.min(155,previous+duration*Math.max(0,5+2*Math.floor((intelligence-10)/2)));
    record(owner,'技能经验',name,next,'安全场所的主动训练');
    notes.push(owner+' '+name+' 训练 '+duration+' 小时 · 熟练 +'+Math.max(before(owner,'技能',name)?.value??0,skillRank(next)));
   }
  }
 }
 // A recorded award or training takes precedence. Never award a skipped check,
 // an NPC action or an invalid ledger, and never modify the player's baseline.
 for(const [key,{who,field,name,amount}] of awards) {
  if(changes.has(key))continue;
  const old=before(who,field,name)?.value??0;
  const value=Math.min(statRanges[field][1],old+amount);
  if(value<=old)continue;
  record(who,field,name,value,'实际检定 +'+(value-old));
  if(field==='经验' && levelInfo(value).level>levelInfo(old).level)
   notes.push(who+' 升到 '+levelInfo(value).level+' 级 · 累计可分配属性点 '+levelInfo(value).points);
  if(field==='技能经验' && skillRank(value)>Math.max(skillRank(old),before(who,'技能',name)?.value??0))
   notes.push(who+' '+name+' 熟练加值 +'+skillRank(value));
 }
 for(const [key,label,module] of [['events','事','encounter'],['reactions','人','social']]){
  const pick=plan[key];
  if(!pick || !groups.has(module))continue;
  const basis=word(pick.basis,120);
  notes.push(poolVerdict(pools[key],[label,pick.adjust||'0','*',basis],true));
 }
 // Timers are ordinary branch-local ledger entries, so a swipe rolls them back too.
 // Only prior entries accrue elapsed time. Never apply a second delta when the
 // plan already changed the same resource, or retroactively heal a new injury.
 const rows=Object.values({...state.entries,...Object.fromEntries(changes)});
 const bleeding=new Set(rows.filter(activeBleeding).map(e=>e.who));
 const stopped=new Map();
 for(const e of rows)if(e.field==='流血')stopped.set(e.who,Math.max(stopped.get(e.who)||0,e.since||0));
 for(const [key,row] of Object.entries(state.entries)){
  const {who,field,name,value}=row;
  if(changes.has(key)||readonly(field,name,who))continue;
  if(critical(row))continue;
  if(field==='状态' && row.until!=null && row.until<=now)record(who,field,name,'已解除','持续时间结束');
  if(!Number.isFinite(value))continue;
  if(field==='伤势' && value>0 && value<=100){
   if(bleeding.has(who) || (value>50 && !row.treated))continue;
   const step=row.step||woundStep(value);
   const since=Math.max(row.since??state.seconds,stopped.get(who)||0);
   const amount=Math.min(value,Math.floor((now-since)/step));
   if(amount>0){
    const updated=record(who,field,name,value-amount,amount===value?'按伤情逐步愈合':'剧情时间恢复 −'+amount);
    Object.assign(updated,{since:since+amount*step,step,treated:!!row.treated});
   }
  }
  if(field==='疼痛' && value>0 && !bleeding.has(who)){
   const since=Math.max(row.since??state.seconds,stopped.get(who)||0);
   const n=Math.min(value,Math.floor((now-since)/14400));
   if(n>0)record(who,field,name,value-n,'疼痛逐渐缓解').since=since+n*14400;
  }
  if(rest && who===(state.player||'玩家') && ['疲劳','压力','体能'].includes(field)){
   const start=row.rested??(state.rest??0),hours=Math.floor((rested-start)/3600);
   const rate={疲劳:-2,压力:-1,体能:2}[field];
   const after=bounded(value+hours*rate,0,field==='体能'?Math.max(100,value):1000);
   if(hours>0 && after!==value)record(who,field,name,after,'休息恢复').rested=start+hours*3600;
  }
 }
 if(plan.timers!==undefined && (!Array.isArray(plan.timers)||plan.timers.length>8))throw Error('计时事项格式无效');
 for(const timer of plan.timers??[]){
  if(!condition(timer.when,rolls))continue;
  if(!groups.has(timer.module))throw Error('事项使用了未启用的规则');
  const who=actor(timer.who), name=word(timer.name), field='计时';
  if(readonly(field,name))continue;
  const duration=whole(timer.after,1,31536000,'计时事项「'+name+'」 after');
  record(who,field,name,state.seconds+duration,word(timer.reason,120));
 }
 for(const c of Object.values({...state.entries,...Object.fromEntries(changes)})){
  if(c.field==='计时' && typeof c.value==='number' && c.value<=now && !readonly(c.field,c.name)){
   record(c.who,c.field,c.name,'已到期',c.reason);
   notes.push(c.who+' · '+c.name+' 已到期：'+c.reason);
  }
 }
 return {rolls,counts:rollCounts([...rolls,...extraRolls],used),changes:[...changes.values()],notes,seconds:Math.round(seconds*10)/10,rest,
  ...timeFields(plan)};
}
export function describeTurn(r) {
 const rows=r.rolls.filter(q=>!q.blocked).map(q=>q.skipped?q.name+' · 前提未触发':
    q.intervention?q.who+' · '+q.name+' · '+q.applied+' · d100='+q.total+(q.success?' ≤ ':' > ')+q.dc+'% · '+(q.success?'成功':'失败'):
    q.who+' · '+q.name+'：d'+q.faces+' ['+q.dice.join(', ')+']'+(q.applied?' · '+q.applied:'')+' → '+q.total+(q.dc!=null?' / '+(q.kind==='opposed'?'对手 ':'难度 ')+q.dc:'')+' · '+(q.detail||(q.success?'成功':'失败')));
 const lines=[...rows,...r.changes.filter(cleanLedgerRow).map(c=>c.who+' · '+c.field+' / '+c.name+' = '+conditionText(c)+'（'+c.reason+'）'),...r.notes];
 if(!rows.length && r.seconds) lines.push('剧情经过 '+r.seconds+' 秒。');
 return lines.join('\n') || '本楼没有检定记录。';
}
export function attachReceipt(msg,turn) {
 if(!msg?.mes?.trim())return false;
 const summary=turn.rolls.filter(r=>!r.skipped).map(r=>r.name+' · '+(r.detail || (r.success?'成功':'失败'))).concat(turn.notes).join('；');
 const receipt={id:turn.id,base:turn.base,text:turn.text,body:stringHash(msg.mes),changes:turn.changes,seconds:turn.seconds,rest:turn.rest||0,summary};
 Object.assign(receipt,timeFields(turn));
 msg.extra??={};msg.extra[RECEIPT]=receipt;
 const info=msg.swipe_info?.[msg.swipe_id];if(info){info.extra??={};info.extra[RECEIPT]=receipt;}
 return true;
}
