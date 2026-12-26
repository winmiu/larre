import {boundaryFor,boundaryPrompt,rememberBoundaries} from './world-boundary.js';
import {negotiationCheck,visibleBody,startNegotiation,withNegotiation} from './negotiation.js';
import {collectRpgFacts,copyPrinciples,scenePrinciple} from './scene-principles.js';
import {collectLeverage,leverageFor,participants} from './rpg-leverage.js';
import {accessEntries,accessSnapshot,hasAccess} from './rpg-access.js';
import {collectBoundaryFacts} from './boundary-facts.js';

// Enrich the existing worldbook scan. No copy of card text goes into a floor.
const books=new WeakMap();
const publicSources=new WeakMap();
export function collectRpgEvidence(entries,people=new Map()){
    const rows=publicSources.get(people)??new Map();
    collectBoundaryFacts(accessEntries(entries),rows);
    publicSources.set(people,rows);
    collectRpgFacts(entries,people);
    collectLeverage(entries,people);
    return people;
}
export function rememberRpgScene(ctx,people){
    rememberBoundaries(ctx,people);
    const card=ctx.characters?.[ctx.characterId];
    if(card && !ctx.groupId)books.set(card,{chat:ctx.chatId,people});
}
export function rpgScene(ctx,index,player){
    const card=ctx.groupId?null:ctx.characters?.[ctx.characterId];
    const cached=books.get(card);
    const scene=boundaryFor(ctx,index,player);
    const people=cached && cached.chat===ctx.chatId?cached.people:collectRpgEvidence(card?.data?.character_book?.entries);
    copyPrinciples(people,scene.people);
    const message=String(ctx.chat[index]?.mes??'');
    const history=ctx.chat.slice(0,Math.max(0,index));
    const prior=history.findLast(m=>!m.is_user && !m.is_system);
    const previous=history.findLast(m=>m?.is_user)?.extra?.larreDiceFloorV2?.campaign;
    const extra=prior?.swipe_info?.[prior?.swipe_id??0]?.extra??prior?.extra;
    scene.priorIntervention=!!previous?.id && previous.id===extra?.larreCampaignReceipt?.id &&
        previous.rolls?.some(r=>r.intervention && r.success);
    // The access check runs only when an action supplies evidence. Never
    // feed this turn's new narrative back as its own source of authority.
    const access={players:scene.players,people:publicSources.get(people),access:accessSnapshot(ctx,index)};
    scene.hasAccess=(who,proof,state)=>hasAccess(ctx,index,access,state,who,proof);
    // An explicit name can identify a negotiator even on a card with no
    // occupation or permissions. It is not a grant of authority.
    const names=new Set([...scene.names,...participants(people)]);
    if(names.size>scene.names.length){
        scene.names=[...names].sort((a,b)=>b.length-a.length);
        if(!scene.cases.some(p=>p.negotiation))startNegotiation(scene,message,prior?.mes,history.slice(-4));
    }
    const actors=scene.cases.flatMap(p=>[p.actor,p.other]).filter(Boolean);
    const text=[message,scene.cases.some(p=>p.negotiation)?'谈判':'',visibleBody(prior?.mes).slice(-360)].join('\n');
    scene.principle=scenePrinciple(card,scene.people,text,actors);
    if(scene.cases.some(p=>p.negotiation) && history.slice(-6).some(m=>!m.is_user && !m.is_system &&
        /最后通牒|违约金|逾期罚|交割期限|期限将至|限期交付/.test(visibleBody(m.mes))))
        scene.principle=[scene.principle,'核对期限、违约代价与可用退路'].filter(Boolean).join('；');
    // Use the book and snapshots BEFORE this action. Never take a proposed
    // advantage from this input or rescore against the generated outcome.
    const start={characters:ctx.characters,characterId:ctx.characterId,name2:ctx.name2,groupId:ctx.groupId,chat:history};
    const stats=new Map();
    scene.leverage=who=>{
        if(!stats.has(who))stats.set(who,leverageFor(start,index,{people,players:scene.players},who));
        return stats.get(who);
    };
    return scene;
}

export const limitedGoal=p=>p.actor+'与'+p.other+'谈判争取一项有限让步';

// An announced meeting is not a deal. A participant may be addressed by a
// title in the plan and by a personal name in the story. In that case require
// the named counterpart, an exchange in visible prose and a separate link to
// the initiating actor. Re-run the normal third-party checks on confirmation.
export function actualNegotiation(scene,body,linkedActor){
    const actual=withNegotiation(scene,body);
    const pair=scene?.cases.find(p=>p.pending && p.negotiation);
    if(!pair || !body || actual.cases.some(p=>p.negotiation))return actual;
    const lines=visibleBody(body).split(/[。！？；\n]/).filter(line=>
        !/如果|假如|打算|计划|准备|将要|即将|听说|回忆|昨天|上次|未曾|尚未|还没|没有|并未|取消|拒绝赴约|没去|假装|声称/.test(line));
    const visible=lines.join('\n');
    if(!visible.includes(pair.other) || (linkedActor!==pair.actor && !visible.includes(pair.actor)))return actual;
    const action=/开价|要价|还价|讨价|报价|付清|签(?:下|署|发|字|名)|落笔|盖章|成交|拒签|拒绝.{0,8}条件|写下.{0,12}数字|递出|交出|接过/;
    const terms=/条件|交易|价钱|报价|价码|交换|换取|换我|让利|条款|合同|协议|支票|定金|押金|赔款|抵押|报酬|赎金/;
    const result=/谈妥|谈崩|谈不拢|交易达成|成交|拒签|达成一致|签下|签署|盖章|(?:接过|收下|交付|交出).{0,8}(?:支票|定金|押金|契约|报酬|赎金)/;
    if(!lines.some(line=>line.includes(pair.other) && action.test(line) && terms.test(line)) ||
        !lines.some(line=>result.test(line) && !/没能|未能|不肯|未签|拒不|没谈|未谈/.test(line)))return actual;
    return withNegotiation({...scene,cases:scene.cases.map(p=>p===pair?{...p,pending:false}:p)},body);
}
export const limitedCheck=p=>({...negotiationCheck(p),goal:limitedGoal(p)});
export function concession(roll){
    if(!roll.success)return '谈判失败，不得变相签约';
    return roll.total-roll.dc>=5?'仅落实一项权限内的对等交换':'只获一项小让步，保留还价';
}
export const limits='守各自底线；附加条件、第三方授权均不随骰生效';
export function rpgBoundaryPrompt(scene){
    if(!scene)return '';
    const pair=scene.cases.find(p=>p.negotiation);
    const note=scene.principle?'【剧情约束】'+scene.principle:'';
    if(!pair)return [note,boundaryPrompt(scene)].filter(Boolean).join('\n');
    const rest=boundaryPrompt({...scene,cases:scene.cases.filter(p=>p!==pair)});
    return [note,rest,'【谈判】'+pair.actor+'对'+pair.other+(pair.pending?'，实际交涉才判':'')+
        '，opposed。按各自筹码，成只让一项，败不成交；'+limits+'。'+(pair.context??'')].filter(Boolean).join('\n');
}
