import {collectAcuSnapshot,sheetPage} from './rpg-sheets.js';
import {rememberPresence} from './cast.js';

const watched=new WeakSet();
export function watchTables(invalidate){
    const api=globalThis.AutoCardUpdaterAPI;
    if(!api || watched.has(api) || typeof api.registerTableUpdateCallback!=='function')return;
    try{
        api.registerTableUpdateCallback(()=>invalidate(true));
        watched.add(api);
    }catch{ /* optional add-on, manual refresh still works */ }
}

// Only consult the active chat's exported sheet snapshot. Never replay
// database operations or send exported rows to the model.
export async function liveTables(ctx,selected,result,getContext){
    const api=globalThis.AutoCardUpdaterAPI;
    if(!ctx?.chatId || ctx.groupId || typeof api?.exportTableAsJson!=='function')return result;
    const {chatId,characterId,chat}=ctx,tail=chat?.at(-1),swipe=tail?.swipe_id;
    const current=()=>{
        const c=getContext();
        return c?.chatId===chatId && c.characterId===characterId && !c.groupId &&
            c.chat?.at(-1)===tail && tail?.swipe_id===swipe;
    };
    if(!current())return result;
    const frames=chat?.findLast(m=>m?.TavernDB_ACU_IsolatedData)?.TavernDB_ACU_IsolatedData;
    const keys=new Set(Object.values(frames??{}).flatMap(v=>
        v?.storageFrame?.logEntries?.flatMap(e=>e.groupKeys??[])??[]));
    let timer;
    try{
        let doc=await Promise.race([api.exportTableAsJson(),
            new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),1200);})]);
        if(typeof doc==='string')doc=JSON.parse(doc);
        if(!current() || !doc || (doc.chatId!=null && doc.chatId!==chatId))return result;
        // If the add-on did not identify the chat, require matching local
        // sheet keys. Its global cache can lag behind chat selection.
        if(doc.chatId==null && (!keys.size || !Object.keys(doc.chatSheets??doc).some(k=>keys.has(k))))return result;
        const fresh=collectAcuSnapshot(doc,new Map(),selected && [...new Set([...selected,'party'])]);
        const tables=new Map(result.tables),cast=result.cast;
        for(const [id,blocks] of fresh)if(!selected || selected.includes(sheetPage(id)))tables.set(id,blocks);
        if(!fresh.size)return result;
        for(const block of fresh.get('companion')??[]){
            const i=block.headers.findIndex(h=>/^(姓名|名字|名称|角色名|人物名)$/.test(h));
            const f=block.headers.findIndex(h=>/^(在场状态|在场|是否在场)$/.test(h));
            if(!cast || i<0 || f<0)continue;
            const flags=new Map();
            for(const row of block.rows){
                const name=row[i]?.trim(),flag=row[f]?.trim();
                if(name && /^(在场|是|true|1|不在场|离场|否|false|0)$/i.test(flag))
                    flags.set(name,/^(在场|是|true|1)$/i.test(flag));
            }
            if(flags.size || !block.rows.length)rememberPresence(cast,flags);
        }
        return {...result,tables,live:true};
    }catch{return {...result,partial:true};}
    finally{clearTimeout(timer);}
}
