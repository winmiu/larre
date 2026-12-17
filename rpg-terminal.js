import { currentTables, fieldSheet, sheetPage, nativeMeters, pages, sheets } from './rpg-sheets.js';
import { guide } from './rpg-guide.js';
import { currentState } from './rpg-engine.js';
import { enabledRules, levelInfo, skillRank } from './rpg-rules.js';
import {contestRule, guidance, houseRules} from './house-rules.js';
import {characterState} from './character-stats.js';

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
export function setupTerminal(root, getContext, getKey, getPages, getProfile) {
    const home = root.querySelector('#lr-home');
    const grid = node('div',null,'lr-app-grid');
    const detail = node('div',null,'lr-app-detail');
    const top = node('div',null,'lr-terminal-tools');
    const summary = node('span');
    const back = control('‹ 全部功能',()=>choose(null),'lr-btn');
    const reload = control('刷新资料',()=>sync(true),'lr-btn');
    const filter = node('input',null,'lr-sheet-search');
    filter.type='search'; filter.placeholder='搜索本页资料'; filter.setAttribute('aria-label',filter.placeholder);
    const matches = node('small',null,'lr-help'); matches.setAttribute('role','status');
    filter.addEventListener('input',filterRows);
    top.append(back,summary,home.querySelector('.lr-edit-stats'),reload); home.append(top,grid,filter,matches,detail);
    let active, key, revision = 0, tables = new Map(), partial = false, pending = false;
    let records = [], snapshot = null, stale=false, loadedSelection='';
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
        active = id; filter.value=''; render();
        if (active) back.focus();
    }
    for (const [id,title,icon] of pages) {
        const button = control('',()=>choose(id));
        button.dataset.app = id;
        const mark = node('i',null,'fa-solid fa-'+icon); mark.setAttribute('aria-hidden','true');
        button.append(mark,node('span',title)); grid.append(button);
        const symbol = getComputedStyle(mark,'::before').content;
        if (!symbol || symbol==='none' || symbol==='normal') {
            const glyphs={profile:'🪪',skills:'⚡',gear:'🛡',storage:'📦',vehicle:'🚙',party:'👥',intel:'⚑',base:'🌱',world:'◷'};
            mark.className='lr-glyph'; mark.textContent=glyphs[id];
        }
    }
    function render() {
        const selected=getPages();
        if(active && !selected.includes(active)){active=null;filter.value='';}
        for(const button of grid.children)button.hidden=!selected.includes(button.dataset.app);
        grid.hidden = !!active; detail.hidden = back.hidden = !active;
        filter.hidden = !active;
        matches.hidden = true;
        const meters = nativeMeters(snapshot,selected);
        const visibleCount=[...tables.keys()].filter(id=>selected.includes(sheetPage(id))).length;
        summary.textContent = !selected.length ? '可在下方「本局栏目」勾选要显示和生成的资料。' : pending ? '正在读取本卡资料…' : (!key ? '尚未打开聊天' :
            (visibleCount ? '已读取 '+visibleCount+' 张卡内表' : '本局资料') + (partial ? ' · 部分世界书未能读取' : ''));
        const weather = records.find(e=>e.field==='天气')?.value ?? meters.get('world_status')?.find(row=>row[1]==='天气')?.[2];
        if (selected.includes('world') && !pending && weather) summary.textContent += ' · ' + weather;
        reload.disabled = !key || pending;
        detail.replaceChildren();
        if (!active) return;
        const heading = node('h3',pages.find(([id])=>id===active)[1]); detail.append(heading);
        if (active === 'profile' && snapshot) {
            const ctx = snapshot;
            const character = ctx.characters?.[ctx.characterId]?.name || ctx.name2;
            if (ctx.name1 || character) detail.append(node('p',[ctx.name1 && '玩家 · '+ctx.name1,character && '角色 · '+character].filter(Boolean).join('　'),'lr-help'));
        }
        for (const [,id,name] of sheets.filter(([page])=>page===active)) {
            const native = tables.get(id) ?? [];
            const publicRows = meters.get(id) ?? [];
            const history = [];
            if (id==='3NoMc1wI' && snapshot?.chat) currentState(snapshot.chat,snapshot.chat.length,history);
            const ledger = records.filter(e=>fieldSheet(e.field)===id);
            const block = node('details',null,'lr-sheet-group');
            block.dataset.sheet=id;
            const count = ledger.length + publicRows.length + history.length + native.reduce((a,b)=>a+b.rows.length,0);
            block.open = count>0;
            block.append(node('summary',name+' · '+count));
            for (const data of native) block.append(table(data.headers,data.rows,'卡内资料表'));
            if (publicRows.length) block.append(table(['卡内对象','字段','当前值'],publicRows,'当前卡变量'));
            if (history.length) block.append(table(['楼层','累计剧情秒数','回合纪要'],history.reverse(),'当前剧情分支'));
            if (ledger.length) {
                block.append(table(['对象','项目','当前值','依据'],ledger.map(e=>{
                    let value=e.value;
                    if(e.field==='技能经验'){
                        const base=ledger.find(r=>r.who===e.who && r.field==='技能' && r.name===e.name)?.value??0;
                        value+=' XP · 熟练 +'+Math.max(base,skillRank(e.value));
                    }
                    if(e.field==='经验'){const l=levelInfo(e.value);value+=' XP · 等级 '+l.level;}
                    return [e.who,e.field+' / '+e.name,value,e.reason];
                }),'本局结算'));
            }
            if (!count) block.append(node('p','本卡资料或本局结算出现相关记录后会显示在这里。','lr-help'));
            detail.append(block);
        }
        const profile=getProfile?.();
        const house=houseRules(profile?.houseRules), groups=enabledRules(profile?.rpgFlags);
        const entries=guide.filter(([page,id])=>page===active && groups.some(group=>group.id===id));
        const rules = node('details',null,'lr-sheet-group'); rules.append(node('summary','本局判定规则'));
        rules.append(node('p',house.guidance.general??guidance.general),
            node('p','d20 难度 '+house.dc.join(' / ')+'，普通行动修正 '+house.difficulty+'。'+contestRule(house)+
                (house.natural?'自然 20 必成、1 必败。':'自然 1 和 20 也按总值判定。')));
        for(const id of new Set(entries.map(row=>row[1])))rules.append(node('p',house.guidance[id]??guidance[id]));
        if(house.note)rules.append(node('p',house.note));
        rules.append(node('small','在「玩法与设置 → 规则管理」中修改。已掷骰的楼层沿用原规则。','lr-help'));
        detail.append(rules);
        const reference=node('details',null,'lr-sheet-group');
        reference.append(node('summary','原版玩法参考'));
        for(const [,,name,,rule] of entries)reference.append(node('h4',name),node('p',rule));
        if(entries.length)detail.append(reference);
        filterRows();
    }
    async function sync(force=false) {
        const ctx = getContext(), nextKey = getKey();
        const selected=getPages(), selection=selected.join(',');
        if (!force && nextKey === key && selection === loadedSelection && !stale) return;
        loadedSelection=selection;
        stale=false;
        const serial = ++revision;
        if (nextKey !== key) { active = null; filter.value=''; records = []; tables = new Map(); }
        key = nextKey; snapshot = key ? ctx : null; partial = false; pending = Boolean(key);
        render();
        if (!key) return;
        try {
            const result = await currentTables(ctx,selected);
            if (serial !== revision || getKey()!==key) return;
            tables = result.tables; partial = result.partial;
        } catch { if (serial === revision) partial = true; }
        finally { if (serial === revision) { pending = false; render(); } }
    }
    function refresh(state) {
        if (getKey()!==key || root.querySelector('.lr-shell').open) sync();
        const ctx = getContext();
        records = key && ctx?.chat ? Object.values((state ?? characterState(ctx,getProfile?.())).entries) : [];
        render();
    }
    root.querySelector('.lr-shell').addEventListener('toggle',()=>{if(root.querySelector('.lr-shell').open)sync();});
    function invalidate() {
        stale=true;
        if(root.querySelector('.lr-shell').open) refresh();
    }
    return {refresh,invalidate};
}
