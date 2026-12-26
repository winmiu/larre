// Only read variables bound to this chat and this selected message. In
// particular, "latest" would see a discarded reply during regeneration.
const object=v=>v && typeof v==='object' && !Array.isArray(v);
export function asStats(value){
    if(object(value))return value;
    if(typeof value!=='string' || value.length>2000000 || !value.trimStart().startsWith('{'))return;
    try{const parsed=JSON.parse(value);if(object(parsed))return parsed;}catch{/* not a snapshot */}
}

export function messageStats(message){
    const id=message.swipe_id??0,slot=message.swipe_info?.[id],all=message.variables;
    const selected=all?.[id]??(!Array.isArray(all) && all);
    const single=id===0 && !(message.swipe_info?.length>1 || message.swipes?.length>1);
    return asStats(selected?.stat_data)??asStats(slot?.variables?.stat_data)??asStats(slot?.extra?.stat_data)??
        asStats(slot?.extra?.variables?.stat_data)??(single?asStats(message.extra?.stat_data)??asStats(message.extra?.variables?.stat_data):undefined);
}

export function liveStats(ctx,option){
    const {Mvu,TavernHelper,SillyTavern}=globalThis;
    if(!ctx?.chatId || !SillyTavern?.getContext || !(Mvu?.getMvuData || TavernHelper?.getVariables))return;
    if(option.type==='character' && (ctx.groupId || ctx.characterId==null))return;
    try{
        const active=SillyTavern.getContext();
        if(active?.chat!==ctx.chat || active.chatId!==ctx.chatId || active.characterId!==ctx.characterId ||
            active.groupId!==ctx.groupId)return;
    }catch{return;}
    for(const [api,method] of [[Mvu,'getMvuData'],[TavernHelper,'getVariables']]){
        if(typeof api?.[method]!=='function')continue;
        // Avoid cloning the whole chat variable store when already exposed.
        if(api===TavernHelper && option.type==='chat' && ctx.chatMetadata?.variables)continue;
        try{
            const snapshot=api[method](option);
            if(snapshot?.then){Promise.resolve(snapshot).catch(()=>{});continue;}
            const data=asStats(snapshot?.stat_data);
            // Some helpers return a blank template for an uninitialised
            // player input. Only a persisted empty snapshot is a clear.
            if(data && Object.keys(data).length)return data;
        }catch{/* host has not finished mounting this script */}
    }
}

// An authored status panel is a separate read-only source, never an MVU
// snapshot. Parse only public fields in the current visible assistant turn.
const playerFields=/^(存款|欠款|余额|金币|现金|体能|压力|疲劳|饱食|水分|卫生|疼痛|流血|声望)$/;
const relation=/^(.{1,24}?)(?:的)?(好感度|好感|信任度|信任|恨意值)$/;
const numeric=/^[+-]?\d{1,12}(?:\.\d{1,4})?$/;
function publicName(label,ctx){
    const name=label.trim().replace(/^NPC[_＿]/i,'').replace(/[（(][^()（）]{1,32}[)）]$/,'').trim();
    if(!/^[\p{L}][\p{L}\p{M}\d·' -]{0,22}$/u.test(name) || name===ctx.name1 ||
        /^(?:玩家|用户|主角|姓名|名字|名称|本人|未知|无|NPC|user|player|constructor|prototype)$/i.test(name) ||
        /隐藏|私密|秘密|未公开|计划|指令|提示词|secret|hidden|private/i.test(name))return '';
    return name;
}
export function statusPanel(ctx,end){
    for(let i=end-1;i>=0;i--){
        const m=ctx.chat[i];
        if(!m || m.is_system || m.is_user)continue;
        const text=m.swipes?.[m.swipe_id??0]??m.mes;
        if(typeof text!=='string' || !/<status_panel\b/i.test(text))return;
        const visible=text.replace(/<!--[\s\S]*?(?:-->|$)|<(story_prep|think|thinking|analysis|details|reasoning|pre|code)\b[^>]*>[\s\S]*?(?:<\/\1>|$)|\x60{3}[\s\S]*?(?:\x60{3}|$)/gi,'');
        const panel=[...visible.matchAll(/<status_panel\b[^>]*>([\s\S]*?)<\/status_panel>/gi)].at(-1)?.[1];
        if(!panel || panel.length>16000)return;
        const player={},actors=Object.create(null);
        let roster=false;
        for(const line of panel.split(/\r?\n/).slice(0,200)){
            if(/^[\s\-—]*当前(?:交互|互动)(?:人物|NPC)列表[\s\-—:：]*$/i.test(line)){roster=true;continue;}
            if(/^[-—]{2}/.test(line.trim())){roster=false;continue;}
            const cells=line.trim().match(/^\[([^\[\]\r\n]+)\]$/)?.[1]?.split('|').map(x=>x.trim());
            if(!cells || cells.length<2)continue;
            const [key,value]=cells;
            if(roster){
                const who=publicName(key,ctx);
                if(!who || !cells.slice(1).some(s=>/[:：]|^(在场|交谈|离场|不在场)$/.test(s)))continue;
                (actors[who]??={}).在场=!cells.slice(1).some(s=>/^(?:在场[:：])?(?:不在场|离场|否|false|0)$/i.test(s));
                continue;
            }
            if(!numeric.test(value))continue;
            if(playerFields.test(key))player[key]=Number(value);
            const match=key.match(relation);
            if(!match)continue;
            const who=publicName(match[1],ctx);
            if(who)(actors[who]??={})[match[2]]=Number(value);
        }
        if(!Object.keys(player).length && !Object.keys(actors).length)return;
        return {data:{玩家:player,角色:actors},index:i,source:'状态栏 #'+(i+1),panel:true};
    }
}
