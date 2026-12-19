// Only point the host at published snapshots of this extension.
export const snapshots=Object.freeze({
    'v0.3.8':'e67ae5688fb69cfecdef37012780ef286dfb9e55',
    'v0.3.7':'26ce466cf5144d4670f73c81f3adf79b7b4b63fc',
    'v0.3.6':'8a457447bd6b99e6d938d47ea3cef5ba0b199899',
    'v0.3.5':'63438d620860f46fbca113d0a757bb33179ed3c2',
});
const project=/^https:\/\/github\.com\/winmiu\/larre(?:\.git)?\/?$/i;
const matches=(sha,short)=>typeof short==='string' && /^[0-9a-f]{6,40}$/i.test(short) && sha.startsWith(short);
export async function switchVersion(target,{ctx,folder,busy,confirm,request=fetch}){
    if(!Object.hasOwn(snapshots,target) || !/^[\w.-]+$/.test(folder) || /^\.+$/.test(folder) || !ctx?.getRequestHeaders)
        throw Error('此安装方式不支持切换版本。');
    const idle=()=>{if(busy())throw Error('请等本楼生成结束后再切换。');};
    idle();
    const url='/api/extensions/';
    const discovery=await request(url+'discover',{cache:'no-store'});
    if(!discovery.ok)throw Error('酒馆无法读取扩展位置。');
    const item=(await discovery.json()).find(x=>x.name==='third-party/'+folder);
    if(!['local','global'].includes(item?.type))throw Error('无法确认 larre 的安装位置。');
    const global=item.type==='global';
    async function post(action,extra={}){
        const response=await request(url+action,{method:'POST',headers:ctx.getRequestHeaders(),
            body:JSON.stringify({extensionName:folder,global,...extra})});
        if(!response.ok)throw Error(response.status===403?'需要管理员权限。':'酒馆未完成操作，请检查网络、分支支持和本地修改。');
        return action==='switch'?null:response.json();
    }
    const info=await post('version');
    if(!project.test(info.remoteUrl))throw Error('仅支持通过 winmiu/larre 仓库安装的扩展。');
    if(info.currentBranchName===target && info.currentCommitHash===snapshots[target])return true;
    if(!confirm((global?'全局安装会影响所有用户。\n':'')+'确认将 larre 切换到 '+target+'？请先保存正在编辑的内容。\n旧版功能可能不同。恢复新版请在酒馆扩展管理中切回 main 并更新。'))return false;
    const branches=await post('branches');
    const branch='origin/'+target;
    const remote=branches.find(x=>x.name===branch),local=branches.find(x=>x.name===target);
    if(!matches(snapshots[target],remote?.commit) || (local && !matches(snapshots[target],local.commit)))
        throw Error('旧版分支缺失或版本不匹配，已停止切换。');
    idle();
    await post('switch',{branch});
    let after;
    try{after=await post('version');}catch{ /* A switch can succeed even if the network drops. */ }
    if(after?.currentBranchName!==target || after?.currentCommitHash!==snapshots[target])
        throw Error('已请求切换，无法核实结果，请在扩展管理中核对当前版本。');
    return true;
}

export function versionPicker(busy){
    const row=document.createElement('div'),select=document.createElement('select');
    const button=document.createElement('button'),status=document.createElement('small');
    row.className='lr-version-picker';
    select.setAttribute('aria-label','目标版本');
    for(const name of Object.keys(snapshots))select.add(new Option(name,name));
    button.type='button';button.className='lr-btn';button.textContent='回退版本';
    status.setAttribute('role','status');
    status.textContent='恢复新版请在酒馆扩展管理中切回 main 并更新。';
    row.append(select,button,status);
    button.addEventListener('click',async()=>{
        const target=select.value;
        button.disabled=select.disabled=true;
        status.textContent='核对安装来源与版本…';
        let done=false;
        try{
            done=await switchVersion(target,{ctx:globalThis.SillyTavern?.getContext?.(),
                folder:decodeURIComponent(new URL('.',import.meta.url).pathname.split('/').at(-2)),
                busy,confirm:message=>window.confirm(message)});
            status.textContent=done?'已切换到 '+target+'，请刷新酒馆页面。':'已取消。';
        }catch(error){
            status.textContent=error.message+' 可在酒馆扩展管理中选择 origin/'+target+'。';
        }finally{button.disabled=select.disabled=done;}
    });
    return row;
}
