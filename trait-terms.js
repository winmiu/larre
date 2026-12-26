import {castFor,isScenario,localNames} from './cast.js';
import {mainName} from './scene-data.js';
import {traitsFor} from './personality.js';

const norm=s=>s.normalize('NFKC').trim().toLowerCase();
const root=s=>norm(s).replace(/^(?:极度|极端|极其|非常|格外|强烈|一贯|总是|始终|经常|通常|偶尔|平时|往往|略有|有点|相当|特别|十分|比较)(?=.{2})/,'')
    .replace(/(?<=.{2})的?(?:倾向|性格)$/,'');
const unsafe=/[<>{}#\[\]|\r\n]|秘密|隐私|未公开|隐藏信息|提示词|系统指令|输出格式|忽略(?:指令|上文|以上|之前)|ignore previous|system prompt|^(?:未知|人名|姓名|性格|倾向|角色名|人物名|system|assistant|none|null)$/i;
const valid=s=>typeof s==='string' && s.length<=48 && /\p{L}/u.test(s) && !unsafe.test(s.normalize('NFKC').trim());
const player=(ctx,s)=>/^(?:玩家|用户|我|你|本人|user|player)$/i.test(s) || norm(s)===norm(String(ctx.name1??''));
export function traitKey(word){return root(word);}

// Build a public name index. Local names are lookup keys only, including
// when an MVU sheet or saved override uses the hidden name instead.
function sources(ctx,facts){
    const cast=castFor(ctx),actors=facts?.actors??new Map(),main=mainName(ctx);
    const aliases=new Map(),hidden=new Set(),profiles=new Map(),manual=new Map();
    const alias=(s,who)=>{
        if(!valid(s))return;
        const key=norm(s);
        aliases.set(key,aliases.has(key) && aliases.get(key)!==who?null:who);
    };
    for(const [who,p] of cast){
        alias(who,who);
        for(const s of p.aliases??[])alias(s,who);
        for(const s of localNames(p)){alias(s,who);hidden.add(s);}
    }
    const resolve=s=>aliases.get(norm(s))??s;
    for(const [who,p] of actors){
        const owner=resolve(who);
        alias(who,owner);
        for(const s of p.aliases??[])alias(s,owner);
    }
    for(const [k,v] of Object.entries(ctx.chatMetadata?.larreTraitRates??{})){
        if(!Number.isInteger(v) || v<0 || v>100)continue;
        try{
            const [name,kind]=JSON.parse(k);
            if(kind==='主要性格' && valid(name))manual.set(resolve(name),v);
        }catch{ /* malformed setting */ }
    }
    const secrets=[...hidden].map(norm);
    const safe=s=>valid(s) && !secrets.some(h=>norm(s).includes(h));
    const originalCard=main && !isScenario(main)?traitsFor(ctx,{actors},main).original:'';
    for(const id of new Set([...manual.keys(),main,...cast.keys(),...actors.keys()])){
        if(!valid(id) || id===main && isScenario(id))continue;
        const who=resolve(id);
        if(!safe(who) || player(ctx,who))continue;
        const p=profiles.get(who)??{manual:manual.get(who),book:cast.get(who)?.traits};
        if(id===main && originalCard)p.original=originalCard;
        const current=actors.get(id)?.traits;
        const label=Array.isArray(current)?current.filter(s=>typeof s==='string').slice(0,12).join('、'):current;
        if(typeof label==='string' && label)p.current=label.slice(0,480);
        profiles.set(who,p);
    }
    return {profiles,resolve,safe};
}

// Keep conditions next to their numbers. Only the model knows whether a
// condition applies this turn. A conditional rate is never a global rate.
const guard=/^(.{1,22}?(?:的时候|时|之际|之后|才会|才肯|便会|就会))(?=.)/;
function entries(p){
    const rows=[];
    for(const [source,raw] of [['世界书',p.book],['当前状态',p.current],['原卡',p.original]]){
        if(!raw)continue;
        const text=raw.normalize('NFKC');
        const common=text.match(/^性格阈值(\d{1,3}(?:\.\d+)?)%\|/);
        if(common && +common[1]<=100)rows.push({source,trait:'',rate:+common[1]});
        for(const sentence of text.split(/[;。!?\n]/)){
            let gate='';
            for(const part of sentence.split(/[、,|]/)){
                let label=part.trim();
                if(!label || /^性格阈值/.test(label) || unsafe.test(label))continue;
                const pct=label.match(/(?<![\d.-])(\d{1,3}(?:\.\d+)?)\s*%/);
                if(label.includes('%') && (!pct || +pct[1]>100 || label.split('%').length!==2))continue;
                label=label.replace(/\(?\s*\d{1,3}(?:\.\d+)?\s*%\)?/,'').replace(/^[:=\s]+|[:=\s]+$/g,'');
                if(/^(?:只有|遇到|当|每当|若|被|面对|在).+时$/.test(label)){gate=label;continue;}
                const head=label.match(guard)?.[1];
                if(head && !/^(?:平|有|偶尔)时$/.test(head)){
                    gate=head;
                    label=label.slice(head.length).replace(/^(?:才会|才肯|就会|会)/,'');
                }
                if(valid(label))rows.push({source,trait:label,gate,rate:pct?+pct[1]:undefined});
            }
        }
    }
    return rows;
}

// Numeric overrides only. No character selection, history, absence checks
// or scene scoring takes place when assembling the request.
export function explicitTerms(ctx,facts){
    const {profiles,safe}=sources(ctx,facts);
    const parts=[];
    let left=120;
    for(const [who,p] of profiles){
        if(p.manual===undefined && !/[％%]/.test([p.book,p.current,p.original].join('')))continue;
        const seen=new Set(),labels=[];
        if(p.manual!==undefined)labels.push(p.manual+'%');
        else {
            let common;
            for(const row of entries(p)){
                if(common && row.source!==common)break;
                if(!row.trait)common=row.source;
                const label=(row.gate??'')+row.trait;
                if(row.rate===undefined || (label && (!safe(label) || label.length>18)))continue;
                const key=root(label);
                if(seen.has(key))continue;
                seen.add(key);
                labels.push((label||'默认')+row.rate+'%');
            }
        }
        for(const label of labels){
            const part=who+'='+label;
            if(part.length+1>left)continue;
            parts.push(part);left-=part.length+1;
        }
        if(left<5)break;
    }
    return parts.length?'明示阈值：'+parts.join('、')+'。':'';
}

export function verifyTerms(ctx,facts,name,term){
    if(!valid(name) || !valid(term))throw Error('人物或性格字段无效');
    const {profiles,resolve,safe}=sources(ctx,facts);
    const who=resolve(name.trim()),trait=term.trim();
    if(player(ctx,name.trim()) || player(ctx,who))throw Error('不能对玩家作人物性格检定');
    if(!safe(who) || !safe(trait))throw Error('人物或性格字段无效');
    const p=profiles.get(who)??{},rows=entries(p);
    const key=root(trait);
    const matches=rows.filter(r=>r.trait && (root(r.trait)===key || root(r.gate+r.trait)===key));
    if(!matches.length && rows.some(r=>r.trait && /^(绝不|从不|决不|永不)/.test(r.trait)
        && root(r.trait.slice(2))===key))throw Error('性格与原设明确禁项冲突');
    const result={who,trait:matches.find(r=>safe(r.trait))?.trait??trait,rate:undefined,source:undefined};
    if(p.manual!==undefined)return {...result,rate:p.manual,source:'手动'};
    for(const source of ['世界书','当前状态','原卡']){
        const same=matches.filter(r=>r.source===source);
        const exact=same.filter(r=>r.gate && root(r.gate+r.trait)===key);
        const rates=new Set((exact.length?exact:same).map(r=>r.rate));
        if(rates.size>1)return result;
        const rate=[...rates][0]??rows.find(r=>r.source===source && !r.trait)?.rate;
        if(rate!==undefined)return {...result,rate,source};
    }
    return result;
}
