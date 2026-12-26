import {selectedRpgReply,drawItems,storyQuote} from './personality.js';
import {safeIntent} from './rpg-interaction.js';
import {visibleBody} from './negotiation.js';
import {traitKey} from './trait-terms.js';
import {stringHash} from './reply-audit.js';

// Follow only explicit continuations, back to the selected, signed source.
// A switch of candidate, edit or deleted source breaks the reference.
export function previousChoice(ctx,index){
    const chat=ctx.chat;
    let link;
    while(index>0){
        let j=index-1;
        while(j>=0 && chat[j]?.is_system)j--;
        const reply=chat[j];
        if(!reply || reply.is_user)return;
        let i=j-1;
        while(i>=0 && !chat[i]?.is_user)i--;
        const player=chat[i],floor=player?.extra?.larreDiceFloorV2;
        if(!floor?.token)return;
        const {row,report}=selectedRpgReply(reply,player);
        if(report?.traitLink && ['continued','held'].includes(report.traitOutcome)){
            if(link && link!==report.traitLink)return;
            link=report.traitLink;
            index=i;
            continue;
        }
        if(!row?.rpgEvidence || row.check?.skip)return;
        const items=drawItems(row.check);
        if(!items.length || items.length>2 || items.some(c=>c.proposed!==undefined))return;
        const intent=row.quote?safeIntent(row.intent):'';
        if(!intent && report?.traitOutcome!=='checked')return;
        const who=safeIntent(row.who);
        const words=items.map(c=>safeIntent(traitKey(c.trait)));
        if(!who || words.some(word=>!word))return;
        const key=stringHash(JSON.stringify([floor.token,reply.swipe_id??0,report?.body??reply.mes,who,items,intent]));
        if(link && link!==key)return;
        const state=items.map((c,n)=>words[n]+(c.hit?'命中':'未中须收住')).join('、');
        return {key,who,words,origin:j+1,summary:who+'「'+state+(intent?'，'+intent:'')+'」'};
    }
}

// The writer identifies the turning point. Check only that the evidence is
// new, visible and independent of the repeated character's chosen response.
export function needsChange(prior,result){
    return prior && prior.who.normalize('NFKC').toLowerCase()===result.who.normalize('NFKC').toLowerCase() &&
        result.check.items.some(c=>prior.words.includes(traitKey(c.trait)));
}
export function changeQuote(ctx,index,choice,body){
    const s=typeof choice.change==='string'?choice.change.trim():'';
    if(s.length<3 || s.length>32 || /[<>{}\r\n]/.test(s))return '';
    const response=visibleBody(body).replace(/<[^>]*>/g,'');
    if(!storyQuote(visibleBody(ctx.chat[index]?.mes),s)){
        const action=typeof choice.quote==='string'?choice.quote.trim():'';
        if(!action || !response.includes(action) || !response.slice(0,response.indexOf(action)).includes(s))return '';
    }
    for(let i=index-1;i>=0;i--){
        const msg=ctx.chat[i];
        if(!msg || msg.is_system)continue;
        if(storyQuote(visibleBody(msg.mes),s))return '';
        if(msg.is_user)break;
    }
    return s;
}
