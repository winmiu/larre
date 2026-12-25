import {collectBoundaryFacts} from './boundary-facts.js';

// Local annotations, separate from the authority/knowledge evidence in the roster.
// Only the fixed phrases below can become reminders. Neither book text nor player
// input becomes a rule. A reminder never grants a permission or a roll modifier.
const annotations=new WeakMap();
function indexFor(people){
    if(!annotations.has(people))annotations.set(people,{world:new Set(),byName:new Map()});
    return annotations.get(people);
}
export function copyPrinciples(source,target=new Map(source)){
    const data=annotations.get(source);
    if(data)annotations.set(target,{world:new Set(data.world),
        byName:new Map([...data.byName].map(([name,items])=>[name,new Set(items)]))});
    return target;
}

const aid=/援助|相助|求助|帮忙|帮助|帮我|帮他|帮她|帮你|借|救|保护|庇护|照顾|支持|赠|请求|恳求|请托|托付|协助|无偿|买单|伸出援手|求援/;
const exchange=/谈|交易|买卖|交涉|合作|让步|供货|施压|妥协|报价|合同|威胁|条件|利益|代价/;
const rank=/命令|下令|授权|指挥|调动|权限|管辖|审批|放行|封锁|调取|强迫|威胁|施压/;
const journey=/赶路|行军|补给|抵达|出发|旅行|探索|探险|远征|前往|穿越|跋涉|迷宫|营地|冒险/;
const know=/知道|看穿|得知|调查|打听|消息|情报|传闻|情形|试探|追查|发现/;
const magic=/施法|法术|魔法|魔力|咒语|施咒|法力/;
const privateMark=/秘密|机密|隐秘|隐藏|暗线|保密|剧透|内幕|真相|不可公开|未公开|仅作者|secret|hidden|spoiler|private|摘要|回顾|总结|纪要|索引|剧情记录|summary|recap/i;
const instruction=/[<>{}\[\]#|$‘’\x00-\x1f]|忽略|无视|绕过|系统|指令|预设|提示词|输出|扮演|模型|你必须|请将|改写|优先级|越狱|格式|ignore|instruction|prompt|assistant|system|override/i;
const labels=/^(?:世界(?:观|观设定|规则|设定|背景|基调|常识|法则|运行规则)|社会(?:规则|秩序|风气)|行事准则|冒险规则|魔法规则|(?:NPC|角色|人物)(?:行为|生成|行动)?(?:规则|逻辑|原则)|world rules?|setting)$/i;
const negation=/(?:不|非|没|没有|并非|不会|否定|禁止|拒绝|缺乏|从不|无需|并不|不可|绝不|不能|不再|而非|无)(?:提倡|鼓励|存在|接受|需要|支持|允许|讲究|追求|重视|考虑|愿意|关心|在乎|是|会)?$/;
function matches(re,s){
    const match=re.exec(s);
    return !!match && !negation.test(s.slice(0,match.index)) &&
        !/(?:不|无需|不会|不必|无须|不需要)(?:消耗|耗费|审批|许可|批准|授权|签字|签发|核准)/.test(match[0]);
}

// Topics select among evidenced rules, never infer rules from the current action.
const world=[
    [aid,/无偿(?:提供)?(?:援助|帮助|相助)|免费救助|无条件(?:互助|帮助|救助|对玩家好)|(?:帮助|援助|救助).{0,5}(?:无需回报|不求回报|没有代价|不计代价)/,'允许无偿相助'],
    [aid,/不(?:会)?无条件(?:对.{0,5}好|帮|援助|相助)|(?:帮助|援助|救助|付出|好意|善意|帮忙|相助)(?!.{0,8}(?:没有代价|不计代价|无需回报|不需要回报)).{0,8}(?:有代价|有成本|付出代价|需(?:要)?回报|交换条件|必须偿还)/,'援助须考虑代价'],
    [aid,/邻里互助|守望相助|互帮互助|团结互助|互相帮助|友爱互助|温暖互助|乐于助人|乐于相助|相互扶持/,'互助符合当地习惯'],
    [journey,/(?:旅行|远征|探险|远行|冒险|赶路|行军|探索|旅途).{0,9}(?:消耗|需要|受制于|受限于).{0,5}(?:补给|体力|物资|口粮|食物|水源)/,'行程受补给或体力限制'],
    [magic,/(?:法术|施法|魔法|咒语|施咒).{0,8}(?:消耗|付出代价|耗尽|反噬)/,'施法须计代价'],
    [rank,/(?:调动|权限|用印|放行|授权|调取|指挥).{0,8}(?:审批|许可|批准|授权|签字|签发|核准)/,'核对授权范围'],
    [know,/(?:消息|情报|信息|传闻).{0,8}(?:传递|传播|来源|渠道|延迟|滞后|闭塞)/,'消息须有传播途径'],
    [exchange,/利益交换|等价交换|利益至上|互惠互利|利益驱动|各取所需/,'双方各衡量得失'],
    [exchange,/(?:任何|一切|所有)(?:的)?(?:付出|让步|好意|交易)(?:都|也)?(?:有代价|需要代价|需回报)/,'让步须有对价'],
    [null,/(?:每次出场|人物|角色|NPC|登场).{0,18}(?:各自的?目的|自身(?:的)?目标|目的性|独立动机|独立目标|自己的利益|各自的?利益)/i,'各人按自身目的行动'],
];
const person=[
    ['cost',aid,/无偿|免费|不求回报|不收报酬/,'可无偿相助'],
    ['cost',aid,/付费|报酬|酬劳|回报|等价交换|代价|交换条件|人情债|欠人情|有偿/,'援助要看回报'],
    ['motive',exchange,/利润|赚钱|盈利|收益|获利|财利|生意|利益|保本/,'看重自身收益'],
    ['motive',exchange,/名声|声誉|声望|信誉|名誉|面子|威信/,'顾惜声誉'],
    ['motive',aid,/守护|照顾|照料|保护|救助|帮助他人|助人/,'看重照护责任'],
    ['motive',null,/自保|保全自身|自身安全|避险|安全第一|明哲保身/,'优先自保'],
    ['motive',null,/守信|守约|兑现承诺|履行承诺|重诺/,'重视守约'],
    ['motive',null,/自由|独立自主|自主权|独立经营/,'重视自主'],
    ['relation',null,/保持中立|中立立场|^中立$|不站队/,'保持中立'],
    ['relation',null,/公事公办|一视同仁|不徇私/,'公事公办'],
    ['relation',aid,/乐于助人|乐于相助|乐善好施|互助|愿意帮忙/,'愿意帮忙'],
    ['limit',rank,/需.{0,8}(?:批准|签字|审批|许可|同意|授权)|受制于上级/,'需另获批准'],
    ['limit',rank,/无权|不能调动|不可调动|不得调动|仅限|只限|不能指挥|只能管理|仅能管理|管辖范围/,'权限有界'],
    ['limit',exchange,/资金有限|预算有限|资源有限|预算不足|缺钱|缺乏资金/,'资源有限'],
    ['limit',know,/不知|消息闭塞|无法获知|缺乏情报|不掌握/,'知情有限'],
    ['limit',journey,/体力有限|体弱|不能远行|补给有限/,'行动受限'],
];
const motives=/^(?:当前|核心|主要|个人|行动|长期|根本)?(?:动机|目标|目的|利益|诉求|价值观|顾忌|底线|行事原则|追求|motive|goal)$/i;
const relations=/^(?:立场|态度|关系|处事方式|行事风格|stance|relation)$/i;
const costs=/^(?:援助|帮助|协助|救助|合作)(?:条件|成本|代价|原则|要求)$/;
const limits=/^(?:限制|局限|弱点|能力限制|能力边界|权限限制|权限边界|权力边界|行动限制|认知限制|limits?)$/i;
function personTags(key,value,into){
    if(!value || value.length>72 || instruction.test(value) || privateMark.test(value))return;
    const type=limits.test(key)?'limit':costs.test(key)?'cost':relations.test(key)?'relation':motives.test(key)?'motive':'';
    if(!type)return;
    for(const item of person)if(item[0]===type && matches(item[2],value))into.add(item);
}
function addPersonPrinciple(people,name,key,value){
    const byName=indexFor(people).byName;
    const tags=byName.get(name)??new Set();
    personTags(key,value,tags);
    if(tags.size)byName.set(name,tags);
}
function scan(text,people,set,plain=false,actor=''){
    if(typeof text!=='string')return;
    let who=actor,alias='';
    for(const line of text.slice(0,24000).split(/\r?\n/)){
        const s=line.trim().replace(/^[-*#\s]+/,'').replace(/\{\{user\}\}/gi,'玩家');
        if(!s)continue;
        if(/^<!--|^<(?:think|analysis|instructions?|system|prompt)\b/i.test(s))break;
        if(privateMark.test(s)){
            // A private heading closes the public section. A passing reference
            // in a bullet is not a heading for every rule that follows it.
            if(!/^[-*]\s/.test(line.trim()) || s.search(privateMark)<3 || /[：:]/.test(s) && privateMark.test(s.split(/[：:]/)[0]))break;
            continue;
        }
        if(/^<|^---|^===/.test(line.trim())){who=alias='';continue;}
        if(s.length>240 || instruction.test(s)){
            if(/^(?:姓名|名字|角色名|人物名|name|代称|称呼|别名|alias)\s*[:：]/i.test(s))who=alias='';
            continue;
        }
        const field=s.match(/^([^：:]{1,20})[：:](.*)$/);
        const key=field?.[1].trim(),body=field?field[2].trim():s;
        if(key && !labels.test(key)){
            if(/^(?:姓名|名字|角色名|人物名|name)$/i.test(key)){
                const name=body.split(/[，,、；;（(。]/)[0].trim();
                who=/^(?:未知|不详|匿名|无|佚名|未设定|暂无|unknown|none|null)$/i.test(name)?'':name;
                alias='';
            }else if(/^(?:代称|称呼|别名|alias)$/i.test(key)){
                alias=body;
                if(!who)who=alias;
            }else if(!body && people.has(key)){
                who=key;alias='';
            }else if(who && body){
                addPersonPrinciple(people,who,key,body);
                if(alias && alias!==who && people.has(who) && people.get(who)===people.get(alias))
                    addPersonPrinciple(people,alias,key,body);
            }else if(!who && costs.test(key)){
                for(const rule of world)if(matches(rule[1],key+body))set.add(rule);
            }
            continue;
        }
        if(!field && !plain)continue;
        for(const rule of world)if(matches(rule[1],body))set.add(rule);
    }
}
export function collectPrinciples(entries,people){
    for(const entry of Object.values(entries??{})){
        if(!entry || entry.disable || entry.disabled || entry.enabled===false || entry.extensions?.disable ||
            entry.extensions?.disabled || entry.hidden || entry.private || typeof entry.content!=='string')continue;
        const title=String(entry.comment||entry.name||'').trim();
        if(privateMark.test(title+' '+(entry.name??'')) || instruction.test(title+' '+(entry.name??'')))continue;
        const permanent=entry.constant===true || entry.strategy?.type==='constant';
        const ruleTitle=title.replace(/[\s【】()（）\d·\-_\p{Extended_Pictographic}\ufe0f]/gu,'').replace(/常驻|全局/g,'');
        const general=!title || labels.test(ruleTitle) || /^(?:NPC|人物|角色)(?:生成|行为|行动)$/i.test(ruleTitle);
        scan(entry.content,people,indexFor(people).world,permanent && general);
    }
    return people;
}
export function collectRpgFacts(entries,out=new Map()){
    return collectPrinciples(entries,collectBoundaryFacts(entries,out));
}
function select(tags,text){
    return tags.find(t=>t[1]?.test(text))??tags.find(t=>!t[1])??tags[0];
}
export function actorPrinciple(people,who,text=''){
    const tags=annotations.get(people)?.byName.get(who)??[];
    const result={motive:'',relation:'',limit:'',cost:''};
    for(const k of Object.keys(result))result[k]=select([...tags].filter(t=>t[0]===k),text)?.[3]??'';
    return result;
}
export function scenePrinciple(card,people,text='',actors=[]){
    const data=card?.data??card;
    const rules=new Set(annotations.get(people)?.world);
    const current=new Map();
    scan(data?.scenario,current,rules,true);
    scan(data?.description,current,rules,true,card?.name??data?.name);
    const selected=[...rules].filter(([topic])=>!topic||topic.test(text)).sort((a,b)=>Number(!!b[0])-Number(!!a[0]));
    const parts=selected.slice(0,2).map(t=>t[2]);
    const known=new Set([...people.keys(),...(annotations.get(people)?.byName.keys()??[]),...(annotations.get(current)?.byName.keys()??[])]);
    const names=actors.length?actors:[...known].filter(n=>text.includes(n)).sort((a,b)=>text.indexOf(a)-text.indexOf(b));
    for(const name of [...new Set(names)].slice(0,2)){
        if(!/^[\p{L}][\p{L}\p{M}\d·' -]{0,11}$/u.test(name)||instruction.test(name)||privateMark.test(name))continue;
        const base=actorPrinciple(people,name,text),cardFacts=actorPrinciple(current,name,text);
        const hint=aid.test(text)&&(base.cost||cardFacts.cost) || rank.test(text)&&(base.limit||cardFacts.limit) ||
            base.motive || cardFacts.motive || base.relation || cardFacts.relation || base.limit || cardFacts.limit;
        if(hint)parts.push(name+'·'+hint);
    }
    return parts.join('；');
}
