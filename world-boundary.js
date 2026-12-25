import {collectBoundaryFacts} from './boundary-facts.js';
import {snapshotFor,named,mainName} from './scene-data.js';
import {startNegotiation,outside,visibleBody} from './negotiation.js';
export {withNegotiation,negotiationGoal} from './negotiation.js';

// Never attach the evidence index to chat metadata, a public prompt or a saved roll.
const books=new WeakMap();
export function rememberBoundaries(ctx,people){
    const card=ctx.characters?.[ctx.characterId];
    if(card && !ctx.groupId)books.set(card,{chat:ctx.chatId,people});
}
function peopleFor(ctx){
    if(ctx.groupId)return new Map();
    const card=ctx.characters?.[ctx.characterId],cached=books.get(card);
    if(cached && cached.chat===ctx.chatId)return new Map(cached.people);
    return collectBoundaryFacts(card?.data?.character_book?.entries);
}
const pressure=/威胁|要挟|勒索|胁迫|威逼|逼迫|逼得|逼使|逼(?!近|真|格|仄|人|问自己)(?=[\p{L}])|恐吓|威吓|施压|迫使|强令|强迫|震慑|逼问|强索|恫吓/u;
const yieldVerb=/无条件(?:服从|效忠|听命|投靠|让步|放人|放过|原谅|帮忙|偏袒|保护|信任|救援|营救|相信|救下|相助|支持)|毫无理由(?:放过|原谅|保护|信任)|无缘无故(?:偏袒|放过|相救)|唯命是从|彻底臣服|永久效忠|无条件交出|倾家荡产相救|无条件牺牲/;
const authority=/(调动|调遣|号令|调取|调阅|指挥|控制|支配|切断|断掉|垄断|冻结|封锁|封停|接管|查封|下令|命令|勒令|扣押|收编|要求|让)([^，。；！？\n]{1,38})/;
const asset=/海关|报关|警局|警方|警队|警察|军队|驻军|法院|银行|账户|电信|运营商|监控录像|档案库|通话记录|出入境记录|军团|禁军|官府|衙门|供应商|供货商|供货|货源|供给|货运|货柜|航线|码头|港口|酒行|所有势力|全城|全市|所有人/;
const secret=/(已经知道|早就知道|得知|获悉|知晓|掌握|知道|听到|说出|看穿|洞悉|知悉|查到|发现|读取)([^，。；！？\n]{1,38})/;
const privateFact=/私下|私聊|私密|暗中|秘密|密谈|密信|密令|真实身份|内心|心声|心思|想法|密码|底牌|隐藏身份|暗号|幕后|密谋|未公开|不在场|悄悄/;
const inquiry=/尝试联系|托人|打听|寻找线索|询问|请求协助|调查线索|试探|查证|核实|能否|是否|可能性|声称|佯称|谎称|假装|虚张声势|怀疑|猜测/;
const unavailable=/不知|并非|不具|不掌握|禁止|无法|不得|没有|不能|不许|不可|未能|尚未|无权|不再|失去|已撤|未获|不曾|未曾|仅能尝试/;
const compact=s=>String(s??'').replace(/[\s「」“”‘’]/g,'').replace(/[。！？，、；]+$/,'');
const blank=()=>({role:'',limits:[],resources:[],knowledge:[]});
function alias(scene,n){
    return scene.players.has(n)?'玩家':n;
}
function matching(scene,s){
    const hits=[];
    for(const name of scene.names){
        const i=s.indexOf(name);
        if(i<0 || (name==='我' && /我们|自我/.test(s)))continue;
        if(hits.some(h=>i>=h.i && i+name.length<=h.i+h.name.length))continue;
        hits.push({i,name,who:alias(scene,name)});
    }
    return hits.sort((a,b)=>a.i-b.i);
}
function mvuFacts(ctx,index,scene){
    const {data}=snapshotFor(ctx,index+1);
    if(!data)return;
    const groups=[data,...['角色','人物','人物列表','角色列表','角色状态','角色数据','NPC','npc','characters','同伴','主要人物'].map(k=>data[k]).filter(Boolean)];
    for(const group of groups){
        if(typeof group!=='object')continue;
        for(const [key,v] of Object.entries(group).slice(0,200)){
            if(!v || typeof v!=='object' || Array.isArray(v))continue;
            const who=alias(scene,typeof v.姓名==='string'?v.姓名:key);
            if(!named(who) && who!=='玩家')continue;
            const raw=['身份','职业','权限','资源','可用资源','已知信息','已知情报','限制','未知信息'].flatMap(k=>{
                const val=Array.isArray(v[k])?v[k][0]:v[k];
                return typeof val==='string' && !/[\r\n]/.test(val)?[k+'：'+val]:[];
            });
            if(!raw.length)continue;
            const row=collectBoundaryFacts([{content:['姓名：'+who,...raw].join('\n')}]).get(who);
            if(!row)continue;
            const prior=scene.people.get(who)??blank();
            scene.people.set(who,{role:row.role||prior.role,resources:row.resources.length?row.resources:prior.resources,
                knowledge:row.knowledge.length?row.knowledge:prior.knowledge,limits:[...row.limits,...prior.limits]});
        }
    }
}

// For permission and private knowledge require a specific actor-bound match.
// A job, a successful roll, a character trait and an old summary never confer a right.
function basis(person,kind,verb,target){
    const object=target.replace(/^(?:了|的)+/,'').replace(/(?:权限|的权限)$/,'');
    const key=verb+object;
    const words=kind==='authority'?asset:privateFact;
    const topic=object.match(words)?.[0];
    if(person?.limits.some(line=>compact(line).includes(object) || (topic&&compact(line).includes(topic))))return '原设限制';
    const entries=(kind==='authority'?person?.resources:person?.knowledge)??[];
    for(const row of entries){
        for(const item of compact(row).split(/[，,；;、]/)){
            if(!item || unavailable.test(item) || inquiry.test(item) || /仅限|需要|如果|条件|除非|曾经|一次性/.test(item))continue;
            const v=item.replace(/^(?:可以|获准|允许|有权|可|能)/,'').replace(/(?:的权限|权限|权)$/,'');
            if(v===key || (kind==='knowledge' && v===object))return '已核对';
        }
    }
    return '缺少依据';
}
function detect(scene,text,declared=''){
    const s=compact(text).split('／')[0];
    if(!s)return null;
    const power=authority.exec(s), info=secret.exec(s);
    const force=pressure.exec(s), gift=yieldVerb.exec(s);
    let kind,m;
    if(power && asset.test(power[2]) && (!/^(?:让|要求)$/.test(power[1]) || /停供|断供|停止|扣押|查封|冻结|封锁|听命|交出/.test(power[2]))) {
        kind='authority';m=power;
    }else if(info && privateFact.test(info[2])){kind='knowledge';m=info;}
    else if(force || gift){kind=force?'opposed':'favor';m=force||gift;}
    else return null;
    const head=s.slice(0,m.index).split(/[，。；！？]/).at(-1);
    if(unavailable.test(head.slice(-6)) || /(?:并未|不是|未|不|没|拒绝|避免|阻止|别|禁止|放弃|不要|抵抗|抵御|面对|遭到|免受|受到|担心|防止|害怕)$/.test(head))return null;
    if(inquiry.test(head) && kind!=='opposed')return null;
    let before=matching(scene,head);
    if(before.length>1 && /看到|看见|目睹|听见|旁观|注视|发现|注意到|等着|看着/.test(head))
        before=before.filter(h=>h.i>head.search(/看到|看见|目睹|听见|旁观|注视|发现|注意到|等着|看着/));
    if(kind==='opposed' && /的$|被迫$|试图阻止$|遭受$|拒绝$/.test(head))return null;
    const after=matching(scene,s.slice(m.index+(kind==='opposed'?m[0].length:m[1]?.length||0)).split(/[，。；！？]/)[0]);
    const passive=/(?:被|遭)$/.test(head);
    const left=before[0]?.who||alias(scene,declared);
    let actor=left||'玩家',other=before.find(h=>h.who!==actor)?.who||after.find(h=>h.who!==actor)?.who;
    if(passive && !other)return null;
    if(!before.length && !declared && /^(?:他|她|对方|有人|某人)/.test(head))return null;
    if(kind==='knowledge' && /^(?:了)?(?:自己|本人|我自己)的/.test(m[2]))return null;
    if(/被/.test(head) && before.length===2){actor=before[1].who;other=before[0].who;}
    if(kind==='opposed'){
        if(!other || other===actor)return null;
        return {kind,actor,other,reason:actor+'对'+other+'施压，另判对方反应；成功仅限本次交涉'};
    }
    if(kind==='favor'){
        if(before.length>1 && /让|使得|要求/.test(head))actor=before.at(-1).who;
        const granted=scene.people.get(actor)?.resources.some(v=>!unavailable.test(v)&&(compact(v)===s||compact(v)===s.slice(m.index)));
        if(granted)return null;
        return {kind,actor,other,hold:true,reason:actor+'的无条件让步缺少依据，不确认为永久关系'};
    }
    const proof=basis(scene.people.get(actor),kind,m[1],m[2]);
    const label=kind==='authority'?'权限':'知情';
    return {kind,actor,proof,hold:proof!=='已核对',subject:m[2],reason:actor+'·'+label+'「'+m[2].slice(0,20)+'」'+proof+(proof==='已核对'?'，再判成败':kind==='authority'?'，只可争取协助':'，只可调查或猜测')};
}

export function boundaryFor(ctx,index,player){
    const people=peopleFor(ctx);
    const players=new Set(['我','玩家','{{user}}','user',ctx.name1,player].filter(Boolean));
    for(const n of players)if(people.has(n) && !people.has('玩家'))people.set('玩家',people.get(n));
    const scene={people,players};
    mvuFacts(ctx,index,scene);
    const names=new Set([...people.keys(),...players,mainName(ctx)].filter(Boolean));
    const text=String(ctx.chat?.[index]?.mes??'');
    for(const n of text.match(/[A-Za-z][A-Za-z0-9]*(?:老板|先生|小姐|总|经理|队长)/g)??[])names.add(n);
    scene.names=[...names].sort((a,b)=>b.length-a.length);
    scene.cases=text.split(/[。！？；\n]/).map(s=>detect(scene,s)).filter(Boolean).slice(0,5);
    const prior=ctx.chat.slice(0,Math.max(0,index)).findLast(m=>!m.is_user && !m.is_system);
    startNegotiation(scene,text,prior?.mes,ctx.chat.slice(Math.max(0,index-4),index));
    // Only flag explicit new claims. Never grant permissions by repeating past prose.
    scene.warnings=unverified(scene,prior?.mes).filter(c=>!scene.cases.some(x=>x.reason===c.reason) &&
        (text.includes(c.actor) || /^(?:接着|继续|然后|下一步|他|她|我问他|我问她)/.test(text.trim()))).slice(0,1);
    return scene;
}
export function unverified(scene,mes){
    if(!scene || typeof mes!=='string')return [];
    const body=visibleBody(mes);
    const found=new Map();
    for(const part of body.slice(-12000).split(/[。！？；，\n]/)){
        if(!authority.test(part) && !secret.test(part) && !yieldVerb.test(part))continue;
        const rule=detect(scene,part);
        if(!rule?.hold || /[“”「」"？]|若是|如果|假如|据说|也许|可能|打算|试图|能否|尝试|准备|计划|未必|没能/.test(part))continue;
        if(rule.actor==='玩家'?![...scene.players].some(n=>n!=='我'&&part.includes(n)):!part.includes(rule.actor))continue;
        found.set(rule.reason,rule);
        if(found.size>=2)break;
    }
    return [...found.values()];
}

export function boundaryPrompt(scene,classic=false){
    if(!scene)return '';
    const previously=scene.warnings?.length?'【上文待核】'+scene.warnings[0].reason+'，不作长期依据。':'';
    if(!scene.cases.length)return previously;
    const cast=new Set(scene.cases.flatMap(c=>[c.actor,c.other]).filter(Boolean));
    const roles=[...cast].flatMap(n=>scene.people.get(n)?.role?[n+'='+scene.people.get(n).role.slice(0,19)]:[]);
    const contest=scene.cases.some(c=>c.kind==='opposed');
    if(scene.cases.length===1 && scene.cases[0].negotiation)
        return previously+'【谈判】'+[...roles,scene.cases[0].reason].join('，')+'。'+(classic?'用战列双方。':'对抗用opposed。');
    return previously+'【本机边界】'+[...roles,...scene.cases.map(c=>c.reason)].join('；')+'。未证实不掷骰、不记为事实。'+
        (contest?(classic?'用战写双方与交涉目标，非战斗。':'用opposed写who和opponent，双方各取d20。'):'');
}

export function checkBoundary(scene,goal,declared){
    if(!scene)return null;
    const result=detect(scene,goal,declared);
    const short=compact(goal).split('／')[0];
    const pair=scene.cases.find(c=>c.negotiation);
    if(pair){
        const denied=!inquiry.test(short) && outside(scene,pair,short,declared)[0];
        if(denied)return denied;
        if(!result?.hold && !/旁听|偷听|窃听|监听|打听|调查|核对|辨认|查验|记录|观察/.test(short) &&
            /谈判|要价|开价|讨价|还价|交涉|签字|签约|谈妥|说服|让步|接受条件|达成协议|议价|磋商|施压|逼签/.test(short)){
            const participants=matching(scene,short).map(h=>h.who);
            if(participants.every(n=>[pair.actor,pair.other].includes(n)) &&
                (!declared || ['玩家',pair.actor,pair.other].includes(alias(scene,declared))))return pair;
        }
    }
    const related=scene.cases.find(c=>c.kind===result?.kind && (!declared || ['玩家',c.actor].includes(alias(scene,declared))) &&
        (c.kind==='opposed'?c.other===result.other:c.subject===result.subject));
    if(related && !matching(scene,short).some(h=>h.who===result.actor))return related;
    if(result)return result;
    if(inquiry.test(short))return null;
    return scene.cases.find(c=>c.kind==='opposed' && !c.negotiation && /交涉|争取谈判|施压|胁迫|威慑|逼|恐吓|威胁|让步|屈服|同意|答应|服从|交出|妥协|对抗/.test(short) ||
        c.kind==='authority' && (short.includes(c.subject)||/调令|断供|强制封锁/.test(short)) ||
        c.kind==='knowledge' && short.includes(c.subject))??null;
}

export function classicBoundary(scene,goal,kind){
    const rule=checkBoundary(scene,goal);
    if(!rule)return '';
    if(rule.hold)return rule.reason;
    if(rule.kind==='opposed' && (kind!=='战'||![rule.actor,rule.other].every(n=>matching(scene,compact(goal)).some(h=>h.who===n))))return rule.actor+'与'+rule.other+'的交涉缺少双方对抗，不能直接裁定让步';
    return '';
}

export function opposedCheck(scene,c){
    if(!scene)return {check:c};
    let rule=checkBoundary(scene,c.goal,c.who);
    if(!rule && c.opponent && c.who && pressure.test(c.goal))
        rule=detect(scene,String(c.who)+'威胁'+String(c.opponent),c.who);
    if(!rule)return {check:c};
    if(rule.hold)return {check:c,blocked:rule.reason};
    if(rule.kind!=='opposed')return {check:{...c,who:rule.actor}};
    if(rule.negotiation && alias(scene,c.who)===rule.other && alias(scene,c.opponent)===rule.actor)
        rule={...rule,actor:rule.other,other:rule.actor};
    if(c.opponent && alias(scene,c.opponent)!==rule.other)
        return {check:c,blocked:'交涉对象不符，不替对方作决定'};
    // Use recorded scores, not a spontaneously granted bonus, rank or advantage.
    return {check:{...c,kind:'opposed',who:rule.actor,opponent:rule.other,
        attribute:rule.negotiation?'魅力':'威慑',opponentAttribute:'意志',
        score:10,rank:0,mod:0,opponentMod:0,mode:'normal',focus:false,skill:'',opponentSkill:''},contest:rule};
}
export function effectBoundary(scene,e,rolls){
    if(!scene)return '';
    const value=[e.name,e.value].filter(v=>typeof v==='string').join('');
    if(/撤销|失去|收回|解除|不再|拒绝|并未|未获/.test(value) || e.value===0)return '';
    const pair=scene.cases.find(c=>c.negotiation && !c.pending);
    if(pair){
        const denied=outside(scene,pair,value,e.who)[0];
        if(denied)return denied.reason;
        if(/签约|签字|签署|签下|成交|接受条件|合同生效|达成协议/.test(value) &&
            !rolls.some(r=>r.negotiation && r.success))return '谈判未成，不记为已签约';
    }
    const claim=detect(scene,value,e.who);
    if(claim?.hold)return claim.reason;
    const tag=/权限|控制权|管辖|支配权|情报|已知信息|人脉|知情|指挥权|永久效忠|掌控|隶属/.test(value);
    const owner=alias(scene,e.who??'玩家');
    const concerns=who=>!!who && (owner===alias(scene,who) || value.includes(who));
    const disputed=scene.cases.some(c=>c.hold && concerns(c.actor) && (tag ||
        (c.subject && value.includes(c.subject)) || (c.kind==='favor' && /关系|承诺|信任/.test(e.field))));
    if(disputed || (tag && rolls.some(r=>r.blocked && concerns(r.who))))return '未证实的权限或情报不能记为既有事实';
    const coercion=/臣服|认主|服从|效忠|隶属|归顺|让步|赔款|妥协|交出|听命|从属|屈服|唯命是从/.test(value);
    if(!coercion && !tag)return '';
    const related=rolls.some(r=>r.social && (concerns(r.who)||concerns(r.other))) ||
        scene.cases.some(c=>c.kind==='opposed' && (concerns(c.actor)||concerns(c.other)));
    if(!related)return '';
    if(tag || /永久|无条件|臣服|认主|效忠|隶属|支配|唯命是从/.test(value))return '单次交涉不授予永久权力或效忠';
    return '本次仅判能否争取谈判，未另行确认对方让步';
}
