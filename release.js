import {versionPicker} from './version-switch.js';
export const installed = {version:'0.4.21', notes:'修bug'};
const history=[installed,{version:'0.4.13', notes:'跑团模式新增人物性格检定。在「本局主页 → 人物性格」查看原设与记录。遇到关键选择时，结合角色卡、世界书和剧情，先定概率再掷骰，同一件事延续已有决定。谈判按双方筹码对抗，成功最多争取一项让步，不替第三方做主。修复部分谈判漏判，末楼漏记且原记录匹配时，可在「本楼结算」按原骰补记。优化手机和平板弹出键盘时的浮窗和人物数值编辑。'}];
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
