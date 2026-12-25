// Fictional RPG units. Time is taken only from a verified story receipt.
export const woundLabel=n=>n===0?'已愈':n<=20?'轻伤':n<=50?'中伤':n<=80?'重伤':'危重';
const grades={擦伤:5,轻微:5,轻伤:10,中伤:35,中度:35,重伤:65,严重:65,危重:90,痊愈:0,已愈:0,无:0};
export function severity(value) {
    if(typeof value==='number' && Number.isInteger(value) && value>=0 && value<=100)return value;
    if(typeof value==='string' && Object.hasOwn(grades,value.trim()))return grades[value.trim()];
    return null;
}

export function activeBleeding(row){
    return row.field==='流血' && ![0,'0','已止血','止血','无','停止','已停止'].includes(row.value);
}

// Only explicit, unresolved conditions carry forward. Ordinary exhaustion,
// appetite changes and low meters are not diagnoses or death checks.
export function critical(row){
    if(row.field==='伤势')return severity(row.value)>80 && row.stable!==true;
    if(row.field!=='状态')return false;
    const value=String(row.value??'').trim();
    if(!value || /^(?:0|无|解除|已解除|已恢复|已结束|正常|已好转|稳定|已稳定|已脱险)$/.test(value) ||
        /脱离危险|转危为安|生命体征稳定|不再|解除|已死|死亡|已故/.test(value))return false;
    return /^(?:病危|危重|垂危|濒死|生命垂危|危在旦夕|命悬一线|生命危险|生命体征不稳)(?:状态|中)?$/.test(value) ||
        /^(?:病危|濒死|生命垂危|危重)$/.test(row.name) && /^(?:1|是|持续中?|未解除|恶化|加重)$/.test(value);
}

export function woundStep(value){
    return (value<=20?2:value<=50?6:value<=80?12:24)*3600;
}

export function conditionText(row){
    if(row.field!=='伤势')return row.value;
    const n=severity(row.value);
    if(n==null || !n)return row.value;
    return woundLabel(n)+' · '+n+'/100'+(row.treated?' · 已处理':n>50?' · 待处理':'')+
        (n>80?(row.stable?' · 已稳定':' · 未确认稳定'):'');
}

function operation(value){
    return typeof value==='string' && /^(set|note|add)$/i.test(value.trim()) ? value.trim().toLowerCase() : '';
}

// A saved change already contains the final value. A misplaced verb cannot
// be recovered from it, and must not overwrite an earlier valid entry.
export function cleanLedgerRow(row){
    return !!row && ![row.field,row.name,row.value,row.who,row.when].some(operation);
}

export function isCurrent(row){
    return cleanLedgerRow(row) && !(row.value===0 && ['物品','仓储','伤势','疼痛','流血'].includes(row.field)) &&
        !(row.field==='伤势' && severity(row.value)===0) &&
        !(row.field==='流血' && !activeBleeding(row)) &&
        !(row.field==='状态' && ['已解除','解除','已恢复','无'].includes(row.value));
}

// A short alternative to verbose model effects, with legacy object support.
const aliases={伤口:'伤势',伤情:'伤势',受伤:'伤势',出血:'流血',异常状态:'状态',人物状态:'状态',
    道具:'物品',物品栏:'物品',背包:'物品',库存:'物品',好感:'关系',好感度:'关系',人际关系:'关系',信任度:'信任',体力:'体能',疲劳度:'疲劳'};
export function normalizeEffect(raw){
    if(Array.isArray(raw)){
        // Models sometimes insert the object form's verb into a compact
        // tuple. Keep the relative order of all other columns, including when.
        const index=raw.findIndex(operation);
        if(index<0){
            const [field,name,value,who,when]=raw;
            raw={field,name,value,who,when};
        }else{
            const columns=raw.slice();
            const op=operation(columns.splice(index,1)[0]);
            let [field,name,value,who,when]=columns;
            if(columns.length>5 || columns.some(operation) ||
                (columns.length===3 && index===2 && value==='玩家'))return {field,name,op};
            if(typeof who==='number' && columns.length===4){when=who;who=undefined;}
            raw={field,name,op,value,who,when};
        }
    }
    if(!raw || typeof raw!=='object')return raw;
    // Only swap explicitly paired op/value slots. A holder is never evidence
    // of a missing value, nor may an ambiguous operation set a new owner.
    if(operation(raw.value) && raw.op!=null && !operation(raw.op))
        raw={...raw,op:operation(raw.value),value:raw.op};
    const field=Object.hasOwn(aliases,raw.field)?aliases[raw.field]:raw.field;
    let name=raw.name??raw.item??raw.target,who=raw.who??'玩家';
    if(!cleanLedgerRow({...raw,field,name,who}))return {...raw,field,name,who};
    if(['关系','信任'].includes(field) && (!name || name===field || name===raw.field) && who!=='玩家'){
        name=who;who='玩家';
    }
    if(!name && ['疲劳','体能','压力','流血','饱食','水分','卫生','疼痛','决心'].includes(field))name=field;
    let value=raw.value??raw.delta;
    const signed=typeof value==='string' && /^[+-]\d+$/.test(value.trim());
    let op=operation(raw.op) || (raw.op??(raw.delta!=null || signed?'add':'set'));
    if(field==='伤势' && severity(value)!=null && op!=='add'){value=severity(value);op='set';}
    if(field==='流血' && ['已止血','止血','无'].includes(value)){value=0;op='set';}
    if(field==='关系' && typeof value==='string' && !Number.isFinite(Number(value.normalize('NFKC'))) && op!=='add'){
        // Keep relationship labels separate from numerical affinity.
        return {...raw,field:'同伴',name,who,value,op:'note',reason:raw.reason||'关系变化'};
    }
    return {...raw,field,name,who,op,value,reason:raw.reason||'本楼已发生的变化'};
}

export function duration(plan){
    if(plan.seconds!=null)return plan.seconds;
    for(const [field,scale] of [['hours',3600],['minutes',60]]){
        if(plan[field]!=null)return /^(?:\d+)(?:\.\d+)?$/.test(String(plan[field]))?Number(plan[field])*scale:NaN;
    }
    return 0;
}

// A completed, stand-alone time statement can supply an omitted duration.
// Do not turn a plan, question, conditional or quoted dialogue into elapsed time.
export function elapsedFrom(text){
    const m=/^\s*(我(?:已经)?(?:休息|睡|睡觉|休养|静养)了|过去了|时间过去了)?(\d{1,3}|半|一|两|二|三|四|五|六|七|八|九|十)个?(小时|分钟|天)(后|过去了)?[。！! ]*$/u.exec(text);
    if(!m || (!m[1] && !m[4]))return null;
    const n=({半:0.5,一:1,两:2,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10})[m[2]]??Number(m[2]);
    return {seconds:n*({小时:3600,分钟:60,天:86400})[m[3]],rest:!!m[1]?.startsWith('我')};
}
