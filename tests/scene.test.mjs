import test from 'node:test';
import assert from 'node:assert/strict';
import {cardMeters,snapshotFor,visibleState} from '../scene-data.js';
import {expression} from '../expression.js';
import {nativeMeters} from '../rpg-sheets.js';
import {prepareInline,settleInline} from '../rpg-host.js';

const turn={token:'0000000000000009',dice:[7,8],events:{items:[]},reactions:{items:[]}};
const context=(mes='我问裴照，你怎么看？')=>({characters:[{name:'裴照',data:{personality:'寡言'}}],characterId:0,chat:[{is_user:true,mes}]});
test('local variation keeps the same roll and skips incidental or absent people',()=>{
    const ctx=context(),facts=cardMeters(ctx,0);
    const cue=expression(ctx,turn,facts,0);
    assert.match(cue.line,/裴照.*动作/);
    assert.deepEqual(cue,expression(ctx,turn,facts,0));
    assert.ok(cue.line.length<60);
    ctx.chat[0].mes='我问裴照，你喜欢我吗？';
    assert.match(expression(ctx,turn,facts,0).line,/新承诺/);
    assert.equal(expression(ctx,{token:'0000000000000035'},facts,0).line,'');
    for(const mes of ['我问店小二，酒多少钱？','我想起裴照，问他过得好吗？','我对裴照出招，你怕吗？','我吃饭。']){
        ctx.chat[0].mes=mes;assert.equal(expression(ctx,turn,facts,0).line,'');
    }
    ctx.chat[0].mes='我问裴照，你在吗？';facts.actors.set('裴照',{present:false,aliases:[]});
    assert.equal(expression(ctx,turn,facts,0).line,'');
});
test('only recurrent explicitly present named supporting characters are eligible',()=>{
    const ctx=context('我问少主，你可愿意？');
    ctx.chatMetadata={variables:{stat_data:{角色:{沈宴:{在场:true,别名:['少主']}}}}};
    const facts=cardMeters(ctx,0);
    assert.equal(expression(ctx,turn,facts,0).line,'');
    ctx.chat.push({...ctx.chat[0]},{...ctx.chat[0]});
    assert.match(expression(ctx,turn,facts,2).line,/沈宴/);
});
test('current swipe, older than 12 messages, no stale metadata overwrite, active actor after 200 others',()=>{
    const ctx=context();
    const 角色=Object.fromEntries(Array.from({length:200},(_,i)=>['甲'+i,{在场:false,好感度:32}]));
    角色.裴照={在场:true,好感:[0,'说明'],体能:64};
    ctx.chatMetadata={variables:{stat_data:{角色:{裴照:{好感度:98}}}}};
    ctx.chat.unshift({swipe_id:1,swipe_info:[{}, {extra:{stat_data:{角色}}}]},...Array.from({length:14},()=>({mes:'过场'})));
    const facts=cardMeters(ctx,15);
    assert.equal(facts.meters['角色/裴照/好感度'],0);
    assert.equal(Object.keys(facts.meters).length,2);
    assert.equal(nativeMeters(ctx).get('relationships').at(-1)[2],0);
    const frame=prepareInline(ctx,structuredClone(turn),{rpgPages:['party','profile']},()=>.2);
    assert.match(frame.prompt,/裴照\/好感度/);assert.doesNotMatch(frame.prompt,/甲199/);
    const result=settleInline(turn,frame,JSON.stringify({skip:'对话',effects:[['关系','裴照','+2'],['关系','林三','+1']]}));
    assert.deepEqual(result.changes.map(e=>e.name),['林三']);
    ctx.chat[0].swipe_id=0;
    assert.equal(snapshotFor(ctx).source,'聊天变量');
});
test('only the exact actor and item are protected',()=>{
    const ctx=context();ctx.chatMetadata={variables:{stat_data:{角色:{裴照:{背包:{药:4}}}}}};
    const one={field:'物品',name:'药',who:'裴照'};
    const state={entries:{a:one,b:{...one,who:'玩家'},c:{...one,name:'书'}}};
    assert.deepEqual(Object.keys(visibleState(ctx,state).entries),['b','c']);
    assert.equal(Object.keys(state.entries).length,3);
});
