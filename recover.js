import {readRecord} from './story-turn.js';
import {stringHash} from './reply-audit.js';
import {attachReceipt,playerIndex,stateBefore,RECEIPT} from './rpg-engine.js';
import {prepareInline,settleInline} from './rpg-host.js';
import {campaignScope} from './rpg-scope.js';
import {withNegotiation} from './negotiation.js';

// v0.4.9 discarded the raw response before rejecting ambiguous "use" fields.
// Offer only a clearly labelled first-contest replay, never a guessed ledger.
function legacyContest(ctx,floor,profile,msg,report){
    if(floor.campaignIssue.reason!=='无法沿用首项预判，请单独确认或给出完整检定' ||
        report.reason!==floor.campaignIssue.reason || report.body!==floor.campaignIssue.body ||
        !report.supply.confirmed || report.partial || report.counts || report.reused ||
        !msg.mes?.trim() || /<!--\s*LR/.test(msg.mes) || !floor.campaignDice?.[20]?.length)return null;
    try{
        const copy=structuredClone(floor);
        const frame=prepareInline(ctx,copy,{...profile,reconcile:null},()=>{throw Error('原骰序不足');});
        if(!frame.preview?.negotiation || frame.enrollment)return null;
        const pending=frame.boundary.cases.find(c=>c.pending && c.negotiation);
        if(!pending)return null;
        const match=withNegotiation(frame.boundary,msg.mes).cases.find(c=>c.negotiation && !c.pending);
        if(!match || match.actor!==pending.actor || match.other!==pending.other)return null;
        const roll=frame.preview;
        return {body:msg.mes,contest:roll.who+' '+roll.total+' 对 '+roll.other+' '+roll.dc+'，'+(roll.success?'谈妥':'未谈妥')};
    }catch{return null;}
}

export function recoverable(ctx,floor,profile){
    const issue=floor?.campaignIssue,msg=ctx.chat.at(-1);
    if(!issue || floor.campaign || !msg || msg.is_user || msg.is_system || profile?.rpgMode!=='plus')return null;
    const id=msg.swipe_id??0,extra=msg.swipe_info?.[id]?.extra;
    const report=extra?.larreDiceReports?.plus??msg.extra?.larreDiceReports?.plus;
    if(extra?.[RECEIPT] || msg.extra?.[RECEIPT]?.body===issue.body ||
        report?.token!==floor.token || report.supply?.source!=='inline' || report.settled)return null;
    if(!campaignScope(profile).matches(issue) || issue.body!==stringHash(msg.mes) ||
       issue.text!==stringHash(ctx.chat[playerIndex(ctx)]?.mes??'') || stateBefore(ctx).head!==issue.base)return null;
    const saved=issue.receipt;
    const item=readRecord(msg.mes,floor.token)??(saved?.token===floor.token && saved?.swipe===id &&
        typeof saved.record==='string' && saved.record.length<=12000 && report.body===issue.body &&
        !/<!--\s*LR/.test(msg.mes)?{body:msg.mes,record:saved.record}:!saved?legacyContest(ctx,floor,profile,msg,report):null);
    if(!item?.body.trim() || /<!--\s*LR(?:-|[a-f0-9]{16})/.test(item.body))return null;
    return {msg,id,item,report};
}

// Explicit user action only. Never reroll, send prompts or replay prior ledger deltas.
export function recoverFloor(ctx,floor,profile){
    const candidate=recoverable(ctx,floor,profile);
    if(!candidate)throw Error('当前分支或原记录不匹配，未补记。');
    const {msg,id,item,report}=candidate;
    const copy=structuredClone(floor);
    const frame=prepareInline(ctx,copy,{...profile,reconcile:null},()=>{throw Error('原骰序不足，停止补记。');});
    if(frame.enrollment)throw Error('请先完成建档。');
    const receipt=settleInline(copy,frame,item.contest?'{"use":1}':item.record,false,item.body);
    if(receipt.ledgerIssue)throw Error(receipt.ledgerIssue);
    if(item.contest){
        if(receipt.rolls.length!==1 || !receipt.rolls[0].negotiation || receipt.counts.used[20]!==2)throw Error('无法确定唯一谈判，未补判。');
        receipt.changes=[];
        receipt.seconds=receipt.rest=0;
        receipt.notes=receipt.notes.filter(n=>n.startsWith('本机暂缓'));
        receipt.notes.unshift('原回执已丢失。按原骰序仅补判首项谈判，不补时间、档案或第三方执行。');
        receipt.id=stringHash(JSON.stringify([floor.token,receipt.base,receipt.text,receipt.scope,receipt.rolls,'contest-only']));
    }
    const fixed={...report,body:stringHash(item.body),counts:receipt.counts,settled:true,partial:false};
    delete fixed.reason;delete fixed.rolls;
    msg.mes=item.body;
    const swipe=readRecord(msg.swipes?.[id],floor.token);
    if(swipe)msg.swipes[id]=swipe.body;
    const display=readRecord(msg.extra?.display_text,floor.token);
    if(display)msg.extra.display_text=display.body;
    attachReceipt(msg,receipt);
    for(const target of [msg,msg.swipe_info?.[id]].filter(Boolean)){
        (target.extra.larreDiceReports??={}).plus={...fixed};
    }
    floor.campaign=receipt;
    (floor.diceReports??={}).plus=fixed;
    delete floor.campaignIssue;
    return receipt;
}
