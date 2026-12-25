import {readRecord} from './story-turn.js';
import {stringHash} from './reply-audit.js';
import {attachReceipt,playerIndex,stateBefore,RECEIPT} from './rpg-engine.js';
import {prepareInline,settleInline} from './rpg-host.js';
import {campaignScope} from './rpg-scope.js';

export function recoverable(ctx,floor,profile){
    const issue=floor?.campaignIssue,msg=ctx.chat.at(-1);
    if(!issue || floor.campaign || !msg || msg.is_user || msg.is_system || profile?.rpgMode!=='plus')return null;
    const id=msg.swipe_id??0,extra=msg.swipe_info?.[id]?.extra??msg.extra;
    const report=extra?.larreDiceReports?.plus;
    if(extra?.[RECEIPT] || report?.token!==floor.token || report.supply?.source!=='inline' || report.settled)return null;
    const item=readRecord(msg.mes,floor.token);
    if(!item?.body.trim() || /<!--\s*LR(?:-|[a-f0-9]{16})/.test(item.body))return null;
    if(!campaignScope(profile).matches(issue) || issue.body!==stringHash(msg.mes) ||
       issue.text!==stringHash(ctx.chat[playerIndex(ctx)]?.mes??'') || stateBefore(ctx).head!==issue.base)return null;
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
    const receipt=settleInline(copy,frame,item.record,false,item.body);
    if(receipt.ledgerIssue)throw Error(receipt.ledgerIssue);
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
