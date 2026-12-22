// Read only explicit fields in enabled, single-person entries. Never send book prose.
const cache=new WeakMap();
export function collectCast(entries,out=new Map()){
    for(const entry of Object.values(entries??{})){
        if(!entry || entry.disable || entry.disabled || entry.enabled===false || typeof entry.content!=='string')continue;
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
        out.set(name,{traits:traits.slice(0,480),aliases:[valid(alias)].filter(a=>a && a!==name)});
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
