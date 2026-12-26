import {cardMeters,visibleState} from './scene-data.js';
import {opposedCheck} from './world-boundary.js';
import {actionRule,needsAction} from './rpg-action.js';
import {actionWarnings} from './rpg-action-audit.js';
import {rpgScene,limitedCheck,concession,limits,actualNegotiation} from './rpg-scene.js';
import {guardTerms,reviewBargain} from './rpg-terms.js';
import {campaignInstructions, diceNeeded, parsePlan, readPlan, sceneHints, resolveNames} from './rpg-input.js';
import {campaignScope} from './rpg-scope.js';
import {floorDice} from './scene-check.js';
import {describeTurn, settle, stateBefore, playerIndex} from './rpg-engine.js';
import {stringHash} from './reply-audit.js';
import {requestJudgeText} from './profile-judge.js';
import {dossierFor, dossierPrompt, knownScores,playerName} from './rpg-dossier.js';
import {characterState} from './character-stats.js';
import {normalizeEffect,elapsedFrom,isCurrent,conditionText} from './condition.js';
import {promptRow,changedAt} from './ledger-age.js';
import {playerScene,playerRule,playerTraits,reviewCare} from './rpg-care.js';

function clip(v,n=550){return typeof v==='string'?v.trim().slice(0,n):'';}
export function cardFields(ctx){
 const card=ctx.characters?.[ctx.characterId]??{};
 const native=ctx.getCharacterCardFields?.()??{};
 return {description:native.description||card.data?.description||card.description||'',persona:native.persona||'',personality:native.personality||card.data?.personality||'',scenario:native.scenario||card.data?.scenario||'',charDepthPrompt:native.charDepthPrompt||'',creatorNotes:native.creatorNotes||''};
}
function loreSnippets(strings,context,limit=900){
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
 const recent=chat.slice(-4).map((m,i,a)=>{
  const body=String(m.mes??'').replace(/<think\b[^>]*>[\s\S]*?(?:<\/think>|$)/gi,'').trim();
  const max=i===a.length-1?900:220;
  return clip(m.name??'',40)+'：'+(body.length>max?body.slice(0,Math.floor(max/3))+'…'+body.slice(-Math.floor(max*2/3)):body);
 }).join('\n');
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
 const fields=Object.entries(f).filter(([k,v])=>v&&['persona','description','personality','scenario'].includes(k)).map(([k,v])=>k+' '+clip(v,k==='description'?440:260));
 return {fields:fields.join('\n'),lore,recent,...cardMeters(ctx,index,true)};
}
function frameFor(ctx,turn,profile) {
    const scope=campaignScope(profile,turn.houseRules), dossier=dossierFor(ctx,profile);
    const index=playerIndex(ctx);
    const state=scope.state(visibleState(ctx,characterState(ctx,profile,stateBefore(ctx)),index));
    const message=String(ctx.chat[index]?.mes??''), text=stringHash(message);
    if(turn.campaign?.base===state.head && turn.campaign.text===text && scope.matches(turn.campaign)) return {campaign:turn.campaign};
    const boundary=rpgScene(ctx,index,state.player);
    const hints=sceneHints(scope,message);
    const mode=playerScene(ctx,index,state,scope);
    if(mode){
        hints.playerScene=mode;
        hints.playerRule=playerRule(mode,playerTraits(ctx));
    }
    if(boundary.cases.length || needsAction(message))hints.lead='';
    return {state,scope,text,index,dossier,boundary,reconcile:profile?.reconcile,limit:floorDice(turn).length,hints};
}

export async function prepareCampaign(ctx,cfg,turn,profile,type,maxContext,signal,random,log) {
    const frame=frameFor(ctx,turn,profile);
    if(frame.campaign) return frame.campaign;
    const facts=await sceneFacts(ctx,type,maxContext,log);
    signal.throwIfAborted();
    const system=campaignInstructions({...frame,turn,facts});
    const data=[facts.fields,facts.lore && '相关设定 '+facts.lore,'最近剧情\n'+facts.recent].filter(Boolean).join('\n');
    const response=await requestJudgeText(ctx,cfg,[{role:'system',content:system},{role:'user',content:data}],signal,Math.min(2800,768+frame.limit*100),turn);
    signal.throwIfAborted();
    let plan=readPlan(response,frame.scope);
    const pending=frame.boundary.cases.find(c=>c.negotiation && c.pending);
    if(pending)plan=deferMeeting(plan,frame.boundary);
    const receipt=resolve(turn,{...frame,owned:facts.protectedFields},plan,{random},true);
    // Reserve a conditional result for the narrator. Never spend a die or
    // establish a deal just because an earlier status panel announced a visit.
    if(pending && !receipt.ledgerIssue && !receipt.rolls.length && frame.scope.rules.length){
        const trial=readPlan({checks:[limitedCheck(pending)]},frame.scope);
        const roll=settle(trial,{...frame,random}).rolls[0];
        if(roll?.negotiation)receipt.conditional={...roll,context:pending.context};
    }
    const free=frame.limit-Math.max(plan.checks.length,receipt.rolls.length)-Number(!!receipt.conditional);
    if(free>0 && !receipt.ledgerIssue && frame.scope.rules.length)receipt.actionSlots=free;
    return receipt;
}

// The independent judge cannot foresee actions introduced by the writer.
// Only the first completed reply may use the unspent part of this floor.
export function settleAddedActions(ctx,turn,profile,c,boundary,written){
    if(!c.actionSlots)return c;
    const {actionSlots,...next}=c;
    if(written?.checks==null || Array.isArray(written.checks) && !written.checks.length)return next;
    const scope=campaignScope(profile,turn.houseRules);
    try{
        const checks=written.checks;
        if(!scope.matches(c) || !Array.isArray(checks) || checks.length>actionSlots ||
            checks.some(q=>!q || !Array.isArray(q.x)))throw Error('无效的新增行动');
        const plan=readPlan({checks},scope);
        const index=playerIndex(ctx);
        const state=scope.state(visibleState(ctx,characterState(ctx,profile,stateBefore(ctx)),index));
        const added=settle(plan,{scope,state,boundary,limit:actionSlots,locked:c.rolls,pools:turn,
            rollDie:()=>{throw Error('只接受新增干预');}});
        const rolls=added.rolls.filter(r=>!r.outOfScope);
        if(!rolls.length)throw Error('未启用的栏目');
        next.rolls=[...c.rolls,...rolls];
        const counts={...c.counts,used:{...c.counts.used}};
        for(const k of ['success','failure','skipped'])counts[k]+=added.counts[k];
        if(added.counts.used[100])counts.used[100]=(counts.used[100]??0)+added.counts.used[100];
        next.counts=counts;
        next.notes=[...c.notes.filter(n=>!n.startsWith('免检')),...added.notes];
        next.id=stringHash(JSON.stringify([c.id,rolls]));
    }catch{
        next.notes=[...c.notes,'正文待核 · 新增干预格式、数量或规则不符，保留原裁定。'];
    }
    return next;
}

function deferMeeting(plan,scene){
    if(plan.checks.length!==1 || !opposedCheck(scene,plan.checks[0]).contest?.negotiation)return plan;
    return {...plan,checks:[],use:undefined,expected:undefined,skip:'预告的谈判尚未确认',
        effects:plan.effects.filter(e=>!e?.when && !/签约|签字|成交|合同|谈判|放行|[仓舱]位/.test(String(e?.name)+String(e?.value)))};
}

export function confirmCampaign(c,scene,body){
    const roll=c.conditional;
    if(!roll)return c;
    const next={...c};
    delete next.conditional;
    const actual=actualNegotiation(scene,body);
    const match=actual.cases.find(p=>p.negotiation && !p.pending && p.actor===roll.who && p.other===roll.other);
    if(!match)return next;
    next.rolls=[roll];
    next.notes=c.notes.filter(n=>!n.startsWith('免检'));
    next.notes.push('正文已发生谈判，启用本楼预留对抗。'+concession(roll)+'。'+limits+'。');
    for(const h of actual.cases)if(h.kind==='thirdParty')next.notes.push('本机暂缓 · '+h.reason);
    const checkTerms=guardTerms(actual,next.rolls);
    next.changes=c.changes.filter(e=>!checkTerms(e));
    const key=roll.success?'success':'failure';
    next.counts={...c.counts,[key]:c.counts[key]+1,used:{...c.counts.used,20:(c.counts.used[20]??0)+2}};
    next.id=stringHash(JSON.stringify([c.id,roll,next.changes]));
    return next;
}

function campaignReceipt(turn,state,text,outcome,scope) {
    const visible={...outcome,rolls:outcome.rolls.filter(r=>!r.outOfScope)};
    const ongoing=Object.values(state.entries).filter(e=>['伤势','流血','疼痛','状态'].includes(e.field) && isCurrent(e) && promptRow(e,state)
        && !outcome.changes.some(c=>c.who===e.who && c.field===e.field && c.name===e.name));
    if(ongoing.length)visible.ongoing=ongoing.sort((a,b)=>Number(b.field==='伤势')-Number(a.field==='伤势')||changedAt(b)-changedAt(a))
        .slice(0,6).map(e=>[e.who,e.field,e.name,conditionText(e)].join('·')).join('，').slice(0,220);
    return {...visible,id:stringHash(JSON.stringify([turn.token,state.head,text,scope.key,visible])),base:state.head,text,scope:scope.key};
}

export function prepareInline(ctx,turn,profile,random) {
    const frame=frameFor(ctx,turn,profile);
    if(frame.campaign) return frame;
    const {scope,dossier,state,limit,hints,index}=frame;
    const enrollment=dossier?.status==='pending' && scope.allowsField('属性') ? dossier : null;
    const known=enrollment ? knownScores(ctx,enrollment.player,state) : null;
    const facts=cardMeters(ctx,index,true);
    const dice={};
    turn.campaignDice??={};
    for(const [sides,count] of Object.entries(diceNeeded(scope,hints,limit))) {
        const queue=turn.campaignDice[sides]??=[];
        while(queue.length<count)queue.push(1+Math.floor(random()*Number(sides)));
        // Older floors have long safety reserves. Expose only the playable prefix.
        dice[sides]=queue.slice(0,count);
    }
    const enroll=enrollment?dossierPrompt(enrollment,scope,known):'';
    let preview,proposal;
    const single=frame.boundary.cases.find(c=>c.negotiation) || (frame.boundary.cases.length===1 && frame.boundary.cases[0]);
    if(single?.kind==='opposed' && !enrollment && scope.rules.length && (single.negotiation || !/如果|假如|可能|是否|别|不要|阻止|听说|打算|说过|然后|接着|或者|转述/.test(hints.text))){
        const check=single.negotiation?limitedCheck(single):{who:single.actor,opponent:single.other,kind:'opposed',goal:'争取谈判',attribute:'威慑',opponentAttribute:'意志'};
        const plan=readPlan({checks:[check]},scope);
        let pos=0;
        const roll=settle(plan,{state,scope,limit,boundary:frame.boundary,rollDie:()=>dice[20][pos++]}).rolls[0];
        if(roll?.social){proposal=check;preview=roll;}
    }else if(hints.lead && !enrollment && scope.rules.length) {
        proposal=resolveNames({...hints.example,dc:scope.house.dc[2]},state,hints,true);
        const plan=readPlan({checks:[proposal]},scope);
        preview=settle(plan,{state,scope,limit,rollDie:()=>dice[20][0]}).rolls[0];
    }
    const prompt=campaignInstructions({...frame,turn,facts,dice,enroll,preview});
    return {...frame,prompt,dice,owned:facts.protectedFields,enrollment,known,random,preview,proposal};
}

function checkReports(plan,rolls,corrections) {
    const expected=plan.expected;
    if(expected!==undefined && (!Array.isArray(expected)||expected.length!==plan.checks.length))
        throw Error('检定和所报结果 expected 未逐项对应');
    const aliases={'成':true,'败':false,'成功':true,'失败':false,'true':true,'false':false,'未触发':null,'null':null};
    for(let i=0;i<plan.checks.length;i++) {
        const roll=rolls[i], c=plan.checks[i];
        if(roll.outOfScope || roll.blocked)continue;
        const actual=roll.skipped?null:['event','table'].includes(roll.kind)?roll.detail:roll.success;
        for(const reported of [expected?.[i],c.expected,c.success,c.result]) {
            if(reported===undefined)continue;
            const result=typeof actual!=='string' && typeof reported==='string' && Object.hasOwn(aliases,reported.trim())?aliases[reported.trim()]:reported;
            if(result!==actual && roll.intervention){
                corrections.add('第'+(i+1)+'项干预与所报结果不符，按本楼骰点记为'+(actual?'成功':'失败')+'。');
            }else if(result!==actual && roll.social){
                corrections.add('第'+(i+1)+'项交涉与所报结果不符，按双方实际骰点记为'+(actual?'成功':'失败')+'。');
            }else if(result!==actual)throw Error('第'+(i+1)+'项「'+roll.name+'」与本机骰序核对不符，本机为'+(actual===true?'成功':actual===false?'失败':actual??'未触发'));
        }
    }
}

// Dice and ledger edits are separate phases. Never keep a partial inventory or
// replay a random draw. A bad effect may preserve only the fully checked results.
function resolve(turn,frame,plan,source,keepChecks) {
    const {state,scope,text,owned,limit}=frame;
    plan={...plan,checks:plan.checks.map(c=>resolveNames(c,state,frame.hints,plan.checks.length===1))};
    const elapsed=elapsedFrom(frame.hints.text);
    if(elapsed && !plan.checks.length){
        if(plan.seconds===0)plan.seconds=elapsed.seconds;
        plan.rest??=elapsed.rest;
    }
    if(frame.reconcile && Array.isArray(plan.snapshot)){
        const key=e=>JSON.stringify([playerName(e?.who,state.player),e?.field,e?.name]);
        const seen=new Set([...Object.keys(state.entries),...plan.effects.map(key)]);
        for(const raw of plan.snapshot.slice(0,24)){
            const e=normalizeEffect(raw);
            if(!e || seen.has(key(e)) || e.op==='add' || e.when || plan.effects.length>=36 ||
                !['档案','伤势','流血','疼痛','状态','物品','仓储','关系','信任','同伴','承诺','人情'].includes(e.field))continue;
            seen.add(key(e));plan.effects.push({...e,reason:'近期剧情补记'});
        }
    }
    let verified,checked,checkedRolls;
    const corrections=new Set();
    const pair=frame.boundary?.cases.find(c=>c.negotiation && !c.pending);
    if(pair && scope.rules.length && !plan.checks.some(c=>scope.allowsCheck(c) && opposedCheck(frame.boundary,c).contest?.negotiation)){
        if(plan.checks.length<limit){
            const extra=readPlan({checks:[limitedCheck(pair)]},scope).checks[0];
            if(Array.isArray(plan.expected) && plan.expected.length===plan.checks.length)plan.expected=[...plan.expected,undefined];
            plan.checks.push(extra);
            plan.skip=undefined;
            corrections.add('谈判漏判，已按本楼余骰补判双方意向。原文保留。');
        }else corrections.add('谈判暂缓，本楼检定已达上限。');
    }
    const onChecks=(counts,rolls)=>{checked=counts;checkedRolls=rolls;};
    const onResolved=(counts,rolls)=>{
        checkReports(plan,rolls,corrections);
        if(rolls.some(r=>!r.skipped))verified={counts,rolls};
    };
    try {
        const outcome=settle(plan,{state,scope,boundary:frame.boundary,readOnly:owned,limit,pools:turn,...source,onChecks,onResolved});
        outcome.notes.push(...corrections);
        for(const rule of frame.boundary?.cases??[]){
            if(rule.hold && !outcome.rolls.some(r=>r.blocked===rule.reason))outcome.notes.push('本机暂缓 · '+rule.reason);
            if(rule.kind==='opposed' && !rule.pending && !outcome.rolls.some(r=>r.social && (r.other===playerName(rule.other,state.player) || rule.negotiation && r.negotiation)))
                outcome.notes.push('未完成双方对抗，尚未确认'+rule.other+'让步。');
        }
        const excluded=outcome.rolls.filter(r=>r.outOfScope).length;
        if(excluded && excluded===outcome.rolls.length) outcome.notes.push(excluded+' 项均属于未启用的栏目或规则，未用骰。');
        if(!outcome.rolls.length) {
            if(plan.skip)outcome.notes.unshift('免检 · '+plan.skip);
            else if(frame.hints.lead && !outcome.changes.length && !outcome.notes.length)
                throw Error('本楼有明确尝试，模型未交检定或免检原因，未锁定空结果');
            else if(!outcome.changes.length && !outcome.notes.length)
                outcome.notes.push('模型未列出检定'+(outcome.seconds?'，仅记录时间':'')+'，未说明原因。');
        }
        if(frame.reconcile){
            outcome.reconciled=frame.reconcile;
            outcome.notes.push(Array.isArray(plan.snapshot)?'核对近期剧情 · 补记 '+outcome.changes.filter(e=>e.reason==='近期剧情补记').length+' 项。':'模型未返回近期补记清单，仅处理本楼变化。');
        }
        if(frame.hints.playerScene)outcome.playerScene=frame.hints.playerScene;
        return campaignReceipt(turn,state,text,outcome,scope);
    } catch(error) {
        if(verified && keepChecks) {
            const issue='检定已保留，账本和时间未更新。'+error.message;
            return campaignReceipt(turn,state,text,{...verified,changes:[],seconds:0,notes:[issue],ledgerIssue:issue,playerScene:frame.hints.playerScene},scope);
        }
        if(checked){error.checked=checked;error.checkedRolls=checkedRolls.filter(r=>!r.skipped);}
        throw error;
    }
}

// A local marker only. No key in a model's JSON can authorize reconstruction.
const echo=Symbol('verified opposed dice');
export function readInlinePlan(raw,frame,body){
    const input=parsePlan(raw), {proposal,preview,scope}=frame;
    const c=Array.isArray(input.checks) && input.checks.length===1?input.checks[0]:null;
    if(!preview?.negotiation || !proposal || !c || c.kind!=='opposed' || c.goal || c.target ||
        c.when!=null || input.skip || input.goal || input.use!=null && ![1,'1',true].includes(input.use))
        return readPlan(input,scope,proposal);
    const pair=frame.boundary.cases.filter(p=>p.kind==='opposed');
    if(pair.length!==1 || !pair[0].negotiation || c.who!==proposal.who ||
        c.opponent!=null && c.opponent!==proposal.opponent || c.other!=null && c.other!==proposal.opponent)
        throw Error('检定缺少目标，未能唯一核对谈判双方');
    const dice=frame.dice?.[20];
    const matches=(face,value)=>Number.isInteger(face) && (value===face || value===String(face));
    const other=[c.oppD20,c.opponentD20].filter(v=>v!=null);
    if(!matches(dice?.[0],c.d20) || !other.length || !other.every(v=>matches(dice?.[1],v)))
        throw Error('检定缺少目标，回传的双方骰点与原骰序不符或不完整');
    const actual=actualNegotiation(frame.boundary,body,c.who);
    if(!actual.cases.some(p=>p.negotiation && !p.pending && p.actor===proposal.who && p.other===proposal.opponent))
        throw Error('检定缺少目标，正文未确认预判中的双方实际交涉');
    const check={...c,...proposal,success:c.success??c.pass};
    const plan=readPlan({...input,checks:[check]},scope,proposal);
    plan[echo]=actual;
    return plan;
}

export function settleInline(turn,frame,record,keepChecks=false,body) {
    let plan=typeof record==='string'?readInlinePlan(record,frame,body):record;
    const pending=frame.boundary?.cases.find(c=>c.pending && c.negotiation);
    const link=frame.preview?.negotiation && plan.use===1?frame.proposal.who:undefined;
    const boundary=plan[echo]??actualNegotiation(frame.boundary,body,link);
    if(pending && typeof body==='string' &&
        !boundary.cases.some(c=>c.negotiation && c.actor===pending.actor && c.other===pending.other)){
        plan=deferMeeting(plan,frame.boundary);
    }
    frame={...frame,boundary};
    const offsets=new Map();
    const rollDie=sides=>{
        const i=offsets.get(sides)??0;
        const queue=turn.campaignDice[sides]??=[];
        // Automatic saves and compatibility-only tables need no prompt budget.
        if(i===queue.length && i<3*frame.limit+36)queue.push(1+Math.floor(frame.random()*sides));
        const face=queue[i];
        if(!Number.isInteger(face)||face<1||face>sides)throw Error('本楼对应的骰序不足');
        offsets.set(sides,i+1);
        return face;
    };
    const receipt=resolve(turn,frame,plan,{rollDie},keepChecks);
    if(plan[echo])receipt.notes.push('回执缺少目标，已核对谈判双方、正文和原骰点，按首项预判补全。');
    const warning=reviewBargain(receipt.rolls,body);
    if(warning)receipt.notes.push('正文待核 · '+warning+'。');
    const careWarning=reviewCare(receipt,body);
    if(careWarning)receipt.notes.push('正文待核 · '+careWarning+'。');
    receipt.notes.push(...actionWarnings(body,receipt.rolls));
    return receipt;
}

export function narration(c,ctx,turn) {
    const clock=c.seconds && c.rolls.length?'经过 '+c.seconds+' 秒。':'';
    const roll=c.conditional;
    const visible={...c,notes:c.ledgerIssue?[]:roll?c.notes.filter(n=>!n.startsWith('免检')):c.notes.filter(n=>!n.startsWith('正文待核')&&!n.startsWith('回执缺少目标'))};
    const bargain=c.rolls.find(r=>r.negotiation);
    if(bargain && !visible.notes.some(n=>n.includes(limits)))visible.notes=[...visible.notes,concession(bargain)+'。'+limits+'。'];
    const cue=roll?'若本楼实际写到'+roll.name+'，'+roll.total+'对'+roll.dc+'，'+concession(roll)+'。'+limits+(roll.context?'。'+roll.context:'')+'。未发生则略。':'';
    const current=c.ongoing?.split('，').filter(s=>!/(?:^|·)(?:set|add|note)\s*$/i.test(s)).join('，');
    const ongoing=current?'仍持续：'+current+'。\n':'';
    const agency=c.playerScene?playerRule(c.playerScene,playerTraits(ctx),true)+'\n':'';
    const extra=turn && c.actionSlots?'仅正文新增干预在同条记录补checks，最多'+c.actionSlots+'项。'+
        actionRule(turn,true,c.rolls.filter(r=>r.intervention && !r.skipped).length,c.actionSlots):
        '未判干预含幕后、跳时只写尝试。';
    return '【larre · 本楼已结算】\n'+agency+ongoing+describeTurn(visible)+'\n'+clock+cue+'逐项目标成功须达成，失败不得变相达成，同楼不得抵消。挽回等下条玩家消息。篇幅、文风与其他情节依主预设，正文隐藏骰点和账本。'+extra;
}
