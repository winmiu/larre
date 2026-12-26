import { currentTables, fieldSheet, sheetPage, nativeMeters, pages, sheets } from './rpg-sheets.js';
import {liveTables} from './live-tables.js';
import {rememberCast} from './cast.js';
import {rememberRpgScene} from './rpg-scene.js';
import {bindPersonality} from './personality.js';
import {rpgSnapshot,sourceLabel,visibleState} from './scene-data.js';
import { guide } from './rpg-guide.js';
import { currentState } from './rpg-engine.js';
import { clockLabel } from './story-clock.js';
import { enabledRules, levelInfo, skillRank } from './rpg-rules.js';
import {contestRule, guidance, houseRules} from './house-rules.js';
import {characterState,terminalRows} from './character-stats.js';
import {playerName} from './rpg-dossier.js';
import {changedAt} from './ledger-age.js';
import {conditionText,activeBleeding} from './condition.js';

function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = String(text);
    if (cls) el.className = cls;
    return el;
}
function control(text, click, cls) {
    const button = node('button',text,cls);
    button.type = 'button';
    button.addEventListener('click',click);
    return button;
}
function table(headers, rows, source) {
    const outer = node('div',null,'lr-table-scroll');
    const t = node('table');
    const compact = headers.length <= 6 && rows.every(row=>row.length <= headers.length);
    outer.classList.add(compact ? 'lr-record-table' : 'lr-wide-table');
    if (!compact) {
        outer.tabIndex = 0;
        outer.setAttribute('role','region');
        outer.setAttribute('aria-label',(source || '资料表')+'，可左右滚动');
    }
    if (source) t.createCaption().textContent=source;
    const head = t.createTHead().insertRow();
    for (const name of headers) { const th = node('th',name); th.scope = 'col'; head.append(th); }
    const body = t.createTBody();
    for (const row of rows) {
        const tr = body.insertRow();
        row.forEach((value,index)=>{
            const cell = tr.insertCell();
            cell.textContent = String(value ?? '');
            if (compact) cell.dataset.label = headers[index] || '第'+(index+1)+'列';
        });
    }
    outer.append(t);
    return outer;
}
function sourceOf(row){
    const floor=changedAt(row);
    if(floor)return '结算 #'+floor;
    if(row.editId)return '手动调整';
    if(row.reason==='卡内变量')return '卡内变量';
    return row.reason==='本局玩家建档'?'建档数值':'本局资料';
}
function fieldLabel(e){
    return e.field===e.name || ['属性','档案'].includes(e.field)?e.name:e.field+' · '+e.name;
}
// Attributes from a card can also become a dossier baseline. Display the
// original MVU value once, except when a manual override is in effect.
function currentValues(snapshot,selected,records,player,source){
    const meters=nativeMeters(snapshot,selected,source),redundant=new Set();
    const keys=new Map(records.map(e=>[JSON.stringify([playerName(e.who,player),e.field,e.name]),e]));
    for(const [id,rows] of meters){
        const shown=rows.filter(([path,name,value])=>{
            const parts=path.split(' / ');
            const kind=parts.at(-1);
            const field=kind==='属性' || kind==='基础属性'?'属性':kind==='技能'?'技能':name;
            const who=playerName(parts.at(field===name?-1:-2)||'玩家',player);
            const row=keys.get(JSON.stringify([who,field,name]));
            if(!row)return true;
            if(row.editId)return false;
            if(!changedAt(row) && ['卡内变量','本局玩家建档'].includes(row.reason) && String(row.value)===String(value))redundant.add(row);
            return true;
        });
        if(shown.length)meters.set(id,shown);else meters.delete(id);
    }
    return {meters,shown:records.filter(e=>!redundant.has(e))};
}
// Keep reference tables separate. Do not expose free-form private columns,
// rows with shifted columns, or a raw description of an entire book.
function referenceTables(input){
    const output=new Map();
    for(const [id,blocks] of input){
        const list=[];
        for(const b of blocks){
            const keep=b.headers.map((_,i)=>i).filter(i=>!/(秘密|隐藏|隐私|私密|未公开|内心|幕后|剧透|指令|提示词|过往经历|交互选项|private|secret|hidden|prompt)/i.test(b.headers[i]));
            if(!keep.length)continue;
            const rows=b.rows.filter(r=>r.length===b.headers.length).map(r=>keep.map(i=>r[i])).filter(r=>r.some(Boolean));
            if(rows.length)list.push({source:b.source??'卡内表',headers:keep.map(i=>b.headers[i]),rows});
        }
        if(list.length)output.set(id,list);
    }
    return output;
}
function showPeople(detail,records,player) {
    const people=new Map();
    for(const row of records){
        if(sheetPage(fieldSheet(row.field))!=='profile')continue;
        const who=playerName(row.who,player);
        if(!people.has(who))people.set(who,[]);
        people.get(who).push(row);
    }
    const groups=[
        ['伤势与异常',['流血','伤势','疼痛','状态']],
        ['身体与精神',['体能','疲劳','压力','决心','饱食','水分','卫生','冷热']],
        ['个人档案',['档案','经验','家庭','照护','日程','妊娠']],
        ['基础属性',['属性']]
    ];
    for(const [who,rows] of [...people].sort(([a],[b])=>Number(b===player)-Number(a===player))){
        const heading=node('h4',who);
        detail.append(heading);
        const bleeding=rows.some(activeBleeding);
        for(const [label,fields] of groups){
            const items=rows.filter(r=>fields.includes(r.field));
            if(!items.length)continue;
            const block=node('details',null,'lr-sheet-group lr-person');
            block.dataset.sheet=label;block.open=label!=='基础属性';
            block.append(node('summary',label+' · '+items.length));
            const list=node('table');
            const body=list.createTBody();
            for(const e of items){
                const tr=body.insertRow();
                const label=tr.insertCell();
                label.textContent=fieldLabel(e);
                label.append(node('small',sourceOf(e),'lr-entry-source lr-help'));
                let value=conditionText(e);
                if(e.field==='经验')value+=' XP · 等级 '+levelInfo(e.value).level;
                if(e.field==='伤势' && bleeding)value+=' · 流血中，暂停恢复';
                tr.insertCell().textContent=value;
                tr.title=e.reason||'';
            }
            block.append(list);detail.append(block);
        }
    }
}

export function setupTerminal(root, getContext, getKey, getPages, getProfile, refreshPanel) {
    const home = root.querySelector('#lr-home');
    const grid = node('div',null,'lr-app-grid');
    const detail = node('div',null,'lr-app-detail');
    const top = node('div',null,'lr-terminal-tools');
    const summary = node('span');
    const back = control('‹ 全部功能',()=>choose(null),'lr-btn');
    const reload = control('刷新资料',()=>{
        const p=getProfile?.(),ctx=getContext();
        if(!p || !getKey())return;
        if(p.rpgMode==='plus' && getPages().length){
            p.reconcile=Date.now();
            ctx.saveSettingsDebounced?.();
        }
        sync(true);
        refreshPanel?.();
    },'lr-btn');
    const feedback=node('small',null,'lr-help lr-data-feedback');
    feedback.setAttribute('role','status');
    const filter = node('input',null,'lr-sheet-search');
    filter.type='search'; filter.placeholder='搜索本页资料'; filter.setAttribute('aria-label',filter.placeholder);
    const matches = node('small',null,'lr-help'); matches.setAttribute('role','status');
    filter.addEventListener('input',filterRows);
    top.append(back,summary,home.querySelector('.lr-edit-stats'),reload); home.append(top,feedback,grid,filter,matches,detail);
    const personality=node('section');
    personality.id='lr-personality';personality.hidden=true;
    personality.setAttribute('aria-label','人物性格');home.append(personality);
    const renderPersonality=bindPersonality(root,getContext,()=>getProfile?.()?.rpgMode==='plus');
    let active, key, revision = 0, tables = new Map(), partial = false, pending = false;
    let records = [], past=[], snapshot = null, stale=false, loadedSelection='',unmatched=0, loadedCard,loadedBook;
    let player='',lastReceipt=0,live=false,loadedLength,loadedSwipe,refreshed=false;
    function filterRows() {
        const query=filter.hidden ? '' : filter.value.trim().toLocaleLowerCase();
        let total=0;
        for(const block of detail.querySelectorAll('[data-sheet]')){
            let count=0;
            for(const row of block.querySelectorAll('tbody tr')){
                row.hidden=!!query && !Array.from(row.cells).some(cell=>cell.textContent.toLocaleLowerCase().includes(query));
                if(!row.hidden) count++;
            }
            block.hidden=!!query && !count;
            if(query && count)block.open=true;
            total+=count;
        }
        matches.hidden=!query;
        matches.textContent=query ? (total ? '找到 '+total+' 条记录' : '本页没有匹配的记录') : '';
    }
    function choose(id) {
        active = id; filter.value=''; refresh();
        if (active) back.focus();
    }
    const apps=[...pages];apps.splice(1,0,['personality','人物性格','masks-theater']);
    for (const [id,title,icon] of apps) {
        const button = control('',()=>choose(id));
        button.dataset.app = id;
        const mark = node('i',null,'fa-solid fa-'+icon); mark.setAttribute('aria-hidden','true');
        button.append(mark,node('span',title)); grid.append(button);
        const symbol = getComputedStyle(mark,'::before').content;
        if (!symbol || symbol==='none' || symbol==='normal') {
            const glyphs={profile:'🪪',skills:'⚡',gear:'🛡',storage:'📦',vehicle:'🚙',party:'👥',intel:'⚑',base:'🌱',world:'◷'};
            mark.className='lr-glyph'; mark.textContent=id==='personality'?'🎭':glyphs[id];
        }
    }
    function render() {
        const selected=getPages();
        const profile=getProfile?.();
        const enabled=id=>id==='personality'||selected.includes(id);
        if(active && !enabled(active)){active=null;filter.value='';}
        for(const button of grid.children)button.hidden=!enabled(button.dataset.app);
        grid.hidden = !!active; detail.hidden = back.hidden = !active;
        personality.hidden=active!=='personality';
        if(!personality.hidden){detail.hidden=true;renderPersonality();}
        filter.hidden = !active || !personality.hidden;
        matches.hidden = true;
        const source=rpgSnapshot(snapshot);
        const {meters,shown}=currentValues(snapshot,selected,records,player,source);
        const visibleTables=[...tables].filter(([id])=>selected.includes(sheetPage(id))).flatMap(([,blocks])=>blocks);
        const liveCount=visibleTables.filter(b=>b.source==='ACU').length;
        const referenceCount=visibleTables.length-liveCount;
        const lines=[];
        if(key && selected.length){
            const latest=(snapshot?.chat?.findLastIndex(m=>m && !m.is_system)??-1)+1;
            const hasData=records.some(e=>selected.includes(sheetPage(fieldSheet(e.field)))) || meters.size;
            if(refreshed && !partial)lines.push('已刷新');
            lines.push(latest?'消息 #'+latest:'暂无消息');
            if(source.data)lines.push(sourceLabel(source));
            else if(source.index>=0)lines.push(source.source);
            if(live || liveCount)lines.push('ACU '+liveCount+' 张');
            lines.push(pending?'正在读取资料表…':'世界书 / 卡内表 '+referenceCount+' 张');
            if(partial)lines.push('部分资料读取失败');
            if(!hasData && !pending && !liveCount)lines.push(referenceCount?'暂无当前数值，参考表已单列':'暂无可显示的当前资料');
            if(unmatched)lines.push('已跳过 '+unmatched+' 条与当前分支不符的结算');
            if(profile?.reconcile && profile.rpgMode==='plus')lines.push('下次新判定核对近期缺项');
        }
        feedback.textContent=lines.join(' · ');
        feedback.hidden=!lines.length;
        summary.textContent=!key?'尚未打开聊天':!selected.length?'请在「本局栏目」选择资料':
            '本局资料'+(lastReceipt?' · 结算 #'+lastReceipt:'');
        const weather = meters.get('world_status')?.find(row=>row[1]==='天气')?.[2] ?? records.find(e=>e.field==='天气')?.value;
        if (selected.includes('world') && !pending && weather && String(weather).length<=18) summary.textContent += ' · ' + weather;
        reload.disabled = !key;
        reload.setAttribute('aria-busy',String(pending));
        detail.replaceChildren();
        if (!active || !personality.hidden) return;
        const heading = node('h3',pages.find(([id])=>id===active)[1]); detail.append(heading);
        if (active === 'profile' && snapshot) {
            const ctx = snapshot;
            const character = ctx.characters?.[ctx.characterId]?.name || ctx.name2;
            if (ctx.name1 || character) detail.append(node('p',[ctx.name1 && '玩家 · '+ctx.name1,character && '角色 · '+character].filter(Boolean).join('　'),'lr-help'));
            showPeople(detail,shown,player);
        }
        for (const [,id,name] of sheets.filter(([page])=>page===active)) {
            const direct=(tables.get(id)??[]).filter(b=>b.source==='ACU');
            const publicRows = meters.get(id) ?? [];
            const history = [];
            if (id==='3NoMc1wI' && snapshot?.chat) currentState(snapshot.chat,snapshot.chat.length,history);
            const ledger = active==='profile'?[]:shown.filter(e=>fieldSheet(e.field)===id);
            const count = ledger.length + publicRows.length + history.length + direct.reduce((n,b)=>n+b.rows.length,0);
            if(!count)continue;
            const block = node('details',null,'lr-sheet-group');
            block.dataset.sheet=id;
            block.open = true;
            block.append(node('summary',name+' · '+count));
            for(const data of direct)block.append(table(data.headers,data.rows,'ACU · 当前表格'));
            if (publicRows.length) block.append(table(['卡内对象','字段','当前值'],publicRows,sourceLabel(source)));
            if (history.length) block.append(table(['楼层','累计剧情秒数','回合纪要'],history.reverse(),'当前剧情分支'));
            if (ledger.length) {
                block.append(table(['对象','项目','当前值','来源'],ledger.map(e=>{
                    let value=e.value;
                    if(e.field==='技能经验'){
                        const base=ledger.find(r=>r.who===e.who && r.field==='技能' && r.name===e.name)?.value??0;
                        value+=' XP · 熟练 +'+Math.max(base,skillRank(e.value));
                    }
                    if(e.field==='经验'){const l=levelInfo(e.value);value+=' XP · 等级 '+l.level;}
                    return [playerName(e.who,player),fieldLabel(e),value,sourceOf(e)];
                }),'本局结算'));
            }
            detail.append(block);
        }
        if(!detail.querySelector('[data-sheet]'))detail.append(node('p','本页暂无当前记录。','lr-help'));
        if(active==='profile' && past.length){
            const archive=node('details',null,'lr-sheet-group lr-archive');
            archive.dataset.sheet='history';
            archive.append(node('summary','历史状态 · '+past.length),node('p','仅供回看，不代表当前状态。','lr-help'),
                table(['对象','项目','当时记录','来源'],past.map(e=>[playerName(e.who,player),fieldLabel(e),conditionText(e),sourceOf(e)])));
            detail.append(archive);
        }
        for(const [,id,name] of sheets.filter(([page])=>page===active)){
            for(const data of tables.get(id)??[]){
                if(data.source==='ACU')continue;
                const block=node('details',null,'lr-sheet-group lr-reference');
                block.dataset.sheet='reference-'+id;
                block.append(node('summary',data.source+' · '+name+' · '+data.rows.length),
                    table(data.headers,data.rows,'世界书 / 卡内表，仅供参考'));
                detail.append(block);
            }
        }
        const house=houseRules(profile?.houseRules), groups=enabledRules(profile?.rpgFlags);
        const entries=guide.filter(([page,id])=>page===active && groups.some(group=>group.id===id));
        const rules = node('details',null,'lr-sheet-group'); rules.append(node('summary','本局判定规则'));
        rules.append(node('p',house.guidance.general??guidance.general),
            node('p','d20 难度 '+house.dc.join(' / ')+'，普通行动修正 '+house.difficulty+'。'+contestRule(house)+
                (house.natural?'自然 20 必成、1 必败。':'自然 1 和 20 也按总值判定。')));
        for(const id of new Set(entries.map(row=>row[1])))rules.append(node('p',house.guidance[id]??guidance[id]));
        if(house.note)rules.append(node('p',house.note));
        rules.append(node('small','在「玩法与设置 → 规则与方案」中修改。已掷骰的楼层沿用原规则。','lr-help'));
        detail.append(rules);
        const reference=node('details',null,'lr-sheet-group');
        reference.append(node('summary','原版玩法参考'));
        for(const [,,name,,rule] of entries)reference.append(node('h4',name),node('p',rule));
        if(entries.length)detail.append(reference);
        filterRows();
    }
    let loading,booksDirty=true,lastRead;
    function ready(forTurn=false){
        if(!forTurn)return sync();
        const ctx=getContext(),player=ctx?.chat?.findLast(m=>m?.is_user);
        const card=ctx?.characters?.[ctx.characterId],book=card?.data?.extensions?.world;
        // The same floor can be regenerated. Two consecutive identical
        // messages, or a deleted and replaced floor, are still new turns.
        const same=lastRead && lastRead.player===player && lastRead.text===player?.mes &&
            lastRead.card===card && lastRead.book===book && lastRead.key===getKey() &&
            lastRead.chatBook===ctx?.chatMetadata?.world_info;
        lastRead={key:getKey(),card,book,player,text:player?.mes,chatBook:ctx?.chatMetadata?.world_info};
        return sync((!same || partial)?'turn':false);
    }
    function readBranch(ctx,state){
        snapshot=key?ctx:null;
        const current=snapshot?.chat ? state ?? visibleState(ctx,characterState(ctx,getProfile?.())):null;
        unmatched=current?.unmatched??0;
        lastReceipt=current?.lastReceiptFloor??0;
        player=current?.player || snapshot?.name1 || '玩家';
        const rows=terminalRows(current,player);
        records=rows.current;
        past=rows.history;
        const clock=root.closest('#lr-settings-dialog')?.querySelector('#lr-clock');
        if(clock)clock.title=clock.lastElementChild.textContent=clockLabel(current,rpgSnapshot(snapshot).data);
    }
    function sync(force=false,state) {
        const ctx=getContext(),selection=getPages();
        const sameBranch=!live || (loadedLength===ctx?.chat?.length && loadedSwipe===ctx?.chat?.at(-1)?.swipe_id);
        if(!force && !stale && !booksDirty && sameBranch && getKey()===key && loadedBook===ctx?.chatMetadata?.world_info && loadedCard===ctx?.characters?.[ctx.characterId] &&
            loadedSelection===selection.join(','))return pending?loading:undefined;
        return loading=load(ctx,selection,force,state);
    }
    async function load(ctx,selected,force,state) {
        const nextKey = getKey(), selection=selected.join(',');
        const card=ctx?.characters?.[ctx.characterId];
        const length=ctx?.chat?.length,swipe=ctx?.chat?.at(-1)?.swipe_id;
        loadedLength=length;loadedSwipe=swipe;
        loadedSelection=selection;
        loadedBook=ctx?.chatMetadata?.world_info;
        stale=false;booksDirty=false;
        const serial = ++revision;
        if (nextKey !== key || card!==loadedCard) { active = null; filter.value=''; }
        loadedCard=card;
        key = nextKey; partial = false; pending = Boolean(key);
        // Never mix last fetch's rows with a newly selected branch, even if
        // the next book read fails. Local data can be shown synchronously.
        tables=new Map();live=refreshed=false;
        if(key){
            rememberCast(ctx,new Map());
            rememberRpgScene(ctx,new Map());
        }
        readBranch(ctx,state);
        render();
        if (!key) return;
        const currentRequest=()=>{
            if(serial!==revision || getKey()!==nextKey || getPages().join(',')!==selection)return false;
            const now=getContext();
            return !stale && now?.characters?.[now.characterId]===card && now?.chatMetadata?.world_info===loadedBook &&
                now?.chat?.length===length && now?.chat?.at(-1)?.swipe_id===swipe;
        };
        try {
            const result = await currentTables(ctx,selected,Boolean(force));
            if(!currentRequest())return;
            // The active book is already valid while optional ACU data is
            // loading. A slow export must not erase this turn's cast.
            if(result.cast)rememberCast(ctx,result.cast);
            if(result.boundaries)rememberRpgScene(ctx,result.boundaries);
            let view;
            try { view=await liveTables(ctx,selected,result,getContext); }
            catch { view={...result,partial:true}; }
            if(!currentRequest())return;
            if(view.cast && view.cast!==result.cast)rememberCast(ctx,view.cast);
            if(view.boundaries && view.boundaries!==result.boundaries)rememberRpgScene(ctx,view.boundaries);
            tables=referenceTables(view.tables);partial=view.partial;live=view.live;
        } catch { if (serial === revision) partial = true; }
        finally {
            if(serial===revision){
                if(!currentRequest()){
                    stale=booksDirty=true;
                    return sync();
                }
                pending=false;refreshed=force===true;
                readBranch(getContext());
                render();
            }
        }
    }
    function refresh(state) {
        const before=revision;
        if (getKey()!==key || root.querySelector('.lr-shell').open) sync(false,state);
        if(before!==revision)return;
        readBranch(getContext(),state);
        render();
    }
    root.querySelector('.lr-shell').addEventListener('toggle',()=>{if(root.querySelector('.lr-shell').open)sync();});
    function invalidate(world=false) {
        if(world)booksDirty=true;
        stale=true;
        if(root.querySelector('.lr-shell').open) refresh();
    }
    return {refresh,invalidate,ready};
}
