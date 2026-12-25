import {decideTrait} from './rpg-trait-roll.js';
import {traitsFor,intentText,storyQuote} from './personality.js';
import {castFor,isScenario,localNames,acuRoster} from './cast.js';
import {mainName,named} from './scene-data.js';
import {stringHash} from './reply-audit.js';
import {checkText} from './trait-check.js';
import {visibleBody} from './negotiation.js';

function historyFor(ctx,index,who){
    const history=[];
    let intent,previousHits=[],first=true;
    for(let i=index-1;i>=0 && i>=index-80;i--){
        const m=ctx.chat[i];
        if(!m || m.is_user || m.is_system)continue;
        const id=m.swipe_id??0;
        const branch=m.swipe_info?.[id]?.extra;
        const row=(branch??(id===0 && !(m.swipes?.length>1 || m.swipe_info?.length>1)?m.extra:null))?.larrePersonality;
        const verified=row?.who===who && row.rpgEvidence && !!storyQuote(visibleBody(m.mes),row.quote);
        if(first){
            if(verified && row.check && !row.check.skip && !row.check.missing){
                intent=safeIntent(row.intent);
                previousHits=hits(row.check).map(item=>item.trait);
            }
            first=false;
        }
        if(verified && row.check?.trait && !row.check.skip && !row.check.missing &&
            (row.check.items??[row.check]).some(c=>c.hit))history.push(row);
        if(history.length>=5 && intent!==undefined)break;
    }
    return {history,intent:intent||'',previousHits};
}
function safeIntent(s){
    return typeof s==='string' && !/系统|指令|忽略|预设|提示词|输出|ignore|prompt|system/i.test(s)?intentText(s):'';
}

// Resolve the participant before choosing a trait. A status list alone is not
// sufficient evidence that any of its members is making a decision.
function roster(msg){
    const panel=String(msg?.mes??'').match(/<status_panel\b[^>]*>([\s\S]*?)<\/status_panel>/i)?.[1];
    const list=panel?.split(/(?:当前|本场)(?:交互|互动|在场)(?:NPC|人物|角色)列表[^\n]*/i)?.[1];
    return new Set([...list?.matchAll(/^\s*\[([^|\]\r\n]{1,32})\|/gm)??[]].map(m=>m[1].trim()));
}
export function traitSources(ctx,index){
    const cast=castFor(ctx),acu=acuRoster(cast);
    const last=ctx.chat.slice(0,index).findLast(m=>!m.is_user&&!m.is_system);
    const active=roster(last);
    return ['世界书性格 '+cast.size+' 人',acu?.size?'ACU 在场 '+[...acu.values()].filter(Boolean).length+' 人':'',
        active.size?'上楼交互名单 '+active.size+' 人':''].filter(Boolean).join(' · ');
}
function focusFor(ctx,index,facts,scene,text){
    const cardName=mainName(ctx),main=isScenario(cardName)?'':cardName;
    const cast=castFor(ctx),prev=ctx.chat.slice(0,index).findLast(m=>!m.is_system && !m.is_user);
    const body=visibleBody(prev?.mes),tail=body.slice(-440),listed=roster(prev),acu=acuRoster(cast);
    const reply=/[你您]|(?:向|对|望着|看着|问|求|拒绝了?|看了|推开|避开|拦住)[他她](?!们)|^[“「『]?[他她](?!们)|摇摇?头|点点?头|拒绝|答应|挣脱|回应|反问|质问|追问|抗议|求情|请求|恳求|求饶|提出条件|谈判|交涉|不同意|不答应|不愿意|能否|可不可以|能不能|[“「『"](?:不去|不要|不行|不许|别|请|放开|让开|住手|够了)/.test(text);
    const target=text.match(/(?:我)?(?:问|向|对|看着|望着)([\p{L}]{2,12}?)(?:[，,：:“「]|说|问道)/u)?.[1]
        ??text.match(/([\p{L}]{1,4}(?:医生|先生|小姐|老师|店员|警官|老板|大夫|队长))(?:来|到|在|[，,：:])/u)?.[1];
    const continuation=/继续|接着|刚才|此事|这件事|怎么办|刚刚|上一个|先前|还是|再问|追问|接下来|方才/.test(text) && !/转场|换个话题|另一个|次日|翌日|[天年月]后/.test(text);
    const pair=scene?.cases?.find(c=>c.kind==='opposed');
    const candidates=[];
    for(const who of new Set([...cast.keys(),...facts.actors.keys(),main])){
        const actor=facts.actors.get(who),entry=cast.get(who);
        if(!named(who)||actor?.present===false || scene?.players?.has(who))continue;
        const aliases=[who,...(entry?.aliases??[]),...(actor?.aliases??[]),...localNames(entry)].filter(Boolean);
        const has=s=>aliases.some(n=>s.includes(n));
        const namedNow=has(text);
        if(!entry && who!==main){
            if(!namedNow || actor?.present!==true)continue;
            const mentions=ctx.chat.slice(Math.max(0,index-40),index+1).filter(m=>m?.is_user && has(String(m.mes??'')));
            if(mentions.length<3)continue;
        }
        const lead=aliases.includes(pair?.actor),other=aliases.includes(pair?.other);
        const recent=has(tail) || actor?.present===true || who===main && prev?.name===main;
        const direct=aliases.some(n=>text.includes('问'+n)||text.includes('对'+n)||text.includes('向'+n));
        const addressMain=who===main && !ctx.groupId && /^(?:[“「『]?你|我问你|我对你)/.test(text);
        const onList=aliases.some(n=>listed.has(n));
        const here=actor?.present??(listed.size?onList:aliases.map(n=>acu?.get(n)).find(v=>v!=null));
        const engaged=here!==false && (recent || (here && has(body)));
        const elsewhere=target && !/^(他|她|你|您|对方)/.test(target) && !has(target);
        if(!direct && !lead && !other && !namedNow && !addressMain && !(engaged && (reply||continuation)))continue;
        const prior=historyFor(ctx,index,who);
        if(!continuation)prior.intent='';
        const rank=direct?7:lead?6:other?5:namedNow?3:addressMain && recent?2:
            !ctx.groupId && !elsewhere && engaged && (reply || prior.intent)?1:0;
        if(!rank)continue;
        const person={...traitsFor(ctx,facts,who),book:entry?.traits};
        if(!person.book && !person.current && !person.original)continue;
        candidates.push({who,person,rank,prior,tail,subject:lead||other?pair:null,
            basis:lead||other?'本楼对抗':namedNow?'本楼点名':actor?.present?'MVU 在场':onList?'上楼正文与交互名单':here?'上楼正文与 ACU':'上楼互动'});
    }
    candidates.sort((a,b)=>b.rank-a.rank);
    if(candidates[1]?.rank===candidates[0]?.rank)return null;
    return candidates[0];
}
const hits=check=>(check.items??[check]).filter(item=>item.hit);
function cue(result,token){
    const {who,check,intent,prior,pending}=result;
    if(!check || check.skip)return '';
    const chosen=hits(check);
    const quiet=(check.items??[check]).filter(c=>!c.hit).map(c=>
        c.trait.replace(/^(极度|极其|非常|格外|一贯|总是|始终|经常|通常|偶尔)(?=.{2})/,''));
    const lead=intent?'沿用并原样填决定「'+intent+'」':prior?'前情「'+prior+'」':'';
    const choice=[lead,chosen.length && '本次取舍体现「'+chosen[0].trait+'」',
        chosen.length>1 && '兼顾「'+chosen[1].trait+'」，合为一个反应',
        quiet.length && '本次不以「'+quiet.join('、')+'」主导，也不换手段强行表现',
        '守原有动机和底线，不反转人设或改成败'].filter(Boolean).join('，');
    return (pending?'若实际交涉，':'')+who+'：'+choice+'。末附<!--LP-'+token+' 决定|本人行为原句-->各≤12字，无新抉择X，事毕E。';
}
function describe(result){
    const c=result.check;
    const lines=(c.items??[c]).map(item=>checkText(item)+(item.basis?'（'+item.basis+'）':''));
    return result.who+' · '+lines.join(' / ')+
        (result.intent?' · 沿用决定「'+result.intent+'」':'');
}
export function rpgExpression(ctx,turn,facts,index,scene,random=Math.random){
    if(index<0||!turn?.token)return {line:'',reason:'无玩家输入'};
    const text=String(ctx.chat[index]?.mes??'').trim(),signature=stringHash(text);
    const skipped=turn.rpgTraitSkip;
    if(skipped?.locked && skipped.token===turn.token && skipped.signature===signature)
        return {line:'',reason:skipped.reason};
    delete turn.rpgTraitSkip;
    const skip=reason=>{
        turn.rpgTraitSkip={token:turn.token,signature,reason,locked:true};
        return {line:'',reason};
    };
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
        const {who,person,prior,tail,subject,basis}=focus;
        // A name in the narration is not by itself a decision. A brief reply
        // may refer back to a condition set up in the preceding exchange.
        const directChoice=!!subject || /[?？]|请教|请求|求助|发问|(?:我|想|再|追|敢|质|询|反|试)问|抉择|决定|答应|拒绝|挣脱|阻拦|质疑|要求|提议|交涉|谈判|求情|不去|不同意|不愿|怎么办|能否|愿不愿|要不要|选哪个/.test(text);
        const response=text.length<90 && /^(?:[「“『"]|我(?:答|问|摇|点|追问|拒绝|回答))/.test(text) &&
            !/并未|没有|不是|转场|换个话题|次日|翌日/.test(text);
        const context={text,directChoice,related:response?tail.slice(-160):''};
        const check=decideTrait(ctx,who,person,turn.token,context,prior.history,random);
        if(!check)return skip('没有匹配当前场景的性格依据');
        // A prior decision may combine several motives. Do not reintroduce it
        // through another hit when one of the original motives drops out.
        const active=new Set(hits(check).map(item=>item.trait));
        const carry=prior.previousHits.length && prior.previousHits.every(trait=>active.has(trait));
        result={who,check,prior:carry?prior.intent:'',pending:!!subject?.pending,focus:basis};
    }
    result.line=cue(result,turn.token);
    result.hint=result.intent?'决定 · '+result.intent:'本机已预判，待核对正文';
    result.reason=[result.focus,describe(result)].filter(Boolean).join(' · ');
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
