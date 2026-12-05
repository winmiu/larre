export const releaseLabel = 'larre v0.1.5';

function movableWindow(dialog, handle) {
    const key = 'larreDice.window.position';
    let position, drag;
    try {
        const saved = JSON.parse(localStorage.getItem(key));
        if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) position = saved;
    } catch { /* Use the opening position. */ }
    const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
    function place(x, y) {
        const width = dialog.offsetWidth, height = dialog.offsetHeight;
        if (!width || !height) return;
        // Leave a draggable part of the header on screen, even on small phones.
        const grip = Math.min(width, 120);
        const left = clamp(x, grip - width, innerWidth - grip);
        const top = clamp(y, 0, Math.max(0, innerHeight - Math.min(height, 64)));
        dialog.style.left = left + 'px';
        dialog.style.top = top + 'px';
        position = { x:left / innerWidth, y:top / innerHeight };
    }
    function restore() {
        if (!dialog.open) return;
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
    window.addEventListener('resize', restore);
    document.addEventListener('fullscreenchange', restore);
    return restore;
}

export function createFloatingEntry(panel, refresh) {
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
    const label = document.createElement('label');
    label.textContent = '本局启用';
    const toggle = document.createElement('input');
    toggle.id='lr-enabled'; toggle.type='checkbox'; toggle.setAttribute('aria-label','本局启用 larre骰子');
    label.append(toggle); menu.append(button,label);
    const dialog = document.createElement('dialog');
    dialog.id = 'lr-settings-dialog';
    dialog.setAttribute('aria-labelledby', 'lr-dialog-title');
    dialog.innerHTML = `<header class="lr-banner" tabindex="0" aria-label="移动浮窗，可用方向键移动，Home 键居中" title="拖动面板，双击居中">
        <h2 id="lr-dialog-title">larre <small>${releaseLabel.split(' ')[1]}</small></h2>
        <button type="button" aria-label="关闭 larre 面板">×</button>
        <span class="lr-session-state"></span>
    </header>`;
    const closeButton = dialog.querySelector('button');
    const shell = panel.querySelector('.lr-shell');
    const restorePosition = movableWindow(dialog, dialog.querySelector('header'));
    dialog.append(panel);
    function open() {
        if (dialog.hasAttribute('open')) return;
        mount();
        button.setAttribute('aria-expanded','true');
        shell.open = true;
        try { dialog.show(); }
        catch {
            dialog.classList.add('lr-window-fallback');
            dialog.setAttribute('role','dialog');
            dialog.setAttribute('open','');
        }
        refresh();
        restorePosition();
        closeButton.focus({preventScroll:true});
    }
    function close() {
        if (!dialog.hasAttribute('open')) return;
        if (dialog.classList.contains('lr-window-fallback')) dialog.removeAttribute('open');
        else dialog.close();
    }
    closeButton.addEventListener('click', close);
    dialog.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.stopPropagation(); close(); button.focus({preventScroll:true}); }
    });
    new MutationObserver(() => {
        if (!dialog.open) {
            dialog.classList.remove('lr-window-fallback');
            shell.open = false;
            button.setAttribute('aria-expanded','false');
        }
    }).observe(dialog, {attributes:true, attributeFilter:['open']});
    button.addEventListener('click',()=>dialog.open ? close() : open());
    function mount() {
        const container = document.fullscreenElement || document.body;
        if (dialog.parentElement !== container) container.append(dialog);
        const wand = document.getElementById('extensionsMenu');
        if (wand && menu.parentElement !== wand) wand.append(menu);
    }
    mount();
    document.addEventListener('fullscreenchange',mount);
    new MutationObserver(()=>{
        if(!menu.isConnected || !dialog.isConnected) mount();
    }).observe(document.body,{childList:true,subtree:true});
    const status = dialog.querySelector('.lr-session-state');
    return {menu,toggle,open,close,setStatus(text){status.textContent=text;}};
}
