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
    if(turn.traitDecision?.primary===true && turn.traitDecision.signature===signature && turn.traitDecision.token===turn.token)return turn.traitDecision.result;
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
        const tail=prior && !prior.is_user?String(prior.mes??'').slice(-360):'';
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
    if(candidates.length!==1 || !candidates[0].eligible)return skip('无明确主要互动对象');
    const who=candidates[0].who;
    const person={...traitsFor(ctx,facts,who),book:book.get(who)?.traits};
    const check=checkTrait(ctx,who,person,turn.token);
    if(!check)return {...skip('未读取到主要性格'),who};
    const hint=check.hit?'情境合适时突出原设行为':'自然延续原设，不额外强调';
    const primary=[person.current,person.book,person.original].find(v=>v?.trim()).trim().replace(/\s+/g,' ');
    const ref=primary.length<=120 && !/[<>{}]/.test(primary)?'「'+primary+'」':'（沿用原卡和当前设定）';
    const line=check.hit?who+'：仅当场景相关，从原有主要性格'+ref+'中自然体现一处具体言行，遵守原有条件和人物变化；不造事、不改成败、不显示判词。':'';
    return {who,check,hint,line,reason:who+' · '+checkText(check)+' · '+hint};
}

// Lock only recognised checks; the token changes on an explicit reroll.
export function floorExpression(ctx,turn,facts,index){
    const result=expression(ctx,turn,facts,index);
    if(result.check)turn.traitDecision={primary:true,token:turn.token,signature:stringHash(String(ctx.chat[index].mes??'').trim()),result};
    return result;
}
