import {reserveTraitDice,verifyChoice} from './rpg-trait-roll.js';
import {evidence,readChoice,safeIntent} from './rpg-interaction.js';
import {explicitTerms} from './trait-terms.js';
import {castFor,acuRoster} from './cast.js';
import {personalityRecord,storyQuote} from './personality.js';
import {checkText} from './trait-check.js';
import {visibleBody} from './negotiation.js';
import {stringHash} from './reply-audit.js';
import {previousChoice,needsChange,changeQuote} from './rpg-continuity.js';

export function traitSources(ctx){
    const cast=castFor(ctx),acu=acuRoster(cast);
    return '世界书性格 '+cast.size+' 人'+(acu?.size?' · ACU 在场 '+[...acu.values()].filter(Boolean).length+' 人':'');
}

// This is only a local word-count audit. These terms never become prompts.
export function traitAuditTerms(ctx,index,hint){
    const terms=hint.check?(hint.check.items??[hint.check]).map(c=>c.trait):[];
    const cast=castFor(ctx),acu=acuRoster(cast);
    for(const [who,person] of cast){
        if(cast.size===1 || acu?.get(who)===true)terms.push(...person.traits.split(/[，,、；;｜|\n]/));
        if(terms.length>=8)break;
    }
    return [...new Set(terms.map(s=>s.trim().replace(/\d+(?:\.\d+)?[%％]$/,'')
        .replace(/^(?:极度|极其|非常|格外|极端|强烈)(?=.{2})/,'')))].filter(s=>/^[\p{L}]{2,12}$/u.test(s)).slice(0,8);
}

const detail=check=>(check.items??[check]).map(checkText).join(' / ');
const freeExample=['人名','性格原词','阈值%','决定','本人行为原句'];
const repeatExample=['决定','本人行为原句'];

// History is conditional context only. The writer decides whether this
// scene continues it. A regeneration can reuse an already settled choice.
export function rpgExpression(ctx,turn,facts,index,random=Math.random){
    const entry=reserveTraitDice(turn,ctx.chat[index]?.mes,random);
    const fixed=entry.result;
    if(fixed?.check){
        const effects=(fixed.check.items??[fixed.check]).map(c=>(c.hit?'体现':'收住')+'「'+c.trait+'」');
        const intent=safeIntent(fixed.intent);
        const line='同楼沿用'+fixed.who+'的取舍，'+effects.join('、')+
            (intent?'，决定仍为「'+intent+'」':'')+'。不重判，p填决定和本次原句。';
        return {...fixed,line,example:repeatExample,reason:'沿用本楼已核对的检定 · '+fixed.who+' · '+detail(fixed.check)};
    }
    const prior=previousChoice(ctx,index);
    entry.context=prior?.key;
    if(prior && entry.carry===prior.key){
        return {line:'同楼延续'+prior.summary+'，不反转、不重骰，p填1。',example:1,
            reason:'同楼延续 #'+prior.origin+' 的选择 · 不重骰'};
    }
    delete entry.carry;
    const history=prior?'前情'+prior.summary+'。同一人同一件事延续填p=1，不重骰、不变相反转。重判该倾向须有实质转折，同条加"转"填本楼新事实原句。':'';
    const line='随剧情判性格，行动免检也检查。'+history+
        '知情的主要NPC有新取舍时，依卡、世界书和现状先选相关性格、定阈值%，再顺取性格专用d100='+entry.pool.join(',')+
        '。≤阈值融入行动，未中收住，不改人设和成败。'+explicitTerms(ctx,facts)+
        '同条结算必填p，无取舍填0。通常1项，另有依据才在决定前加第二词和阈值。决定≤12字，原句3至24字。';
    return {line,example:freeExample,reason:'仅备骰 d100='+entry.pool.join('、')+' · 是否取用、人物和阈值由正文同次判断'+
        (prior?' · 附 #'+prior.origin+' 的选择供判断是否延续':'')};
}

// Extend the existing hidden record example, including the time-only
// template used by the independent action judge and settled floors.
export function withTraitRecord(base,token,hint){
    const start=base.lastIndexOf('<!--LR-'+token+' ');
    const end=start<0?-1:base.indexOf('-->',start);
    const close=end<0?-1:base.lastIndexOf('}',end);
    if(close>start && start>=0)return base.slice(0,close)+',"p":'+JSON.stringify(hint.example)+base.slice(close);
    return base+'\n在同一条结算 JSON 中加 "p":'+JSON.stringify(hint.example)+'。';
}

export function settleRpgTrait(ctx,pending,item){
    const {turn,report,log,facts}=pending,entry=turn.rpgTrait;
    if(!entry || entry.token!==turn.token || !entry.pool)return;
    pending.personality=null;
    const done=(outcome,status)=>{
        Object.assign(entry,{outcome,status,stage:'received'});
        Object.assign(report,{traitOutcome:outcome,traitStatus:status});
        log('性格结算 · '+status,['missing','invalid','held'].includes(outcome)?'notice':'info');
    };
    const index=ctx.chat.findLastIndex(m=>m?.is_user),player=ctx.chat[index];
    if(entry.signature!==stringHash(String(player?.mes??'').trim()))return;
    try{
        const fixed=entry.result,choice=readChoice(item,!!fixed);
        const prior=fixed?undefined:previousChoice(ctx,index);
        if(!fixed && prior?.key!==entry.context)throw Error('上楼所选回复已改变，未沿用旧分支');
        const carry=blocked=>{
            if(!prior)throw Error('没有可延续的上楼选择');
            report.traitLink=entry.carry=prior.key;
            const state='冷却 · 延续 #'+prior.origin+' '+prior.summary+'，未取新骰';
            return blocked?done('held',state+'。未核对到新转折，未接受重判，正文待核对'):done('continued',state);
        };
        if(!fixed && entry.carry && prior && entry.carry===prior.key)return carry(!choice.carry);
        if(choice.carry){
            if(fixed)throw Error('本楼已有独立检定，不能改为沿用上楼');
            return carry(false);
        }
        let result=fixed,proof={},change='';
        if(choice.skip || choice.missing){
            if(!fixed)return choice.skip?done('skipped','正文确认无新取舍，性格骰未取用'):
                done('missing','未收到本楼性格字段 p，无法确认是否检定');
            const prior=pending.continuedEvidence;
            if(pending.type==='continue' && prior?.quote && fixed.intent &&
                storyQuote(visibleBody(item?.body??pending.body),prior.quote))proof={intent:fixed.intent,quote:prior.quote};
        }else{
            if(!fixed){
                result=verifyChoice(ctx,facts,entry,choice);
                if(needsChange(prior,result)){
                    change=changeQuote(ctx,index,choice,item.body);
                    if(!change)return carry(true);
                }
            }
            // Full-format repeat receipts are tolerated, but cannot change
            // the original person, their probabilities, dice or decision.
            if(fixed && choice.facets){
                const repeated=verifyChoice(ctx,facts,entry,choice),items=fixed.check.items??[fixed.check];
                if(repeated.who!==fixed.who || repeated.check.items.length!==items.length ||
                    repeated.check.items.some((c,i)=>c.trait!==items[i].trait || c.rate!==items[i].rate))
                    throw Error('同楼人物、性格或阈值与已核对的检定不一致');
            }
            proof=evidence(item.body,choice,fixed?.intent);
        }
        const {who,check}=result;
        const corrected=(check.items??[check]).some(c=>c.proposed!==undefined);
        const row=personalityRecord(ctx,facts,{who,check,hint:'正文同次判定'});
        const quote=corrected?'':proof.quote??'';
        const cue=corrected?'回传阈值与已设值不符，已按设定复算，正文表现待确认':
            quote?'决定 · '+proof.intent:'未核对到本次正文摘录，表现待确认';
        Object.assign(row,{rpgEvidence:true,quote,cue});
        if(quote){
            result.intent=proof.intent;
            row.intent=proof.intent;
        }
        entry.result=result;
        pending.personality=row;
        done('checked',(change?'转折重判「'+change+'」 · ':'')+who+' · '+detail(check)+' · '+cue+(quote?' · 正文摘录「'+quote+'」':''));
    }catch(error){
        done('invalid','性格回执未通过核对 · '+String(error.message??'格式无效').slice(0,90));
    }
}
