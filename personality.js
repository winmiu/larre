import {traitRates,setRate,checkText} from './trait-check.js';
import {castFor,isScenario} from './cast.js';
import {cardMeters,mainName,named} from './scene-data.js';

function clean(value){
    if(Array.isArray(value))value=value.filter(v=>typeof v==='string').slice(0,12).join('、');
    if(typeof value!=='string')return '';
    const line=value.trim();
    return line.length>480?line.slice(0,479)+'…':line;
}
export function traitsFor(ctx,facts,who){
    const card=ctx.characters?.[ctx.characterId];
    const source=card?.data??card;
    const labelled=String(source?.description??'').match(/(?:^|\n)\s*(?:主要性格|核心性格|性格核心|核心特质|性格|性格特点|人物性格|personality)\s*[:：]\s*([^\r\n]+)/i);
    const original=who===mainName(ctx)?clean(source?.personality)||clean(card?.personality)||clean(labelled?.[1]):'';
    const current=clean(facts.actors.get(who)?.traits);
    return {original,current};
}
export function storyQuote(text,quote){
    if(!quote || typeof text!=='string')return '';
    const clean=text.replace(/<!--[\s\S]*?-->|<(story_prep|think|thinking|analysis|status_panel|details|reasoning)\b[^>]*>[\s\S]*?<\/\1>/gi,'');
    const body=clean.match(/<content\b[^>]*>([\s\S]*?)<\/content>/i)?.[1]??clean;
    return body.replace(/<[^>]*>/g,'').includes(quote)?quote:'';
}
function selected(msg){
    const id=msg.swipe_id??0;
    const info=msg.swipe_info?.[id];
    const extra=info?.extra??(id===0?msg.extra:null);
    const rec=extra?.larrePersonality;
    return typeof rec?.who==='string' && rec.who?rec:null;
}

// Only the selected swipe before the current player turn can carry a decision.
export function intentText(value){
    return typeof value==='string' && /^[\p{L}\p{N}，、· ]{1,18}$/u.test(value)?value.trim():'';
}
export function lastIntent(ctx,index,who){
    for(let i=index-1;i>=0;i--){
        const msg=ctx.chat[i];
        if(!msg || msg.is_user || msg.is_system)continue;
        const row=selected(msg);
        if(row?.who===who && Object.hasOwn(row,'intent'))return intentText(row.intent);
    }
    return '';
}

// Store only the actor, the local cue, and changed traits on the selected reply.
// Older chats have no cue history. Never infer it from generated prose.
export function personalityRecord(ctx,facts,hint){
    const who=hint.who || (isScenario(mainName(ctx))?'':mainName(ctx));
    if(!who || typeof who!=='string')return null;
    const row={who:who.slice(0,80),cue:hint.hint||'',reason:hint.hint?'':hint.reason};
    if(Object.hasOwn(hint,'intent'))row.intent=hint.intent;
    if(hint.check)row.check={...hint.check};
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
        person.rows.push({...record,quote:storyQuote(msg.mes,record.quote),floor:i+1});
    }
    return [...people.values()];
}

export function bindPersonality(root,context,larre=()=>false){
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
        const ctx=context(),rates=traitRates(ctx,person.who,person);
        if(rates.length){
            const box=el('article','','lr-trait-card');
            box.append(el('strong','行为选择概率'),el('small',larre()?'先定阈值再掷骰。优先读明示概率，缺省时按原设、情境与近期行为估算。':'有新选择才判。优先读世界书，结合人物经历和情境调整。'));
            for(const rule of rates){
                const line=el('label','','lr-trait-rate'),input=el('input',''),source=el('small',rule.source);
                input.type='number';input.min='0';input.max='100';input.step='1';input.inputMode='numeric';input.placeholder='自动';input.value=rule.rate??'';
                input.setAttribute('aria-label',rule.name+'表现概率');input.disabled=!ctx.chatMetadata;
                input.addEventListener('change',()=>{
                    if(context().chatMetadata!==ctx.chatMetadata)return;
                    const value=input.value===''?null:input.valueAsNumber;
                    if(!setRate(ctx,person.who,rule.name,value)){input.value=rule.rate;return;}
                    const updated=traitRates(ctx,person.who,person).find(r=>r.name===rule.name);
                    source.textContent=updated.source;input.value=rule.rate=updated.rate;
                });
                line.append(el('span',rule.name),source,input,el('span','%'));box.append(line);
            }
            box.append(el('small','手填覆盖本局，清空恢复自动。改动从新楼或手动重掷开始。'));
            body.append(box);
        }else if(original || current || person.book)body.append(el('small','未读取到主要性格，沿用原设。','lr-help'));
        const player=ctx.chat?.findLast(m=>m.is_user);
        const floor=player?.extra?.larreDiceFloorV2;
        const decision=larre()?floor?.rpgTrait??floor?.traitDecision:floor?.traitDecision;
        const status=decision?.status || (decision?.result?.options?'等待正文确认互动对象':'');
        if(status)body.append(el('p','本楼 · '+status,'lr-help'));
        if(!latest){
            body.append(el('p','尚无该人物的检定记录。状态栏列名不代表实际参与互动。','lr-help'));
            return;
        }
        const label=r=>{
            if(!r.check)return r.cue || r.reason || '沿用原设';
            const local=larre() && r.rpgEvidence;
            const missing=r.check.trait && (local?!r.check.skip:r.check.hit);
            return [checkText(r.check),local && !r.check.skip && r.check.basis,r.cue,
                r.quote?'正文摘录「'+r.quote+'」':missing?'未核对到正文摘录，表现待确认':''].filter(Boolean).join('\n');
        };
        const last=rows.findLast(r=>Object.hasOwn(r,'intent'));
        const ongoing=larre() && last?.rpgEvidence && !last.quote?'':last?.intent;
        if(ongoing)block('当前决定',ongoing);
        block('最近记录 · #'+latest.floor,label(latest));
        const history=rows.filter(r=>r.check || r.cue || r.traits);
        if(history.length){
            const details=el('details','','lr-trait-history');
            details.append(el('summary','设定与检定记录 · '+history.length));
            for(const r of history.reverse()){
                const item=el('div','','lr-trait-item');
                item.append(el('strong','#'+r.floor));
                if(r.traits?.original)item.append(el('div','原卡 · '+r.traits.original));
                if(r.traits?.current)item.append(el('div','MVU · '+r.traits.current));
                if(r.check || r.cue)item.append(el('div',label(r)));
                details.append(item);
            }
            body.append(details);
        }
        body.append(el('small','延续未完的决定，遇到新变故再判，不修改角色卡。','lr-help'));
    }
    select.addEventListener('change',draw);
    return ()=>{
        if(panel.hidden)return;
        const ctx=context(),key=JSON.stringify([ctx.chatId,ctx.groupId,ctx.characterId]);
        if(key===chatKey && panel.contains(document.activeElement) && document.activeElement.matches('.lr-trait-rate input'))return;
        const previous=key===chatKey?select.value:'';
        chatKey=key;people=personalityList(ctx);
        select.replaceChildren(...people.map(p=>new Option(p.who,p.who)));
        head.hidden=!people.length;
        if(people.some(p=>p.who===previous))select.value=previous;
        draw();
    };
}
