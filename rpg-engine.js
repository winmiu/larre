import {allowedDice, enabledRules, levelInfo, skillRank} from './rpg-rules.js';
import {stringHash} from './reply-audit.js';
import {poolVerdict} from './story-turn.js';

export const RECEIPT = 'larreCampaignReceipt';
const bounded = (n, min, max) => Math.min(max, Math.max(min,n));
function whole(n, min, max, fallback) {
 if (n == null && fallback !== undefined) return fallback;
 if (!Number.isInteger(n) || n<min || n>max) throw Error('数值超出范围');
 return n;
}
function word(v, max=64) {
 if (typeof v!=='string' || !v.trim() || v.trim().length>max || /[<>\u0000-\u001f]/.test(v)) throw Error('名称或说明无效');
 return v.trim();
}
const keyOf=(who,field,name)=>JSON.stringify([who,field,name]);
export function newState() {return {head:'start', entries:{}, seconds:0};}
export function currentState(chat, end=chat.length) {
 const state=newState();
 let player=null;
 for(let i=0;i<end;i++){
  const msg=chat[i];
  if(msg?.is_user){player=msg;continue;}
  if(!msg || msg.is_system) continue;
  const alt=msg.swipe_info?.[msg.swipe_id]?.extra;
  const receipt=(alt && Object.hasOwn(alt,RECEIPT) ? alt : msg.extra)?.[RECEIPT];
  if(!receipt || receipt.base!==state.head || receipt.text!==stringHash(String(player?.mes??'')) || receipt.body!==stringHash(String(msg.mes??''))) continue;
  for(const change of receipt.changes) state.entries[keyOf(change.who,change.field,change.name)]=change;
  state.seconds+=receipt.seconds;
  state.head=receipt.id;
 }
 return state;
}
export const playerIndex=ctx=>ctx.chat.findLastIndex(m=>m?.is_user);
export function stateBefore(ctx){const i=playerIndex(ctx);return currentState(ctx.chat,i<0?0:i);}
function die(sides,random){return 1+Math.floor(random()*sides);}
function condition(ref, rolls) {
 if(ref==null || ref===0) return true;
 whole(ref,-rolls.length,rolls.length);
 const r=rolls[Math.abs(ref)-1];
 return Boolean(r && !r.skipped && (ref>0 ? r.success : !r.success));
}
function attribute(state,who,name,fallback) {
 return state.entries[keyOf(who,'属性',name)]?.value ?? fallback;
}
const ranges={属性:[1,100],技能:[0,8],风险:[0,5],卫生:[0,100],声望:[-100,100],关系:[-100,100],耐久:[0,100],饱食:[0,100],水分:[0,100],疲劳:[0,100],压力:[0,1000],决心:[0,100],体能:[0,10000]};
const signed=new Set(['关系','声望','冷热']);
export function settle(plan, {state,flags,readOnly=[],limit=10,random=Math.random,pools={}}) {
 if(!plan || !Array.isArray(plan.checks) || !Array.isArray(plan.effects) || plan.checks.length>limit || plan.effects.length>36) throw Error('裁判计划格式或检定数量有误');
 const rules=enabledRules(flags), fields=new Set(rules.flatMap(r=>r.fields)), groups=new Set(rules.map(r=>r.id));
 const changes=new Map(), rolls=[], notes=[];
 const before=(who,field,name)=>changes.get(keyOf(who,field,name)) ?? state.entries[keyOf(who,field,name)];
 function record(who,field,name,value,reason) { const next={who,field,name,value,reason}; changes.set(keyOf(who,field,name),next); }
 const readonly=(f,n)=>readOnly.includes(f)||readOnly.includes(n);
 for(const c of plan.checks){
  if(!groups.has(c.module)) throw Error('检定使用了未启用的规则');
  const who=word(c.who), name=word(c.goal,100), basis=word(c.basis,160);
  if(!condition(c.when,rolls)){rolls.push({name,skipped:true});continue;}
  const kind=c.kind??'check';
  if(!['check','save','opposed','event','table','reliability'].includes(kind)) throw Error('未知检定');
  const faces=kind==='table'?whole(c.sides,4,100):kind==='reliability'?100:20;
  if(!allowedDice.includes(faces)) throw Error('未知骰型');
  let mode=c.mode??'normal';
  if(!['normal','adv','dis'].includes(mode))throw Error('未知优势条件');
  const attrName=c.attribute?word(c.attribute):'';
  const attr=whole(attribute(state,who,attrName,c.score??10),1,100);
  const skill=c.skill?word(c.skill):'';
  const knownSkill=before(who,'技能',skill)?.value;
  const xp=before(who,'技能经验',skill)?.value??0;
  const prof=skill?Math.max(whole(knownSkill??c.rank,0,8,0),skillRank(xp)):0;
  if(prof%2)throw Error('技能加值须为0、2、4、6或8');
  const mod=whole(c.mod,-20,20,0);
  const base=Math.floor((attr-10)/2)+prof+mod;
  let focus=false;
  const abilityCheck=['check','save','opposed'].includes(kind);
  if(c.focus===true && (before(who,'决心','决心')?.value??0)>0 && !readonly('决心','决心') && abilityCheck){
   focus=true;mode='adv'; record(who,'决心','决心',before(who,'决心','决心').value-1,'本次使用决心');
  }
  const dice=[die(faces,random)];
  if(mode!=='normal' && abilityCheck) dice.push(die(faces,random));
  const raw=mode==='dis'?Math.min(...dice):Math.max(...dice);
  let dc, total=(focus?Math.max(15,raw):raw)+base,success,detail='';
  if(kind==='event'){total=raw+mod;detail=total<=6?'平静':total<=11?'环境事件':total<=17?'实体遭遇':'复合事件';success=total>6;}
  else if(kind==='table'){total=raw;const options=c.options;if(!Array.isArray(options)||options.length<2||options.length>faces)throw Error('随机表缺少本卡候选');detail=word(options[Math.floor((raw-1)*options.length/faces)],95);success=true;}
  else if(kind==='reliability'){dc=whole(before(who,'耐久',c.item)?.value??c.dc,0,100);total=raw;success=raw<=dc;detail=success?'可用':'故障';}
  else {
   dc=kind==='opposed'?die(20,random)+whole(c.opponentMod,-20,40,0):whole(c.dc,1,80);
   success=raw===20 || (raw!==1 && (kind==='opposed'?total>dc:total>=dc));
  }
  rolls.push({name,who,basis,kind,faces,dice,total,dc,success,detail,mode});
 }
 for(const e of plan.effects){
  if(!condition(e.when,rolls))continue;
  const who=word(e.who), field=word(e.field,16), name=word(e.name), reason=word(e.reason,120);
  if(!fields.has(field))throw Error('记录项未启用：'+field);
  if(readonly(field,name)){notes.push(name+'由原卡记录');continue;}
  let value;
  if(e.op==='note'){value=word(e.value,150);if(ranges[field] || ['经验','技能经验','仓储','燃料','人手','物品','行动时刻'].includes(field))throw Error('该项需要数值');}
  else if(e.op==='add' || e.op==='set'){
   const old=before(who,field,name)?.value??0;
   if(typeof old!=='number' && e.op==='add')throw Error('文字记录不能累加');
   const fractional=['风险','行动时刻','冷热'].includes(field);
   const v=fractional && typeof e.value==='number' && Number.isFinite(e.value) && Math.abs(e.value)<=1000000 ? Math.round(e.value*10)/10 : whole(e.value,-1000000,1000000);
   const [lo,hi]=ranges[field]??[signed.has(field)?-1000000:0,10000000];
   const n=e.op==='add'?old+v:v;
   if(n<0 && ['物品','仓储','燃料','人手'].includes(field))throw Error('库存不足：'+name);
   value=bounded(fractional?Math.round(n*10)/10:n,lo,hi);
  }else throw Error('未知记录操作');
  const previous=before(who,field,name)?.value??0;
  record(who,field,name,value,reason);
  if(field==='经验'){const info=levelInfo(value);notes.push(who+' 等级 '+info.level+' · 本级经验 '+info.xp+' · 累计可分配属性点 '+info.points);}
  if(field==='技能经验'){notes.push(who+' '+name+' 熟练加值 +'+skillRank(value));}
  if(field==='压力'){const cap=Math.max(10,40+Math.floor((attribute(state,who,'意志',10)-10)/2)*10);
   if(value>=cap && previous<cap){const save=die(20,random)+Math.floor((attribute(state,who,'意志',10)-10)/2);notes.push(who+' 满压豁免 '+save+'/15，'+(save>=15?'稳定':'暂时失控'));if(save<15 && !readonly('状态','压力反应'))record(who,'状态','压力反应','暂时失控','压力达到上限');}
   else if(value>=cap/3) notes.push(who+' 压力阶段 '+(value>=cap*2/3?2:1));
  }
 }
 const seconds=plan.seconds??0;
 if(!Number.isFinite(seconds)||seconds<0||seconds>31536000) throw Error('经过时间无效');
 for(const [key,label,module] of [['events','事','encounter'],['reactions','人','social']]){
  const pick=plan[key];
  if(!pick || !groups.has(module))continue;
  const basis=word(pick.basis,120);
  notes.push(poolVerdict(pools[key],[label,pick.adjust||'0','*',basis],true));
 }
 // Timers are ordinary branch-local ledger entries, so a swipe rolls them back too.
 const now=state.seconds+seconds;
 if(plan.timers!==undefined && (!Array.isArray(plan.timers)||plan.timers.length>8))throw Error('计时事项格式无效');
 for(const timer of plan.timers??[]){
  if(!condition(timer.when,rolls))continue;
  if(!groups.has(timer.module))throw Error('事项使用了未启用的规则');
  const who=word(timer.who), name=word(timer.name), field='计时';
  if(readonly(field,name))continue;
  const duration=whole(timer.after,1,31536000);
  record(who,field,name,state.seconds+duration,word(timer.reason,120));
 }
 for(const c of Object.values({...state.entries,...Object.fromEntries(changes)})){
  if(c.field==='计时' && typeof c.value==='number' && c.value<=now && !readonly(c.field,c.name)){
   record(c.who,c.field,c.name,'已到期',c.reason);
   notes.push(c.who+' · '+c.name+' 已到期：'+c.reason);
  }
 }
 return {rolls,changes:[...changes.values()],notes,seconds:Math.round(seconds*10)/10};
}
export function describeTurn(r) {
 const rows=r.rolls.map(q=>q.skipped?q.name+' · 前提未触发':q.who+' · '+q.name+'：d'+q.faces+' ['+q.dice.join(', ')+'] → '+q.total+(q.dc!=null?' / '+q.dc:'')+' · '+(q.detail||(q.success?'成功':'失败')));
 return [...rows,...r.changes.map(c=>c.who+' · '+c.field+' / '+c.name+' = '+c.value+'（'+c.reason+'）'),...r.notes].join('\n')||'日常叙事，本楼无需检定。';
}
export function attachReceipt(msg,turn) {
 if(!msg?.mes?.trim())return false;
 const receipt={id:turn.id,base:turn.base,text:turn.text,body:stringHash(msg.mes),changes:turn.changes,seconds:turn.seconds};
 msg.extra??={};msg.extra[RECEIPT]=receipt;
 const info=msg.swipe_info?.[msg.swipe_id];if(info){info.extra??={};info.extra[RECEIPT]=receipt;}
 return true;
}
