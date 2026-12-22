import {castFor,isScenario} from './cast.js';
import {cardMeters,mainName,named} from './scene-data.js';

function clean(value){
    if(Array.isArray(value))value=value.filter(v=>typeof v==='string').slice(0,12).join('、');
    if(typeof value!=='string')return '';
    const line=value.trim();
    return line.length>480?line.slice(0,479)+'…':line;
}
function traitsFor(ctx,facts,who){
    const card=ctx.characters?.[ctx.characterId];
    const source=card?.data??card;
    const labelled=String(source?.description??'').match(/(?:^|\n)\s*(?:性格|性格特点|人物性格|personality)\s*[:：]\s*([^\r\n]+)/i);
    const original=who===mainName(ctx)?clean(source?.personality)||clean(card?.personality)||clean(labelled?.[1]):'';
    const current=clean(facts.actors.get(who)?.traits);
    return {original,current};
}
function selected(msg){
    const id=msg.swipe_id??0;
    const info=msg.swipe_info?.[id];
    const extra=info?.extra??(id===0?msg.extra:null);
    const rec=extra?.larrePersonality;
    return typeof rec?.who==='string' && rec.who?rec:null;
}

// Store only the actor, the local cue, and changed traits on the selected reply.
// Older chats have no cue history. Never infer it from generated prose.
export function personalityRecord(ctx,facts,hint){
    const who=hint.who || (isScenario(mainName(ctx))?'':mainName(ctx));
    if(!who || typeof who!=='string')return null;
    const row={who:who.slice(0,80),cue:hint.hint||'',reason:hint.who?'':hint.reason};
    const traits=traitsFor(ctx,facts,who);
    const end=ctx.chat.findLastIndex(m=>m?.is_user);
    if(!traits.original && !traits.current)return row;
    for(let i=end-1;i>=Math.max(0,end-100);i--){
        const m=ctx.chat[i];if(!m || m.is_user || m.is_system)continue;
        const old=selected(m);
        if(old?.who!==who || !old.traits)continue;
        if(old.traits.original===traits.original && old.traits.current===traits.current)return row;
        break;
    }
    if(traits.original || traits.current)row.traits=traits;
    return row;
}

export function personalityList(ctx){
    const facts=cardMeters(ctx,-1),main=mainName(ctx);
    const people=new Map();
    function get(who){
        if(!people.has(who))people.set(who,{who,rows:[],...traitsFor(ctx,facts,who)});
        return people.get(who);
    }
    const scenario=isScenario(main);
    if(main && !scenario)get(main);
    const recent=(ctx.chat??[]).slice(-24).filter(m=>!m.is_system).map(m=>m.mes??'').join('\n');
    for(const [who,entry] of castFor(ctx)){
        if(named(who) && (who===main || facts.actors.get(who)?.present===true ||
            [who,...entry.aliases].some(name=>recent.includes(name))))get(who).book=entry.traits;
    }
    for(const [who,a] of facts.actors)if(a.present===true && named(who) && clean(a.traits))get(who);
    for(const [i,msg] of (ctx.chat??[]).entries()){
        if(!msg || msg.is_user || msg.is_system)continue;
        const record=selected(msg);
        if(!record || (scenario && record.who===main))continue;
        const person=get(record.who);
        if(record.traits)person.saved=record.traits;
        person.rows.push({...record,floor:i+1});
    }
    return [...people.values()];
}

export function bindPersonality(root,context){
    const panel=root.querySelector('#lr-personality');
    const el=(tag,text,cls)=>{
        const node=document.createElement(tag);node.textContent=text;
        if(cls)node.className=cls;
        return node;
    };
    const select=el('select','');
    select.setAttribute('aria-label','查看人物性格');
    const head=el('div','','lr-trait-head'),body=el('div','');
    const count=el('small','');
    head.append(select,count);panel.append(head,body);
    let people=[],chatKey;
    function draw(){
        body.replaceChildren();
        const person=people.find(p=>p.who===select.value);
        if(!person){body.append(el('p','尚未找到已出场人物的性格资料。可刷新资料重新读取世界书。','lr-help'));count.textContent='';return;}
        const {original,current,rows,saved}=person;
        const latest=rows.at(-1);
        count.textContent=rows.length+' 楼记录';
        function block(title,value){
            const card=el('article','','lr-trait-card');
            card.append(el('strong',title),el('div',value));body.append(card);
        }
        if(original)block('原卡性格',original);
        if(person.book && person.book!==original)block('世界书性格',person.book);
        if(current && current!==original)block('MVU 性格',current);
        if(!original && !current && !person.book)block(saved?'上次记录的性格':'性格资料',
            saved?.current || saved?.original || '未读取到明确的性格字段。');
        if(!latest){body.append(el('p','从下一次启用 larre 生成回复时开始记录。','lr-help'));return;}
        const label=r=>r.cue || (r.reason?'沿用原设 · '+r.reason:'沿用原设');
        block('最近表达 · #'+latest.floor,label(latest));
        const history=rows.filter(r=>r.cue || r.traits);
        if(history.length){
            const details=el('details','','lr-trait-history');
            details.append(el('summary','设定与表达提示 · '+history.length));
            for(const r of history.reverse()){
                const item=el('div','','lr-trait-item');
                item.append(el('strong','#'+r.floor));
                if(r.traits?.original)item.append(el('div','原卡 · '+r.traits.original));
                if(r.traits?.current)item.append(el('div','MVU · '+r.traits.current));
                if(r.cue)item.append(el('div',r.cue));
                details.append(item);
            }
            body.append(details);
        }
        body.append(el('small','表达提示只供本楼参考，不改变原卡性格。','lr-help'));
    }
    select.addEventListener('change',draw);
    return ()=>{
        if(panel.hidden)return;
        const ctx=context(),key=JSON.stringify([ctx.chatId,ctx.groupId,ctx.characterId]);
        const previous=key===chatKey?select.value:'';
        chatKey=key;people=personalityList(ctx);
        select.replaceChildren(...people.map(p=>new Option(p.who,p.who)));
        head.hidden=!people.length;
        if(people.some(p=>p.who===previous))select.value=previous;
        draw();
    };
}
