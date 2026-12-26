import test from 'node:test';
import assert from 'node:assert/strict';
import {cardMeters,rpgSnapshot,snapshotFor,sourceLabel,visibleState} from '../scene-data.js';
import {nativeMeters} from '../rpg-sheets.js';
import {prepareInline,settleInline,sceneFacts} from '../rpg-host.js';
import {currentState} from '../rpg-engine.js';

const turn=()=>({token:'0123456789abcdef',dice:[21,22],events:{items:[]},reactions:{items:[]}});
const panel=(n=13)=>'<status_panel>\n[存款|62|+20]\n[欠款|0|-5]\n[小禾好感度|'+n+']\n[小禾态度|临时心情]\n[计划|不可读取]\n[私密好感度|99]\n[林青信任度|78]\n---当前交互NPC列表---\n[NPC_小禾|职业:船长|秘密:不能展示]\n[齐月（门房）|职业:守卫]\n</status_panel>';
const state={角色:{小禾:{在场:true,好感度:35,性格:'冷静'}}};
const input={is_user:true,mes:'我问小禾怎么走。'};
function ctx(...chat){
    return {chat,chatId:'demo',name1:'玩家',characterId:0,characters:[{name:'小镇模拟器'}]};
}
function mock(t,c,api,helper){
    globalThis.SillyTavern={getContext:()=>c};
    globalThis.Mvu=api;
    globalThis.TavernHelper=helper;
    t.after(()=>{delete globalThis.Mvu;delete globalThis.TavernHelper;delete globalThis.SillyTavern;});
}
test('ten thousand messages cannot hide a valid older snapshot; a later explicit clear stops fallback',()=>{
    const c=ctx({variables:[{stat_data:state}]},...Array.from({length:10000},()=>({variables:[{}]})),{mes:panel()},input);
    assert.equal(sourceLabel(rpgSnapshot(c)),'MVU #1');
    assert.equal(cardMeters(c,-1,true).actors.get('小禾').traits,'冷静');
    c.chat.at(-2).variables=[{stat_data:{}}];
    assert.equal(rpgSnapshot(c).data,null);
    assert.match(sourceLabel(rpgSnapshot(c)),/#10002.*为空/);
    c.chat.at(-2).variables=[{}];c.chat[0].variables=[{}];
    assert.equal(sourceLabel(rpgSnapshot(c)),'状态栏 #10002');
});
test('RPG panel reports only public counts and the selected roster, never a personality or MVU claim',()=>{
    const c=ctx({mes:panel(-7)},input),facts=cardMeters(c,1,true);
    assert.equal(snapshotFor(c).data,null);
    assert.equal(cardMeters(c,1).actors.size,0);
    assert.equal(facts.panel,true);
    assert.equal(facts.actors.get('小禾').present,true);
    assert.equal(facts.actors.get('小禾').traits,undefined);
    assert.equal(facts.actors.get('齐月').present,true);
    assert.equal(facts.actors.get('林青').present,null);
    const rows=nativeMeters(c,['party','profile']);
    assert.deepEqual(rows.get('protagonist_status'),[['玩家','存款',62],['玩家','欠款',0]]);
    assert.deepEqual(rows.get('relationships'),[['角色 / 小禾','好感度',-7],['角色 / 林青','信任度',78]]);
    assert.doesNotMatch(JSON.stringify(rpgSnapshot(c)),/临时心情|计划|私密|职业|秘密|不能展示/);
    const raw={who:'玩家',field:'关系',name:'小禾',value:3};
    assert.deepEqual(visibleState(c,{entries:{a:raw}}).entries.a,raw);
    assert.deepEqual(facts.protectedFields,[]);
});
test('current branch and pre-generation cutoff never use an unselected, hidden, incomplete or older panel',()=>{
    const c=ctx({mes:panel(1)},input,{mes:panel(1),swipe_id:1,swipes:[panel(1),panel(0)]});
    assert.equal(rpgSnapshot(c,2).data.角色.小禾.好感度,1);
    assert.equal(rpgSnapshot(c).data.角色.小禾.好感度,0);
    for(const content of ['<think>'+panel()+'</think>', '<story_prep>'+panel()+'</story_prep>',
        '<!--'+panel()+'-->','<code>'+panel()+'</code>','<status_panel>\n[存款|123]', '无状态栏']){
        c.chat[2].swipes[1]=content;
        assert.equal(rpgSnapshot(c).data,null);
    }
    c.chat[2]={is_user:true,mes:panel(99)};
    assert.equal(rpgSnapshot(c).data.角色.小禾.好感度,1);
});
test('read-only fallback for both action paths stays compact, has no offstage meter and can still settle the relationship',async()=>{
    const c=ctx({mes:panel()},input),t=turn();
    const f=prepareInline(c,t,{rpgPages:['profile','party']},()=>.25);
    assert.match(f.prompt,/上楼状态参考=.*小禾\/好感度/);
    assert.doesNotMatch(f.prompt,/林青|存款|秘密|临时心情|NPC_|不能展示/);
    const next=settleInline(t,f,JSON.stringify({skip:'问候',effects:[['关系','小禾','+1']]}));
    assert.deepEqual(next.changes.map(e=>e.name),['小禾']);
    const judge=await sceneFacts(c,'normal',4000);
    assert.equal(judge.panel,true);
    assert.equal(judge.meters['角色/小禾/好感度'],13);
});
test('helper access is read-only, bounded to the active chat and exact message indices; never read latest on regenerate',t=>{
    const c=ctx(...Array.from({length:1500},()=>({variables:[{}]})),{mes:panel()},input,{mes:panel(88)});
    const calls=[];
    mock(t,c,{getMvuData(q){
        calls.push(q);
        if(q.message_id===1500)return {stat_data:state};
        return {stat_data:{}};
    }});
    assert.equal(rpgSnapshot(c,1502).data,state);
    assert.deepEqual(calls,[{type:'message',message_id:1501},{type:'message',message_id:1500}]);
    assert.equal(rpgSnapshot({...c,chatId:'switched'},1502).panel,true);
    assert.equal(rpgSnapshot({...c,chat:c.chat.slice(0,1502)}).panel,true);
    assert.equal(calls.length,2);
});
test('runtime chat/character scope, a delayed write and optional helper errors all degrade safely',t=>{
    const c=ctx({mes:panel()},input);
    let scope='chat';
    mock(t,c,{getMvuData(){throw Error('unavailable');}},{getVariables(q){
        if(q.type===scope)return {stat_data:state};
        return {};
    }});
    assert.equal(sourceLabel(rpgSnapshot(c)),'MVU 聊天变量');
    scope='character';
    assert.equal(sourceLabel(rpgSnapshot(c)),'MVU 角色卡变量');
    c.groupId='group';
    assert.equal(rpgSnapshot(c).panel,true);
    scope='off';
    c.chat[0].variables=[{stat_data:JSON.stringify(state)}];
    assert.deepEqual(rpgSnapshot(c).data,state);
    assert.equal(sourceLabel(rpgSnapshot(c)),'MVU #1');
    assert.equal(nativeMeters(c,['party']).get('relationships')[0][2],35);
});
test('selected swipe metadata and clock agree, never borrowing the other candidate or its extra fields',()=>{
    const c=ctx({swipe_id:1,swipes:[panel(),panel(50)],swipe_info:[{},{}],
        extra:{stat_data:{时间:'13:00'}},variables:[{stat_data:state},{}]});
    assert.equal(rpgSnapshot(c).panel,true);
    assert.notEqual(currentState(c.chat).clock,13*3600);
    c.chat[0].swipe_info[1].extra={variables:{stat_data:{时间:'18:30',...state}}};
    assert.equal(rpgSnapshot(c).data.角色.小禾.好感度,35);
    assert.equal(currentState(c.chat).clock,66600);
});
