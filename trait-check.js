// Local, independent thresholds. A scene selects one applicable trait before the roll.
const rules=[
    ['施虐',/施虐狂|施虐倾向|施虐|以折磨他人为乐/,70,/惩罚|处置|惩戒|求饶|折磨|施虐|发落|责罚|受罚|惩治/,'让他人难堪或受挫并从中取乐'],
    ['控制欲',/控制欲|掌控欲|控制狂|支配欲/,65,/拒绝|反抗|不听|擅自|自主|命令|服从|违抗|管束|要走|离开|做主/,'试图掌握决定权或给对方设条件'],
    ['伪善',/伪善|虚伪|表里不一/,60,/旁人|众人|当众|求助|揭穿|质疑|善意|真面目|声誉|施舍|帮忙/,'以体面善意的举动掩饰自身目的'],
    ['多情',/多情|风流|花心|不专一/,70,/喜欢我|爱我|前任|情人|表白|告白|调情|暧昧|专一|唯一|情话|承诺/,'表现对亲近的享受，保留原有感情，不突然承诺专一'],
    ['占有欲',/占有欲|独占欲|善妒/,65,/吃醋|情敌|约会|别人|另一个|第三者|暧昧/,'用行动表现介意或争取关注'],
    ['自利',/自私|利己|自利/,60,/利益|报酬|放弃|代价|牺牲|分配|分成|让利/,'优先保全自身利益'],
    ['守信',/守信|重诺|信守承诺/,70,/承诺|约定|兑现|答应过|履约|失约/,'采取实际行动兑现已有约定'],
    ['谨慎',/谨慎|警惕|多疑/,65,/可疑|陌生|陷阱|风险|邀请|交易|秘密|试探|怀疑/,'先核实风险再表态'],
    ['冲动',/冲动|急躁|鲁莽/,60,/激怒|挑衅|冒犯|争吵|羞辱|争执/,'未等权衡完便作出反应'],
    ['仁慈',/仁慈|善良|心软|富有同情心/,65,/求饶|求助|受伤|求救|乞求|宽恕|饶恕/,'采取照顾或宽待对方的行动'],
    ['记仇',/记仇|睚眦必报|报复心/,65,/旧账|仇人|报复|背叛|道歉|原谅/,'让旧怨影响眼前的选择'],
    ['寡言',/寡言|沉默寡言|惜字如金/,70,/问|答|谈谈|解释|[？?]/,'用简短回应或动作代替长篇解释'],
    ['风趣',/风趣|幽默|能言善辩/,55,/问|笑|尴尬|调侃|玩笑|[？?]/,'用贴合场合的玩笑回应']
];
const rateKey=(who,name)=>JSON.stringify([who,name]);
export function setRate(ctx,who,name,value){
    if(!ctx.chatMetadata || !rules.some(r=>r[0]===name))return false;
    if(value!==null && (!Number.isInteger(value)||value<0||value>100))return false;
    const rates=ctx.chatMetadata.larreTraitRates??={};
    if(value===null)delete rates[rateKey(who,name)];
    else rates[rateKey(who,name)]=value;
    ctx.saveMetadataDebounced?.();
    return true;
}
export function traitRates(ctx,who,person){
    const result=[];
    for(const [name,pattern,base,cue,action] of rules){
        for(const source of [person.current,person.book,person.original]){
            if(!source)continue;
            const s=String(source).normalize('NFKC'),m=pattern.exec(s);
            if(!m)continue;
            const prefix=s.slice(Math.max(0,m.index-12),m.index);
            if(/(?:毫无|没有|绝非|并非|不是|不再|无|不具备|讨厌|拒绝|不|反对|厌恶)(?:任何|一个|所谓的)?$/.test(prefix) && m[0]!=='不专一')break;
            const explicit=s.slice(m.index+m[0].length).match(/^\s*[:=（(]?\s*(\d{1,3})\s*%/) || prefix.match(/(\d{1,3})\s*%\s*$/);
            const written=explicit && +explicit[1]<=100;
            const preset=written?+explicit[1]:/极度|极强|极其|强烈/.test(prefix.slice(-2))?90:/轻微|略有|有点/.test(prefix.slice(-2))?30:base;
            const custom=ctx.chatMetadata?.larreTraitRates?.[rateKey(who,name)];
            const edited=Number.isInteger(custom)&&custom>=0&&custom<=100;
            result.push({name,rate:edited?custom:preset,source:edited?'本局':written?'原设':'默认',cue,action});
            break;
        }
    }
    return result;
}
export function checkTrait(ctx,who,person,text,token){
    if(!/^[a-f0-9]{16}$/i.test(token))return null;
    const rows=traitRates(ctx,who,person);
    const row=rows.find(r=>{
        const match=r.cue.exec(text);
        return match && !/(?:禁止|不许|不要|不会|没有|无需|免于|免除|取消|并未|不用|停止|不得|放弃)(?:再|继续|对我|进行)?$/.test(text.slice(0,match.index));
    });
    if(!row)return null;
    const roll=1+parseInt(token.slice(-8),16)%100;
    return {who,name:row.name,rate:row.rate,roll,hit:roll<=row.rate,trigger:text.match(row.cue)[0],action:row.action};
}
export function checkText(c){
    return c.name+' · d100='+c.roll+(c.hit?' ≤ ':' > ')+c.rate+'% · '+(c.hit?'命中':'未命中');
}
