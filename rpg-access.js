import {collectBoundaryFacts} from './boundary-facts.js';
import {isScenario} from './cast.js';
import {isCurrent} from './condition.js';
import {visibleBody} from './negotiation.js';
import {snapshotFor} from './scene-data.js';

const hidden=/秘密|隐藏|隐私|私密|未公开|剧透|幕后设定|机密|内部指令|prompt|secret|private|hidden|spoiler|纪要|摘要|回顾|剧情记录|索引|summary|recap|提示词|生成规则/i;
const unsafe=/[<>{}\[\]|#\x00-\x1f]|忽略|指令|输出格式|系统|预设|assistant|system|ignore previous/i;
const uncertain=/若|假如|如果|要是|除非|计划|准备|打算|将要|拟定|想要|希望|试图|尝试|争取|也许|可能|或许|据说|听说|传闻|谎称|自称|声称|宣称|以为|假装|伪造|冒充|只要|需要|须先|曾经|一次性|临时|虚构|借用|[?？]|would|might|could|plans? to/i;
const lost=/吊销|过期|撤销|撤回|失去|丢失|交还|归还|转交|作废|收回|用尽|失效|解约|不再|已取消|取消了|耗尽|解除|废止|被没收/;
const norm=v=>typeof v==='string'?v.normalize('NFKC').trim().toLowerCase():'';
const clean=s=>!!s && !unsafe.test(s) && !hidden.test(s) && !uncertain.test(s) && !lost.test(s) &&
    !/禁止|没|不|无|未|\b(?:not|no|never)\b/i.test(s);

// Only public profile sections may enter the RPG evidence index. An
// unlabelled line after a private heading is still part of that section.
function publicText(content){
    if(typeof content!=='string')return '';
    const lines=[];
    for(const line of content.slice(0,24000).split(/\r?\n/)){
        if(/^\s*(?:<!--|<(?:think|analysis|system|instructions?|prompt|details)\b)/i.test(line) ||
            hidden.test(line.trim().replace(/^[-*#\s]+/,'').split(/[:：]/)[0]))break;
        if(!hidden.test(line))lines.push(line);
    }
    return lines.join('\n');
}
export function accessEntries(entries){
    return Object.values(entries??{}).filter(e=>e && !e.hidden && !e.private && !e.disable && !e.disabled &&
        e.enabled!==false && !e.extensions?.disabled && !e.extensions?.disable && !e.extensions?.hidden &&
        !e.extensions?.private && !hidden.test([e.comment,e.name].join(' ')))
        .map(e=>({...e,content:publicText(e.content)}));
}

// Keep live actor data separate from the unfiltered worldbook used for
// other purposes. Capture it before generation, including in long chats.
export function accessSnapshot(ctx,index){
    const {data}=snapshotFor(ctx,index+1,true);
    const result=new Map();
    if(data){
        const groups=[data,...['角色','人物','人物列表','角色列表','角色状态','角色数据','NPC','npc','characters','同伴','主要人物'].map(k=>data[k])];
        for(const group of groups){
            if(!group || typeof group!=='object')continue;
            for(const [id,v] of Object.entries(group).slice(0,200)){
                if(!v || typeof v!=='object' || Array.isArray(v))continue;
                const name=norm(v.姓名)||norm(v.name)||norm(id);
                if(!name || unsafe.test(name))continue;
                const values=keys=>keys.flatMap(key=>{
                    const x=v[key],value=Array.isArray(x)?x[0]:x;
                    return typeof value==='string' && !unsafe.test(value) && !hidden.test(value)?[value]:[];
                });
                const resources=values(['资源','可用资源','权限','身份','职业','role','resources','access']);
                const limits=values(['限制','禁令','limits']);
                if(resources.length || limits.length)result.set(name,{resources,limits});
            }
        }
    }
    return result;
}

function statement(text,ids,key){
    const lines=norm(text).replace(/“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|"[^"]*(?:"|$)/g,' ')
        .split(/[。;\n]/);
    for(const line of lines.reverse()){
        if(!line.includes(key) || hidden.test(line) || unsafe.test(line) || uncertain.test(line))continue;
        const first=line.trim().split(/[,;!?]/)[0];
        const owner=ids.find(n=>first.startsWith(n));
        if(!owner)continue;
        const claim=first.slice(owner.length).trim();
        if(!claim.includes(key) || /说|问|猜|听|觉得|看到|看见|告诉|据称|提到|怀疑|认为|想起|也许|打算|计划|希望|假如|如果/.test(claim))continue;
        if(lost.test(claim) || /没有|并无|不具备|从未|并未/.test(claim))return false;
        if(!clean(claim))continue;
        // Require a direct assertion about this subject. Do not transfer
        // an observed person's means to the observer.
        const fact=claim.replace(/^(?:如今|目前|已经|早已|现在|仍然|仍|已|正式|确实)\s*/,'');
        const verb=/^(?:是|系|身为|成为|有|持有|拥有|手持|拿着|携带|拿到|获得|取得|掌握|备有|受聘为|受雇于|获准|委托|聘请|雇佣|聘用|雇用|has\b|holds\b|is\b)/.exec(fact);
        if(!verb)continue;
        const prefix=fact.slice(0,fact.indexOf(key)).trim();
        if(fact.includes(key) && (!prefix || prefix===verb[0] || prefix===verb[0]+'了'))return true;
    }
}
function priorFact(ctx,index,ids,key){
    for(let i=index-1;i>=Math.max(0,index-12);i--){
        const m=ctx.chat[i];
        if(!m || m.is_system || m.is_user)continue;
        const value=statement(visibleBody(m.swipes?.[m.swipe_id??0]??m.mes),ids,key);
        if(value!==undefined)return value;
    }
}
const ownFields=/^(?:物品|仓储|技能|能力|装备|武装|载具|档案|资源|身份|权限)$/;
function matches(value,key){
    return norm(value).split(/[、,;。]/).some(part=>clean(part) && part.includes(key));
}

// A positive match establishes only the cited means, never the outcome.
// Neither the current request nor its reply can provide their own proof.
export function hasAccess(ctx,index,scene,state,who,proof){
    const key=norm(proof),actor=norm(who);
    if(key.length<2 || key.length>36 || !clean(key) || !actor || unsafe.test(actor) ||
        /^(?:未知|资源|条件|人脉|身份|手段|可用|有钱|主角|权力|影响力|原设|剧情|已有|渠道|none|null)$/.test(key))return false;
    const players=[...new Set(['玩家','我',ctx.name1,state?.player,...(scene?.players??[])].map(norm).filter(Boolean))];
    const ids=new Set(players.includes(actor)?players:[actor]);
    const card=ctx.groupId?null:ctx.characters?.[ctx.characterId],data=card?.data??card;
    const main=norm(card?.name??data?.name??ctx.name2);
    const people=scene?.people??new Map();
    const rows=new Set();
    function include(book){
        for(const [id,row] of book)if(ids.has(norm(id)))rows.add(row);
        for(const [id,row] of book)if(rows.has(row) && norm(id))ids.add(norm(id));
    }
    include(people);
    for(const id of ids)if(scene?.access?.has(id))rows.add(scene.access.get(id));
    if(!rows.size && data?.character_book?.entries){
        include(collectBoundaryFacts(accessEntries(Object.values(data.character_book.entries).slice(0,128))));
    }
    const isPlayer=players.includes(actor);
    const profile=isPlayer?publicText(ctx.getCharacterCardFields?.()?.persona):
        main && !isScenario(main) && ids.has(main)?publicText(data?.description):'';
    if(profile)include(collectBoundaryFacts([{content:'姓名：'+(isPlayer?norm(ctx.name1)||'玩家':main)+'\n'+profile}]));
    for(const row of rows)if(row?.limits?.some(v=>norm(v).includes(key)))return false;
    const names=[...ids].filter(n=>n!=='我' && n!=='你').sort((a,b)=>b.length-a.length);
    const prior=priorFact(ctx,Math.min(index,ctx.chat?.length??0),names,key);
    if(prior===false)return false;
    for(const e of Object.values(state?.entries??{}).slice(0,512)){
        if(!ids.has(norm(e?.who)) || !ownFields.test(e.field) || !matches(e.name,key) &&
            !(e.field==='档案' && matches(e.value,key)))continue;
        if(!isCurrent(e) || e.until!=null && e.until<=state.seconds || typeof e.value==='number' && e.value<=0 ||
            e.value==null || e.value===false || typeof e.value==='string' && (!clean(norm(e.value)) || e.value==='0'))return false;
        return true;
    }
    return prior===true || statement(profile,names,key)===true ||
        [...rows].some(row=>matches(row?.role,key) || row?.resources?.some(v=>matches(v,key)));
}
