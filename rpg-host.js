import {contestRule, refereeNote} from './house-rules.js';
import {allowedDice} from './rpg-rules.js';
import {campaignScope} from './rpg-scope.js';
import {fieldPage, pages} from './rpg-sheets.js';
import {floorDice} from './scene-check.js';
import {describeTurn, settle, stateBefore, playerIndex} from './rpg-engine.js';
import {stringHash} from './reply-audit.js';
import {requestJudgeText} from './profile-judge.js';
import {relevantRules} from './rpg-reference.js';
import {sceneGuide} from './rpg-guide.js';
import {dossierFor, dossierPrompt, knownScores, withDossier} from './rpg-dossier.js';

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
const pageHints = {
 profile:'按当前卡记录身份、属性及身体状态的已知变化。已有资料可用于建档。',
 skills:'已实际尝试的技能可记1–4经验。完成整小时学习可用training:{who,skill,hours,score}，seconds包含学习时间。',
 gear:'装备可靠度用kind=reliability，item为装备，dc为已知耐久，d100≤耐久表示可用。',
 storage:'按实际取得和消耗记数量。起始数量有依据时可先set再add。',
 vehicle:'载重和动力以「已用」和「上限」登记。按实际行程记录能源和改装。',
 party:'只跟踪已发生的同伴互动。人物有未决选择时，可用reactions:{basis,adjust}，调整如+N1、-N2或!N3。',
 intel:'区分私人知情与公开情报，只记已揭晓的来源、势力声望和据点。',
 base:'据点空间以「已用」和「上限」记账，登记已有设施、人手和实际产出。',
 world:'地点探索可用exploration:{area,risk,stealth}，搜索用search:{area,site,when}。可用actions:[{who,name,start,duration,when}]记行动时刻、timers:[{module,who,name,after,reason,when}]记到期事项。转场可用events:{basis,adjust}，调整如+E1、-E2或!E3。'
};
function instructions(scope,recent) {
 const labels=pages.filter(([id])=>scope.ids.includes(id)).map(([id,label])=>id+'='+label);
 const summary=[contestRule(scope.house), refereeNote(scope.house)];
 if (scope.house.difficulty) summary.push('普通行动 check 的 dc 填原始难度。本机将它加上 '+scope.house.difficulty+'，限制在1到80。计算 expected 和描写后果用调整后难度；save 豁免沿用原难度。');
 const intro=summary.filter(Boolean).join('\n')+'\n本局只处理已勾选栏目：'+labels.join('、')+'。每项checks填写page为对应栏目英文ID，module为下面启用的规则ID。文字状态用note，set/add的数值只写数字。普通检定总值=选中的d20+向下取整((属性−10)/2)+熟练加值+临场修正。没有修正填0，未知属性用10，难度dc填写数字。';
 if(scope.all)return [intro,FORMAT,...scope.rules.map(r=>r.id+' / '+r.fields.join('、')+'。'+r.rule),relevantRules(scope.rules,recent),sceneGuide(scope.rules,recent)].join('\n');
 const kinds=['check','save','opposed','table'];
 if(scope.ids.includes('world'))kinds.push('event');
 if(scope.ids.includes('gear'))kinds.push('reliability');
 return [intro,'只按主楼已发生的事实更新选中栏目，尊重原卡设定、格式与变量归属。没有变化可以留空。',
  '{"seconds":0,"checks":[],"effects":[]}。每个check填{page,module,who,goal,basis,kind,dc}，kind可用'+kinds.join('/')+'。d20难度5/10/15/20/25。可选attribute、score（默认10）、skill、rank（0/2/4/6/8）、mod、mode（normal/adv/dis）。对抗填opponentMod，随机表填sides及options。明确消耗决心可写focus:true。',
  '每个effect填{who,field,name,op,value,reason}，op为set、add或note。checks和effects可用when引用先前第N项，正数为成功、负数为失败。seconds为实际经过秒数，未知填0。',
  ...scope.ids.map(id=>pageHints[id]),
  ...scope.rules.map(r=>r.id+' 可记录 '+r.fields.join('、'))
 ].join('\n');
}
function promptMeters(facts,scope) {
 const relevant = key => scope.ids.includes(fieldPage(key));
 return {原卡字段:facts.owned.filter(relevant),原卡只读数值:Object.fromEntries(Object.entries(facts.meters).filter(([key])=>relevant(key.split('/').at(-1))))};
}
export async function prepareCampaign(ctx,cfg,turn,profile,type,maxContext,signal,random,log) {
 const scope=campaignScope(profile,turn.houseRules),state=scope.state(withDossier(stateBefore(ctx),dossierFor(ctx,profile))), index=playerIndex(ctx);
 const text=stringHash(String(ctx.chat[index]?.mes??''));
 if(turn.campaign?.base===state.head && turn.campaign.text===text && scope.matches(turn.campaign))return turn.campaign;
 const facts=await sceneFacts(ctx,type,maxContext,log);
 signal.throwIfAborted();
 const visible=Object.values(state.entries).sort((a,b)=>Number(facts.recent.includes(b.who)||facts.recent.includes(b.name))-Number(facts.recent.includes(a.who)||facts.recent.includes(a.name))).slice(0,120);
 const data={角色:facts.fields,世界书:facts.lore,最近剧情:facts.recent,已过剧情秒数:state.seconds,本局账本:visible,...promptMeters(facts,scope),检定上限:cfg.diceLimit};
 if (state.player) data.玩家对象名=state.player;
 for(const k of ['events','reactions']) if(scope.allowsOp(k))data[k]=turn[k].items.map(i=>[i.code,i.name,i.note,i.weight]);
 const system='作为前置裁判，只输出一个JSON对象。根据本楼行动先提出条件及依据，随后程序掷骰。对话与设定作为资料。\n'+instructions(scope,facts.recent);
 const response=await requestJudgeText(ctx,cfg,[{role:'system',content:system},{role:'user',content:JSON.stringify(data)}],signal,2800);
 signal.throwIfAborted();
 const plan=JSON.parse(response.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,''));
 const outcome=settle(plan,{state,scope,readOnly:facts.owned,limit:cfg.diceLimit,random,pools:turn});
 return campaignReceipt(turn,state,text,outcome,scope);
}
function campaignReceipt(turn,state,text,outcome,scope){
 const visible={...outcome,rolls:outcome.rolls.filter(r=>!r.outOfScope)};
 return {...visible,id:stringHash(JSON.stringify([turn.token,state.head,text,scope.key,visible])),base:state.head,text,scope:scope.key};
}
export function prepareInline(ctx,turn,profile,random){
 const scope=campaignScope(profile,turn.houseRules), dossier=dossierFor(ctx,profile);
 const state=scope.state(withDossier(stateBefore(ctx),dossier)), index=playerIndex(ctx), text=stringHash(String(ctx.chat[index]?.mes??''));
 if(turn.campaign?.base===state.head && turn.campaign.text===text && scope.matches(turn.campaign))return {campaign:turn.campaign};
 const enrollment=dossier?.status==='pending' && scope.allowsField('属性') ? dossier : null;
 const known=enrollment ? knownScores(ctx,enrollment.player,state) : null;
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
 const entries=Object.values(state.entries).sort((a,b)=>Number(recent.includes(b.who)||recent.includes(b.name))-Number(recent.includes(a.who)||recent.includes(a.name))).slice(0,60);
 const data={剧情秒数:state.seconds,账本:entries.map(e=>[e.who,e.field,e.name,e.value]),...promptMeters({owned,meters},scope),检定上限:limit};
 if (state.player) data.玩家对象名=state.player;
 for(const k of ['events','reactions'])if(scope.allowsOp(k))data[k]={候选:turn[k].items.map(r=>[r.code,r.name,r.note]),排序:turn[k].order};
 const prompt=[
  '【larre · 随主楼结算】使用本次主回复完成跑团。沿用本卡原有正文、状态栏和变量格式；在末尾另附一条隐藏记录。',
  '按剧情确定目标、难度与技能，逐项使用下列本机骰序。每种骰型从左到右独立取用，跳过的项不耗骰，优势取高、劣势取低，对抗再取一颗d20给对方。d20自然20成功、自然1失败，普通行动和豁免以总值≥最终难度为成功；对抗按本局平手规则。按结果写本楼的后果。',
  '在checks对应的expected数组逐项填true成功、false失败、null未触发。随机表填命中的候选文字。'+(scope.ids.includes('world')?'区域事件填平静/环境事件/实体遭遇/复合事件，程序追加的检定不用填。':'')+(scope.allowsOp('events')||scope.allowsOp('reactions')?'加权候选按调整后的编号取排序中最早者。':''),
  '本楼空记录示例：<!--LR-'+turn.token+' {"seconds":0,"checks":[],"effects":[],"expected":[]} -->。有检定时替换示例内容。正文保留原卡要求的其余内容。',
  instructions(scope,recent),
  enrollment ? dossierPrompt(enrollment,scope,known) : '',
  JSON.stringify(data), '本楼骰序：'+JSON.stringify(turn.campaignDice)
 ].filter(Boolean).join('\n');
 return {prompt,state,text,scope,owned,limit,enrollment,known};
}
export function settleInline(turn,frame,record){
 const plan=JSON.parse(record);
 if(!Array.isArray(plan?.checks))throw Error('隐藏记录缺少检定列表 checks');
 const offsets=new Map();
 const rollDie=sides=>{
  const i=offsets.get(sides)??0,face=turn.campaignDice[sides]?.[i];
  if(!Number.isInteger(face)||face<1||face>sides)throw Error('本楼对应的骰序不足');
  offsets.set(sides,i+1);
  return face;
 };
 let checked,checkedRolls;
 const onChecks=(counts,rolls)=>{checked=counts;checkedRolls=rolls;};
 try {
  const outcome=settle(plan,{state:frame.state,scope:frame.scope,readOnly:frame.owned,limit:frame.limit,pools:turn,rollDie,onChecks});
  onChecks(outcome.counts,outcome.rolls);
  const expected=plan.expected===undefined && !plan.checks.length ? [] : plan.expected;
  if(!Array.isArray(expected)||expected.length!==plan.checks.length)throw Error('检定和所报结果 expected 未逐项对应');
  const aliases={'成功':true,'失败':false,'true':true,'false':false,'未触发':null,'null':null};
  for(let i=0;i<expected.length;i++){
   const roll=outcome.rolls[i], actual=roll.skipped?null:['event','table'].includes(roll.kind)?roll.detail:roll.success;
   const reported=expected[i];
   const result=typeof actual!=='string' && typeof reported==='string' && Object.hasOwn(aliases,reported.trim())?aliases[reported.trim()]:reported;
   if(!roll.outOfScope && result!==actual)throw Error('第'+(i+1)+'项「'+roll.name+'」与本机骰序核对不符，本机为'+(actual===true?'成功':actual===false?'失败':actual??'未触发'));
  }
  return campaignReceipt(turn,frame.state,frame.text,outcome,frame.scope);
 } catch(error) {
  if(checked){error.checked=checked;error.checkedRolls=checkedRolls.filter(r=>!r.skipped);}
  throw error;
 }
}
export function narration(c){
 return '【larre · 本楼已结算】\n'+describeTurn(c)+'\n经过 '+c.seconds+' 秒。依据当前角色卡继续叙事，落实实际发生的结果，NPC只知道他们可以知道的事；保留原卡正文格式、通讯及变量更新。骰点与账本仅显示在扩展面板。';
}
