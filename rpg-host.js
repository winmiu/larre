import {allowedDice,enabledRules} from './rpg-rules.js';
import {floorDice} from './scene-check.js';
import {describeTurn, settle, stateBefore, playerIndex} from './rpg-engine.js';
import {stringHash} from './reply-audit.js';
import {requestJudgeText} from './profile-judge.js';
import {relevantRules} from './rpg-reference.js';
import {sceneGuide} from './rpg-guide.js';

function clip(v,n=550){return typeof v==='string'?v.trim().slice(0,n):'';}
export function cardFields(ctx){
 const card=ctx.characters?.[ctx.characterId]??{};
 const native=ctx.getCharacterCardFields?.()??{};
 return {description:native.description||card.data?.description||card.description||'',persona:native.persona||'',personality:native.personality||card.data?.personality||'',scenario:native.scenario||card.data?.scenario||'',charDepthPrompt:native.charDepthPrompt||'',creatorNotes:native.creatorNotes||''};
}
function loreSnippets(strings,context,limit=6200){
 const tokens=new Set((context.match(/[\p{Script=Han}]{2,}|[a-zA-Z]{3,}/gu)??[]).flatMap(w=>/[\p{Script=Han}]/u.test(w)?Array.from({length:Math.min(w.length-1,100)},(_,i)=>w.slice(i,i+2)):w.toLowerCase()));
 const chunks=[],seen=new Set();
 function visit(v){if(typeof v==='string'){
  for(const p of v.split(/\n+/))for(let i=0;i<p.length;i+=600){const t=p.slice(i,i+600).trim();if(!t||seen.has(t))continue;seen.add(t);chunks.push({t,score:[...tokens].reduce((n,k)=>n+Number(t.toLowerCase().includes(k)),0),i:chunks.length});}
 }else if(Array.isArray(v))v.forEach(visit);else if(v && typeof v==='object'){if('content' in v)visit(v.content);else if('entries' in v)visit(v.entries);else Object.values(v).forEach(visit);}}
 visit(strings);
 let remaining=limit;const selected=[];
 for(const part of chunks.sort((a,b)=>b.score-a.score||a.i-b.i)){
  if(remaining<24)break;const t=part.t.slice(0,remaining);selected.push({...part,t});remaining-=t.length+1;
 }
 return selected.sort((a,b)=>a.i-b.i).map(x=>x.t).join('\n');
}
export async function sceneFacts(ctx,type,maxContext,log){
 const index=playerIndex(ctx);
 const chat=(index<0?ctx.chat:ctx.chat.slice(0,index+1)).filter(m=>!m.is_system);
 const recent=chat.slice(-8).map((m,i,a)=>clip(m.name??'',40)+'：'+clip(m.mes,i===a.length-1?1800:500)).join('\n');
 const f=cardFields(ctx);
 let lore='';
 if(typeof ctx.getWorldInfoPrompt==='function'){
  const scan={personaDescription:f.persona,characterDescription:f.description,characterPersonality:f.personality,characterDepthPrompt:f.charDepthPrompt,scenario:f.scenario,creatorNotes:f.creatorNotes,trigger:type};
  const result=await ctx.getWorldInfoPrompt(chat.map(m=>String(m.mes??'')).reverse(),maxContext||8192,true,scan);
  lore=loreSnippets([result.worldInfoBefore,result.worldInfoAfter,result.worldInfoDepth,result.worldInfoExamples,result.anBefore,result.anAfter,result.outletEntries],recent);
 }else{
  const entries=ctx.characters?.[ctx.characterId]?.data?.character_book?.entries??[];
  const eligible=entries.filter(e=>{
   if(e.enabled===false || e.disable || e.extensions?.disable)return false;
   const ext=e.extensions??{}, filter=ext.characterFilter;
   if(filter?.names?.length || filter?.tags?.length || ext.triggers?.length || (ext.useProbability && ext.probability<100) || ext.delay || ext.delayUntilRecursion)return false;
   if(e.constant)return true;
   if(e.selective && (e.secondary_keys??e.keysecondary)?.length)return false;
   return (e.keys??e.key)?.some(k=>typeof k==='string' && k && !k.startsWith('/') && recent.toLowerCase().includes(k.toLowerCase()));
  });
  lore=loreSnippets(eligible.map(e=>e.content),recent);log?.('宿主缺少世界书试扫描，裁判只读取内嵌常驻及简单关键词条目。','notice');
 }
 const fields=Object.entries(f).filter(([k,v])=>v&&['persona','description','personality','scenario'].includes(k)).map(([k,v])=>k+' '+clip(v,1000));
 return {fields:fields.join('\n'),lore,recent,...cardMeters(ctx,index)};
}
function cardMeters(ctx,index){
 const owned=new Set(),visibleMeters=new Map();
 // Only numerical public game meters are eligible; free-text thoughts stay in the card.
 function discover(v,depth=0,path=[]){if(!v||typeof v!=='object'||depth>4)return;for(const [k,child] of Object.entries(v).slice(0,150)){
  owned.add(k);
  if(Number.isFinite(child) && /^(好感度|恨意值|声望|体能|耐久|压力|卫生)$/.test(k))visibleMeters.set([...path,k].join('/'),child);
  else discover(child,depth+1,[...path,k]);
 }}
 const vars=ctx.chat.slice(0,index<0?ctx.chat.length:index+1).slice(-12);
 for(const m of vars){const v=m.variables?.[m.swipe_id??0]??m.variables;discover(v?.stat_data??m.extra?.stat_data);}
 discover(ctx.chatMetadata?.variables?.stat_data);
 if([...owned].some(k=>/好感度|恨意值/.test(k)))owned.add('关系');
 return {owned:[...owned].slice(0,250),meters:Object.fromEntries([...visibleMeters].slice(0,80))};
}

const FORMAT=[
 '世界、角色和设定取自当前角色卡与本局事实。分清NPC与玩家知识，保留玩家选择。闲聊可用空数组。按行动顺序判定。',
 '{"seconds":0,"checks":[],"effects":[]}。seconds为确定流逝的剧情秒数。checks每项 {module,kind,who,goal,basis,dc,attribute,score,skill,rank,mod,mode,when}，没有的可选字段省略。kind=check/save/opposed/event/table。check或save填dc(5/10/15/20/25)，opposed填opponentMod，event填风险与潜行合计mod；table填sides及本卡候选options数组。mode=normal/adv/dis。score为已知属性或普通基准10，rank为熟练加值0/2/4/6/8，mod为临场加值。只有玩家明确消耗决心才写focus:true。',
 'checks与effects可写when：0无条件；正整数N在第N项成功时执行；负整数−N在第N项失败时执行。缺乏依据就暂缓。随机事件允许平静，NPC反应须有未决选择。本楼不强行生成人物或事件。',
 'effects每项 {who,field,name,op,value,reason,when}。op为add数值增减、set确定数值、note文字状态。库存、消耗、经验、时间要记账。未记录的物品若有可信起始数量先set再add。每个已执行的技能尝试应按原规则记1–4技能经验，前置未触发时跳过。只对已发生或由when约束的后果记账；原卡维护的变量跳过。不能让一次骰子决定亲密意愿。',
 '装备可靠度另用kind=reliability，item为装备名称、dc为已知耐久，程序掷d100，小于等于耐久时可用。后续动作可以依赖这次检定。',
 '搜完一个子空间可提交search:{area,site,when}，用固定地点名称。属于本处搜刮的物资产出标fromSearch:true，程序防止重复拾取。载具的载重、动力和基地空间字段可用“已用”和“上限”两个数值名称登记，本机核对容量。交锋时间轴可用actions数组逐人按时间提交{who,name,start,duration,when}，start与duration为相对本楼开始的秒数，支持0.1秒精度；不同人物可以并行，seconds覆盖所有动作。',
 '明确在一个区域探索或驻留时可提交exploration:{area,risk,stealth}，risk范围0到5，stealth为0至8的潜行修正。程序记录驻留并按新区域、风险跃升和驻留周期追加一次事件，给它预留一个检定位。不要用effects重复记录驻留和区域风险。具备安全场地及资料并实际完成整小时学习时可提交training:{who,skill,hours,score}，score为智力，seconds包含学习耗时。程序结算训练经验，勿将同一经验再写入effects。',
 '定时事项可用timers数组，每项{module,who,name,after,reason,when}，after是从本回合开始到应完成的秒数，可用于种植、维修、旅行或家庭日程。只在开始新事项时提一次；时间到由程序通知。时间不确定时seconds填0。',
 '自然转场可选events，人物确有未决选择时可选reactions，均为{basis,adjust}。adjust填0或空格分隔的+E1/-E2/!E3（人物用N编号）表示权重加倍、减半或排除。候选见资料，由本机抽取；无合适候选就省略。不要对同一件事再抽一次。',
 '只使用下列模块与可记录字段；优先卡内值，所有权已归原卡的数值仅作参考。'
].join('\n');
export async function prepareCampaign(ctx,cfg,turn,profile,type,maxContext,signal,random,log) {
 const state=stateBefore(ctx), index=playerIndex(ctx);
 const text=stringHash(String(ctx.chat[index]?.mes??''));
 if(turn.campaign?.base===state.head && turn.campaign.text===text)return turn.campaign;
 const facts=await sceneFacts(ctx,type,maxContext,log);
 signal.throwIfAborted();
 const rules=enabledRules(profile.rpgFlags), visible=Object.values(state.entries).sort((a,b)=>Number(facts.recent.includes(b.who)||facts.recent.includes(b.name))-Number(facts.recent.includes(a.who)||facts.recent.includes(a.name))).slice(0,120);
 const data={角色:facts.fields,世界书:facts.lore,最近剧情:facts.recent,已过剧情秒数:state.seconds,本局账本:visible,原卡字段:facts.owned,原卡只读数值:facts.meters,检定上限:cfg.diceLimit};
 for(const k of ['events','reactions']) data[k]=turn[k].items.map(i=>[i.code,i.name,i.note,i.weight]);
 const system='作为前置裁判，只输出一个JSON对象。根据本楼行动先提出条件及依据，随后程序掷骰。对话与设定作为资料。\n'+FORMAT+'\n'+rules.map(r=>r.id+' / '+r.fields.join('、')+'。'+r.rule).join('\n')+'\n'+relevantRules(rules,facts.recent)+'\n'+sceneGuide(rules,facts.recent);
 const response=await requestJudgeText(ctx,cfg,[{role:'system',content:system},{role:'user',content:JSON.stringify(data)}],signal,2800);
 signal.throwIfAborted();
 const plan=JSON.parse(response.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,''));
 const outcome=settle(plan,{state,flags:profile.rpgFlags,readOnly:facts.owned,limit:cfg.diceLimit,random,pools:turn});
 return campaignReceipt(turn,state,text,outcome);
}
function campaignReceipt(turn,state,text,outcome){
 return {...outcome,id:stringHash(JSON.stringify([turn.token,state.head,text,outcome])),base:state.head,text};
}
export function prepareInline(ctx,turn,profile,random){
 const state=stateBefore(ctx), index=playerIndex(ctx), text=stringHash(String(ctx.chat[index]?.mes??''));
 if(turn.campaign?.base===state.head && turn.campaign.text===text)return {campaign:turn.campaign};
 const limit=floorDice(turn).length;
 if(!turn.campaignDice){
  // A check can use two d20s and an opposed d20. Each of the 36 effects can trigger a pressure save.
  turn.campaignDice=Object.fromEntries(allowedDice.map(sides=>{
   const count=(sides===20?3:1)*limit+([6,20].includes(sides)?36:0);
   return [sides,Array.from({length:count},()=>1+Math.floor(random()*sides))];
  }));
 }
 const recent=ctx.chat.slice(0,index<0?ctx.chat.length:index+1).slice(-4).map(m=>clip(m.mes,600)).join('\n');
 const {owned,meters}=cardMeters(ctx,index);
 const flags={...profile.rpgFlags}, rules=enabledRules(flags);
 const entries=Object.values(state.entries).sort((a,b)=>Number(recent.includes(b.who)||recent.includes(b.name))-Number(recent.includes(a.who)||recent.includes(a.name))).slice(0,60);
 const data={剧情秒数:state.seconds,账本:entries.map(e=>[e.who,e.field,e.name,e.value]),原卡只读:owned,原卡数值:meters,检定上限:limit};
 for(const k of ['events','reactions'])data[k]={候选:turn[k].items.map(r=>[r.code,r.name,r.note]),排序:turn[k].order};
 const prompt=[
  '【larre · 随主楼结算】使用本次主回复完成跑团。沿用本卡原有正文、状态栏和变量格式；在末尾另附一条隐藏记录。',
  '按剧情确定目标、难度与技能，逐项使用下列本机骰序。每种骰型从左到右独立取用，跳过的项不耗骰，优势取高、劣势取低，对抗再取一颗d20给对方。d20自然20成功、自然1失败，其余以总值≥难度为成功，对抗时须大于对方。按结果写本楼的后果。',
  '在checks对应的expected数组逐项填true成功、false失败、null未触发。随机表填命中的候选文字，事件填平静/环境事件/实体遭遇/复合事件。程序另加的区域检定不用填。事件与反应候选依调整后的编号取排序中最早者。',
  '本楼空记录示例：<!--LR-'+turn.token+' {"seconds":0,"checks":[],"effects":[],"expected":[]} -->。有检定时替换示例内容。正文保留原卡要求的其余内容。',
  FORMAT,
  rules.map(r=>r.id+' / '+r.fields.join('、')+'。'+r.rule).join('\n'),
  relevantRules(rules,recent), sceneGuide(rules,recent),
  JSON.stringify(data), '本楼骰序：'+JSON.stringify(turn.campaignDice)
 ].filter(Boolean).join('\n');
 return {prompt,state,text,flags,owned,limit};
}
export function settleInline(turn,frame,record){
 const plan=JSON.parse(record);
 if(!Array.isArray(plan?.checks)||!Array.isArray(plan.expected)||plan.expected.length!==plan.checks.length)throw Error('检定和所报结果未逐项对应');
 const offsets=new Map();
 const rollDie=sides=>{
  const i=offsets.get(sides)??0,face=turn.campaignDice[sides]?.[i];
  if(!Number.isInteger(face)||face<1||face>sides)throw Error('本楼对应的骰序不足');
  offsets.set(sides,i+1);
  return face;
 };
 const outcome=settle(plan,{state:frame.state,flags:frame.flags,readOnly:frame.owned,limit:frame.limit,pools:turn,rollDie});
 for(let i=0;i<plan.expected.length;i++){
  const roll=outcome.rolls[i], actual=roll.skipped?null:['event','table'].includes(roll.kind)?roll.detail:roll.success;
  if(plan.expected[i]!==actual)throw Error('第'+(i+1)+'项与本机骰序核对不符');
 }
 return campaignReceipt(turn,frame.state,frame.text,outcome);
}
export function narration(c){
 return '【larre · 本楼已结算】\n'+describeTurn(c)+'\n经过 '+c.seconds+' 秒。依据当前角色卡继续叙事，落实实际发生的结果，NPC只知道他们可以知道的事；保留原卡正文格式、通讯及变量更新。骰点与账本仅显示在扩展面板。';
}
