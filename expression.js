import {checkTrait,checkText} from './trait-check.js';
import {traitsFor,lastIntent,intentText,storyQuote} from './personality.js';
import {stringHash} from './reply-audit.js';
import {castFor,isScenario} from './cast.js';
import {mainName,named} from './scene-data.js';

// No state mutation, extra model calls or new response format. The saved
// floor token supplies a stable independent draw without consuming action dice.
const indirect=/回忆|回想|听说|据说|提起|谈起|提到|梦见|想起|传闻|信中|信里|照片|不在场|离场|已经离开|走远|转场|镜头切换|独自|电话|短信|远在/;
const mechanics=/战斗|出招|攻击|偷袭|伤害|检定|判定|掷骰|骰子|系统指令|出戏|OOC/i;
function addressed(s,names){
    return names.some(n=>n && s.includes(n) && !indirect.test(s));
}
function plan(ctx,index,turn,options,multi){
    const list=options.map(({who,subject,check},i)=>{
        const prior=lastIntent(ctx,index,who);
        return (multi?(i+1)+'.':'')+subject+(check.rate===null?'':'定'+check.rate+'%')+(prior?'〔未完：'+prior+'〕':'');
    }).join(' ');
    const format=multi?'序号:N':'N';
    const line=list+'。'+(multi?'限互动一人。':'')+'日常跳过，旧事延续勿复演。新抉择或变故先选一项相关性格原词，按关系情境定N(0-100)，重复降权。骰'+options[0].check.roll+'≤N正文须用独特言行体现该动机，若换谁都一样就改写做法；否则取另一合理反应。不改成败。末附<!--LP-'+turn.token+' '+format+'|决定|原词|正文原句片段-->各≤12字，无关填X，事毕填'+(multi?'序号:':'')+'E。';
    if(multi)return {options,line,reason:'待正文确认互动对象 · '+options.map(o=>o.who).join('、')};
    const item=options[0];
    return {...item,line,hint:'等待本楼选择',reason:item.who+' · 等待正文确认有无新抉择'};
}
export function expression(ctx,turn,facts,index){
    const skip=reason=>({line:'',reason});
    if(index<0 || !turn?.token)return skip('无玩家输入');
    const text=String(ctx.chat[index]?.mes??'').trim();
    if(!text || indirect.test(text) || mechanics.test(text) || text.length>1200)return skip('非明确对话');
    const signature=stringHash(text);
    if(turn.traitDecision?.adaptive===true && turn.traitDecision.signature===signature && turn.traitDecision.token===turn.token)return turn.traitDecision.result;
    const main=isScenario(mainName(ctx))?'':mainName(ctx);
    const candidates=[];
    const book=castFor(ctx);
    for(const [who,a] of book){
        if(who===main || !named(who) || facts.actors.get(who)?.present===false)continue;
        if(addressed(text,[who,...a.aliases]))candidates.push({who,eligible:true});
    }
    for(const [who,a] of facts.actors){
        if(candidates.some(c=>c.who===who))continue;
        if(!named(who) || who===main || a.present!==true || !addressed(text,[who,...a.aliases]))continue;
        let hits=0,turns=0;
        for(let i=index;i>=0 && turns<20;i--){
            const m=ctx.chat[i];if(!m?.is_user)continue;
            turns++;
            if(addressed(String(m.mes??''),[who,...a.aliases]))hits++;
        }
        candidates.push({who,eligible:hits>=3});
    }
    const lead=facts.actors.get(main);
    if(named(main) && lead?.present!==false && addressed(text,[main,...(lead?.aliases??[])]))
        candidates.push({who:main,eligible:true});
    // Resolve a pronoun only within a single unambiguous, immediately preceding scene.
    if(!candidates.length && !ctx.groupId && /(?:向|对|看着|望着|问|求|拒绝了?)[他她你]|^[“「『]?[他她你]/.test(text)){
        const prior=ctx.chat.slice(0,index).findLast(m=>!m.is_system);
        const tail=prior && !prior.is_user?String(prior.mes??'').split(/<status_panel\b/i)[0].slice(-360):'';
        const active=new Set();
        for(const [who,a] of book){
            if(named(who) && facts.actors.get(who)?.present!==false && addressed(tail,[who,...a.aliases]))active.add(who);
        }
        if(named(main) && lead?.present!==false && addressed(tail,[main,...(lead?.aliases??[])]))active.add(main);
        if(active.size===1 && ![...facts.actors].some(([n,a])=>!active.has(n) && (a.present===true || text.includes(n) || tail.includes(n))))
            candidates.push({who:[...active][0],eligible:true});
    }
    if(!candidates.length && named(main) && lead?.present!==false && !ctx.groupId &&
       /^(?:[“「『]?你|我问你|我对你)/.test(text) &&
       ![...facts.actors].some(([n,a])=>n!==main && (a.present===true || text.includes(n)))){
        const prior=ctx.chat.slice(0,index).findLast(m=>!m.is_user && !m.is_system);
        if(lead?.present===true || prior?.name===main && !indirect.test(String(prior.mes??'').slice(-120)))
            candidates.push({who:main,eligible:true});
    }
    if(!candidates.length && !ctx.groupId && named(main) && lead?.present!==false && lastIntent(ctx,index,main) &&
        ![...facts.actors].some(([n,a])=>n!==main && (a.present===true || text.includes(n)))){
        const prev=ctx.chat.slice(0,index).findLast(m=>!m.is_system);
        if(prev && !prev.is_user && prev.name===main && !indirect.test(String(prev.mes??'').slice(-160)))
            candidates.push({who:main,eligible:true});
    }
    if(!candidates.length && !ctx.groupId){
        const prior=ctx.chat.slice(0,index).findLast(m=>!m.is_system);
        const raw=prior && !prior.is_user?String(prior.mes??''):'';
        const body=raw.match(/<content\b[^>]*>([\s\S]*?)<\/content>/i)?.[1]??raw.split(/<status_panel\b/i)[0].replace(/<story_prep>[\s\S]*?<\/story_prep>/gi,'');
        const panel=raw.match(/<status_panel\b[^>]*>([\s\S]*?)<\/status_panel>/i)?.[1]??'';
        const pool=[];
        for(const [who,a] of book){
            const actor=facts.actors.get(who);
            if(!named(who)||actor?.present===false)continue;
            const names=[who,...a.aliases,...(actor?.aliases??[])].filter(Boolean);
            if(names.some(n=>body.includes(n)) || actor?.present===true || names.some(n=>panel.includes(n)))pool.push(who);
        }
        if(pool.length>3)return skip('候选人物过多，未能确认本楼互动对象');
        if(pool.length && (panel || pool.length===1)){
            const options=pool.map(who=>{
                const person={...traitsFor(ctx,facts,who),book:book.get(who).traits};
                const check=checkTrait(ctx,who,person,turn.token);
                const brief=[...new Set([person.book,person.current].filter(Boolean))].map(v=>v.slice(0,person.current?22:40)).join('；').replace(/[<>{}\s]/g,' ');
                return {who,check,subject:who+'「'+brief+'」'};
            }).filter(o=>o.check);
            if(options.length){
                return plan(ctx,index,turn,options,true);
            }
        }
    }
    if(candidates.length!==1 || !candidates[0].eligible)return skip('无明确主要互动对象');
    const who=candidates[0].who;
    const person={...traitsFor(ctx,facts,who),book:book.get(who)?.traits};
    const check=checkTrait(ctx,who,person,turn.token);
    if(!check)return {...skip('未读取到主要性格'),who};
    const raw=[...new Set([person.book,person.current,person.original].filter(v=>v?.trim()))];
    const ref=raw.map(v=>v.replace(/[<>{}\s]+/g,' ').trim().slice(0,Math.floor(96/raw.length))).join('；');
    const subject=who+'「'+(ref||'详见原设')+'」';
    return plan(ctx,index,turn,[{who,check,subject}],false);
}

// Lock only recognised checks; the token changes on an explicit reroll.
export function floorExpression(ctx,turn,facts,index){
    const result=expression(ctx,turn,facts,index);
    if(result!==turn.traitDecision?.result && (result.check || result.options))turn.traitDecision={adaptive:true,token:turn.token,signature:stringHash(String(ctx.chat[index].mes??'').trim()),result};
    return result;
}

// Keep the optional personality receipt independent of the existing accounting format.
export function settleTrait(msg,pending){
    const {turn,personality:row}=pending;
    const decision=turn.traitDecision, request=decision?.result;
    if(!decision || decision.token!==turn.token || !request?.line?.includes('<!--LP-'+turn.token+' ') || !/^[a-f0-9]{16}$/i.test(turn.token))return false;
    const choices=request.options;
    const pattern=new RegExp('<!--\\s*LP-'+turn.token+'\\s+([^<>]*?)\\s*-->','gi');
    const matches=[...String(msg.mes).matchAll(pattern)];
    const strip=v=>typeof v==='string'?v.replace(pattern,''):v;
    if(matches.length){
        msg.mes=strip(msg.mes);
        const i=msg.swipe_id??0;
        if(msg.swipes?.[i])msg.swipes[i]=strip(msg.swipes[i]);
        if(msg.extra?.display_text)msg.extra.display_text=strip(msg.extra.display_text);
    }
    const value=matches.length===1?matches[0][1].trim().normalize('NFKC'):'';
    const match=value.match(/^(?:([1-3])\s*:\s*)?((?:100|[1-9]?\d)%?|X|E)(?:\s*\|\s*(.+))?$/i);
    const code=match?.[2]?.toUpperCase();
    const skip=code==='X',ended=code==='E';
    const actor=choices?choices[Number(match?.[1])-1]:request;
    if(choices)pending.personality=null;
    if(!match || (!choices && match[1]) || (!actor && !(skip && !match[1]))){
        decision.status='未收到有效的行为选择，无法核对，保留原决定';
        if(!choices && row){row.check={...row.check,rate:null,hit:null,missing:true};row.cue='保留原决定';}
    }else if(!actor){
        decision.status='本楼无需新判定，沿用剧情';
        decision.result={line:'',reason:decision.status};
    }else{
        const {who,check:base}=actor;
        const rate=skip||ended?null:base.rate??parseInt(code,10);
        const check={...base,skip:skip||ended,rate,hit:rate===null?null:base.roll<=rate};
        const [summary,word,quote]=String(match[3]??'').split('|').map(v=>v.trim());
        const intent=rate===null || /^(?:实际)?决定$/.test(summary)?'':intentText(summary);
        const part=intentText(word);
        const source=actor.subject?.slice(who.length+1,-1)??'';
        if(rate!==null && part && !/[、，；]/.test(part) && source.includes(part))check.trait=part;
        const evidence=check.trait && quote && quote.length>=4 && quote.length<=24 && !/[<>{}]/.test(quote) ? quote : '';
        const hint=ended?'原决定已结束':skip?'无新抉择，沿用剧情':intent?'决定 · '+intent:'未收到有效决定摘要，保留原决定';
        const focus=check.hit && check.trait?'以具体言行体现「'+check.trait+'」的动机。':'';
        const line=intent||focus?who+'本楼'+(intent?'沿用「'+intent+'」。':'')+focus+'不重复表演，不改成败。':'';
        const result={who,check,line,hint,reason:who+' · '+checkText(check)+' · '+hint};
        if(intent||ended)result.intent=intent;
        decision.result=result;
        decision.status=who+' · '+hint;
        pending.personality=Object.assign(choices?{}:row??{},{who,check,cue:hint});
        if(intent||ended)pending.personality.intent=intent;
        if(evidence)pending.personality.quote=storyQuote(msg.mes,evidence);
        if(check.hit && check.trait)decision.result.reason+=pending.personality.quote?' · 正文摘录「'+pending.personality.quote+'」':' · 未核对到正文摘录';
    }
    pending.log('行为 · '+(decision.result===request?decision.status:decision.result.reason));
    return matches.length>0;
}

