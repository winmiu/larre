import { currentTables, fieldSheet, nativeMeters, pages, sheets } from './rpg-sheets.js';
import { guide } from './rpg-guide.js';
import { currentState } from './rpg-engine.js';
import { levelInfo, skillRank } from './rpg-rules.js';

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
    if (source) t.createCaption().textContent=source;
    const head = t.createTHead().insertRow();
    for (const name of headers) { const th = node('th',name); th.scope = 'col'; head.append(th); }
    const body = t.createTBody();
    for (const row of rows) {
        const tr = body.insertRow();
        for (const cell of row) tr.insertCell().textContent = String(cell ?? '');
    }
    outer.append(t);
    return outer;
}
function radioPlayer() {
    const box = node('div',null,'lr-radio');
    const audio = node('audio'); audio.controls = true; audio.preload = 'none';
    audio.setAttribute('aria-label','电台播放器');
    const pick = node('input'); pick.type = 'file'; pick.accept = 'audio/*'; pick.multiple = true;
    const label = node('label','添加本机音频'); label.append(pick);
    const playlist = node('select'); playlist.setAttribute('aria-label','播放列表');
    const loop = node('input'); loop.type = 'checkbox';
    const loopLabel = node('label',' 单曲循环'); loopLabel.prepend(loop);
    const tracks = [['Evening Fall · Harp','Evening Fall (Harp)'],['Fireside Tales','Fireside Tales'],['Suonatore di Liuto','Suonatore di Liuto']];
    const status = node('p','','lr-help');
    function defaults() {
        for (const [title,file] of tracks) playlist.add(new Option(title,'https://archive.org/download/KevinMacleod-CalmMusic/'+encodeURIComponent(file)+'.mp3'));
        audio.src = playlist.value;
    }
    function play() {
        if (!playlist.value) return;
        audio.src = playlist.value;
        audio.play().catch(()=>{ status.textContent = '请点击播放器播放，或选择其他音频。'; });
    }
    function reset() {
        audio.pause(); audio.removeAttribute('src'); audio.load();
        for (const option of playlist.options) if(option.value.startsWith('blob:')) URL.revokeObjectURL(option.value);
        playlist.replaceChildren(); pick.value = ''; status.textContent = '';
        defaults();
    }
    pick.addEventListener('change',()=>{
        const empty = !playlist.options.length;
        for (const file of pick.files) playlist.add(new Option(file.name,URL.createObjectURL(file)));
        pick.value = '';
        if (empty && playlist.value) { audio.src = playlist.value; status.textContent = ''; }
    });
    playlist.addEventListener('change',play);
    loop.addEventListener('change',()=>{ audio.loop = loop.checked; });
    audio.addEventListener('ended',()=>{ if (!audio.loop && playlist.selectedIndex+1 < playlist.length) { playlist.selectedIndex++; play(); } });
    audio.addEventListener('error',()=>{ if (audio.hasAttribute('src')) status.textContent = '此音频无法播放，请换一首。'; });
    defaults();
    box.append(label,playlist,audio,loopLabel,control('重置曲目',reset,'lr-btn'),status);
    return {box,reset};
}

export function setupTerminal(root, getContext, getKey) {
    const home = root.querySelector('#lr-home');
    const grid = node('div',null,'lr-app-grid');
    const detail = node('div',null,'lr-app-detail');
    const top = node('div',null,'lr-terminal-tools');
    const summary = node('span');
    const back = control('‹ 全部功能',()=>choose(null),'lr-btn');
    const reload = control('刷新资料',()=>sync(true),'lr-btn');
    const start = control('启用本局跑团',()=>{
        const select = root.querySelector('#lr-mode'), enabled = root.querySelector('#lr-enabled');
        if (select.disabled || enabled.disabled) return;
        if (select.value!=='plus') { select.value='plus'; select.dispatchEvent(new Event('change')); }
        if (!enabled.checked) enabled.click();
    },'lr-btn');
    const filter = node('input',null,'lr-sheet-search');
    filter.type='search'; filter.placeholder='搜索本页资料'; filter.setAttribute('aria-label',filter.placeholder);
    const matches = node('small',null,'lr-help'); matches.setAttribute('role','status');
    filter.addEventListener('input',filterRows);
    top.append(back,summary,start,reload); home.append(top,grid,filter,matches,detail);
    const radio = radioPlayer();
    let active, key, revision = 0, tables = new Map(), partial = false, pending = false;
    let records = [], snapshot = null, stale=false;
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
        const button = control('',()=>{
            if (id === 'settings') {
                const settings = root.querySelector('.lr-settings'); settings.open = true;
                settings.querySelector('summary').focus(); settings.scrollIntoView({block:'nearest'});
            } else choose(id);
        });
        button.dataset.app = id;
        const mark = node('i',null,'fa-solid fa-'+icon); mark.setAttribute('aria-hidden','true');
        button.append(mark,node('span',title)); grid.append(button);
        const symbol = getComputedStyle(mark,'::before').content;
        if (!symbol || symbol==='none' || symbol==='normal') {
            const glyphs={profile:'🪪',skills:'⚡',gear:'🛡',storage:'📦',vehicle:'🚙',party:'👥',intel:'⚑',base:'🌱',world:'◷',radio:'♫',settings:'⚙'};
            mark.className='lr-glyph'; mark.textContent=glyphs[id];
        }
    }
    function render() {
        grid.hidden = !!active; detail.hidden = back.hidden = !active;
        filter.hidden = !active || active==='radio';
        matches.hidden = true;
        const meters = nativeMeters(snapshot);
        summary.textContent = pending ? '正在读取本卡资料…' : (!key ? '尚未打开聊天' :
            (tables.size ? '已读取 '+tables.size+' 张卡内表' : '本局资料') + (partial ? ' · 部分世界书未能读取' : ''));
        const weather = records.find(e=>e.field==='天气')?.value ?? meters.get('world_status')?.find(row=>row[1]==='天气')?.[2];
        if (!pending && weather) summary.textContent += ' · ' + weather;
        reload.disabled = !key || pending;
        detail.replaceChildren();
        if (!active) return;
        const heading = node('h3',pages.find(([id])=>id===active)[1]); detail.append(heading);
        if (active === 'radio') { detail.append(radio.box); return; }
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
                    if(e.field==='技能经验'){value+=' XP · 熟练 +'+skillRank(e.value);}
                    if(e.field==='经验'){const l=levelInfo(e.value);value+=' XP · 等级 '+l.level;}
                    return [e.who,e.field+' / '+e.name,value,e.reason];
                }),'本局结算'));
            }
            if (!count) block.append(node('p','本卡资料或本局结算出现相关记录后会显示在这里。','lr-help'));
            detail.append(block);
        }
        const entries = guide.filter(([page])=>page===active);
        const rules = node('details',null,'lr-sheet-group'); rules.append(node('summary','玩法规则'));
        for (const [,,name,,rule] of entries) { rules.append(node('h4',name),node('p',rule)); }
        if (entries.length) detail.append(rules);
        filterRows();
    }
    async function sync(force=false) {
        const ctx = getContext(), nextKey = getKey();
        if (!force && nextKey === key && !stale) return;
        stale=false;
        const serial = ++revision;
        if (nextKey !== key) { active = null; filter.value=''; records = []; tables = new Map(); }
        key = nextKey; snapshot = key ? ctx : null; partial = false; pending = Boolean(key);
        render();
        if (!key) return;
        try {
            const result = await currentTables(ctx);
            if (serial !== revision || getKey()!==key) return;
            tables = result.tables; partial = result.partial;
        } catch { if (serial === revision) partial = true; }
        finally { if (serial === revision) { pending = false; render(); } }
    }
    function refresh(state) {
        if (getKey()!==key || root.querySelector('.lr-shell').open) sync();
        const mode = root.querySelector('#lr-mode'), toggle = root.querySelector('#lr-enabled');
        start.hidden = !key || (mode.value==='plus' && toggle.checked);
        start.disabled = mode.disabled || toggle.disabled;
        const ctx = getContext();
        records = key && ctx?.chat ? Object.values((state ?? currentState(ctx.chat)).entries) : [];
        if (active !== 'radio') render();
    }
    root.querySelector('.lr-shell').addEventListener('toggle',()=>{if(root.querySelector('.lr-shell').open)sync();});
    function invalidate() {
        stale=true;
        if(root.querySelector('.lr-shell').open) refresh();
    }
    return {refresh,invalidate,stop:radio.reset};
}
