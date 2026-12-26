import test from 'node:test';
import assert from 'node:assert/strict';
import {liveTables,watchTables} from '../live-tables.js';
import {acuRoster,collectCast} from '../cast.js';

const result=()=>({cast:collectCast([]),tables:new Map(),partial:false});
const example=()=>({chatId:'first',characterId:1,chat:[{TavernDB_ACU_IsolatedData:{
    '':{storageFrame:{logEntries:[{groupKeys:['sheet_actor','sheet_bag']}]}}
}}]});
const exportDoc=()=>({
    sheet_actor:{name:'重要角色表',content:[['姓名','在场状态','过往经历'],['石青','在场','旧记录'],['方也','离场','隐藏内容']]},
    sheet_bag:{name:'背包物品表',content:[['物品名称','数量'],['画册',0]]}
});
function install(t,api){
    globalThis.AutoCardUpdaterAPI=api;
    t.after(()=>{delete globalThis.AutoCardUpdaterAPI;});
}
test('ACU current chat sheet keys bind a live export without putting its raw rows into the cast',async t=>{
    const ctx=example(),base=result();
    install(t,{exportTableAsJson:()=>JSON.stringify(exportDoc())});
    const view=await liveTables(ctx,['storage'],base,()=>ctx);
    assert.equal(view.live,true);
    assert.deepEqual([...view.tables.keys()],['inventory']);
    assert.deepEqual(view.tables.get('inventory')[0].rows,[['画册','0']]);
    assert.deepEqual([...acuRoster(view.cast)],[['石青',true],['方也',false]]);
    assert.equal(view.cast.size,0);
    assert.equal(base.tables.size,0);
    const other={...ctx,chat:[{}]};
    assert.equal(await liveTables(other,['storage'],base,()=>other),base);
});
test('ACU ignores late responses, another chat, or a different swipe',async t=>{
    const ctx=example(),base=result();
    let end;
    install(t,{exportTableAsJson:()=>new Promise(resolve=>{end=resolve;})});
    const read=()=>liveTables(ctx,['party'],base,()=>ctx);
    let q=read();end({...exportDoc(),chatId:'elsewhere'});
    assert.equal(await q,base);
    q=read();ctx.chat[0].swipe_id=2;end(exportDoc());
    assert.equal(await q,base);
    q=read();ctx.chatId='next';end(exportDoc());
    assert.equal(await q,base);
    assert.equal(acuRoster(base.cast),undefined);
});
test('a delayed ACU add-on subscribes once and failed exports keep reference tables',async t=>{
    const ctx=example(),base=result(),handlers=[];
    let n=0;
    const onChange=()=>n++;
    watchTables(onChange);
    install(t,{registerTableUpdateCallback:fn=>handlers.push(fn),exportTableAsJson(){throw Error('unavailable');}});
    watchTables(onChange);watchTables(onChange);
    assert.equal(handlers.length,1);handlers[0]();assert.equal(n,1);
    const view=await liveTables(ctx,['profile'],base,()=>ctx);
    assert.equal(view.partial,true);assert.equal(view.tables,base.tables);
});
