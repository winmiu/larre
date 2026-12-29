import {setChoices} from './choice.js';
import {attributes,playerName} from './rpg-dossier.js';
import {statRanges} from './rpg-engine.js';
import {levelInfo,skillRank} from './rpg-rules.js';
import {fieldPage,pages,selectedPages} from './rpg-sheets.js';
import {actorStats,characterState,meters,playerFor,saveStats,statRule,statsKey} from './character-stats.js';
import {sizeToViewport,keepFieldVisible} from './viewport.js';

function element(tag,text,cls) {
    const el=document.createElement(tag);
    if(text)el.textContent=text;
    if(cls)el.className=cls;
    return el;
}
function caption(label,input) {
    const el=element('label',label);
    el.append(input);
    return el;
}
function plus(n) { return n<0?String(n):'+'+n; }

export function bindStats(root,{ctx,profile,turn,save,changed,enabled,busy}) {
    const buttons=root.querySelectorAll('.lr-edit-stats'),saved=root.querySelector('#lr-stats-saved');
    const dialog=element('dialog');
    dialog.id='lr-stats';
    dialog.setAttribute('aria-labelledby','lr-stats-title');
    dialog.innerHTML=[
        '<header><h2 id="lr-stats-title">人物数值</h2><small>仅本聊天</small></header>',
        '<div class="lr-stats-body">',
        '<label class="lr-growth-switch">自动成长 · 本局全员<input type="checkbox" role="switch" id="lr-auto-growth"></label>',
        '<p id="lr-growth-note"></p>',
        '<label class="lr-actor">当前人物<button type="button" id="lr-actor"></button></label>',
        '<input id="lr-actor-name" aria-label="新人物名" maxlength="64" placeholder="输入剧情中的人物名" hidden>',
        '<p id="lr-stat-route"></p>',
        '<details open><summary>基础属性 <small>1–100</small></summary><div id="lr-attributes" class="lr-stat-grid"></div></details>',
        '<details open><summary>成长与状态</summary><p id="lr-level"></p><div id="lr-meters" class="lr-stat-grid"></div></details>',
        '<details open><summary>技能与熟练</summary><p>技能经验到 15、60、155、330 时熟练提升。实际加值取基础和经验对应值中较高的一项。</p><div id="lr-skills"></div>',
        '<button type="button" id="lr-skill-add">＋ 添加技能</button></details>',
        '<p>空白项沿用剧情。只改 larre 本局数据，原卡和其他扩展的数据保持不变。已锁定的楼层沿用原判。</p></div>',
        '<footer><div role="status" id="lr-stat-status"></div><button type="button" id="lr-stat-cancel">取消</button>',
        '<button type="button" id="lr-stat-save">保存并应用</button></footer>'
    ].join('');
    document.body.append(dialog);
    const q=s=>dialog.querySelector(s);
    const body=q('.lr-stats-body');
    function fitEditor() {
        if(!dialog.hasAttribute('open'))return;
        sizeToViewport(dialog);
        keepFieldVisible(body);
    }
    window.addEventListener('resize',fitEditor);
    window.visualViewport?.addEventListener('resize',fitEditor);
    window.visualViewport?.addEventListener('scroll',fitEditor);
    const actor=q('#lr-actor'),custom=q('#lr-actor-name'),status=q('#lr-stat-status');
    const growth=q('#lr-auto-growth');
    const apply=q('#lr-stat-save'),cancel=q('#lr-stat-cancel'),skills=q('#lr-skills');
    let session,lastProfile,rows,actors,inputs=[],saving=false;
    const revision=(context,p)=>(context.chatMetadata?.[statsKey]??p[statsKey])?.revision??0;
    const isDirty=ref=>ref.input.value!==ref.initial || ref.input.validity.badInput;
    const dirty=()=>inputs.filter(isDirty);
    function close() {
        session=null;
        if(dialog.close)dialog.close();else dialog.removeAttribute('open');
    }
    cancel.addEventListener('click',()=>{if(!saving)close();});
    dialog.addEventListener('cancel',e=>{e.preventDefault();if(!saving)close();});
    dialog.addEventListener('keydown',e=>{
        if(e.key==='Escape'){e.stopPropagation();e.preventDefault();if(!saving)close();}
    });
    function control(field,name,original,skillName) {
        const input=element(field==='技能'?'button':'input');
        const [min,max]=statRanges[field];
        if(field==='技能'){
            setChoices(input,'技能基础',[['','—'],...[0,2,4,6,8].map(n=>[String(n),plus(n)])],original??'');
        }else {
            input.type='number';input.min=min;input.max=max;input.step=1;
            input.inputMode='numeric';input.placeholder=field==='属性'?'10':'—';
            input.value=original??'';
        }
        input.dataset.field=field;input.dataset.name=name;
        inputs.push({input,field,name,initial:input.value,skillName});
        return input;
    }
    function item(parent,field,name,original) {
        const input=control(field,name,original);
        const label=caption(name===field || field==='属性'?name:field+' · '+name,input);
        if(field==='属性'){
            const badge=element('small');
            const update=()=>{badge.textContent=input.value && input.validity.valid?plus(Math.floor((Number(input.value)-10)/2)):'—';};
            input.addEventListener('input',update);update();
            label.append(badge);
        }
        parent.append(label);
    }
    function addSkill(name) {
        const line=element('div',null,'lr-skill-row'), title=element('input');
        title.type='text';title.maxLength=64;title.placeholder='如 观察';title.value=name;
        title.readOnly=!!name;
        const value=field=>rows.find(e=>e.field===field && e.name===name)?.value;
        const rank=control('技能',name,value('技能'),title),xp=control('技能经验',name,value('技能经验'),title);
        const effective=element('small');
        const update=()=>{effective.textContent='实际 '+plus(Math.max(Number(rank.value),skillRank(Number(xp.value))));};
        for(const input of [rank,xp])input.addEventListener('input',update);
        update();
        line.append(caption('技能名',title),caption('基础',rank),caption('经验',xp),effective);
        skills.append(line);
        if(!name)title.focus();
    }
    function updateMessage() {
        if(!session || saving)return;
        const edits=dirty(), p=session.p;
        q('#lr-growth-note').textContent=growth.checked?'跑团检定和训练可获得经验。':'暂停自动升级、经验和能力成长。仍可手动改值，体能、压力等照常变化。';
        actor.disabled=!!edits.length;
        apply.disabled=busy();
        const needed=pages.filter(([id])=>!selectedPages(p).includes(id) && edits.some(e=>fieldPage(e.field)===id)).map(([,label])=>label);
        const labels={growth:'属性与成长',contest:'交锋与装备',survival:'生存与恢复'};
        for(const id of new Set(edits.map(e=>statRule(e.field))))if(p.rpgFlags?.[id]===false)needed.push(labels[id]);
        status.textContent=busy()?'正在生成，请稍后保存。':needed.length?'保存将启用 '+needed.join('、'):
            growth.checked!==session.growth?'保存后从下次新判定起'+(growth.checked?'开启':'关闭')+'自动成长。':
            edits.length?'已修改 '+edits.length+' 项，保存后下次新判定生效。':'同楼重生成不重复加经验。';
        const total=inputs.find(e=>e.field==='经验')?.input.value;
        const info=levelInfo(Number(total||0));
        q('#lr-level').textContent=total?'等级 '+info.level+'　当前等级经验 '+info.xp+'　累计获得属性点 '+info.points:'填写累计经验可查看等级。';
    }
    function draw() {
        const who=actor.value, {player,state}=session;
        custom.hidden=!!who;custom.value='';
        inputs=[];
        rows=who?actorStats(state,player,who):[];
        const attrs=q('#lr-attributes'),values=q('#lr-meters');
        attrs.replaceChildren();values.replaceChildren();skills.replaceChildren();
        const attrRows=rows.filter(e=>e.field==='属性');
        for(const name of new Set([...attributes,...attrRows.map(e=>e.name)]))item(attrs,'属性',name,attrRows.find(e=>e.name===name)?.value);
        for(const field of meters){
            const existing=rows.filter(e=>e.field===field);
            if(existing.length)for(const e of existing)item(values,field,e.name,e.value);
            else item(values,field,field);
        }
        for(const name of new Set(rows.filter(e=>e.field==='技能'||e.field==='技能经验').map(e=>e.name)))addSkill(name);
        updateMessage();
        if(!who)custom.focus();
    }
    dialog.addEventListener('input',updateMessage);
    actor.addEventListener('change',draw);
    q('#lr-skill-add').addEventListener('click',()=>addSkill(''));
    function open() {
        const p=profile(),context=ctx();
        if(!p || busy() || saving || dialog.hasAttribute('open'))return;
        const state=characterState(context,p),player=playerFor(context,p);
        growth.checked=p.autoGrowth!==false;
        session={p,state,player,revision:revision(context,p),growth:growth.checked};
        saved.textContent='';
        actor.disabled=false;
        actors=new Set([player,context.name2 || context.characters?.[context.characterId]?.name,
            ...actorStats(state,player).map(e=>playerName(e.who,player))].filter(Boolean));
        const choices=Array.from(actors,name=>[name,name===player?'玩家 · '+name:name]);
        choices.push(['','＋ 其他人物']);
        setChoices(actor,'当前人物',choices);
        q('#lr-stat-route').textContent=(!enabled()?'本局尚未启用。':'')+(p.rpgMode==='plus'?
            '跑团按属性和熟练加值结算。':'经典骰参考手动数值，自动成长仅用于跑团。');
        draw();
        try{dialog.showModal();}catch{dialog.setAttribute('open','');}
        body.scrollTop=0;
        fitEditor();
    }
    for(const button of buttons){
        button.insertAdjacentHTML('afterbegin','<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M1.5 5h2m4 0h7m-13 6h7m4 0h2"/><circle cx="5.5" cy="5" r="2"/><circle cx="10.5" cy="11" r="2"/></svg>');
        button.addEventListener('click',open);
    }
    apply.addEventListener('click',async()=>{
        const current=session,context=ctx();
        if(!current || saving || busy() || profile()!==current.p)return;
        try {
            const {p,player,state}=current, who=actor.value||custom.value.trim();
            if(!who || (!actor.value && actors.has(playerName(who,player))))
                throw Error('请填写新人物名，已有的人物可从上方选择。');
            if(revision(context,p)!==current.revision || characterState(context,p).head!==state.head || playerFor(context,p)!==player)
                throw Error('本局数值已更新，请重新打开窗口再修改。');
            const patch=dirty().map(({input,field,name,skillName})=>{
                const label=skillName?.value.trim()??name;
                if(!label || !input.value || !input.validity.valid) {
                    input.closest('details').open=true;input.focus();
                    const [lo,hi]=statRanges[field];
                    throw Error(!label?'请填写技能名。':label+' 请填写 '+lo+'～'+hi+' 的整数。');
                }
                if(skillName && !name && rows.some(r=>r.field.startsWith('技能') && r.name===label))
                    throw Error('已有「'+label+'」，请直接修改原来的技能。');
                return {field,name:label,value:Number(input.value)};
            });
            const added=[...skills.querySelectorAll('input[type=text]:not([readonly])')].map(e=>e.value.trim()).filter(Boolean);
            if(new Set(added).size!==added.length)throw Error('新技能名称重复。');
            for(const name of added)if(!patch.some(e=>e.field.startsWith('技能') && e.name===name))throw Error('请给「'+name+'」填写基础或经验。');
            saving=apply.disabled=cancel.disabled=true;
            status.textContent='正在保存…';
            const autoGrowth=growth.checked, switched=autoGrowth!==current.growth;
            if(patch.length || !switched)await saveStats(context,p,who,patch,turn(),save);
            if(switched){p.autoGrowth=autoGrowth;save();}
            if(session===current && profile()===p) {
                close();
                if(!busy())changed();
                const text=(patch.length?who+' 已保存 '+patch.length+' 项。':'')+
                    (switched?'本局自动成长已'+(autoGrowth?'开启':'关闭')+'。':'')+(enabled()?'下次新判定生效。':'启用本局后生效。');
                saved.textContent=text;
                globalThis.toastr?.success?.(text,'larre');
            }
        } catch(e) {
            if(session===current)status.textContent='未保存 · '+e.message;
        } finally {
            saving=cancel.disabled=false;
            apply.disabled=busy();
            for(const button of buttons)button.disabled=!profile() || busy();
        }
    });
    return (p,locked)=>{
        if(lastProfile!==p){lastProfile=p;saved.textContent='';}
        if(session && (session.p!==p || !root.closest('dialog')?.hasAttribute('open')))close();
        if(session)apply.disabled=locked||saving;
        for(const button of buttons)button.disabled=!p || locked || saving;
    };
}
