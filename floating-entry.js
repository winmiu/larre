import {bindRelease} from './release.js';

function bindFloatingBall(ball, activate) {
    const key = 'larreDice.ball.position';
    let position, drag, suppressClick = false;
    try {
        const saved = JSON.parse(localStorage.getItem(key));
        if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) position = saved;
    } catch { /* The default position also works without browser storage. */ }
    function place(x,y) {
        x = Math.max(0,Math.min(1,x)); y = Math.max(0,Math.min(1,y));
        ball.style.left = 'clamp(4px, '+(100*x)+'vw, calc(100% - var(--lr-ball-size) - 4px))';
        ball.style.top = 'clamp(4px, '+(100*y)+'vh, calc(100% - var(--lr-ball-size) - 4px))';
        ball.style.right = ball.style.bottom = 'auto';
        position = {x,y};
    }
    if (position) place(position.x,position.y);
    ball.addEventListener('pointerdown', e=>{
        if (!e.isPrimary || e.button!==0) return;
        const box = ball.getBoundingClientRect();
        drag = {id:e.pointerId,x:e.clientX,y:e.clientY,left:box.left,top:box.top};
        suppressClick = false;
        try { ball.setPointerCapture(e.pointerId); } catch { /* Some hosts omit pointer capture. */ }
    });
    ball.addEventListener('pointermove', e=>{
        if (!drag || e.pointerId!==drag.id) return;
        const dx=e.clientX-drag.x, dy=e.clientY-drag.y;
        if (!suppressClick && Math.hypot(dx,dy)<(e.pointerType==='touch'?10:5)) return;
        suppressClick=true;
        place((drag.left+dx)/innerWidth,(drag.top+dy)/innerHeight);
    });
    function finish(e) {
        if (!drag || e.pointerId!==drag.id) return;
        drag=null;
        if (suppressClick) {
            try { localStorage.setItem(key,JSON.stringify(position)); } catch { /* Retain session position. */ }
        }
    }
    for (const type of ['pointerup','pointercancel','lostpointercapture']) ball.addEventListener(type,finish);
    ball.addEventListener('click',e=>{
        if (!suppressClick || e.detail===0) activate();
        suppressClick=false;
    });
}

function movableWindow(dialog, handle) {
    const key = 'larreDice.window.position';
    let position, drag;
    try {
        const saved = JSON.parse(localStorage.getItem(key));
        if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) position = saved;
    } catch { /* Use the opening position. */ }
    const compact = () => innerWidth <= 600 || window.matchMedia?.('(pointer: coarse)')?.matches;
    const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
    function place(x, y) {
        const width = dialog.offsetWidth, height = dialog.offsetHeight;
        if (!width || !height) return;
        // Leave a draggable part of the header on screen, even on small phones.
        const grip = Math.min(width, 120);
        const narrow = compact();
        const view=narrow && window.visualViewport;
        const edge=(view?.offsetLeft||0)+6;
        const left = narrow ? clamp(x,edge,edge+(view?.width||innerWidth)-width-12) : clamp(x, grip - width, innerWidth - grip);
        const start=view?.offsetTop??0;
        const top=clamp(y,start,start+Math.max(0,(view?.height||innerHeight)-height));
        dialog.style.left = left + 'px';
        dialog.style.top = top + 'px';
        position = { x:left / innerWidth, y:top / innerHeight };
    }
    function restore() {
        if (!dialog.open) return;
        const view=window.visualViewport;
        if(compact()){
            dialog.style.setProperty('--lr-visible-height',Math.round(view?.height||innerHeight)+'px');
            dialog.style.setProperty('--lr-visible-width',Math.floor(view?.width||innerWidth)+'px');
        }
        place(position ? position.x * innerWidth : (innerWidth - dialog.offsetWidth) / 2,
              position ? position.y * innerHeight : Math.max(0,(innerHeight - dialog.offsetHeight) / 2));
    }
    function save() { try { localStorage.setItem(key, JSON.stringify(position)); } catch { /* Session position still works. */ } }
    handle.addEventListener('pointerdown', e => {
        if (!e.isPrimary || e.button !== 0 || e.target.closest('button')) return;
        const rect = dialog.getBoundingClientRect();
        drag = {id:e.pointerId, dx:e.clientX - rect.left, dy:e.clientY - rect.top};
        try { handle.setPointerCapture(e.pointerId); } catch { /* Synthetic events may lack a pointer. */ }
    });
    handle.addEventListener('pointermove', e => {
        if (drag?.id === e.pointerId) place(e.clientX - drag.dx, e.clientY - drag.dy);
    });
    function finish(e) { if (drag?.id === e.pointerId) { drag = null; save(); } }
    for (const type of ['pointerup','pointercancel','lostpointercapture']) handle.addEventListener(type, finish);
    function center() { position = null; restore(); save(); }
    handle.addEventListener('dblclick', e => { if (!e.target.closest('button')) center(); });
    handle.addEventListener('keydown', e => {
        if (e.target !== handle) return;
        const delta = { ArrowLeft:[-16,0], ArrowRight:[16,0], ArrowUp:[0,-16], ArrowDown:[0,16] }[e.key];
        if (delta) { place(dialog.offsetLeft + delta[0], dialog.offsetTop + delta[1]); save(); }
        else if (e.key === 'Home') center();
        else return;
        e.preventDefault();
    });
    if (typeof ResizeObserver === 'function') new ResizeObserver(restore).observe(dialog);
    window.addEventListener('resize', restore);
    window.visualViewport?.addEventListener('resize',restore);
    window.visualViewport?.addEventListener('scroll',()=>{if(compact())restore();});
    document.addEventListener('fullscreenchange', restore);
    return restore;
}

export function createFloatingEntry(panel, refresh, busy) {
    const menu = document.createElement('div');
    menu.id = 'larre-wand';
    menu.className = 'list-group-item flex-container flexGap5';
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = '<i class="fa-solid fa-dice-d20 extensionsMenuExtensionButton" aria-hidden="true"></i><span>larre骰子</span>';
    button.title = '打开或收起 larre 浮窗';
    button.setAttribute('aria-haspopup','dialog');
    button.setAttribute('aria-controls','lr-settings-dialog');
    button.setAttribute('aria-expanded','false');
    menu.append(button);
    const toggle = panel.querySelector('#lr-enabled');
    const ballToggle = panel.querySelector('#lr-show-ball');
    const ball = document.createElement('button');
    ball.id='lr-miku-launcher'; ball.type='button'; ball.title='larre · 点击展开，拖动移位';
    ball.setAttribute('aria-label','打开或收起 larre 浮窗');
    ball.setAttribute('aria-haspopup','dialog'); ball.setAttribute('aria-controls','lr-settings-dialog');
    ball.setAttribute('aria-expanded','false');
    const icon=document.createElement('img'); icon.alt=''; icon.draggable=false;
    icon.src=new URL('./snow-miku.png',import.meta.url).href;
    icon.addEventListener('error',()=>{ball.textContent='🎲';});
    ball.append(icon);
    const dialog = document.createElement('dialog');
    dialog.id = 'lr-settings-dialog';
    dialog.setAttribute('aria-labelledby', 'lr-dialog-title');
    dialog.innerHTML = `<header class="lr-banner" tabindex="0" aria-label="移动浮窗，可用方向键移动，Home 键居中" title="拖动面板，双击居中">
        <div><h2 id="lr-dialog-title">larre</h2><button type="button" id="lr-version" title="查看版本更新说明" aria-label="查看版本更新说明"></button></div>
        <div class="lr-window-actions">
            <button type="button" id="lr-theme" aria-label="切换到夜间模式">☾</button>
            <button type="button" id="lr-close" aria-label="关闭 larre 面板">×</button>
        </div>
        <button type="button" id="lr-update" title="查看新版内容" hidden></button>
        <span id="lr-clock"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round"><circle cx="10" cy="10" r="8"/><path d="M10 5v5l3 2"/></svg><span>--:--</span></span>
    </header>`;
    const closeButton = dialog.querySelector('#lr-close');
    const shell = panel.querySelector('.lr-shell');
    const restorePosition = movableWindow(dialog, dialog.querySelector('header'));
    dialog.append(panel);
    const releases=bindRelease(dialog,panel,busy);
    function open() {
        if (dialog.hasAttribute('open')) return;
        mount();
        button.setAttribute('aria-expanded','true');
        ball.setAttribute('aria-expanded','true');
        shell.open = true;
        try { dialog.show(); }
        catch {
            dialog.classList.add('lr-window-fallback');
            dialog.setAttribute('role','dialog');
            dialog.setAttribute('open','');
        }
        refresh();
        releases.check();
        restorePosition();
        closeButton.focus({preventScroll:true});
    }
    function close() {
        if (!dialog.hasAttribute('open')) return;
        if (dialog.classList.contains('lr-window-fallback')) dialog.removeAttribute('open');
        else dialog.close();
    }
    let opener;
    function toggleFrom(source) {
        if(dialog.open) close(); else {opener=source;open();}
    }
    closeButton.addEventListener('click', close);
    dialog.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.stopPropagation(); close(); }
    });
    new MutationObserver(() => {
        if (!dialog.open) {
            dialog.classList.remove('lr-window-fallback');
            shell.open = false;
            button.setAttribute('aria-expanded','false');
            ball.setAttribute('aria-expanded','false');
            if (opener && !opener.hidden && (document.activeElement===document.body || dialog.contains(document.activeElement))) opener.focus({preventScroll:true});
            opener=null;
        }
    }).observe(dialog, {attributes:true, attributeFilter:['open']});
    button.addEventListener('click',()=>toggleFrom(button));
    bindFloatingBall(ball,()=>toggleFrom(ball));
    function mount() {
        const container = document.fullscreenElement || document.body;
        if (dialog.parentElement !== container) container.append(dialog);
        if (ball.parentElement !== container) container.append(ball);
        const wand = document.getElementById('extensionsMenu');
        if (wand && menu.parentElement !== wand) wand.append(menu);
    }
    mount();
    document.addEventListener('fullscreenchange',mount);
    new MutationObserver(()=>{
        if(!menu.isConnected || !dialog.isConnected || !ball.isConnected) mount();
    }).observe(document.body,{childList:true,subtree:true});
    dialog.addEventListener('close',releases.collapse);
    return {menu,toggle,ball,ballToggle,open,close};
}
