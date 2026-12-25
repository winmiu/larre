import test from 'node:test';
import assert from 'node:assert/strict';
import {isCurrent} from '../condition.js';
import {attachReceipt,currentState,describeTurn,RECEIPT} from '../rpg-engine.js';
import {prepareCampaign,prepareInline,settleInline} from '../rpg-host.js';

const profile={rpgMode:'plus',rpgPages:['profile','storage','party'],autoGrowth:false};
const floor=()=>({token:'0123456789abcdee',dice:[1,2],events:{items:[]},reactions:{items:[]}});
const scene=()=>({chat:[{is_user:true,mes:'继续'}],chatMetadata:{}});
function play(ctx,plan){
    const turn=floor(),frame=prepareInline(ctx,turn,profile,()=>.5);
    const result=settleInline(turn,frame,JSON.stringify(plan),true);
    const msg={mes:'继续记录。'};
    attachReceipt(msg,result);
    ctx.chat.push(msg);
    return {result,msg,prompt:frame.prompt};
}

test('compact operations preserve values, owners, signs and roll conditions',()=>{
    const ctx=scene();
    const {result:r}=play(ctx,{goal:'核对账单',dc:5,effects:[
        ['状态','态度','set','谨慎'],
        ['状态','心情','Note','平静','周先生',1],
        ['状态','姿势','坐下','set','林女士',-1],
        ['物品','纸券',2,'玩家','set'],
        ['add','物品','纸券',3],
        ['物品','纸券','-1'],
        {field:'状态',name:'位置',op:'窗边',value:' SET ',who:'邓女士'},
        {field:'状态',name:'动作',op:'note',value:'检查 set 清单',who:'小周'}
    ]});
    assert.equal(r.counts.success,1);
    assert.deepEqual(r.changes.map(c=>[c.who,c.name,c.value]),[
        ['玩家','态度','谨慎'],['周先生','心情','平静'],['玩家','纸券',4],
        ['邓女士','位置','窗边'],['小周','动作','检查 set 清单']
    ]);
});

test('malformed rows do not invent values or cancel sibling changes and time',()=>{
    const {result:r}=play(scene(),{skip:'整理',seconds:30,effects:[
        ['状态','心情','set'],
        ['状态','举止','note','add'],
        {field:'状态',name:'态度',value:'set',who:'林女士'},
        {field:'状态',name:'情绪',who:' NOTE ',value:'紧张'},
        {field:'物品',name:'纸张',op:'add'},
        ['物品','书',1]
    ]});
    assert.deepEqual(r.changes.map(c=>c.name),['书']);
    assert.equal(r.seconds,30);
    assert.equal(r.notes.filter(n=>n.includes('已跳过')).length,5);
    assert.match(describeTurn(r),/第3条账本变更已跳过/);
});

test('replaying a malformed legacy change keeps earlier values, later receipts and the original chat',()=>{
    const ctx=scene();
    play(ctx,{skip:'休息',effects:[['状态','心情','舒畅']]});
    ctx.chat.push({is_user:true,mes:'继续'});
    const {msg,result}=play(ctx,{effects:[['物品','书',1]],seconds:60});
    const receipt=msg.extra[RECEIPT];
    const bad=[{who:'玩家',field:'状态',name:'心情',value:'set'},
        {who:'note',field:'状态',name:'脏条目',value:'警觉'},
        {who:'丙',field:'状态',name:'旧姿态',value:' ADD '}];
    receipt.changes.push(...bad);
    const saved=JSON.stringify(ctx.chat);
    const history=[],state=currentState(ctx.chat,ctx.chat.length,history);
    assert.equal(state.head,receipt.id);
    assert.equal(state.seconds,60);
    assert.deepEqual(Object.values(state.entries).map(c=>c.value),['舒畅',1]);
    assert.ok(bad.every(c=>!isCurrent(c)));
    assert.doesNotMatch(describeTurn({...result,changes:receipt.changes})+JSON.stringify(history),/set|note|add|脏条目|旧姿态/i);
    assert.equal(JSON.stringify(ctx.chat),saved);
    ctx.chat.push({is_user:true,mes:'继续'});
    const next=play(ctx,{effects:[['物品','书','add',1]]});
    assert.match(next.prompt,/舒畅/);
    assert.doesNotMatch(next.prompt,/脏条目|旧姿态|"心情","set"/);
    assert.equal(next.result.changes[0].value,2);
    assert.equal(currentState(ctx.chat).head,next.result.id);
});

test('old scene summaries stay in the ledger without crowding current injuries and timed effects',()=>{
    const ctx=scene();
    play(ctx,{effects:[['状态','旧晚宴','上周已离开会场。'],['物品','银币',4],['伤势','左手',15],
        {field:'状态',name:'疲惫',value:'轻度',duration:3600}]});
    for(let i=0;i<3;i++){
        ctx.chat.push({is_user:true,mes:'继续'});
        play(ctx,{skip:'休息',seconds:10});
    }
    ctx.chat.push({is_user:true,mes:'我抬起左手。'});
    const frame=prepareInline(ctx,floor(),profile,()=>.5);
    assert.doesNotMatch(frame.prompt,/旧晚宴|上周已离开|银币/);
    assert.match(frame.prompt,/左手/);assert.match(frame.prompt,/疲惫/);
    assert.ok(Object.values(frame.state.entries).some(e=>e.name==='旧晚宴'));
    ctx.chat.at(-1).mes='我查看背包里的银币。';
    assert.match(prepareInline(ctx,floor(),profile,()=>.5).prompt,/银币/);
});

test('independent judge shares operation handling with inline settlement',async()=>{
    const ctx=scene();
    ctx.generateRaw=async()=>JSON.stringify({skip:'整理',effects:[
        ['状态','心情','note','平静','林女士'],['物品','纸券','add',3],['状态','步态','set']
    ]});
    const r=await prepareCampaign(ctx,{judgeRoute:'main'},floor(),profile,'normal',8192,new AbortController().signal,()=>.5);
    assert.deepEqual(r.changes.map(c=>[c.who,c.value]),[['林女士','平静'],['玩家',3]]);
    assert.match(describeTurn(r),/第3条账本变更已跳过/);
});
