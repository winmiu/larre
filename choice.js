import {sizeToViewport} from './viewport.js';

// A host can replace selects with a searchable popup outside the themed panel.
// Keep both the trigger and the open list under larre's control.
const menus=new WeakMap();
let active;

export function closeChoices(){
    active?.();
}

export function setChoice(button,value){
    const {items,title}=menus.get(button);
    const [key,label]=items.find(([key])=>key===String(value))??items[0]??['',''];
    button.value=key;
    button.textContent=label;
    button.setAttribute('aria-label',title+'，'+label);
}

export function setChoices(button,title,items,value){
    if(!menus.has(button)){
        button.type='button';
        button.className='lr-choice';
        button.setAttribute('aria-haspopup','dialog');
        button.addEventListener('click',()=>openMenu(button));
    }
    menus.set(button,{items,title});
    setChoice(button,value??items[0]?.[0]);
}

function openMenu(button){
    const owner=button.closest('dialog');
    const {items,title}=menus.get(button);
    if(!items.length || !owner?.open || button.matches(':disabled') || active)return;
    const popup=document.createElement('dialog');
    popup.id='lr-picker';
    popup.dataset.lrTheme=owner.dataset.lrTheme;
    popup.setAttribute('aria-labelledby','lr-picker-title');
    popup.innerHTML=`<header><strong id="lr-picker-title"></strong>
        <button type="button" class="lr-picker-close" aria-label="取消选择">×</button></header>
        <input type="search" autocomplete="off" aria-label="搜索选项" placeholder="搜索选项">
        <div class="lr-options"></div><p role="status" hidden>没有匹配项</p>`;
    popup.querySelector('strong').textContent=title;
    const list=popup.querySelector('.lr-options'),search=popup.querySelector('input'),empty=popup.querySelector('p');
    search.hidden=items.length<8;
    const fit=()=>sizeToViewport(popup);
    function dismiss(){
        if(active!==dismiss)return;
        active=undefined;
        owner.removeEventListener('close',dismiss);
        window.removeEventListener('resize',fit);
        window.visualViewport?.removeEventListener('resize',fit);
        window.visualViewport?.removeEventListener('scroll',fit);
        if(popup.open)popup.close?.();
        popup.remove();
        if(owner.open && button.isConnected)button.focus({preventScroll:true});
    }
    const rows=items.map(([key,label])=>{
        const row=document.createElement('button');
        row.type='button';
        row.className='lr-option';
        row.textContent=label;
        row.setAttribute('aria-pressed',String(button.value===key));
        row.addEventListener('click',()=>{
            if(active!==dismiss)return;
            dismiss();
            if(!owner.open || !button.getClientRects().length || button.matches(':disabled') ||
                button.value===key || !menus.get(button).items.some(([value])=>value===key))return;
            setChoice(button,key);
            button.dispatchEvent(new Event('input',{bubbles:true}));
            button.dispatchEvent(new Event('change',{bubbles:true}));
        });
        list.append(row);
        return row;
    });
    search.addEventListener('input',()=>{
        const term=search.value.trim().toLowerCase();
        for(const row of rows)row.hidden=!row.textContent.toLowerCase().includes(term);
        list.scrollTop=0;
        empty.hidden=rows.some(r=>!r.hidden);
    });
    popup.addEventListener('keydown',e=>{
        if(e.isComposing)return;
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss();return;}
        if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key) ||
            e.target===search && ['Home','End'].includes(e.key))return;
        const visible=rows.filter(r=>!r.hidden);
        if(!visible.length)return;
        e.preventDefault();
        const i=visible.indexOf(e.target),n=visible.length;
        const index=e.key==='Home'?0:e.key==='End'?n-1:e.key==='ArrowDown'?(i+1)%n:i<=0?n-1:i-1;
        visible[index].focus();
    });
    popup.querySelector('.lr-picker-close').addEventListener('click',dismiss);
    popup.addEventListener('click',e=>{
        if(e.target!==popup)return;
        const r=popup.getBoundingClientRect();
        if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom)dismiss();
    });
    popup.addEventListener('close',dismiss);
    popup.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
    active=dismiss;
    owner.addEventListener('close',dismiss);
    window.addEventListener('resize',fit);
    window.visualViewport?.addEventListener('resize',fit);
    window.visualViewport?.addEventListener('scroll',fit);
    (document.fullscreenElement||document.body).append(popup);
    fit();
    try{popup.showModal();}catch{popup.setAttribute('open','');}
    const current=list.querySelector('[aria-pressed=true]')??rows[0];
    current.focus({preventScroll:true});
    current.scrollIntoView({block:'nearest'});
}
