// Read only explicit fields in enabled, single-person entries. Never send book prose.
const cache=new WeakMap();
// Match alternate names locally against visible dialogue. These keys must
// never become character labels, prompt text, stored evidence or log data.
const alternateNames=new WeakMap();
export const localNames=person=>alternateNames.get(person)??[];
const presence=new WeakMap();
export const acuRoster=cast=>presence.get(cast);
export function rememberPresence(cast,flags){presence.set(cast,new Map(flags));}
export function collectCast(entries,out=new Map()){
    for(const entry of Object.values(entries??{})){
        if(!entry || entry.disable || entry.disabled || entry.enabled===false || typeof entry.content!=='string')continue;
        if(/(?:^|-)ACU-(?:CustomExport-)?(?:重要角色表|角色表|人物表)(?:-|$)/i.test(entry.comment??entry.name??'')){
            for(const line of entry.content.slice(0,24000).split(/\r?\n/)){
                const cells=line.trim().split('|').map(x=>x.trim());
                if(cells[0] || !cells[1] || cells[1].length>32)continue;
                const flag=cells.filter(v=>/^(在场|离场|不在场)$/.test(v));
                if(flag.length!==1)continue;
                if(!presence.has(out))presence.set(out,new Map());
                presence.get(out).set(cells[1],flag[0]==='在场');
            }
            continue;
        }
        const lines=entry.content.slice(0,24000).split(/\r?\n/).map(s=>s.trim().replace(/^[-*#\s]+/,''));
        const values=label=>lines.map(line=>line.match(new RegExp('^(?:'+label+')[：:]\\s*(.+)$','i'))?.[1]?.trim()).filter(Boolean);
        const names=values('姓名|名字|角色名|name');
        if(names.length>1)continue;
        const alias=values('代称|称呼|别名|alias')[0]??names[0]?.match(/(?:代称|称呼|别名)(?:为|是)?[「“"]([^」”"]+)/)?.[1];
        const valid=v=>{
            const s=v?.split(/[，,、；;（(。]/)[0].replace(/^[「“"『]|[」”"』]$/g,'').trim();
            return /^[\p{L}][\p{L}\p{M}\d·' -]{0,22}$/u.test(s) && !/^(未知|不详|无|姓名|佚名|匿名|unknown)$/i.test(s)?s:'';
        };
        const name=valid(names[0])||valid(alias);
        let traits=values('主要性格|核心性格|核心特质|性格核心')[0]||values('性格|性格特点|性情|个性|personality')[0];
        const rate=values('主要性格表现概率|主要性格概率|性格表现概率|性格阈值|性格触发概率')[0]?.normalize('NFKC').match(/^(\d{1,3})\s*%?$/);
        if(rate && +rate[1]<=100 && traits)traits='性格阈值'+rate[1]+'%｜'+traits;
        if(!name || !traits || /[<>{}]/.test(traits))continue;
        const person={traits:traits.slice(0,480),aliases:[valid(alias)].filter(a=>a && a!==name)};
        const others=lines.map(s=>s.match(/^(?:(?:秘密|隐藏信息|身份)[：:]\s*)?(?:真名字?|真实姓名|本名|原名|真实名字|true name)\s*(?:为|是|[：:])\s*[「『“"]?([\p{L}·]{2,20})(?=[」』”"。，、,\s；;]|$)/iu)?.[1])
            .filter(s=>s && valid(s) && s!==name && !/未知|不详|不公开|保密|秘密|未透露|没有/.test(s));
        if(others.length===1)alternateNames.set(person,others);
        out.set(name,person);
    }
    return out;
}
export function rememberCast(ctx,people){
    const card=ctx.characters?.[ctx.characterId];
    if(card && !ctx.groupId)cache.set(card,{id:ctx.chatId,people});
}
export function castFor(ctx){
    const card=ctx.characters?.[ctx.characterId],saved=cache.get(card);
    if(saved && saved.id===ctx.chatId && !ctx.groupId)return saved.people;
    return collectCast(card?.data?.character_book?.entries);
}
export function isScenario(name){
    return /模拟器|模拟游戏|群像|世界模拟|旁白|主持人|故事生成器|人生模拟/.test(name);
}
