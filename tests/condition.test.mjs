import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareInline,settleInline,prepareCampaign} from '../rpg-host.js';
import {attachReceipt,currentState} from '../rpg-engine.js';
import {isCurrent,elapsedFrom} from '../condition.js';
import {nativeMeters} from '../rpg-sheets.js';
import {clockLabel,clockValue} from '../story-clock.js';

test('clock follows selected branch, midnight and settled duration only',()=>{
    const {ctx,play}=game();
    const label=()=>clockLabel(currentState(ctx.chat));
    assert.equal(label(),'--:--');
    play({minutes:15});assert.equal(label(),'--:--');
    play({date:'景和二年腊月初三',clock:'23:45'});assert.equal(label(),'景和二年腊月初三 23:45');
    const {msg}=play({minutes:30});assert.equal(label(),'00:15');
    msg.swipe_id=1;assert.equal(label(),'景和二年腊月初三 23:45');
    msg.variables=[{}, {stat_data:{世界:{时间:'第3天 下午3点半'}}}];
    assert.equal(label(),'第3天 15:30');
    assert.equal(clockLabel(null,{世界:{日期:'星历407年霜月19日',时间:'04:07'}}),'星历407年霜月19日 04:07');
    const {play:next,ctx:branch}=game();
    assert.match(next({date:'星历七年风月十日',clock:'23:59'}).prompt,/世界书/);
    next({date:'星历七年风月十一日',clock:'00:01',seconds:120});
    assert.equal(clockLabel(currentState(branch.chat)),'星历七年风月十一日 00:01');
    assert.equal(clockValue('25:78'),null);
    assert.equal(clockValue('2026-01-02 00:00'),0);
    assert.equal(currentState(ctx.chat).seconds,900);
});
test('actual treatment without repeating severity unlocks heavy wound recovery once',()=>{
    const {play,get}=game();
    play({effects:[['伤势','左肩',65]]});
    play({hours:24,effects:[['物品','药膏',1]]});
    assert.equal(get('伤势','左肩').value,65);
    const care={field:'伤势',name:'左肩',treated:true};
    play({effects:[care]});assert.ok(get('伤势','左肩').treated);
    play({hours:6,effects:[care]});play({hours:6});
    assert.equal(get('伤势','左肩').value,64);
});

const profile=()=>({rpgMode:'plus',rpgPages:['profile','storage','party'],autoGrowth:false});
const floor=()=>({token:'0123456789abcdee',dice:[1,2],events:{items:[]},reactions:{items:[]}});
function game(){
    const ctx={chat:[],chatMetadata:{}},p=profile();
    function play(data,mes='继续'){
        ctx.chat.push({is_user:true,mes});
        const turn=floor(),f=prepareInline(ctx,turn,p,()=>.5);
        const result=settleInline(turn,f,JSON.stringify({skip:'日常',...data}));
        const msg={mes:'剧情推进',swipe_id:0,swipe_info:[{}, {extra:{larreCampaignReceipt:null}}]};
        attachReceipt(msg,result);ctx.chat.push(msg);
        return {result,msg,prompt:f.prompt};
    }
    const get=(field,name=field)=>Object.values(currentState(ctx.chat).entries).find(e=>e.field===field&&e.name===name);
    return {ctx,p,play,get};
}
test('new wounds do not heal on acquisition, accumulate time and roll back on swipe',()=>{
    const {play,get,ctx}=game();
    play({hours:72,effects:[['伤口','手背','轻伤'],['伤势','腿',35],['伤势','肩',65],['疼痛','手背',5]]});
    assert.equal(get('伤势','手背').value,10);
    play({hours:1,effects:[['伤势','手背',0]]});
    assert.equal(get('伤势','手背').value,10);
    const {msg,prompt}=play({hours:5});
    assert.match(prompt,/手背/);
    assert.equal(get('伤势','手背').value,7);assert.equal(get('伤势','腿').value,34);
    assert.equal(get('伤势','肩').value,65);assert.equal(get('疼痛','手背').value,4);
    msg.swipe_id=1;assert.equal(get('伤势','手背').value,10);
    msg.swipe_id=0;assert.equal(get('伤势','手背').value,7);
    const count=currentState(ctx.chat).seconds;
    assert.equal(currentState(ctx.chat).seconds,count);
    play({effects:[{field:'伤势',name:'肩',value:65,treated:true}]});
    play({hours:20});assert.equal(get('伤势','肩').value,64);
    assert.equal(isCurrent(get('伤势','手背')),false);
});
test('bleeding pauses recovery, treatment restarts the clock, timed states expire',()=>{
    const {play,get}=game();
    play({effects:[['流血','手',1],['伤势','手',10],{field:'状态',name:'眩晕',value:'轻微',duration:600}]});
    play({hours:20});assert.equal(get('伤势','手').value,10);assert.ok(!isCurrent(get('状态','眩晕')));
    play({hours:8,effects:[['流血','手',0]]});
    assert.equal(get('伤势','手').value,10);
    play({hours:2});assert.equal(get('伤势','手').value,9);
});
test('rest only recovers existing resources once, not on a hypothetical or ordinary elapsed time',()=>{
    const {play,get}=game();
    play({effects:[['体能','体能',93],['压力','压力',8],['疲劳','疲劳',12]]});
    play({hours:8});assert.equal(get('疲劳').value,12);
    play({},'我休息了半个小时。');play({},'我睡了半小时。');
    assert.equal(get('体能').value,95);assert.equal(get('疲劳').value,10);assert.equal(get('压力').value,7);
    play({hours:6,rest:true,effects:[['压力','压力',6]]});
    assert.equal(get('体能').value,100);assert.equal(get('疲劳').value,0);assert.equal(get('压力').value,6);
    assert.equal(elapsedFrom('如果我休息了十个小时？'),null);
});
test('compact effects work on waived floors and local entries stay separate from native storage',()=>{
    const {ctx,play,get}=game();
    ctx.chatMetadata.variables={stat_data:{角色:{小白:{好感度:5}},背包:{苹果:8},伤势:{左手:'轻伤'}}};
    const {prompt}=play({effects:[['物品栏','苹果','+2'],['好感度','小青','+3'],['关系','小青','好友'],['状态','心情','高兴']]});
    assert.match(prompt,/免检必核对/);
    play({effects:[['物品','苹果','-2'],['关系','小青','-1']]});
    assert.equal(get('关系','小青').value,2);assert.equal(get('同伴','小青').value,'好友');
    assert.equal(get('物品','苹果'),undefined,'原卡已有的库存不能在本地重复入账');
    play({effects:[['物品','梨',2]]});play({effects:[['物品','梨','-2']]});
    assert.equal(isCurrent(get('物品','梨')),false);
    assert.equal(nativeMeters(ctx).get('inventory')[0][2],8);
    assert.equal(nativeMeters(ctx).get('survival')[0][2],'轻伤');
});
test('refresh asks for missing snapshots only, never duplicates carried items or applies unrelated stat edits',()=>{
    const {p,play,get}=game();
    play({effects:[['物品','书',2]]});p.reconcile=123;
    const snapshot=[['物品','书',55],['物品','笔',2],['物品','笔',9],['属性','力量',66],['关系','小青','+20']];
    const {result,prompt}=play({snapshot});
    assert.match(prompt,/补查近期/);assert.equal(result.reconciled,123);
    assert.equal(get('物品','书').value,2);assert.equal(get('物品','笔').value,2);
    assert.equal(get('属性','力量'),undefined);assert.equal(get('关系','小青'),undefined);
    assert.equal(play({snapshot}).result.changes.length,0);
});
test('independent judge shares the ledger and recovery clock with inline mode',async()=>{
    const {ctx,p,play}=game();let calls=0;
    play({effects:[['伤势','手腕',10]]});
    ctx.chat.push({is_user:true,mes:'我休息了两小时。'});
    ctx.generateRaw=async ({prompt})=>{calls++;assert.match(prompt[0].content,/手腕/);return JSON.stringify({skip:'休息',effects:[['物品','信',2],['关系','甲','+1']]});};
    const r=await prepareCampaign(ctx,{judgeRoute:'main'},floor(),p,'normal',8192,new AbortController().signal,()=>.5);
    assert.equal(calls,1);assert.equal(r.seconds,7200);assert.deepEqual(r.changes.map(e=>e.value),[2,1,9]);
});
