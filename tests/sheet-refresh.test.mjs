import test from 'node:test';
import assert from 'node:assert/strict';
import {collectAcuSnapshot,collectTables,currentTables,nativeMeters} from '../rpg-sheets.js';
import {visibleState} from '../scene-data.js';
import {acuRoster} from '../cast.js';

const md=(title,headers,row)=>'# '+title+'\n|'+headers.join('|')+'|\n|'+headers.map(()=>'---').join('|')+'|\n|'+row.join('|')+'|';
const readable=content=>({comment:'TavernDB-ACU-ReadableDataTable',content});
const bag=n=>readable(md('背包物品表',['物品名称','数量','描述/效果','类别'],['纸券',n,'门票','凭证']));
const roster=(n,content)=>({comment:'TavernDB-ACU-CustomExport-重要角色表-'+n,content});
const head=roster('表头','# 重要角色表\n|姓名|性别|年龄|外貌特征|穿着打扮|所在地点|在场状态|人际关系|过往经历|交互选项|\n|---|---|---|---|---|---|---|---|---|---|');
const absent=roster(1,'|阿秋|女|25|隐藏外貌|隐藏服饰|后院|不在场|店员|隐藏经历|隐藏选项|');
const present=roster(2,'|方青|女|28|隐藏外貌|隐藏服饰|前厅|在场|好友|隐藏经历|隐藏选项|');
const card=(entries,world)=>({data:{character_book:{entries},extensions:{world}}});
const rows=(m,id)=>m.get(id).flatMap(t=>t.rows);

test('readable Markdown tables map to the existing pages, including escaped bars',()=>{
    const doc=readable([
        md('全局数据表',['时间','天气'],['12:00','阴']),
        md('主角信息表',['姓名','性别','年龄','外貌特征','身份','近况','所在地点','随身财物'],['小明','男',26,'短发','职员','安好','门口','表']),
        md('主角技能表',['名称','等级'],['木工',2]),bag(2).content,
        md('任务与事件表',['标题','进度'],['调查\\|问询','已完成'])
    ].join('\n\n'));
    const m=collectTables([doc]);
    assert.deepEqual([...m.keys()],['world_status','protagonist_status','skills','inventory','quests']);
    assert.equal(rows(m,'quests')[0][0],'调查|问询');
    assert.equal(rows(m,'protagonist_status')[0][6],'门口');
    assert.deepEqual([...collectTables([doc],new Map(),['storage']).keys()],['inventory']);
});

test('split roster needs matching headers, keeps four public columns only, and displays present actors first',()=>{
    const m=collectTables([absent,head,present,{...roster(3,'|多余|行|'),disabled:true},roster(4,'|错列|隐藏内容|')]);
    assert.deepEqual(m.get('companion')[0].headers,['姓名','在场状态','所在地点','人际关系']);
    assert.deepEqual(rows(m,'companion'),[['方青','在场','前厅','好友'],['阿秋','不在场','后院','店员']]);
    assert.doesNotMatch(JSON.stringify([...m]),/隐藏|错列/);
    assert.equal(collectTables([present,absent]).size,0);
    assert.equal(collectTables([head,present],new Map(),['profile']).size,0);
    assert.equal(collectTables([{...head,disable:true},present]).size,0);
});

test('one selected ACU document overwrites its own tables, filters a reordered roster and honors empty tables',()=>{
    const original=collectTables([bag(8),readable(md('全局数据表',['天气'],['雨']))]);
    const doc={sheet_a:{name:'背包物品表',content:[['名称','数量'],['纸券',0]]},
        sheet_b:{name:'重要角色表',content:[['过往经历','人际关系','姓名','交互选项','所在地点','在场状态'],
            ['隐藏经历','室友','王五','隐藏选项','宿舍','在场']]}};
    const copy=new Map(original);
    assert.equal(collectAcuSnapshot(doc,copy,['storage','party']),copy);
    assert.equal(copy.get('inventory')[0].source,'ACU');
    assert.deepEqual(rows(copy,'inventory'),[['纸券','0']]);
    assert.deepEqual(rows(copy,'companion'),[['王五','在场','宿舍','室友']]);
    assert.deepEqual(rows(copy,'world_status'),[['雨']]);
    assert.equal(rows(original,'inventory')[0][1],'8');
    collectAcuSnapshot({chatSheets:{sheet_a:{name:'背包物品表',content:[['名称','数量']]}}},copy);
    assert.deepEqual(rows(copy,'inventory'),[]);
    assert.equal(collectAcuSnapshot(doc,new Map(),['profile']).size,0);
});

test('MVU nested inventory, conditions, injuries and relationships keep actor paths on selected swipe',()=>{
    const player={背包:{钥匙:{数量:[1,'初始数量'],隐藏备注:'不显示'}},状态:{异常:{强度:3}},伤势:{左腿:{程度:'中伤'}},关系:{小林:{亲密度:8}}};
    const ctx={chat:[{swipe_id:1,variables:[{stat_data:{玩家:{背包:{旧物:9}}}},{stat_data:{玩家:player,角色:{小林:{背包:{钥匙:{数量:0}}}}}}]}]};
    const m=nativeMeters(ctx);
    assert.deepEqual(m.get('inventory'),[['玩家 / 背包 / 钥匙','数量',1],['角色 / 小林 / 背包 / 钥匙','数量',0]]);
    assert.deepEqual(m.get('survival'),[['玩家 / 状态 / 异常','强度',3],['玩家 / 伤势 / 左腿','程度','中伤']]);
    assert.deepEqual(m.get('relationships'),[['玩家 / 关系 / 小林','亲密度',8]]);
    assert.deepEqual([...nativeMeters(ctx,['storage']).keys()],['inventory']);
    const state={entries:{a:{who:'玩家',field:'物品',name:'钥匙'},b:{who:'小兰',field:'物品',name:'钥匙'}}};
    assert.deepEqual(Object.keys(visibleState(ctx,state).entries),['b']);
    assert.deepEqual(Object.keys(state.entries),['a','b']);
});

test('linked tables replace stale copies for that card, keeping other types and chat overrides',async()=>{
    const active=card([bag(5),readable(md('全局数据表',['天气'],['晴']))],'仅当前卡');
    const ctx={characterId:0,characters:[active,card([bag(55)],'另一卡')],
        loadWorldInfo:async n=>{assert.ok(['仅当前卡','本聊天'].includes(n));return {entries:[bag(n==='本聊天'?0:2)]};}};
    const result=await currentTables(ctx);
    assert.equal(rows(result.tables,'inventory').length,1);
    assert.equal(rows(result.tables,'inventory')[0][1],'2');
    assert.equal(result.tables.get('inventory')[0].source,'关联世界书');
    assert.deepEqual(rows(result.tables,'world_status'),[['晴']]);
    ctx.chatMetadata={world_info:'本聊天'};
    const chat=(await currentTables(ctx)).tables;
    assert.equal(rows(chat,'inventory')[0][1],'0');
    assert.equal(chat.get('inventory')[0].source,'聊天世界书');
});

test('empty selection still refreshes character and presence evidence without displaying tables',async()=>{
    const ctx={characterId:0,characters:[card([bag(8)],'本卡')],loadWorldInfo:async()=>({entries:[head,present,{content:'姓名：方青\n性格：认真'}]})};
    const result=await currentTables(ctx,[]);
    assert.equal(result.tables.size,0);
    assert.equal(result.cast.get('方青').traits,'认真');
    assert.equal(acuRoster(result.cast).get('方青'),true);
    assert.equal(result.boundaries.has('方青'),false);
});

test('group members never borrow another book’s headers or unrelated card data',async()=>{
    const ctx={groupId:'g',groups:[{id:'g',members:['a','b']}],
        characters:[{avatar:'a',...card([bag(8),head],'a-world')},{avatar:'b',...card([bag(5),absent])},
            {avatar:'c',...card([bag(99),head,present])}],
        loadWorldInfo:async()=>({entries:[bag(4)]})};
    const result=await currentTables(ctx);
    assert.deepEqual(rows(result.tables,'inventory').map(r=>r[1]),['4','5']);
    assert.deepEqual(rows(result.tables,'companion'),[]);
});

test('only explicit refresh may read a fresh same-origin book, with cache fallback on error',async t=>{
    const old=globalThis.window;
    globalThis.window={location:{protocol:'http:'}};
    t.after(()=>{if(old===undefined)delete globalThis.window;else globalThis.window=old;});
    let forceFailure=false,cached=0;
    const request=t.mock.method(globalThis,'fetch',async()=>forceFailure?{ok:false}:{ok:true,json:async()=>({entries:{first:bag(1)}})});
    const ctx={characterId:0,characters:[card([bag(4)],'当前卡')],getRequestHeaders:()=>({'Content-Type':'application/json'}),
        loadWorldInfo:async()=>{cached++;return {entries:[bag(3)]};}};
    const count=r=>rows(r.tables,'inventory')[0][1];
    assert.equal(count(await currentTables(ctx,['storage'])),'3');
    assert.equal(request.mock.callCount(),0);
    assert.equal(count(await currentTables(ctx,['storage'],true)),'1');
    assert.equal(request.mock.callCount(),1);
    const [url,init]=request.mock.calls[0].arguments;
    assert.equal(url,'/api/worldinfo/get');
    assert.equal(init.mode,'same-origin');
    assert.equal(init.cache,'no-cache');
    assert.equal(init.method,'POST');
    assert.deepEqual(JSON.parse(init.body),{name:'当前卡'});
    assert.equal(cached,1);
    forceFailure=true;
    const fallback=await currentTables(ctx,['storage'],true);
    assert.equal(fallback.partial,true);
    assert.equal(count(fallback),'3');
    delete ctx.getRequestHeaders;
    assert.equal(count(await currentTables(ctx,['storage'],true)),'3');
    assert.equal(request.mock.callCount(),2);
});
