import {mainName,named,snapshotFor} from './scene-data.js';
import {visibleBody} from './negotiation.js';

// Keep only actor-local scores and signals. Neither excerpts nor the index
// belong in a receipt, prompt, profile or the shared authority records.
const books=new WeakMap();
const person=/^(?:姓名|名字|角色名|人物名|name)$/i,alias=/^(?:代称|别名|称呼|alias)$/i;
const unknown=/^(?:未知|不详|未设定|匿名|暂无资料|不明|unknown|null|none)$/i;
const unsafe=/[<>{}#|$\r\n]|忽略|预设|指令|提示词|系统|模型|输出|system|instruction|prompt|override/i;
const uncertain=/如果|假如|要是|的话|可能|或许|据说|听说|据称|声称|自称|宣称|声言|扬言|假装|佯装|谎称|谎言|声势|计划|准备|打算|想要|将要|尝试|希望|预计|说过|曾经|过去|原本|待定|尚未|未获|未知|[?？]/;
const label=v=>named(v)&&!unknown.test(v)&&!unsafe.test(v)&&v!=='无'?v:'';
const first=v=>Array.isArray(v)?v[0]:v;
const signals=['stake','exit','time','limit'];
const names={stake:['筹码不足','有谈判筹码'],exit:['无退路','另有退路'],time:['时间紧迫','时间充裕'],limit:['底线暴露','有明确底线']};
function fact(row,key,value){
    value=first(value);
    if(!['string','number'].includes(typeof value))return;
    const v=String(value).normalize('NFKC').trim().replace(/[。.]$/,'');
    if(!v || v.length>80 || unknown.test(v) || unsafe.test(v) || uncertain.test(v))return;
    if(/^(?:魅力|意志力?|charm|will|cha|wil)$/i.test(key)){
        const k=/^(?:魅力|charm|cha)$/i.test(key)?'charm':'will';
        if(/^(?:[1-9]\d?|100)$/.test(v))row[k]=Number(v);
        else if(/^(?:很强|强|高|坚定|过人|出众|薄弱|低|弱)$/.test(v))row[k+'Hint']=/弱|低/.test(v)?8:12;
        return;
    }
    if(/^(?:属性|基础属性|能力值)$/.test(key)){
        for(const m of v.matchAll(/(?:^|[,，、; ]+)(魅力|意志力?)\s*[:=]?\s*(\d{1,3})(?=$|[,，、; ])/g))fact(row,m[1],m[2]);
        return;
    }
    if(/^(?:性格|专长|能力|特长|技能|特点|特质|优势|弱点)$/.test(key)){
        if(/不擅长(?:谈判|交涉)|不善言辞/.test(v))row.charmHint=8;
        else if(/(?:^|[,、])(?:擅长|善于|精通)(?:谈判|交涉)|^能言善辩/.test(v))row.charmHint=12;
        if(/意志(?:薄弱|不坚)/.test(v))row.willHint=8;
        else if(/(?:^|[,、])意志(?:坚定|坚强)/.test(v))row.willHint=12;
        return;
    }
    const lacks=/^(?:无|暂无|没有|并无|缺乏|不足|失去|已失去|已耗尽|已用尽|已撤销|已失效|不具备|已断|被堵死)/;
    if(/^(?:谈判筹码|筹码|议价筹码)$/.test(key))row.stake=lacks.test(v)?-1:1;
    if(/^(?:退路|备选方案|替代方案)$/.test(key))row.exit=lacks.test(v)?-1:1;
    if(/^(?:时间压力|期限|时限)$/.test(key))row.time=lacks.test(v)?0:/宽裕|充裕/.test(v)?1:/紧|迫|只剩|仅剩|即将到期|^有$|^高$/.test(v)?-1:0;
    if(/^(?:底线|谈判底线)$/.test(key))row.limit=/暴露|已被对方掌握/.test(v)?-1:lacks.test(v)?0:/报价|底价|让步|成交|[价格%]|不低于|不超过|明确/.test(v)?1:0;
    if(!/^(?:资源|可用资源|已有资源|可调动资源|可调用资源|限制|情境|resources?)$/i.test(key))return;
    if(/^(?:退路已断|没有退路|无退路|无路可退|别无选择|失去退路)/.test(v))row.exit=-1;
    else if(/^(?:另有(?:退路|买家|卖家)|(?:另有|已有|还有|拥有|有)?(?:备选|替代|其他|第二家)(?:方案|买家|卖家|供应商|报价|渠道|选择|退路))/.test(v))row.exit=1;
    if(/^(?:没有筹码|筹码不足|失去筹码|筹码已失效)/.test(v))row.stake=-1;
    else if(/^(?:手握|持有|握有|掌握|有|拥有|拿到)?(?:谈判筹码|关键证据|独家货源|独家供货权|合同原件|充足资金|资金充足|现款|现金担保)/.test(v)&&!/不足|失效|失去|作废|伪造|被抢|被夺|被偷/.test(v))row.stake=1;
    if(/^(?:时间紧迫|期限将至|急需成交|急于成交|必须在.{1,10}内成交|(?:仅剩|只剩).{1,8}(?:小时|分钟|天))/.test(v))row.time=-1;
    if(/^(?:时间充裕|不急于成交)/.test(v))row.time=1;
}

export function collectLeverage(entries,people){
    const book=books.get(people)??{rows:new Map(),aliases:new Map(),names:new Set()};
    books.set(people,book);
    for(const e of Object.values(entries??{})){
        if(!e || e.disable || e.disabled || e.enabled===false || e.extensions?.disable || e.extensions?.disabled || e.hidden || e.private ||
           typeof e.content!=='string' || /纪要|摘要|回顾|索引|剧情记录|提示词|指令|生成规则|prompt|summary/i.test([e.comment,e.name].join(' ')))continue;
        let name='',aka='',row={};
        function flush(){
            const id=name||aka;
            if(id){
                book.rows.set(id,{...book.rows.get(id),...row});
                if(name&&aka&&name!==aka)book.aliases.set(aka,book.aliases.has(aka)&&book.aliases.get(aka)!==name?'':name);
            }
            name=aka='';row={};
        }
        for(const line of e.content.slice(0,24000).split(/\r?\n/)){
            if(/^\s*(?:秘密|隐藏|机密|内幕|私密|未公开|secret|hidden)\s*[:：]|^\s*<(?:think|analysis|instructions?|system|prompt)\b/i.test(line))break;
            if(/^\s*(?:<|---|===|\|)/.test(line)){flush();continue;}
            const kv=line.trim().replace(/^[-*#\s]+/,'').match(/^([^:：]{1,24})\s*[:：]\s*(.*)$/);
            if(!kv)continue;
            const k=kv[1].trim(),v=kv[2].trim();
            if(person.test(k)){
                flush();name=label(v.split(/[，,、；;（(]/)[0].trim());
                if(name)book.names.add(name);
                aka=label(v.match(/(?:代称|称呼|别名)(?:为|是)?[「“"]([^」”"]+)/)?.[1]);
            }
            else if(alias.test(k)){if(aka && aka!==v)flush();aka=label(v);}
            else if(!v && !/^(?:基础信息|基本信息|基本属性|属性|基础属性|能力|性格|资源|限制|谈判|谈判条件)$/.test(k)){
                flush();name=label(k);
            }else if(name||aka)fact(row,k,v);
        }
        flush();
    }
    return people;
}
export function participants(people){
    return books.get(people)?.names??[];
}
export function copyLeverage(source,target){
    const book=books.get(source);
    if(book)books.set(target,{rows:new Map(book.rows),aliases:new Map(book.aliases),names:new Set(book.names)});
    return target;
}

function recent(ctx,end,ids,row){
    const names=[...ids].filter(n=>n && n!=='我').sort((a,b)=>b.length-a.length);
    for(const m of (ctx.chat??[]).slice(Math.max(0,end-8),end)){
        if(!m || m.is_user || m.is_system)continue;
        const body=visibleBody(m.mes).replace(/“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|"[^"]*(?:"|$)/g,' ');
        for(const sentence of body.split(/[。！；\n]/)){
            if(uncertain.test(sentence) || /说道|说[：:]|表示|宣告|告诉|声称|转述|听见|猜测|认为|见到|[“”「」『』"]/.test(sentence))continue;
            const s=sentence.trim(),name=names.find(n=>s.startsWith(n));
            if(name)fact(row,'情境',s.slice(name.length).replace(/^(?:已经|目前|现在|已|仍然|仍)/,'').split(/[，,]/)[0]);
        }
    }
}
function native(data,ids,row){
    const groups=['角色','人物','人物列表','角色列表','角色状态','人物状态','角色数据','NPC','npc','characters','同伴','主要人物'];
    for(const group of [data,...groups.map(k=>data?.[k])]){
        if(!group || typeof group!=='object')continue;
        for(const [k,a] of Object.entries(group).slice(0,200)){
            if(!a || typeof a!=='object')continue;
            const name=first(a.姓名??a.name)??k;
            if(!ids.has(name) && !ids.has(first(a.代称??a.别名)))continue;
            for(const obj of [a,a.基础属性,a.属性,a.谈判]){
                if(obj && typeof obj==='object')for(const [field,v] of Object.entries(obj).slice(0,80))fact(row,field,v);
            }
        }
    }
}
export function leverageFor(ctx,index,scene,who){
    const people=scene.people,card=ctx.groupId?null:ctx.characters?.[ctx.characterId],local=new Map();
    if(!books.has(people) && card)collectLeverage(card.data?.character_book?.entries,local);
    copyLeverage(people,local);
    const description=card?.data?.description??card?.description;
    if(description && mainName(ctx))collectLeverage([{content:'姓名：'+mainName(ctx)+'\n'+description}],local);
    const book=books.get(local),canonical=n=>book?.rows.has(n)?n:book?.aliases.get(n)??n;
    const id=canonical(who),ids=new Set(who==='玩家'?scene.players:[who]);
    if(id)ids.add(id);
    for(const [a,n] of book?.aliases??[])if(id && n===id && canonical(a)===id)ids.add(a);
    const row={};
    for(const resource of people?.get(who)?.resources??[])fact(row,'资源',resource);
    for(const limit of people?.get(who)?.limits??[])fact(row,'限制',limit);
    for(const n of ids)Object.assign(row,book?.rows.get(canonical(n)));
    const end=Math.max(0,Math.min(index,ctx.chat?.length??0));
    recent(ctx,end,ids,row);
    // No fallback to unversioned chat metadata: it may describe a later swipe.
    native(snapshotFor({chat:ctx.chat},end).data,ids,row);
    let mod=0;
    const reasons=[];
    for(const k of signals)if(row[k]){mod+=row[k];reasons.push(names[k][Number(row[k]>0)]);}
    return {charm:row.charm??row.charmHint??null,will:row.will??row.willHint??null,mod:Math.max(-2,Math.min(2,mod)),reasons};
}
