import {checkTrait,checkText} from './trait-check.js';
import {traitsFor} from './personality.js';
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
                const brief=[...new Set([person.book,person.current].filter(Boolean))].join('；').replace(/[<>{}\s]/g,' ').slice(0,64);
                return {who,check,subject:who+'「'+brief+'」'};
            }).filter(o=>o.check);
            if(options.length){
                const list=options.map((o,i)=>(i+1)+'.'+o.subject+(o.check.rate===null?'':'固定'+o.check.rate+'%')).join(' ');
                const roll=options[0].check.roll;
                const line=list+'。只选本楼实际互动且需性格判定的一人，状态栏不代表在场。依原设和情境先定阈值N(0-100)，骰点'+roll+'≤N才用具体言行体现，不改成败。末附<!--LP-'+turn.token+' 序号:N-->，填数字，无关或不明填X替代序号:N，不显示判词。';
                return {options,line,reason:'待正文确认互动对象 · '+options.map(o=>o.who).join('、')};
            }
        }
    }
    if(candidates.length!==1 || !candidates[0].eligible)return skip('无明确主要互动对象');
    const who=candidates[0].who;
    const person={...traitsFor(ctx,facts,who),book:book.get(who)?.traits};
    const check=checkTrait(ctx,who,person,turn.token);
    if(!check)return {...skip('未读取到主要性格'),who};
    const raw=[...new Set([person.book,person.current,person.original].filter(v=>v?.trim()))];
    const ref=raw.map(v=>v.replace(/[<>{}\s]+/g,' ').trim()).map(v=>v.length>160?v.slice(0,159)+'…':v).join('；').slice(0,220);
    const subject=who+'「'+(ref||'详见原设')+'」';
    if(check.rate!==null)return fixed(check,subject);
    const line=subject+'：据世界书、现状和本楼情境先定表现阈值N(0-100整数，适用原设概率优先，勿按骰点倒推)，无关或依据不足用X。仅当骰点'+check.roll+'不大于N时才以具体言行突出原性格，不改成败。回复末独立附<!--LP-'+turn.token+' N-->，N换数字或X，不写入正文。';
    return {who,check,subject,hint:'按原设与场景判定',line,reason:who+' · '+checkText(check)};
}

// Lock only recognised checks; the token changes on an explicit reroll.
export function floorExpression(ctx,turn,facts,index){
    const result=expression(ctx,turn,facts,index);
    if(result!==turn.traitDecision?.result && (result.check || result.options))turn.traitDecision={adaptive:true,token:turn.token,signature:stringHash(String(ctx.chat[index].mes??'').trim()),result};
    return result;
}

function fixed(check,subject){
    const who=check.who;
    const hint=check.skip?'沿用原设':check.hit?'情境合适时突出原设行为':'自然延续原设，不额外强调';
    const line=check.hit?subject+'：仅当场景相关，依原设自然体现一处具体言行，不造事、不改成败、不显示判词。':'';
    return {who,check,hint,line,reason:who+' · '+checkText(check)+' · '+hint};
}

// Keep the optional personality receipt independent of the existing accounting format.
export function settleTrait(msg,pending){
    const {turn,personality:row}=pending;
    const choices=turn.traitDecision?.token===turn.token && turn.traitDecision.result?.options;
    if((!choices && (row?.check?.skip || row?.check?.rate!==null)) || !/^[a-f0-9]{16}$/i.test(turn.token))return false;
    const pattern=new RegExp('<!--\\s*LP-'+turn.token+'\\s+([^<>]*?)\\s*-->','gi');
    const matches=[...String(msg.mes).matchAll(pattern)];
    const strip=v=>typeof v==='string'?v.replace(pattern,''):v;
    if(matches.length){
        msg.mes=strip(msg.mes);
        const i=msg.swipe_id??0;
        if(msg.swipes?.[i])msg.swipes[i]=strip(msg.swipes[i]);
        if(msg.extra?.display_text)msg.extra.display_text=strip(msg.extra.display_text);
    }
    const value=matches.length===1?matches[0][1].trim().normalize('NFKC').toUpperCase():'';
    if(choices){
        const decision=turn.traitDecision;
        const match=value.match(/^([1-3])\s*:\s*(100|[1-9]?\d)%?$/);
        const chosen=match && choices[Number(match[1])-1];
        pending.personality=null;
        if(!chosen){
            const reason=value==='X'?'正文确认本楼无需性格检定':'未收到有效的人物编号和阈值，无法核对';
            if(value==='X')decision.result={line:'',reason};
            decision.status=reason;
            pending.log('性格 · '+reason);
            return matches.length>0;
        }
        const {who,subject,check}=chosen;
        const rate=check.rate??Number(match[2]);
        const result=fixed({...check,rate,hit:check.roll<=rate},subject);
        decision.result=result;
        decision.status='已判定 '+who;
        pending.personality={who,check:result.check,cue:result.hint};
        pending.log('性格 · '+result.reason);
        return true;
    }
    const skip=value==='X';
    if(!skip && !/^(?:100|[1-9]?\d)%?$/.test(value)){
        row.check.missing=true;row.cue='保留本楼骰点';
    }else{
        const rate=skip?null:parseInt(value,10);
        const check={...row.check,skip,rate,source:'随剧情',hit:skip?null:row.check.roll<=rate};
        const decision=turn.traitDecision;
        const result=fixed(check,decision.result.subject);
        decision.result=result;
        row.check={...check};row.cue=result.hint;
    }
    pending.log('性格 · '+row.who+' · '+checkText(row.check));
    return matches.length>0;
}
