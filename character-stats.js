import {attributes,dossierFor,nativeScores,playerName,withDossier} from './rpg-dossier.js';
import {currentState,statRanges} from './rpg-engine.js';
import {fieldPage,selectedPages} from './rpg-sheets.js';
import {campaignScope} from './rpg-scope.js';
import {skillRank} from './rpg-rules.js';
import {changedAt,promptRow} from './ledger-age.js';
import {isCurrent} from './condition.js';

export const statsKey='larreCharacterStats';
export const meters=['经验','决心','体能','压力','饱食','水分','疲劳','卫生'];
const statFields=new Set(['属性','技能','技能经验',...meters]);
const keyOf=({who,field,name})=>JSON.stringify([who,field,name]);
const validName=s=>typeof s==='string' && s.trim().length>0 && s.length<=64 && !/[<>{}\u0000-\u001f]/.test(s);
const storeFor=(ctx,p)=>ctx.chatMetadata??p;
const readStats=(ctx,p)=>ctx.chatMetadata?.[statsKey]??p?.[statsKey];

export function playerFor(ctx,p) {
    const fallback=String(ctx.name1||ctx.chat.findLast(m=>m?.is_user)?.name||'玩家').replace(/[<>{}\u0000-\u001f]/g,'').trim().slice(0,64);
    return dossierFor(ctx,p)?.player || readStats(ctx,p)?.player || fallback || '玩家';
}

// One manual baseline per field, never a copy of the whole ledger. Subsequent
// changes carry that field's editId, so a swipe can undo growth without losing the edit.
export function characterState(ctx,p,prior) {
    const state=prior??currentState(ctx.chat);
    const dossier=dossierFor(ctx,p), stats=readStats(ctx,p), player=playerFor(ctx,p);
    // The panel includes the selected reply. A generation must never read
    // scores from the candidate it is about to replace.
    const index=prior?ctx.chat.findLastIndex(m=>m?.is_user):-1;
    const native=nativeScores(ctx,player,index<0?ctx.chat.length:index+1);
    if(!stats && !dossier && !Object.keys(native).length && !Object.values(state.entries).some(r=>r.field==='属性' && playerName(r.who,player)===player))return state;
    const result=withDossier(state,dossier?.status==='ready'?dossier:{status:'ready',player});
    for(const [name,value] of Object.entries(native)){
        const row={who:player,field:'属性',name,value,reason:'卡内变量'};
        if(!result.entries[keyOf(row)]?.editId)result.entries[keyOf(row)]=row;
    }
    for(const row of stats?.rows??[]) {
        const k=keyOf(row);
        if(row.editId && result.entries[k]?.editId!==row.editId)result.entries[k]=row;
    }
    result.tracked=Boolean(stats?.rows?.some(e=>e.who===player) || dossier?.status==='ready');
    result.editRevision=stats?.revision;
    return result;
}

export function actorStats(state,player,who) {
    const rows=who?terminalRows(state,player).current:Object.values(state.entries);
    return rows.filter(e=>isStat(e) &&
        (!who || playerName(e.who,player)===who));
}
export const isStat=e=>statFields.has(e.field) && Number.isFinite(e.value);

export function statRule(field) {
    return field==='体能'?'contest':meters.slice(3).includes(field)?'survival':'growth';
}

function planStats(ctx,p,actor,patch) {
    const player=playerFor(ctx,p), who=playerName(actor.trim(),player);
    if(who!==player && !validName(who))throw Error('请填写有效的人物名，最多 64 个字。');
    if(!patch.length)throw Error('还没有修改数值。');
    const previous=readStats(ctx,p), revision=(previous?.revision??0)+1;
    const rows=new Map((previous?.rows??[]).map(row=>[keyOf(row),row]));
    const rested=currentState(ctx.chat).rest;
    const pages=new Set(selectedPages(p)),flags={...p.rpgFlags},seen=new Set();
    for(const {field,name,value} of patch) {
        if(!statFields.has(field) || !validName(name))throw Error('请检查项目名称，最多 64 个字。');
        const [lo,hi]=statRanges[field];
        if(!Number.isInteger(value) || value<lo || value>hi || (field==='技能' && value%2))
            throw Error(name+' 应为 '+lo+'～'+hi+' 的整数'+(field==='技能'?'，熟练只用偶数':'')+'。');
        const row={who,field,name:name.trim(),value,reason:'手动调整',editId:revision};
        if(['体能','疲劳','压力'].includes(field))row.rested=rested;
        const key=keyOf(row);
        if(seen.has(key))throw Error('项目重名，请检查「'+row.name+'」。');
        seen.add(key);rows.set(key,row);
        pages.add(fieldPage(field));
        if(flags[statRule(field)]===false)flags[statRule(field)]=true;
    }
    return {target:storeFor(ctx,p),data:{revision,player,rows:[...rows.values()]},options:{rpgPages:[...pages],rpgFlags:flags}};
}

export async function saveStats(ctx,p,actor,patch,turn,saveSettings) {
    const {target,data,options}=planStats(ctx,p,actor,patch);
    const prior=target[statsKey], campaign=turn?.campaign;
    const previousOptions={rpgPages:p.rpgPages,rpgFlags:p.rpgFlags};
    const scope=campaignScope(p),next=campaignScope({...p,...options});
    // Adding the skills column must not unlock an already adjudicated turn.
    const keep=scope.key!==next.key && scope.matches(campaign);
    const oldKey=campaign?.scopeAfterEdit;
    if(keep)campaign.scopeAfterEdit=next.key;
    target[statsKey]=data;
    try {
        if(ctx.chatMetadata) {
            if(ctx.saveChat) {
                if(await ctx.saveChat()===false)throw Error('酒馆未能保存本局数据。');
            }
            else if(ctx.saveMetadataDebounced)ctx.saveMetadataDebounced();
            else throw Error('当前酒馆未提供聊天保存接口。');
        }
        Object.assign(p,options);
        saveSettings();
    } catch(error) {
        if(target[statsKey]===data) {
            for(const [key,old] of Object.entries(previousOptions)){
                if(old===undefined)delete p[key];else p[key]=old;
            }
            if(prior)target[statsKey]=prior;else delete target[statsKey];
            if(keep) {
                if(oldKey)campaign.scopeAfterEdit=oldKey;else delete campaign.scopeAfterEdit;
            }
        }
        throw error;
    }
}

const meterOrder=(a,b)=>(b.editId??0)-(a.editId??0) || changedAt(b)-changedAt(a) ||
    Number(b.name===b.field)-Number(a.name===a.field);

// Records are immutable evidence. Collapse aliases for a single meter per
// actor in the live view, keeping older observations accessible separately.
export function terminalRows(state,player=state?.player||'玩家'){
    const current=[], history=[],groups=new Map(),owned=new Set(state?.protectedFields);
    for(const e of Object.values(state?.entries??{})){
        if(!isCurrent(e))continue;
        if(meters.includes(e.field)){
            const owner=playerName(e.who,player)===player?'玩家':e.who;
            const key=JSON.stringify([owner,e.field,e.field]);
            if(!e.editId && owned.has(key)){history.push(e);continue;}
            if(!groups.has(key))groups.set(key,[]);
            groups.get(key).push(e);
        }else if(e.field==='状态' && !promptRow(e,state))history.push(e);
        else current.push(e);
    }
    for(const rows of groups.values()){
        const [best,...older]=rows.sort(meterOrder);
        if(older.some(e=>meterOrder(best,e)===0 && e.value!==best.value))history.push(best);
        else current.push(best);
        history.push(...older);
    }
    const recent=(a,b)=>changedAt(b)-changedAt(a);
    return {current:current.sort(recent),history:history.sort(recent)};
}

// Ledger names can describe different causes of a single meter. Use the
// selected branch's write order, never the insertion order of its keys.
function rpgHintRows(rows,state,player,text) {
    const keep=[],byMeter=new Map(),protectedFields=new Set(state.protectedFields);
    for(const e of rows) {
        const who=playerName(e.who,player),mine=who===player,meter=meters.includes(e.field);
        if(!mine) {
            const present=state.actors?.get(who)?.present;
            if(!who || present===false)continue;
            // Keep hand-edited abilities for checks when presence is unknown.
            if(!present && !text.includes(who) && !(e.editId && !meter))continue;
        }
        if(!meter){keep.push(e);continue;}
        const key=JSON.stringify([mine?'玩家':who,e.field,e.field]);
        if(!e.editId && protectedFields.has(key))continue;
        if(!byMeter.has(key))byMeter.set(key,[]);
        byMeter.get(key).push(e);
    }
    for(const group of byMeter.values()) {
        const [best]=group.sort(meterOrder);
        if(group.some(e=>meterOrder(best,e)===0 && best.value!==e.value))continue;
        const who=playerName(best.who,player);
        keep.push(who===best.who?best:{...best,who});
    }
    return keep;
}

// Keep stats separate from the short list of narrative facts. Limit optional
// rows by relevance, without losing any of the player's ten core attributes.
export function statHint(state,text='',classic=false) {
    const player=state.player||'玩家';
    const groups=new Map(),skills=new Set();
    const priority=e=>{
        if(e.who===player && e.field==='属性' && attributes.includes(e.name))return 100;
        return Number(text.includes(e.name))*32 + Number(text.includes(e.who))*16 +
            Number(!!e.editId && e.editId===state.editRevision)*16 + Number(!!e.editId)*8 +
            Number(e.who===player)*4 + Number(e.field==='属性')*2 + Number(e.field==='经验');
    };
    const all=actorStats(state,player);
    const rows=classic?all.filter(e=>e.editId):rpgHintRows(all,state,player,text);
    let left=520;
    for(const e of rows.sort((a,b)=>priority(b)-priority(a)||(b.editId??0)-(a.editId??0))) {
        const {who,field,name}=e;
        const parts=groups.get(who)??[who];
        let item;
        if(field==='技能'||field==='技能经验') {
            const key=JSON.stringify([who,name]);
            if(skills.has(key))continue;
            skills.add(key);
            const get=field=>state.entries[JSON.stringify([who,field,name])]?.value??0;
            const xp=get('技能经验');
            item=[name,'熟练+'+Math.max(get('技能'),skillRank(xp)),xp+'XP'];
        }else item=[meters.includes(field)?field:name,e.value];
        const n=JSON.stringify(item).length+1+(parts.length>1?0:JSON.stringify(who).length+3);
        if(n>left)continue;
        parts.push(item);groups.set(who,parts);left-=n;
    }
    return groups.size?'人物值优先'+JSON.stringify([...groups.values()]):'';
}

export function classicStats(ctx,p) {
    if(!readStats(ctx,p))return '';
    const i=ctx.chat.findLastIndex(m=>m?.is_user);
    const state=campaignScope(p).state(characterState(ctx,p,currentState(ctx.chat,Math.max(0,i))));
    const hint=statHint(state,String(ctx.chat[i]?.mes??''),true);
    return hint?'玩家='+state.player+'。'+hint:'';
}
