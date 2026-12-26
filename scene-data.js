import {asStats,liveStats,messageStats,statusPanel} from './rpg-sources.js';

// Read only the selected reply. Never union old swipes or deleted properties.
const tree=v=>v && typeof v==='object' && !Array.isArray(v);
export function snapshotFor(ctx,end=ctx?.chat?.length??0,rpg=false){
    let recent=2;
    for(let i=end-1;i>=0;i--){
        const m=ctx.chat[i];if(!m || m.is_system)continue;
        let data;
        if(rpg){
            data=messageStats(m);
            if(!data && recent>0)data=liveStats(ctx,{type:'message',message_id:i});
            recent--;
        }else{
            const id=m.swipe_id??0;
            const vars=Array.isArray(m.variables)?m.variables[id]:m.variables?.[id]??m.variables;
            const alt=m.swipe_info?.[id]?.extra;
            data=vars?.stat_data??alt?.stat_data??(!m.swipe_info || (id===0 && m.swipe_info.length<=1)?m.extra?.stat_data:null);
        }
        if(tree(data))return Object.keys(data).length?{data,source:'#'+(i+1),index:i}:
            {data:null,source:'#'+(i+1)+' 的 MVU 快照为空',index:i};
    }
    const stored=ctx?.chatMetadata?.variables?.stat_data;
    const data=rpg?asStats(stored)??liveStats(ctx,{type:'chat'}):stored;
    if(tree(data))return Object.keys(data).length?{data,source:'聊天变量',index:-1}:
        {data:null,source:'聊天 MVU 快照为空',index:-1};
    const ext=!ctx?.groupId && ctx?.characters?.[ctx.characterId]?.data?.extensions;
    const base=rpg?asStats(ext?.tavern_helper?.variables?.stat_data)??asStats(ext?.TavernHelper_characterScriptVariables?.stat_data)??
        liveStats(ctx,{type:'character'}):(ext?.tavern_helper?.variables??ext?.TavernHelper_characterScriptVariables)?.stat_data;
    if(tree(base) && Object.keys(base).length)return {data:base,source:'角色卡变量',index:-1};
    return {data:null,source:'未找到 MVU 快照',index:-1};
}

export function rpgSnapshot(ctx,end=ctx?.chat?.length??0){
    const snap=snapshotFor(ctx,end,true);
    if(snap.source==='未找到 MVU 快照')return statusPanel(ctx,end)??snap;
    return snap;
}
export function sourceLabel(value){
    if(value.panel || value.source.includes('MVU'))return value.source;
    return 'MVU '+value.source;
}

const aliases=new Map(Object.entries({好感:'好感度',affection:'好感度',trust:'信任度',疲劳度:'疲劳',受伤:'伤势',inventory:'背包',is_present:'在场'}));
export const canonical=k=>aliases.get(k)??k;
const groups=new Set(['人物','人物列表','角色','角色列表','角色状态','人物状态','角色数据','NPC','npc','characters','同伴','主要人物']);
const playerKeys=new Set(['玩家','主角','user','{{user}}']);
const collections=new Map(Object.entries({物品:'物品',物品栏:'物品',背包:'物品',仓储:'仓储',伤势:'伤势',伤口:'伤势',状态:'状态',关系:'关系'}));
const fields=new Set('好感度 信任度 信任 恨意值 声望 体能 耐久 压力 卫生 疲劳 饱食 水分 疼痛 流血'.split(' '));
const unnamed=/^(?:路人|侍女|侍卫|守卫|店小二|小二|伙计|客人|士兵|老板|掌柜|丫鬟|NPC|村民|男主|女主|旁白|群像)[甲乙丙丁一二三四\d]*$/i;
export const named=s=>typeof s==='string' && /^[\p{L}][\p{L}\p{M}\d·' -]{0,22}$/u.test(s) && !unnamed.test(s);
export const mainName=ctx=>ctx.characters?.[ctx.characterId]?.name || ctx.name2 || '';
export function actorKey(who,field,name){
    return JSON.stringify([who,field,name]);
}
export function cardMeters(ctx,index,rpg=false){
    const end=index<0?ctx.chat.length:index+1;
    const snap=rpg?rpgSnapshot(ctx,end):snapshotFor(ctx,end),main=mainName(ctx);
    const text=String(ctx.chat[index]?.mes??'').slice(-1500);
    const owned=new Set(),protectedFields=new Set(),meters=[],actors=new Map();
    let left=16000;
    function visit(v,path=[],who='',present=null){
        if(!v || typeof v!=='object' || path.length>12 || --left<0)return;
        const key=path.at(-1);
        if(groups.has(path.at(-2)) || (path.length===1 && (key===main || fieldsIn(v))) || playerKeys.has(key) || (key && key===ctx.name1)){
            who=playerKeys.has(key)||key===ctx.name1?'玩家':(v.姓名??v.name??key);
            if(typeof who!=='string')who='';
            const presence=v.在场??v.is_present;
            const flag=Array.isArray(presence)?presence[0]:presence;
            present=[false,0,'否','离场','不在场','false'].includes(flag)?false:[true,1,'是','在场','true'].includes(flag)?true:null;
            if(who && who!=='玩家')actors.set(who,{present,traits:v.主要性格??v.核心性格??v.性格核心??v.核心特质??v.性格??v.性格特点??v.人物性格??v.personality,
                aliases:[v.称呼,...(Array.isArray(v.别名)?v.别名:[v.别名])].filter(named).slice(0,5)});
        }
        for(const [raw,child] of Object.entries(v)){
            if(--left<0)break;
            const k=canonical(raw),value=Array.isArray(child)&&child.length===2&&typeof child[1]==='string'?child[0]:child;
            const field=collections.get(canonical(key));
            if(field && !['属性','说明','描述'].includes(k))protectedFields.add(actorKey(who||'玩家',field,k));
            if(value && typeof value==='object'){visit(value,[...path,raw],who,present);continue;}
            if(!fields.has(k) || !Number.isFinite(value))continue;
            owned.add(k);
            const owner=who||'玩家';
            if(['好感度','信任度','信任'].includes(k) && who && who!=='玩家'){
                const f=k==='好感度'?'关系':'信任';
                owned.add(f);protectedFields.add(actorKey('玩家',f,who));
            }else protectedFields.add(actorKey(owner,k,k));
            if(present===false)continue;
            const rank=owner==='玩家'?5:text.includes(owner)?6:present===true?4:owner===main?3:0;
            meters.push({path:[...path,k].join('/'),value,rank,owner});
        }
    }
    function fieldsIn(v){return Object.keys(v).some(k=>fields.has(canonical(k)) || ['在场','主要性格','核心性格','性格核心','核心特质','性格','personality'].includes(k));}
    visit(snap.data);
    const relevant=meters.filter(m=>m.rank || (!main && actors.size<=1)).sort((a,b)=>b.rank-a.rank);
    const counts=new Map();
    const keep=relevant.map(m=>{
        const order=counts.get(m.owner)??0;counts.set(m.owner,order+1);
        return {...m,order};
    }).sort((a,b)=>a.order-b.order || b.rank-a.rank);
    // A generated status panel is a reference. It cannot own ledger fields
    // or prevent a new injury, relationship change or other update.
    return {owned:snap.panel?[]:[...owned],protectedFields:snap.panel?[]:[...protectedFields],actors,source:snap.source,panel:!!snap.panel,
        meters:Object.fromEntries(keep.slice(0,80).map(m=>[m.path,m.value])),limited:left<0};
}
export function visibleState(ctx,state,index=-1){
    const {protectedFields,actors}=cardMeters(ctx,index,true);
    if(actors.size || protectedFields.length)state={...state,actors,protectedFields};
    if(!protectedFields.length)return state;
    const keys=new Set(protectedFields);
    return {...state,entries:Object.fromEntries(Object.entries(state.entries).filter(([,e])=>
        e.editId || !keys.has(actorKey(e.who===state.player?'玩家':e.who,e.field,e.name))))};
}
