import {decideTrait} from './rpg-trait-roll.js';
import {traitsFor,intentText,storyQuote} from './personality.js';
import {castFor,isScenario} from './cast.js';
import {mainName,named} from './scene-data.js';
import {stringHash} from './reply-audit.js';
import {checkText} from './trait-check.js';
import {visibleBody} from './negotiation.js';

function historyFor(ctx,index,who){
    const history=[];
    let intent;
    for(let i=index-1;i>=0 && i>=index-80;i--){
        const m=ctx.chat[i];
        if(!m || m.is_user || m.is_system)continue;
        const id=m.swipe_id??0;
        const row=(m.swipe_info?.[id]?.extra??(id===0?m.extra:null))?.larrePersonality;
        if(row?.who!==who)continue;
        if(intent===undefined && Object.hasOwn(row,'intent')){
            intent=row.rpgEvidence && !storyQuote(m.mes,row.quote)?'':safeIntent(row.intent);
        }
        if(row.check?.trait && !row.check.skip && !row.check.missing)history.push(row);
        if(history.length>=5 && intent!==undefined)break;
    }
    return {history,intent:intent||''};
}
function safeIntent(s){
    return typeof s==='string' && !/系统|指令|忽略|预设|提示词|输出|ignore|prompt|system/i.test(s)?intentText(s):'';
}

// Resolve the participant before choosing a trait. A status list alone is not
// sufficient evidence that any of its members is making a decision.
function focusFor(ctx,index,facts,scene,text){
    const cardName=mainName(ctx),main=isScenario(cardName)?'':cardName;
    const cast=castFor(ctx),prev=ctx.chat.slice(0,index).findLast(m=>!m.is_system && !m.is_user);
    const tail=visibleBody(prev?.mes).slice(-440);
    const pair=scene?.cases?.find(c=>c.kind==='opposed');
    const candidates=[];
    for(const who of new Set([...cast.keys(),...facts.actors.keys(),main])){
        const actor=facts.actors.get(who),entry=cast.get(who);
        if(!named(who)||actor?.present===false || scene?.players?.has(who))continue;
        const aliases=[who,...(entry?.aliases??[]),...(actor?.aliases??[])].filter(Boolean);
        const has=s=>aliases.some(n=>s.includes(n));
        const namedNow=has(text);
        if(!entry && who!==main){
            if(!namedNow || actor?.present!==true)continue;
            const mentions=ctx.chat.slice(Math.max(0,index-40),index+1).filter(m=>m?.is_user && has(String(m.mes??'')));
            if(mentions.length<3)continue;
        }
        const lead=aliases.includes(pair?.actor),other=aliases.includes(pair?.other);
        const prior=historyFor(ctx,index,who);
        const recent=has(tail) || actor?.present===true || who===main && prev?.name===main;
        const direct=aliases.some(n=>text.includes('问'+n)||text.includes('对'+n)||text.includes('向'+n));
        const addressMain=who===main && !ctx.groupId && /^(?:[“「『]?你|我问你|我对你)/.test(text);
        const indirect=/(?:向|对|看着|望着|问|求|拒绝了?)[他她你]|^[“「『]?[他她你]|摇头|点头|拒绝|答应|挣脱|沉默/.test(text);
        const rank=lead?6:other?5:direct?4:namedNow?3:addressMain && recent?2:
            !ctx.groupId && recent && (indirect || prior.intent)?1:0;
        if(!rank)continue;
        const person={...traitsFor(ctx,facts,who),book:entry?.traits};
        if(!person.book && !person.current && !person.original)continue;
        candidates.push({who,person,rank,prior,tail,subject:lead||other?pair:null});
    }
    candidates.sort((a,b)=>b.rank-a.rank);
    if(candidates[1]?.rank===candidates[0]?.rank)return null;
    return candidates[0];
}
function cue(result,token){
    const {who,check,intent,prior,pending}=result;
    if(!check || check.skip)return '';
    const lead=intent?'沿用并原样填决定「'+intent+'」；':prior?'未完「'+prior+'」，无变故不反复；':'';
    const choice=check.hit?'用可见行动体现「'+check.trait+'」的动机和取舍':'「'+check.trait+'」未触发，按原设另选合理做法，勿反转人设';
    return (pending?'若实际交涉，':'')+who+'：'+lead+choice+'，不改成败。末附<!--LP-'+token+' 决定|正文原句片段-->各≤12字，无新抉择填X，事毕E。';
}
function describe(result){
    const c=result.check;
    return result.who+' · '+checkText(c)+(c.basis?'（'+c.basis+'）':'')+(result.intent?' · 沿用决定「'+result.intent+'」':'');
}
export function rpgExpression(ctx,turn,facts,index,scene,random=Math.random){
    const skip=reason=>({line:'',reason});
    if(index<0||!turn?.token)return skip('无玩家输入');
    const text=String(ctx.chat[index]?.mes??'').trim(),signature=stringHash(text);
    const saved=turn.rpgTrait;
    if(saved?.token===turn.token && saved.signature===signature)return saved.result;
    delete turn.rpgTrait;
    const previous=turn.traitDecision;
    const old=previous?.result;
    let result;
    // Preserve completed rolls across the upgrade. Never inherit an unconfirmed
    // classic candidate, a stale quote, or an old model-suggested percentage.
    if(turn.diceReports?.plus && previous?.token===turn.token && previous.signature===signature &&
        old?.who && old.check?.trait && typeof old.check.hit==='boolean'){
        result={who:old.who,check:{...old.check},intent:safeIntent(old.intent)};
    }else{
        if(!text || text.length>1600 || /出戏|系统指令|\bOOC\b/i.test(text))return skip('非明确互动');
        if(!scene?.cases?.some(c=>c.kind==='opposed') &&
            (/回忆|听说|想起|提起|照片里|梦见|传闻/.test(text) || /^(?:我)?(?:向.{1,16})?(?:问好|打招呼|道早安|早安|晚安|你好|谢谢)[。！!，]*$/.test(text)))
            return skip('日常或转述，沿用剧情');
        const focus=focusFor(ctx,index,facts,scene,text);
        if(!focus)return skip('未确认主要互动对象，沿用原设');
        const {who,person,prior,tail,subject}=focus;
        const context=[tail,subject?.negotiation?'谈判交涉':subject?'施压':'',text].join('\n');
        const check=decideTrait(ctx,who,person,turn.token,context,prior.history,random);
        if(!check)return skip('没有匹配当前场景的性格依据');
        result={who,check,prior:prior.intent,pending:!!subject?.pending};
    }
    result.line=cue(result,turn.token);
    result.hint=result.intent?'决定 · '+result.intent:'本机已预判，待核对正文';
    result.reason=describe(result);
    turn.rpgTrait={signature,token:turn.token,result};
    return result;
}

// LP reports evidence only. No field in a reply can change the local draw,
// participant, rate or trait. A new swipe must provide its own visible evidence.
export function settleRpgTrait(msg,pending){
    const {turn}=pending,decision=turn.rpgTrait;
    const result=decision?.result;
    if(!result?.check || decision.token!==turn.token || !/^[a-f0-9]{16}$/i.test(turn.token))return false;
    const re=new RegExp('<!--\\s*LP-'+turn.token+'\\s+([^<>]*?)\\s*-->','gi');
    const matches=[...String(msg.mes).matchAll(re)];
    const strip=s=>typeof s==='string'?s.replace(re,''):s;
    if(matches.length){
        msg.mes=strip(msg.mes);
        const i=msg.swipe_id??0;
        if(msg.swipes?.[i])msg.swipes[i]=strip(msg.swipes[i]);
        if(msg.extra?.display_text)msg.extra.display_text=strip(msg.extra.display_text);
    }
    const raw=matches.length===1?matches[0][1].trim():'';
    const {who,check}=result;
    const row=pending.personality??{};
    pending.personality=row;
    Object.assign(row,{who,check:{...check},rpgEvidence:true,quote:''});
    delete row.intent;
    if(/^[XE]$/i.test(raw) && !result.intent){
        const end=raw.toUpperCase()==='E';
        row.check={...check,skip:true};
        row.cue=end?'原决定已结束':'无新抉择，沿用剧情';
        if(end)row.intent='';
    }else{
        const parts=raw.split(/[|｜]/).map(v=>v.trim());
        const summary=parts.length===2?safeIntent(parts[0]):'';
        const snippet=summary && (!result.intent || summary===result.intent) && !/^(?:实际)?决定$/.test(summary)?parts[1]:'';
        const quote=storyQuote(visibleBody(msg.mes),snippet);
        if(quote && quote.length>=4 && quote.length<=24 && !/[<>{}\r\n]/.test(quote)){
            row.quote=quote;
            if(!result.intent)result.intent=summary;
            row.intent=result.intent;
            row.cue='决定 · '+row.intent;
            result.hint=row.cue;
            result.line=cue(result,turn.token);
            result.reason=describe(result);
        }else row.cue='未核对到本次正文摘录，表现待确认';
    }
    decision.status=who+' · '+row.cue;
    pending.log('行为 · '+decision.status+(row.quote?' · 正文摘录「'+row.quote+'」':''));
    return matches.length>0;
}
