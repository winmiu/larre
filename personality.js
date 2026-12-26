import {traitRates,setRate,checkText} from './trait-check.js';
import {castFor,isScenario,localNames} from './cast.js';
import {cardMeters,mainName,named} from './scene-data.js';
import {stringHash} from './reply-audit.js';
import {visibleBody} from './negotiation.js';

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
function selectedExtra(msg,strict=false){
    const id=msg.swipe_id??0;
    const info=msg.swipe_info?.[id];
    if(strict){
        if(id!==0 || msg.swipes?.length>1 || msg.swipe_info?.length>1)return info?.extra;
        // Some hosts create one empty swipe slot before copying message metadata.
        if(!info?.extra?.larrePersonality && !info?.extra?.larreDiceReports)return msg.extra;
    }
    return info?.extra??(id===0?msg.extra:null);
}
function selected(msg,strict=false){
    const rec=selectedExtra(msg,strict)?.larrePersonality;
    return typeof rec?.who==='string' && rec.who?rec:null;
}

// Validate history against its own player turn, not just the last visible reply.
export function selectedRpgReply(msg,player){
    if(!msg || msg.is_user || msg.is_system)return {};
    const extra=selectedExtra(msg,true),report=extra?.larreDiceReports?.plus;
    const row=selected(msg,true),floor=player?.extra?.larreDiceFloorV2;
    if(!report && !row)return {};
    const text=String(player?.mes??'');
    if(report && (report.token && report.token!==floor?.token ||
        report.text && report.text!==stringHash(text) ||
        report.body && report.body!==stringHash(String(msg.mes??''))))return {mismatch:true};
    const skip=floor?.rpgTraitSkip;
    if(!Array.isArray(floor?.rpgTrait?.pool) && skip && skip.token===floor.token && skip.signature===stringHash(text.trim()))return {report};
    if(report?.traitOutcome && report.traitOutcome!=='checked')return {report};
    if(!row)return {report};
    if(!report && floor?.rpgTrait && (floor.rpgTrait.token!==floor.token ||
        floor.rpgTrait.signature!==stringHash(text.trim()) || floor.rpgTrait.result?.who!==row.who))return {mismatch:true};
    const quote=storyQuote(msg.mes,row.quote);
    if(row.rpgEvidence && row.quote && !quote)return {mismatch:true};
    return {report,row:{...row,quote}};
}

// A draw belongs to the player turn. A decision and its quote belong solely
// to the selected response. Never pull a quote or intent from a pending draw.
export function drawItems(check){
    if(!check)return [];
    return (Array.isArray(check.items)?check.items:[check]).filter(c=>c?.trait &&
        Number.isInteger(c.roll) && c.roll>=1 && c.roll<=100 &&
        Number.isFinite(c.rate) && c.rate>=0 && c.rate<=100 && c.hit===(c.roll<=c.rate));
}

const poolPhase={
    prepared:'已备骰，待正文判断 · 等待发送',
    sent:'已备骰，待正文判断 · 已发送，等待回复',
    stopped:'生成已停止，保留备骰',
    missing:'未收到正文回执，保留备骰'
};
function outcomeStatus(outcome,detail){
    if(outcome==='checked')return;
    if(typeof detail==='string' && detail.trim())return detail.trim();
    return {skipped:'本楼无需性格检定，未取用骰子',missing:'未收到性格回执',invalid:'性格回执未通过核对'}[outcome];
}

// One view for the current player and the timeline. A prepared pool carries
// no target or results. Only the selected reply can identify a used die.
function floorView(chat,i,end,who){
    const player=chat[i],floor=player?.extra?.larreDiceFloorV2;
    if(!player)return {};
    const state={player:i+1};
    if(!floor?.token)return state;
    const text=String(player.mes??''),signature=stringHash(text.trim());
    const fits=r=>r?.token===floor.token && r.signature===signature;
    const skip=fits(floor.rpgTraitSkip)?floor.rpgTraitSkip:null;
    const local=fits(floor.rpgTrait)?floor.rpgTrait:null;
    const decision=local??(fits(floor.traitDecision)?floor.traitDecision:null);
    const pooled=Array.isArray(local?.pool);
    if(!pooled && skip?.reason)return {...state,status:'本楼跳过 · 未掷骰，未注入性格提示 · '+skip.reason};
    const stage=local?.stage;
    if(pooled && Object.hasOwn(poolPhase,stage))return {...state,status:poolPhase[stage]};
    const progress={prepared:'已准备，等待发送',sent:'已发送，等待回复',stopped:'生成已停止',missing:'未收到本楼回执'}[stage];
    const target=pooled?undefined:local?.result?.who;
    if(target && (!who || who===target))state.focus=local.result.focus;
    const preview=pooled?[]:drawItems(local?.result?.check);
    const run=floor.diceReports?.plus;
    let replied=false,other,skipped,mismatch=false;
    let reported=run && (!run.token || run.token===floor.token) && (!run.text || run.text===stringHash(text));
    for(let j=end-1;j>i;j--){
        const reply=chat[j];
        if(!reply || reply.is_system)continue;
        replied=true;
        const entry=selectedRpgReply(reply,player),row=entry.row;
        if(entry.mismatch){mismatch=true;continue;}
        if(entry.report)reported=true;
        if(pooled && !row?.check && entry.report){
            const status=outcomeStatus(entry.report.traitOutcome,entry.report.traitStatus);
            if(status)return {...state,status};
        }
        if(!row?.check || !(entry.report || row.rpgEvidence || decision?.result?.who===row.who))continue;
        if(target && progress && preview.length && (!who || who===target) && row.who!==target)continue;
        if(row.check.skip){
            if(!who || row.who===who){
                const items=drawItems(row.check);
                const draws=items.length || row.who!==target?items:preview;
                return {...state,target:row.who,draws,status:'本楼跳过正文应用 · '+(row.cue||'无需性格检定')+
                    (draws.length?'。已预掷，保留骰点':'')};
            }
            skipped??=row.cue||'无需性格检定';
            continue;
        }
        if(who && row.who!==who){other??=row.who;continue;}
        state.floor=j+1;
        state.target=row.who;
        state.draws=drawItems(row.check);
        state.record=row;
        if(pooled && local.result?.who===row.who)state.focus=local.result.focus;
        state.status=row.quote?'本楼已检定 · 已核对正文摘录':'本楼已掷骰 · 未核对到正文摘录，表现待核对';
        const prior=decision?.result?.who===row.who && decision.result.prior;
        if(prior && j===i+1 && row.intent===prior && row.quote){
            const prev=chat[i-1],owner=chat.slice(0,i-1).findLast(m=>m?.is_user);
            const source=selectedRpgReply(prev,owner).row;
            if(source?.who===row.who && source.rpgEvidence && source.intent===prior && source.quote)
                state.status='本楼延续 #'+i+' 的决定 · '+prior;
        }
        if(progress && target===row.who)state.status=progress+' · 所选回复'+(row.quote?'已核对摘录':'待核对');
        return state;
    }
    if(other)state.status='本楼记录属于「'+other+'」';
    else if(skipped)state.status='本楼跳过 · '+skipped;
    else if(target && preview.length){
        state.target=target;
        if(!who || who===target)state.draws=preview;
        const message=progress || (mismatch?'':replied?'所选回复未记录性格检定':
            stage==='received'?'当前没有对应回复':'尚未核对正文');
        state.status=['本楼预掷',target,message,mismatch && '所选回复与记录不符'].filter(Boolean).join(' · ');
    }
    else if(mismatch)state.status='本楼记录与所选回复不符，暂不展示';
    else if(pooled){
        // A missing swipe has no verdict, even if a different swipe on this
        // player turn produced a valid one.
        state.status=replied?'所选回复未记录性格判断':
            outcomeStatus(local.outcome,local.status) || '当前没有对应回复，保留备骰';
    }
    else if(!replied && decision?.result?.who)state.status='本楼预判对象 · '+decision.result.who+'，等待回复';
    else if(reported || decision)state.status='本楼未记录性格检定';
    return state;
}

export function rpgTraitView(ctx,who){
    const chat=ctx.chat??[];
    return floorView(chat,chat.findLastIndex(m=>m?.is_user),chat.length,who);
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

export function personalityList(ctx,rpg=false,target){
    const facts=cardMeters(ctx,-1,rpg),main=mainName(ctx);
    const people=new Map();
    function get(who){
        if(!people.has(who))people.set(who,{who,rows:[],...traitsFor(ctx,facts,who)});
        return people.get(who);
    }
    const scenario=isScenario(main);
    if(main && !scenario)get(main);
    if(rpg && named(target) && !(scenario && target===main))get(target);
    const recent=(ctx.chat??[]).slice(-24).filter(m=>!m.is_system).map(m=>rpg && !m.is_user?visibleBody(m.mes):m.mes??'').join('\n');
    for(const [who,entry] of castFor(ctx)){
        if(named(who) && (who===main || who===target || facts.actors.get(who)?.present===true ||
            [who,...entry.aliases,...(rpg?localNames(entry):[])].some(name=>recent.includes(name))))get(who).book=entry.traits;
    }
    for(const [who,a] of facts.actors)if(a.present===true && named(who) && clean(a.traits))get(who);
    let player;
    for(const [i,msg] of (ctx.chat??[]).entries()){
        if(msg?.is_user)player=msg;
        if(!msg || msg.is_user || msg.is_system)continue;
        // Skip full-text hashing on turns that have no personality data.
        if(rpg && !selectedExtra(msg,true)?.larrePersonality)continue;
        const record=rpg?selectedRpgReply(msg,player).row:selected(msg);
        if(!record || (scenario && record.who===main))continue;
        const person=get(record.who);
        if(record.traits)person.saved=record.traits;
        if(rpg && (!record.check || record.check.skip)){
            if(record.check?.skip && record.rpgEvidence && drawItems(record.check).length)
                (person.unused??=[]).push({floor:i+1,check:record.check,cue:record.cue});
            continue;
        }
        person.rows.push({...record,quote:rpg?record.quote:storyQuote(msg.mes,record.quote),floor:i+1});
    }
    return [...people.values()];
}

// This timeline comes from each player's own signed floor, not the list
// of successful quotes. It stays available even when everybody was skipped.
export function evaluationHistory(ctx){
    const list=[],chat=ctx.chat??[];
    let end=chat.length;
    for(let i=chat.length-1;i>=0 && list.length<20;i--){
        const m=chat[i];
        if(!m?.is_user)continue;
        const next=end;
        end=i;
        const f=m.extra?.larreDiceFloorV2;
        if(!f?.token || (!f.rpgTrait && !f.rpgTraitSkip))continue;
        const sig=stringHash(String(m.mes??'').trim());
        const valid=r=>r?.token===f.token && r.signature===sig;
        if(valid(f.rpgTrait) && Array.isArray(f.rpgTrait.pool)){
            const view=floorView(chat,i,next);
            const status=[view.target,view.status].filter(Boolean).join(' · ');
            list.push({floor:i+1,status,...(view.draws?.length?{draws:view.draws}:{})});
            continue;
        }
        if(valid(f.rpgTraitSkip)){
            list.push({floor:i+1,status:'未掷骰 · '+f.rpgTraitSkip.reason});
            continue;
        }
        if(!valid(f.rpgTrait))continue;
        const r=f.rpgTrait.result,draws=drawItems(r?.check);
        if(!draws.length)continue;
        const phase={prepared:'等待发送',sent:'等待回复',stopped:'生成已停止',missing:'未收到回执'}[f.rpgTrait.stage];
        let status=phase || '已掷骰';
        if(!phase)for(let j=i+1;j<chat.length && !chat[j]?.is_user;j++){
            const row=selectedRpgReply(chat[j],m).row;
            if(!row?.check || row.who!==r.who)continue;
            status=row.check.skip?'已掷骰，未采用':row.quote?'已核对摘录':'已掷骰，表现待确认';
        }
        list.push({floor:i+1,status:r.who+' · '+status,draws});
    }
    return list;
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
    const currentTurn=el('div','','lr-trait-current');
    currentTurn.setAttribute('role','status');
    head.append(select,count);panel.append(head,currentTurn,body);
    let people=[],chatKey,deferred=false,manual='',manualPlayer;
    function rollLines(items){
        const list=el('div','','lr-trait-results');
        for(const c of items){
            const line=el('div','','lr-trait-draw');
            const score='d100='+c.roll+(c.hit?' ≤ ':' > ')+c.rate+'%';
            line.append(el('span',c.trait),el('span',score),el('span',c.hit?'命中':'未命中',c.hit?'lr-trait-hit':''));
            const note=[...new Set([c.source,c.basis].filter(Boolean))].join(' · ');
            if(note)line.append(el('small',note,'lr-help'));
            list.append(line);
        }
        return list;
    }
    function showTurn(view){
        currentTurn.replaceChildren();
        currentTurn.hidden=!view.player;
        if(!view.player)return;
        currentTurn.append(el('b','本楼 #'+view.player),el('span',(view.status||'本楼未记录性格检定').replace(/^本楼/,'')));
        if(view.focus)currentTurn.append(el('small',view.focus,'lr-help'));
        if(view.draws?.length)currentTurn.append(rollLines(view.draws));
        const row=view.record;
        if(!row)return;
        if(!view.draws.length)currentTurn.append(el('div',checkText(row.check),'lr-trait-results'));
        const detail=['本楼记录 · #'+view.floor+'（回复）',row.quote && row.cue,row.quote && '正文摘录「'+row.quote+'」'];
        currentTurn.append(el('small',detail.filter(Boolean).join(' · '),'lr-help'));
    }
    function draw(){
        body.replaceChildren();
        const person=people.find(p=>p.who===select.value);
        const ctx=context(),rpg=larre(),view=rpg?rpgTraitView(ctx,person?.who):{};
        showTurn(view);
        if(rpg){
            const recent=evaluationHistory(ctx);
            if(recent.length){
                const details=el('details','','lr-trait-history');
                details.append(el('summary','逐楼评估 · 最近 '+recent.length+' 楼（全部人物）'));
                details.addEventListener('toggle',()=>{
                    for(const row of recent){
                        const item=el('div','','lr-trait-item');
                        item.append(el('small','#'+row.floor+' · '+row.status));
                        if(row.draws)item.append(rollLines(row.draws));
                        details.append(item);
                    }
                },{once:true});
                body.append(details);
            }
        }
        if(!person){body.append(el('p',rpg?'本地暂无人物性格资料。主模型会结合本楼剧情判断是否取骰。':'尚未找到已出场人物的性格资料。可刷新资料重新读取世界书。','lr-help'));count.textContent='';return;}
        const {original,current,saved}=person;
        const rows=person.rows;
        const latest=rows.at(-1);
        const unused=rpg?person.unused??[]:[];
        count.textContent=(rpg?'历史 ':'')+rows.length+(rpg?' 次检定':' 楼记录')+(unused.length?' · '+unused.length+' 次未采用':'');
        function block(title,value){
            const card=el('article','','lr-trait-card');
            card.append(el('strong',title),typeof value==='string'?el('div',value):value);body.append(card);
        }
        if(original)block('原卡性格',original);
        if(person.book && person.book!==original)block('世界书性格',person.book);
        if(current && current!==original)block('MVU 性格',current);
        if(!original && !current && !person.book)block(saved?'上次记录的性格':'性格资料',
            saved?.current || saved?.original || '未读取到明确的性格字段。');
        const rates=traitRates(ctx,person.who,person);
        if(rates.length){
            const box=el('article','','lr-trait-card');
            box.append(el('strong','行为选择概率'),el('small',rpg?'主模型写本楼时判断是否检定、检定谁和哪项倾向。按需取骰，未用不消耗。':'有新选择才判。优先读世界书，结合人物经历和情境调整。'));
            for(const rule of rates){
                const line=el('label','','lr-trait-rate'),input=el('input',''),source=el('small',rule.source);
                input.type='number';input.min='0';input.max='100';input.step='1';input.inputMode='numeric';input.placeholder='自动';input.value=rule.rate??'';
                input.setAttribute('aria-label',rule.name+'表现概率');input.disabled=!ctx.chatMetadata;
                if(rpg)input.addEventListener('blur',()=>{
                    if(deferred)setTimeout(()=>{if(deferred)refresh();},0);
                });
                input.addEventListener('change',()=>{
                    if(context().chatMetadata!==ctx.chatMetadata)return;
                    const value=input.value===''?null:input.valueAsNumber;
                    if(!setRate(ctx,person.who,rule.name,value)){input.value=rule.rate;return;}
                    const updated=traitRates(ctx,person.who,person).find(r=>r.name===rule.name);
                    source.textContent=updated.source;input.value=rule.rate=updated.rate;
                });
                line.append(el('span',rule.name),source,input,el('span','%'));box.append(line);
            }
            box.append(el('small',rpg?'手填后，本局该人物入选的各项统一用此阈值。清空恢复自动，新楼或手动重掷时生效。':'手填覆盖本局，清空恢复自动。改动从新楼或手动重掷开始。'));
            body.append(box);
        }else if(original || current || person.book)body.append(el('small',rpg?'未解析到可设置概率的性格项。':'未读取到主要性格，沿用原设。','lr-help'));
        const player=ctx.chat?.findLast(m=>m.is_user);
        const floor=player?.extra?.larreDiceFloorV2;
        const decision=rpg?null:floor?.traitDecision;
        const status=decision?.status || (decision?.result?.options?'等待正文确认互动对象':'');
        if(status)body.append(el('p','本楼 · '+status,'lr-help'));
        if(unused.length){
            const details=el('details','','lr-trait-history');
            details.append(el('summary','已掷骰但未采用 · '+unused.length));
            details.addEventListener('toggle',()=>{
                for(const r of unused.slice().reverse()){
                    const item=el('div','','lr-trait-item');
                    item.append(el('small','#'+r.floor+' · '+r.cue),rollLines(drawItems(r.check)));
                    details.append(item);
                }
            },{once:true});
            body.append(details);
        }
        if(!latest){
            if(!unused.length && !view.draws?.length)body.append(el('p',rpg?'暂无该人物的历史检定记录。':'尚无该人物的检定记录。状态栏列名不代表实际参与互动。','lr-help'));
            return;
        }
        const label=r=>{
            if(!r.check)return r.cue || r.reason || '沿用原设';
            const local=larre() && r.rpgEvidence;
            const missing=r.check.trait && (local?!r.check.skip:r.check.hit);
            return [checkText(r.check),local && !r.check.skip && r.check.basis,
                local && !r.check.skip && r.check.alternative && '未命中，提示另选反应，可参考「'+r.check.alternative+'」',r.cue,
                r.quote?'正文摘录「'+r.quote+'」':missing && !r.cue?.includes('待确认')?'未核对到正文摘录，表现待确认':''].filter(Boolean).join('\n');
        };
        const hasItems=r=>rpg && !r.check?.skip && Array.isArray(r.check?.items) && r.check.items.length>0;
        function recordBody(r){
            if(!hasItems(r))return el('div',label(r));
            const list=rollLines(r.check.items);
            if(r.cue)list.append(el('div',r.cue));
            if(r.quote)list.append(el('div','正文摘录「'+r.quote+'」'));
            else if(!r.cue?.includes('待确认'))list.append(el('div','未核对到正文摘录，表现待确认'));
            return list;
        }
        const last=rows.findLast(r=>Object.hasOwn(r,'intent'));
        if(!rpg && last?.intent)block('当前决定',last.intent);
        if(!rpg)block('最近记录 · #'+latest.floor,recordBody(latest));
        const history=rows.filter(r=>r.check || r.cue || r.traits);
        const selective=history.some(hasItems);
        if(selective)body.append(el('p','命中的倾向融入同一次选择，不必逐项外显。未命中只表示这次不突出，原性格不变。摘录仅供对照本次选择。','lr-help'));
        if(history.length){
            const details=el('details','','lr-trait-history');
            details.append(el('summary',rpg && latest.floor!==view.floor?'历史最近记录 · #'+latest.floor+'（回复）':'设定与检定记录 · '+history.length));
            function showHistory(){
                for(const r of history.reverse()){
                    const item=el('div','','lr-trait-item');
                    item.append(el('strong','#'+r.floor));
                    if(r.traits?.original)item.append(el('div','原卡 · '+r.traits.original));
                    if(r.traits?.current)item.append(el('div','MVU · '+r.traits.current));
                    if(r.check || r.cue)item.append(recordBody(r));
                    details.append(item);
                }
            }
            if(rpg)details.addEventListener('toggle',showHistory,{once:true});
            else showHistory();
            body.append(details);
        }
        body.append(el('small','延续未完的决定，遇到新变故再判，不修改角色卡。','lr-help'));
    }
    select.addEventListener('change',()=>{
        if(larre()){
            manual=select.value;
            manualPlayer=context().chat?.findLast(m=>m?.is_user);
        }
        draw();
    });
    function refresh(){
        if(panel.hidden)return;
        const ctx=context(),key=JSON.stringify([ctx.chatId,ctx.groupId,ctx.characterId]);
        if(key===chatKey && panel.contains(document.activeElement) && document.activeElement.matches('.lr-trait-rate input')){
            deferred=larre();
            if(deferred)showTurn(rpgTraitView(ctx,select.value));
            return;
        }
        deferred=false;
        const rpg=larre();
        const previous=key===chatKey?select.value:'';
        const target=rpg?rpgTraitView(ctx).target:undefined;
        if(key!==chatKey || (target && ctx.chat?.findLast(m=>m?.is_user)!==manualPlayer))manual='';
        chatKey=key;people=personalityList(ctx,rpg,target);
        select.replaceChildren(...people.map(p=>new Option(p.who,p.who)));
        head.hidden=!people.length;
        let preferred=previous;
        if(rpg){
            const latest=people.reduce((best,p)=>(p.rows.at(-1)?.floor??0)>(best?.rows.at(-1)?.floor??0)?p:best,null);
            preferred=people.some(p=>p.who===manual)?manual:target??latest?.who??previous;
        }
        if(people.some(p=>p.who===preferred))select.value=preferred;
        draw();
    }
    return refresh;
}
