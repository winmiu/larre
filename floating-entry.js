export const releaseLabel = 'larre v0.1.4';
const visibilityKey = 'larreDice.mikuLauncher.visible';

export function launcherVisible(settings) {
    try {
        const saved = globalThis.localStorage.getItem(visibilityKey);
        if (saved === 'on' || saved === 'off') return saved === 'on';
    } catch { /* Fall back to the account setting if browser storage is blocked. */ }
    return settings?.showLauncher !== false;
}

export function saveLauncherVisible(settings, enabled) {
    settings.showLauncher = enabled;
    try { globalThis.localStorage.setItem(visibilityKey, enabled ? 'on' : 'off'); }
    catch { /* SillyTavern also saves the preference with the extension settings. */ }
}

function bindDrag(button, open) {
    let start = null;
    let moved = false;
    button.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0) return;
        const rect = button.getBoundingClientRect();
        start = { id:event.pointerId, x:event.clientX, y:event.clientY, left:rect.left, top:rect.top };
        moved = false;
        try { button.setPointerCapture?.(event.pointerId); } catch { /* Touch clicks still work without capture. */ }
    });
    button.addEventListener('pointermove', event => {
        if (start?.id !== event.pointerId) return;
        const dx = event.clientX - start.x, dy = event.clientY - start.y;
        if (!moved && Math.hypot(dx, dy) < (event.pointerType === 'touch' ? 12 : 6)) return;
        moved = true;
        button.style.left = 'clamp(4px, ' + ((start.left + dx) / innerWidth * 100) + 'vw, calc(100% - var(--lr-size) - 4px))';
        button.style.top = 'clamp(4px, ' + ((start.top + dy) / innerHeight * 100) + 'vh, calc(100% - var(--lr-size) - 4px))';
        button.style.right = button.style.bottom = 'auto';
    });
    button.addEventListener('lostpointercapture', () => { start = null; });
    button.addEventListener('pointerup', () => { start = null; });
    button.addEventListener('pointercancel', () => { start = null; moved = false; });
    button.addEventListener('click', event => {
        if (!moved || event.detail === 0) open();
        moved = false;
    });
}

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

// Both entrances use the same settings DOM, including unsaved input and log state.
export function createFloatingEntry(panel, refresh) {
    const button = document.createElement('button');
    button.id = 'lr-miku-launcher';
    button.type = 'button';
    button.title = `打开 ${releaseLabel}（可拖动）`;
    button.setAttribute('aria-label', '打开 larre 面板');
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', 'lr-settings-dialog');
    button.hidden = true;
    const icon = document.createElement('img');
    icon.src = new URL('./snow-miku.png', import.meta.url).href;
    icon.alt = '';
    icon.draggable = false;
    icon.addEventListener('error', () => { button.textContent = '🎲'; button.classList.add('lr-icon-fallback'); });
    button.append(icon);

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
    let wasExpanded = false;
    function dock() {
        if (dialog.hasAttribute('open')) return;
        const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings') || dialog;
        if (panel.parentElement !== host) host.append(panel);
    }
    function open() {
        if (dialog.hasAttribute('open')) return;
        mount();
        wasExpanded = shell.open;
        dialog.append(panel);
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
    // Native close events can wait for a painting opportunity in a background tab.
    // Observe the actual modal state so the inline panel returns even before paint.
    new MutationObserver(() => {
        if (!dialog.hasAttribute('open')) {
            dialog.classList.remove('lr-window-fallback');
            shell.open = wasExpanded;
            dock();
        }
    }).observe(dialog, {attributes:true, attributeFilter:['open']});
    bindDrag(button, open);
    function mount() {
        const container = document.fullscreenElement || document.body;
        if (dialog.parentElement !== container) container.append(dialog);
        if (button.parentElement !== container) container.append(button);
    }
    mount();
    document.addEventListener('fullscreenchange', mount);
    dock();
    // A theme can add or replace the settings column after the extension loaded.
    new MutationObserver(() => {
        if (!button.isConnected || !dialog.isConnected) mount();
        if (!dialog.hasAttribute('open') && (!panel.isConnected || panel.parentElement === dialog)) dock();
    }).observe(document.body, {childList:true, subtree:true});
    const status = dialog.querySelector('.lr-session-state');
    return { button, open, close, setStatus(text) { status.textContent = text; } };
}
