import {guidance,houseRules,validScale} from './house-rules.js';
import {RULES} from './rpg-rules.js';

// Schemes are portable copies. Never copy a profile wholesale: it also owns
// character data, chat-specific switches, and potentially a pending dossier.
function weights(rows) {
    return (Array.isArray(rows)?rows:[]).slice(0,20).map(({id,name,note,weight,enabled})=>({
        id:String(id??'').slice(0,60),name:String(name??'').slice(0,48),note:String(note??'').slice(0,160),
        weight:Math.max(0,Math.min(200,Math.round(Number(weight)||0))), enabled:enabled!==false
    }));
}
function schemes(cfg) {
    return Array.isArray(cfg.ruleSchemes)?cfg.ruleSchemes:[];
}
export function ruleSnapshot(p,rules=p.houseRules){
    return {rules:houseRules(rules),events:weights(p.events),reactions:weights(p.reactions)};
}
export function checkpoint(p){
    p.ruleBackup={...ruleSnapshot(p),preset:p.activePreset,custom:p.customProfile?
        {events:weights(p.customProfile.events),reactions:weights(p.customProfile.reactions)}:null};
}
export function undoRules(p){
    const previous=p.ruleBackup;
    if(!previous)return false;
    checkpoint(p);
    applyScheme(p,previous);
    if(previous.preset)p.activePreset=previous.preset;
    p.customProfile=previous.custom;
    return true;
}
export function storeScheme(cfg,name,p,rules,previous='') {
    const title=String(name??'').trim();
    if(!title || title.length>32 || /[<>\u0000-\u001f]/.test(title))throw Error('请填写 1 到 32 字的方案名。');
    const list=schemes(cfg).slice();
    const index=list.findIndex(x=>x.name===previous);
    if(previous && index<0)throw Error('所选方案已不存在。');
    if(list.some((x,i)=>i!==index && x.name===title))throw Error('方案名重复，请换个名字或更新所选方案。');
    const entry={name:title,...ruleSnapshot(p,rules)};
    if(previous)list[index]=entry;
    else list.push(entry);
    cfg.ruleSchemes=list;
    if(previous && cfg.defaultRuleScheme===previous)cfg.defaultRuleScheme=title;
    return entry;
}
export function removeScheme(cfg,name) {
    cfg.ruleSchemes=schemes(cfg).filter(x=>x.name!==name);
    if(cfg.defaultRuleScheme===name)delete cfg.defaultRuleScheme;
}
export function applyScheme(profile,scheme) {
    if(!scheme)return;
    profile.houseRules=houseRules(scheme.rules);
    profile.events=weights(scheme.events);
    profile.reactions=weights(scheme.reactions);
    profile.activePreset='custom';
    profile.customProfile={events:weights(profile.events),reactions:weights(profile.reactions)};
}
export function applyDefaultScheme(cfg,profile) {
    if(cfg.defaultRuleScheme)applyScheme(profile,schemes(cfg).find(x=>x.name===cfg.defaultRuleScheme));
}

export function bindHouseRules(root,{profile,settings,save,busy,refreshWeights,refreshRules}) {
    const box=root.querySelector('#lr-house-rules'), q=id=>box.querySelector('#lr-'+id);
    const list=q('schemes'), title=q('scheme-name'), feedback=q('scheme-status'), status=q('rule-status');
    const field=q('guidance-key'), text=q('guidance'), note=q('rule-note');
    const controls=['scheme-apply','scheme-update','scheme-delete','scheme-default'];
    const ready=()=>owner && owner===profile() && !busy();
    const chosen=()=>schemes(settings()).find(s=>s.name===list.value);
    let owner,stored,draft,confirmation='',dirty=false;
    field.add(new Option('通用 · 何时检定','general'));
    for(const {label,id} of RULES)field.add(new Option(label,id));

    function showText() { text.value=draft[field.value]??guidance[field.value]; }
    function fill(rules) {
        for(const k of ['odds','dc'])q(k).value=rules[k].join(' ');
        q('situational').value=rules.situational;
        q('difficulty').value=rules.difficulty;
        q('tie').value=rules.actorWinsTies?'actor':'defender';
        q('natural').value=rules.natural?'auto':'total';
        note.value=rules.note;draft={...rules.guidance};showText();
        status.textContent='';dirty=false;confirmation='';
    }
    function read(quiet=false) {
        const data={guidance:{...draft,[field.value]:text.value},note:note.value,
            actorWinsTies:q('tie').value==='actor',natural:q('natural').value==='auto'};
        for(const k of ['odds','dc']) {
            const values=q(k).value.normalize('NFKC').trim().split(/[\s,/、]+/).map(Number);
            if(!validScale(values,k)) {
                if(!quiet){q(k).closest('details').open=true;q(k).focus();}
                throw Error(k==='odds'?'d100 请从高到低填五个 1 到 99 的整数。':'d20 请从低到高填五个 1 到 80 的整数。');
            }
            data[k]=values;
        }
        for(const k of ['situational','difficulty']) {
            if(!q(k).checkValidity()) {
                if(!quiet){q(k).closest('details').open=true;q(k).reportValidity();}
                throw Error('请检查修正值的范围。');
            }
            data[k]=q(k).valueAsNumber;
        }
        return houseRules(data);
    }
    function showSelection() {
        const selected=chosen();
        title.value=selected?.name??'';
        for(const id of controls)q(id).disabled=!selected;
        q('scheme-default').textContent=selected && settings().defaultRuleScheme===selected.name?'取消新聊天默认':'设为新聊天默认';
        confirmation='';feedback.textContent='';
    }
    function refreshList(name='') {
        const cfg=settings();
        list.replaceChildren(new Option(schemes(cfg).length?'选择已保存方案':'还没有方案，可在下方另存',''));
        for(const s of schemes(cfg))list.add(new Option((s.name===cfg.defaultRuleScheme?'默认 · ':'')+s.name,s.name));
        list.value=name;showSelection();
    }
    function confirmChange(action,message) {
        if(confirmation===action){confirmation='';return true;}
        confirmation=action;
        feedback.textContent=message+' 再点一次确认。';
        return false;
    }
    function bind(id,handler) {
        q(id).addEventListener('click',()=>{
            if(!ready())return;
            try {handler(settings(),chosen());}
            catch(error){feedback.textContent=status.textContent=error.message;}
        });
    }
    function commit(rules) {
        if(rules)owner.houseRules=rules;
        else delete owner.houseRules;
        stored=owner.houseRules;fill(houseRules(stored));save();refreshRules?.();
    }
    list.addEventListener('change',()=>{
        showSelection();
        if(chosen() && ready() && !dirty)q('scheme-apply').click();
        else if(dirty)feedback.textContent='有未完成的输入，点套用可放弃修改。';
    });
    field.addEventListener('change',showText);
    box.addEventListener('input',event=>{
        feedback.textContent='';confirmation='';
        if([title,list,field].includes(event.target))return;
        if(event.target===text)draft[field.value]=text.value;
        if(!ready())return;
        try{
            const rules=read(true);
            if(!owner.ruleBackup)checkpoint(owner);
            stored=owner.houseRules=rules;
            dirty=false;save();
            status.textContent='已自动保存到本局，命名方案保留原值。';
        }catch(error){dirty=true;status.textContent=error.message+' 暂未保存。';}
    });
    bind('guidance-reset',()=>{
        text.value=guidance[field.value];text.dispatchEvent(new Event('input',{bubbles:true}));
    });
    bind('house-save',()=>{commit(read());status.textContent='已保存到本局。';});
    bind('house-reset',()=>{
        if(!confirmChange('reset','将还原本局判定规则，保留已存方案和权重。')) {
            status.textContent=feedback.textContent;return;
        }
        checkpoint(owner);commit(null);status.textContent='本局规则已还原。';feedback.textContent='';
    });
    for(const action of ['new','update'])bind('scheme-'+action,(cfg,selected)=>{
        const rules=read(), replace=action==='update';
        if(replace && (!selected || !confirmChange('update','将用当前设置覆盖「'+selected.name+'」。')))return;
        const entry=storeScheme(cfg,title.value,owner,rules,replace?selected.name:'');
        commit(rules);refreshList(entry.name);
        feedback.textContent='已保存「'+entry.name+'」和本局规则。';
    });
    bind('scheme-apply',(_cfg,selected)=>{
        if(!selected || (dirty && !confirmChange('apply','将放弃未保存的修改。')))return;
        if(JSON.stringify(ruleSnapshot(owner))!==JSON.stringify(ruleSnapshot(selected,selected.rules)))checkpoint(owner);
        applyScheme(owner,selected);
        commit(owner.houseRules);refreshWeights();
        feedback.textContent='已套用「'+selected.name+'」。下一楼或手动重掷生效。';
    });
    bind('scheme-undo',()=>{
        if(!owner.ruleBackup){feedback.textContent='本局还没有可回退的设置。';return;}
        if(!confirmChange('undo','将交换当前规则、权重与上次备份。'))return;
        undoRules(owner);commit(owner.houseRules);refreshWeights();refreshList();
        feedback.textContent='已回退本局规则和权重，再次回退可撤销。';
    });
    bind('scheme-default',(cfg,selected)=>{
        if(!selected)return;
        if(cfg.defaultRuleScheme===selected.name)delete cfg.defaultRuleScheme;
        else cfg.defaultRuleScheme=selected.name;
        save();refreshList(selected.name);
        feedback.textContent=cfg.defaultRuleScheme?'新聊天自动套用，已有聊天不变。':'新聊天恢复内置默认规则。';
    });
    bind('scheme-delete',(cfg,selected)=>{
        if(!selected || !confirmChange('delete','将删除方案「'+selected.name+'」，已套用的聊天不变。'))return;
        removeScheme(cfg,selected.name);save();refreshList();feedback.textContent='方案已删除。';
    });
    return function render(p,locked) {
        box.hidden=!p;
        if(owner!==p || stored!==p?.houseRules) {
            if(owner!==p) {
                box.open=false;field.value='general';
                for(const details of box.querySelectorAll('details'))details.open=false;
            }
            owner=p;stored=p?.houseRules;
            fill(houseRules(stored));refreshList();
        }
        for(const group of box.querySelectorAll('fieldset'))group.disabled=!p || locked;
    };
}
