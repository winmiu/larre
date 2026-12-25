// A phone keyboard can shrink and pan the visible area without resizing the page.
export const compactViewport=()=>innerWidth<=600 || window.matchMedia?.('(pointer: coarse)')?.matches;

export function sizeToViewport(dialog) {
    if(!compactViewport()) {
        dialog.removeAttribute('data-lr-short');
        return;
    }
    const view=window.visualViewport;
    const height=Math.floor(view?.height||innerHeight);
    dialog.style.setProperty('--lr-visible-height',height+'px');
    dialog.style.setProperty('--lr-visible-width',Math.floor(view?.width||innerWidth)+'px');
    dialog.style.setProperty('--lr-visible-top',(view?.offsetTop||0)+'px');
    dialog.style.setProperty('--lr-visible-left',(view?.offsetLeft||0)+'px');
    dialog.toggleAttribute('data-lr-short',height<240);
}

export function keepFieldVisible(scroller) {
    const field=document.activeElement;
    if(!field?.matches('input,textarea,select') || !scroller?.contains(field))return;
    const box=scroller.getBoundingClientRect(),input=field.getBoundingClientRect();
    // Only scroll our own panel. Preserve focus, selection and IME composition.
    if(input.top<box.top+4)scroller.scrollTop+=input.top-box.top-4;
    else if(input.bottom>box.bottom-4 && input.height+8<=box.height)
        scroller.scrollTop+=input.bottom-box.bottom+4;
}
