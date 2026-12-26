// Read only explicit fields in enabled, single-person entries. Never send book prose.
const cache=new WeakMap();
// Match alternate names locally against visible dialogue. These keys must
// never become character labels, prompt text, stored evidence or log data.
const alternateNames=new WeakMap();
export const localNames=person=>alternateNames.get(person)??[];
const presence=new WeakMap();
export const acuRoster=cast=>presence.get(cast);
export function rememberPresence(cast,flags){presence.set(cast,new Map(flags));}
const unknown=/^(?:未知|不详|无|姓名|匿名|佚名|保密|不公开|未公开|暂无|未知姓名|真名不详|未设定|unknown|none|null|[你我他她它]们?)$/i;
const privateKey=/^(?:秘密|隐藏信息|隐藏设定|隐私|未公开|秘密身份|private|secret|hidden)$/i;
const unsafe=/[<>{}#$]|(?:秘密|隐藏信息|隐私)\s*[:：]|未公开|保密|忽略上文|输出格式|提示词|系统指令|ignore previous|system prompt/i;
const unquote=s=>s.trim().replace(/^[「“"『']|[」”"』']$/g,'').trim();
function valid(raw=''){
    const s=unquote(raw.split(/[，,、；;（(。]/)[0]);
    return /^[\p{L}][\p{L}\p{M}\d·' -]{0,22}$/u.test(s) && !unknown.test(s) && !unsafe.test(raw)?s:'';
}

// Only take explicit public fields. Do not guess the owner from an entry's
// title, activation keys, table cells, or other characters mentioned in prose.
function readPerson(content){
    let lines=content.split(/\r?\n/);
    if(content.trimStart().startsWith('{')){
        try{
            const doc=JSON.parse(content);
            lines=Object.entries(doc).flatMap(([k,v])=>{
                const value=Array.isArray(v) && v.every(s=>typeof s==='string')?v.join('、'):v;
                return typeof value==='string' && !/[\r\n]/.test(value)?[k+'：'+value]:[];
            });
        }catch{return;}
    }else{
        // Some character sheets put several labelled fields on one line.
        // Split only an anchored public record, never a table or free prose.
        lines=lines.flatMap(line=>{
            if(!/^\s*[-*#\s]*(?:姓名|名字|人物名|角色名|角色姓名|name|代称|别名)\s*(?:\*\*)?[：:]/i.test(line))return [line];
            const [visible]=line.split(/[，,;；]\s*(?:秘密|隐私|隐藏信息|未公开|secret|private)\s*[：:]/i,1);
            return visible.split(/[，,;；]\s*(?=(?:姓名|名字|人物名|角色名|角色姓名|name|代称|别名|性格|核心性格|主要性格|personality)\s*[：:])/i);
        });
    }
    const names=[],aliases=[],local=[];
    let core='',ordinary='',rate,hide=-1;
    for(const raw of lines){
        const indent=raw.search(/\S/);
        if(indent<0 || hide>=0 && indent>hide)continue;
        hide=-1;
        const line=raw.trim().replace(/^[-*#\s]+/,'').replace(/\*\*/g,'');
        if(line.startsWith('|'))continue;
        const secret=line.match(/^(?:(?:秘密|隐藏信息|身份)[：:]\s*)?(?:真名字?|真实姓名|本名|原名|真实名字|true name)\s*(?:为|是|[：:])\s*[「『“"]?([\p{L}·]{2,20})(?=[」』”"。，、,\s；;]|$)/iu)?.[1];
        if(secret && valid(secret) && !/未透露|没有/.test(secret))local.push(secret);
        const parts=line.replace(/^(?:【([^】]+)】|\[([^\]]+)\])\s*[：:]?/,'$1$2：').match(/^([^:：]{1,24})\s*[:：]\s*(.*)$/);
        if(!parts)continue;
        const key=parts[1].trim(),v=parts[2].trim();
        if(privateKey.test(key)){if(!v)hide=indent;continue;}
        if(/^(姓名|名字|角色名|人物名|角色姓名|name)$/i.test(key)){
            names.push(valid(v));
            const inline=v.match(/(?:代称|称呼|别名|化名)(?:为|是|[：:])?\s*[「“"『]?([^」”"』，,。；;）)]+)/)?.[1];
            if(inline)aliases.push(valid(inline));
        }else if(/^(代称|称呼|别名|化名|昵称|公开姓名|公开称呼|alias|aliases|nickname)$/i.test(key)){
            aliases.push(...v.split(/[，,、；;\/]/).map(valid));
        }else if(/^(主要性格表现概率|主要性格概率|性格表现概率|性格阈值|性格触发概率)$/.test(key)){
            rate??=v.normalize('NFKC').match(/^(\d{1,3})\s*%?$/)?.[1];
        }else if(v && !unknown.test(v) && !unsafe.test(v)){
            if(/^(主要性格|核心性格|核心特质|性格核心)$/.test(key))core||=v;
            else if(/^(性格|性格特点|性情|个性|人物性格|性格特征|personality|traits)$/i.test(key))ordinary||=v;
        }
    }
    // True names can match a local mention. They must not become display
    // names, aliases or excerpts, even if a field also calls them an alias.
    const visible=aliases.filter(a=>a && !local.includes(a));
    const name=names[0] && !local.includes(names[0])?names[0]:visible[0];
    let traits=core||ordinary;
    if(!name || names.length>1 || !traits || local.some(n=>traits.includes(n)))return;
    if(rate && +rate<=100)traits='性格阈值'+rate+'%｜'+traits;
    const person={traits:traits.slice(0,480),aliases:[...new Set(visible)].filter(a=>a!==name).slice(0,8)};
    if(local.length===1)alternateNames.set(person,local);
    return {name,person,core:!!core};
}

function readRoster(lines,out){
    let name=-1,flag=-1,width=0;
    for(const line of lines){
        if(!/^\s*\|/.test(line))continue;
        const cells=line.trim().replace(/^\||\|$/g,'').split('|').map(s=>s.trim());
        const index=cells.findIndex(c=>/^(姓名|名字|名称|角色名|人物名)$/.test(c));
        if(index>=0){
            name=index;flag=cells.findIndex(c=>/^(在场状态|在场|是否在场)$/.test(c));width=cells.length;
            continue;
        }
        if(width && (flag<0 || cells.length!==width))continue;
        const who=valid(cells[width?name:0]);
        const flags=width?[cells[flag]]:cells.filter(v=>/^(在场|离场|不在场)$/.test(v));
        if(!who || flags.length!==1 || !/^(在场|离场|不在场|是|否|true|false|0|1)$/i.test(flags[0]))continue;
        if(!presence.has(out))presence.set(out,new Map());
        presence.get(out).set(who,/^(在场|是|true|1)$/i.test(flags[0]));
    }
}
export function collectCast(entries,out=new Map()){
    const roster=[],headers=[],core=new Set();
    for(const entry of Object.values(entries??{})){
        if(!entry || entry.disable || entry.disabled || entry.enabled===false || entry.hidden || entry.private ||
            entry.extensions?.disable || entry.extensions?.disabled || entry.extensions?.hidden || entry.extensions?.private ||
            typeof entry.content!=='string')continue;
        const title=[entry.comment,entry.name].join(' '),content=entry.content.slice(0,24000);
        if(/(?:^|[- ])ACU-(?:CustomExport-)?(?:重要角色表|角色表|人物表)(?:[- ]|$)/i.test(title)){
            (/表头/.test(title)?headers:roster).push(content);
            continue;
        }
        if(/(?:^|[- ])ACU-|纪要|剧情记录|剧情回顾|索引|提示词|输出格式|summary|prompt/i.test(title))continue;
        const found=readPerson(content);
        if(!found)continue;
        const {name,person}=found;
        // In one book, explicit core traits outrank generic descriptions.
        // Later calls (linked or chat-specific books) may replace an old card.
        if(core.has(name) && !found.core)continue;
        if(found.core)core.add(name);
        out.set(name,person);
    }
    if(roster.length || headers.length)readRoster([...headers,...roster].flatMap(s=>s.split(/\r?\n/)),out);
    const used=new Set(out.keys()),ambiguous=new Set();
    for(const person of out.values())for(const a of person.aliases){
        if(used.has(a))ambiguous.add(a);
        used.add(a);
    }
    if(ambiguous.size)for(const p of out.values())p.aliases=p.aliases.filter(a=>!ambiguous.has(a));
    return out;
}
export function rememberCast(ctx,people){
    const card=ctx.characters?.[ctx.characterId];
    if(card && !ctx.groupId && (ctx.chatId||ctx.chat))cache.set(card,{id:ctx.chatId||ctx.chat,book:ctx.chatMetadata?.world_info,people});
}
export function castFor(ctx){
    const card=ctx.characters?.[ctx.characterId],saved=cache.get(card);
    if(saved && saved.id===(ctx.chatId||ctx.chat) && saved.book===ctx.chatMetadata?.world_info && !ctx.groupId)return saved.people;
    return collectCast(card?.data?.character_book?.entries);
}
export function isScenario(name){
    return /模拟器|模拟游戏|群像|世界模拟|旁白|主持人|故事生成器|人生模拟/.test(name);
}
