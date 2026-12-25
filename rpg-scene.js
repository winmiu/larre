import {boundaryFor,boundaryPrompt,rememberBoundaries} from './world-boundary.js';
import {negotiationCheck,visibleBody,startNegotiation} from './negotiation.js';
import {collectRpgFacts,copyPrinciples,scenePrinciple} from './scene-principles.js';
import {collectLeverage,leverageFor,participants} from './rpg-leverage.js';

// Enrich the existing worldbook scan. No copy of card text goes into a floor.
const books=new WeakMap();
export function collectRpgEvidence(entries,people=new Map()){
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
export const limitedCheck=p=>({...negotiationCheck(p),goal:limitedGoal(p)});
export function concession(roll){
    if(!roll.success)return '谈判失败，不得变相签约';
    return roll.total-roll.dc>=5?'仅落实一项权限内的对等交换':'只获一项小让步，保留还价';
}
export const limits='守各自底线；附加条件、第三方授权均不随骰生效';
export function rpgBoundaryPrompt(scene){
    if(!scene)return '';
    const pair=scene.cases.find(p=>p.negotiation);
    const note=scene.principle?'【原设】'+scene.principle:'';
    if(!pair)return [note,boundaryPrompt(scene)].filter(Boolean).join('\n');
    const rest=boundaryPrompt({...scene,cases:scene.cases.filter(p=>p!==pair)});
    return [note,rest,'【谈判】'+pair.actor+'对'+pair.other+(pair.pending?'，实际交涉才判':'')+
        '，opposed。按各自筹码，成只让一项，败不成交；'+limits+'。'+(pair.context??'')].filter(Boolean).join('\n');
}
