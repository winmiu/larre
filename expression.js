import {castFor,isScenario} from './cast.js';
import {mainName,named} from './scene-data.js';

// No state mutation, extra model calls or new response format. The saved
// floor token supplies a stable independent draw without consuming action dice.
const direct=/问|说|答|笑|劝|哄|解释|安慰|道歉|质问|表白|告白|承诺|挽留|拒绝|安抚|喜欢|吃醋|在意|赌气|信任|[“「『？?]/;
const indirect=/回忆|回想|听说|据说|提起|谈起|提到|梦见|想起|传闻|信中|信里|照片|不在场|离场|已经离开|走远|转场|镜头切换|独自|电话|短信|远在/;
const mechanics=/战斗|出招|攻击|偷袭|伤害|检定|判定|掷骰|骰子|系统指令|出戏|OOC/i;
const options=[
    '可换一种符合原设的措辞，避开上次的套话',
    '可用符合原设的细小动作代替一句解释',
    '可让语气或停顿体现原有态度',
    '可借眼前细节回应，避免复述设定'
];
function addressed(s,names){
    return names.some(n=>s.includes(n) && !indirect.test(s) &&
        (['问','对','向','看着','望着','叫住','喊住','抱住','安慰'].some(v=>s.includes(v+n)) ||
         s.includes(n+'，') || s.includes(n+',') || s.includes(n+'：')));
}
export function expression(ctx,turn,facts,index){
    const skip=reason=>({line:'',reason});
    if(index<0 || !turn?.token)return skip('无玩家输入');
    const text=String(ctx.chat[index]?.mes??'').trim();
    if(!direct.test(text) || indirect.test(text) || mechanics.test(text) || text.length>1200)return skip('非明确对话');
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
    if(!candidates.length && named(main) && lead?.present!==false && !ctx.groupId &&
       /^(?:[“「『]?你|我问你|我对你)/.test(text) &&
       ![...facts.actors].some(([n,a])=>n!==main && (a.present===true || text.includes(n)))){
        const prior=ctx.chat.slice(0,index).findLast(m=>!m.is_user && !m.is_system);
        if(lead?.present===true || prior?.name===main && !indirect.test(String(prior.mes??'').slice(-120)))
            candidates.push({who:main,eligible:true});
    }
    if(candidates.length!==1 || !candidates[0].eligible)return skip('无明确主要互动对象');
    const who=candidates[0].who;
    const seed=String(turn.token);
    const roll=parseInt(seed.slice(-8),16)%100;
    if(!Number.isFinite(roll) || roll>=32)return {...skip('沿用原卡表达'),who};
    const slot=parseInt(seed.slice(0,8),16)%options.length;
    if(!options[slot])return skip('沿用原卡表达');
    const card=ctx.characters?.[ctx.characterId];
    const traits=(who===main?String(card?.data?.personality??card?.personality??''):'') || book.get(who)?.traits || '';
    // Only restrict the choice when explicit card traits warrant it.
    let hint=/寡言|沉默|惜字如金/.test(traits) && slot===0?options[1]:options[slot];
    if(/深情|专一|前任|爱我|喜欢我|承诺|唯一|其他女人|其他男人/.test(text))
        hint+='，别把当下情绪写成新承诺';
    return {who,hint,line:who+'：'+hint+'；不改动机、关系和结果，冲突则略。',reason:who+' · '+hint};
}
