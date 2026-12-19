import {versionPicker} from './version-switch.js';
export const installed = {version:'0.3.9', notes:'修bug'};
const history=[
    installed,
    {version:'0.3.8',notes:'修bug'},
    {version:'0.3.7',notes:'修bug'},
    {version:'0.3.6',notes:'新增剧情时钟。上药、包扎可以直接记到原伤口，重复处理不重置恢复计时。'},
    {version:'0.3.5',notes:'修bug'},
    {version:'0.3.4',notes:'新增版本更新提醒，点版本号可查看更新说明。人物数值入口改为带图标的小按钮。'},
    {version:'0.3.3',notes:'新增日间和夜间模式，主面板和人物窗口同步切换。'},
    {version:'0.3.2',notes:'修bug'},
    {version:'0.3.1',notes:'可在人物数值中关闭本局全员自动成长。'},
    {version:'0.3.0',notes:'支持编辑人物属性和技能，跑团检定会读取当前数值并结算成长。'}
];
const project='https://github.com/winmiu/larre';
const manifest='https://raw.githubusercontent.com/winmiu/larre/main/manifest.json';

export function newerRelease(data,current=installed.version){
    if(data?.homePage!==project || typeof data.version!=='string' ||
        !/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(data.version))return null;
    const local=current.split('.').map(Number), remote=data.version.split('.').map(Number);
    const first=remote.findIndex((part,i)=>part!==local[i]);
    if(first<0 || remote[first]<local[first])return null;
    const notes=typeof data.release_notes==='string'?data.release_notes.trim().slice(0,360):'';
    return {version:data.version,notes:notes||'此版本未附简述，可在项目主页查看。'};
}

export function bindRelease(dialog,panel,busy){
    const picker=versionPicker(busy);
    const version=dialog.querySelector('#lr-version'),badge=dialog.querySelector('#lr-update');
    const box=document.createElement('section');
    box.id='lr-releases';box.hidden=true;box.setAttribute('aria-label','版本更新说明');
    panel.querySelector('.lr-content').prepend(box);
    version.textContent='v'+installed.version+' ›';
    let latest=null, nextCheck=0, pending=false;
    function draw(){
        box.replaceChildren();
        for(const item of latest?[latest,...history]:history){
            const title=document.createElement('strong'),p=document.createElement('p');
            title.textContent='v'+item.version+(item===installed?' · 当前版本':item===latest?' · 可更新':'');
            p.textContent=item.notes;box.append(title,p);
            if(item===installed)box.append(picker);
            if(item===latest){
                const help=document.createElement('p');
                help.textContent='在酒馆扩展管理中更新 larre，然后刷新页面。';
                box.append(help);
            }
        }
    }
    function expand(open){
        box.hidden=!open;
        for(const button of [version,badge])button.setAttribute('aria-expanded',String(open));
        if(open){draw();panel.scrollTop=0;}
    }
    for(const button of [version,badge]){
        button.setAttribute('aria-controls',box.id);
        button.addEventListener('click',()=>expand(box.hidden));
    }
    expand(false);
    async function check(){
        if(pending || Date.now()<nextCheck)return;
        pending=true;
        const controller=new AbortController();
        const timeout=setTimeout(()=>controller.abort(),6000);
        try{
            const response=await fetch(manifest,{signal:controller.signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
            if(!response.ok)throw Error('unavailable');
            const data=await response.json();
            latest=newerRelease(data);
            nextCheck=Date.now()+3600000;
        }catch{
            latest=null;
            nextCheck=Date.now()+300000;
        }finally{
            clearTimeout(timeout);pending=false;
            badge.hidden=!latest;
            badge.textContent=latest?'有更新 · v'+latest.version:'';
            if(!box.hidden)draw();
        }
    }
    return {check,collapse:()=>expand(false)};
}
