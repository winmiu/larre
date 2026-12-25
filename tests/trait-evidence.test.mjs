import test from 'node:test';
import assert from 'node:assert/strict';
import {rpgExpression,settleRpgTrait} from '../rpg-traits.js';
import {personalityRecord} from '../personality.js';
import {cardMeters} from '../scene-data.js';
import {stringHash} from '../reply-audit.js';

const token='000000000000000a';
const user=mes=>({is_user:true,mes});
const actor={name:'江月',data:{personality:'寡言65%'}};
const tableCard={name:'城市模拟器',data:{character_book:{entries:[
    {content:'姓名：方安\n代称：方先生\n性格：谨慎75%'},
    {content:'姓名：余曦\n性格：外向'},
]}}};
const chat=(text,card=actor)=>({characterId:0,characters:[structuredClone(card)],chat:[user(text)]});
const start=(ctx,t,rand,scene)=>{
    const i=ctx.chat.findLastIndex(m=>m.is_user),facts=cardMeters(ctx,i);
    const hint=rpgExpression(ctx,t,facts,i,scene,rand);
    return {hint,pending:{turn:t,personality:personalityRecord(ctx,facts,hint),log(){}}};
};
const noDraw=()=>assert.fail('unexpected d100');
function receive(pending,body,record){
    const tag=record?'<!--LP-'+pending.turn.token+' '+record+'-->':'';
    const accounting='<!--LR-'+pending.turn.token+' keep-->';
    const mes=body+tag+accounting;
    const m={mes,swipe_id:1,swipes:['旧分支',mes],extra:{display_text:mes}};
    settleRpgTrait(m,pending);
    assert.equal(m.mes,body+accounting);
    assert.equal(m.extra.display_text,m.mes);
    assert.deepEqual(m.swipes,['旧分支',m.mes]);
    return pending.personality;
}

test('RPG picks one actual participant; absent, quoted, status-only or unrelated people do not draw',()=>{
    const ctx=chat('我向方先生请教。',tableCard);
    const {hint}=start(ctx,{token},()=>0);
    assert.equal(hint.who,'方安');
    assert.equal(hint.check.trait,'谨慎');
    assert.doesNotMatch(hint.line,/余曦/);
    ctx.chatMetadata={variables:{stat_data:{角色:{方安:{在场:false}}}}};
    assert.equal(start(ctx,{token},noDraw).hint.line,'');
    ctx.chatMetadata={};
    ctx.chat.unshift({mes:'<content>店员倒了茶。</content><status_panel>方安 余曦</status_panel>'});
    for(const text of ['我向他摇头。','我想起方安。','我向店员点头。','我问方安和余曦之间的传闻。']){
        ctx.chat[1]=user(text);
        assert.equal(start(ctx,{token},noDraw).hint.line,'');
    }
    ctx.chat[1]=user('余曦与方安交涉。');
    const scene={cases:[{kind:'opposed',actor:'方安',other:'余曦'}]};
    let count=0;
    assert.equal(start(ctx,{token},()=>{count++;return .6;},scene).hint.who,'方安');
    assert.equal(count,1);
});

test('RPG same-floor swipes reuse one draw and require new evidence in visible prose',()=>{
    const ctx=chat('我问江月要不要出门。'),t={token};
    const first=start(ctx,t,()=>.64),check=structuredClone(first.hint.check);
    assert.equal(check.roll,65);assert.equal(check.rate,65);assert.equal(check.hit,true);
    const row=receive(first.pending,'<content>江月垂眼看表。</content>','先等片刻|江月垂眼看表');
    assert.equal(row.quote,'江月垂眼看表');assert.equal(row.intent,'先等片刻');
    const saved=structuredClone(t);
    for(const [body,record] of [
        ['他起身了。','先等片刻|江月垂眼看表'],
        ['他冲过去了。','立即出手|他冲过去了'],
        ['<story_prep>江月垂眼看表</story_prep><content>他起身了。</content>','先等片刻|江月垂眼看表'],
        ['他起身了。<status_panel>江月垂眼看表</status_panel>','先等片刻|江月垂眼看表'],
        ['他起身了。',''],
        ['他起身了。','99|改判|其他性格|他起身了'],
    ]){
        const retry=start(ctx,saved,noDraw);
        assert.ok(retry.hint.line.includes('先等片刻'));
        assert.ok(retry.hint.line.includes('LP-'+token));
        assert.ok(!retry.hint.line.includes('江月垂眼看表'));
        const fresh=receive(retry.pending,body,record);
        assert.equal(fresh.quote,'');assert.equal(fresh.intent,undefined);
        assert.deepEqual(fresh.check,check);
        assert.equal(saved.rpgTrait.result.intent,'先等片刻');
    }
    const newRow=receive(start(ctx,saved,noDraw).pending,'他摁下计时器。','先等片刻|他摁下计时器');
    assert.equal(newRow.quote,'他摁下计时器');
    assert.deepEqual(newRow.check,check);assert.equal(row.quote,'江月垂眼看表');
    saved.token='000000000000000b';
    const reroll=start(ctx,saved,()=>.99).hint;
    assert.equal(reroll.check.roll,100);assert.equal(reroll.check.hit,false);
    assert.equal(reroll.intent,undefined);
});

test('upgraded RPG hit with saved intent but no quote can verify a new response without rerolling',()=>{
    const ctx=chat('我问江月。');
    const check={who:'江月',name:'主要性格',trait:'寡言',roll:5,rate:51,hit:true};
    const t={token,diceReports:{plus:{}},traitDecision:{token,signature:stringHash(ctx.chat[0].mes),
        result:{who:'江月',check,intent:'先等片刻',line:'过期提示',reason:'过期摘录',quote:''}}};
    const {hint,pending}=start(ctx,t,noDraw);
    assert.ok(hint.line.includes('LP-'+token));
    assert.doesNotMatch(hint.reason+hint.line,/过期/);
    const row=receive(pending,'江月抬手看表。','先等片刻|江月抬手看表');
    assert.deepEqual(row.check,check);assert.equal(row.quote,'江月抬手看表');
});

test('RPG next turn follows only the selected, still visible decision; closing it clears inertia',()=>{
    const ctx=chat('我问江月。');
    const first=receive(start(ctx,{token},()=>0).pending,'他垂眼看表。','先等片刻|他垂眼看表');
    const msg={name:'江月',mes:'他垂眼看表。',extra:{larrePersonality:first},swipe_id:0,
        swipe_info:[{extra:{larrePersonality:first}},{extra:{}}]};
    ctx.chat.push(msg,user('我问江月接下来怎么办。'));
    const next=()=>start(ctx,{token:'abcd000000000000'},()=>.2);
    assert.match(next().hint.line,/先等片刻/);
    msg.swipe_id=1;assert.doesNotMatch(next().hint.line,/先等片刻/);
    msg.swipe_id=0;msg.mes='他转身离开。';
    assert.doesNotMatch(next().hint.line,/先等片刻/);
    msg.mes='他垂眼看表。';
    const ended=receive(next().pending,'车来了。','E');
    assert.equal(ended.intent,'');
    ctx.chat.push({mes:'车来了。',extra:{larrePersonality:ended}},user('我向江月告别。'));
    assert.doesNotMatch(next().hint.line,/先等片刻/);
});
test('editing a floor into an unrelated memory clears the obsolete decision',()=>{
    const ctx=chat('我问江月。'),t={token};
    start(ctx,t,()=>0);
    assert.ok(t.rpgTrait);
    ctx.chat[0].mes='我想起江月。';
    const {pending}=start(ctx,t,noDraw);
    assert.equal(t.rpgTrait,undefined);
    assert.equal(settleRpgTrait({mes:'天色晚了。'},pending),false);
    assert.equal(pending.personality.check,undefined);
});
