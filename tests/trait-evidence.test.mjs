import test from 'node:test';
import assert from 'node:assert/strict';
import {rpgExpression,settleRpgTrait,withTraitRecord} from '../rpg-traits.js';
import {previousChoice} from '../rpg-continuity.js';
import {rpgTraitView,personalityList,evaluationHistory} from '../personality.js';
import {cardMeters} from '../scene-data.js';
import {stringHash} from '../reply-audit.js';

const ctx=()=>({chatId:'town',chat:[],characters:[{name:'城镇模拟器'}],characterId:0});
const choice=['林青','好胜',50,'放下战书','林青放下战书'];
const text='林青放下战书。';
const reversal=['林青','好胜',50,'应战','林青接过战书'];
function prepare(c,line='我翻开书。',r=.8){
    const i=c.chat.length,turn={token:(i+1).toString(16).padStart(16,'0')};
    c.chat.push({is_user:true,mes:line,extra:{larreDiceFloorV2:turn}});
    const facts=cardMeters(c,i),hint=rpgExpression(c,turn,facts,i,()=>r);
    return {turn,facts,hint,report:{token:turn.token,text:stringHash(line)},log(){}};
}
function settle(c,pending,p,body=text,change){
    const {report}=pending;
    settleRpgTrait(c,pending,{body,record:JSON.stringify({skip:'日常',p,转:change})});
    const extra={larreDiceReports:{plus:{...report,body:stringHash(body)}}};
    if(pending.personality)extra.larrePersonality=pending.personality;
    const m={mes:body,extra};
    c.chat.push(m);
    return m;
}
function retry(c){
    const i=c.chat.findLastIndex(m=>m.is_user),turn=c.chat[i].extra.larreDiceFloorV2,facts=cardMeters(c,i);
    const hint=rpgExpression(c,turn,facts,i,()=>assert.fail('repeated draw'));
    return {turn,facts,hint,report:{token:turn.token,text:stringHash(c.chat[i].mes)},log(){}};
}

test('only the same hidden receipt can select a die, independently of an action skip',()=>{
    const c=ctx(),p=prepare(c);
    assert.equal(p.turn.rpgTrait.result,undefined);
    assert.equal(p.hint.who,undefined);
    settle(c,p,choice);
    assert.equal(p.report.traitOutcome,'checked');
    assert.equal(p.personality.quote,'林青放下战书');
    assert.equal(p.personality.intent,'放下战书');
    assert.equal(p.personality.check.hit,false);
    assert.equal(p.personality.check.items.length,1);
    assert.equal(rpgTraitView(c).draws.length,1);
    assert.equal(personalityList(c,true)[0].rows.length,1);
});

test('no action required, absent status and broken personality field remain distinguishable and retryable',()=>{
    for(const [v,state] of [[0,'skipped'],[undefined,'missing'],[false,'invalid'],[1,'invalid'],[['决定','摘录'],'invalid']]){
        const c=ctx(),p=prepare(c);
        settle(c,p,v);
        assert.equal(p.report.traitOutcome,state);assert.equal(p.personality,null);
        assert.equal(p.turn.rpgTrait.result,undefined);
        c.chat.pop();
        const next=retry(c);
        assert.deepEqual(next.turn.rpgTrait.pool,p.turn.rpgTrait.pool);
        settle(c,next,choice);
        assert.equal(next.report.traitOutcome,'checked');
    }
});

test('a decision needs a visible quote, not the status panel, reasoning, hidden comments or copied instruction',()=>{
    for(const body of ['别处。','<content>别处。</content>'+text,'<status_panel>'+text+'</status_panel>',
        '<story_prep>'+text+'</story_prep>别处。','<!--'+text+'-->别处。']){
        const c=ctx(),p=prepare(c);
        settle(c,p,choice,body);
        assert.equal(p.personality.quote,'');
        assert.equal(p.personality.intent,undefined);
        assert.equal(p.turn.rpgTrait.result.intent,undefined);
        assert.equal(p.personality.check.hit,false);
        assert.doesNotMatch(prepare(c).hint.line,/放下战书/);
    }
});

test('same-floor rewording needs fresh evidence and may not change the participant, terms or decision',()=>{
    const c=ctx(),p=prepare(c);
    settle(c,p,choice);
    for(const [reply,outcome] of [[['应战','林青接过战书'],'checked'],[undefined,'checked'],[0,'checked'],
        [['方安',...choice.slice(1)],'invalid'],[reversal.with(2,70),'invalid'],[reversal.with(1,'和善'),'invalid']]){
        c.chat.pop();
        const q=retry(c);
        assert.match(q.hint.line,/不重判/);
        assert.doesNotMatch(q.hint.line,/林青放下战书|性格专用/);
        assert.deepEqual(q.hint.example,['决定','本人行为原句']);
        settle(c,q,reply,'林青接过战书。');
        assert.equal(q.report.traitOutcome,outcome);
        assert.ok(!q.personality?.quote);
        assert.equal(q.turn.rpgTrait.result.intent,'放下战书');
    }
    c.chat.pop();
    const q=retry(c);
    settle(c,q,['放下战书','他收回了手'],'他收回了手。');
    assert.equal(q.personality.quote,'他收回了手');
    assert.deepEqual(q.personality.check,p.personality.check);
});

test('a miss stays restrained even if the next supply would hit; no second check is counted',()=>{
    const c=ctx(),p=prepare(c);
    settle(c,p,choice);
    const q=prepare(c,'我又看了他一眼。',0);
    assert.match(q.hint.line,/好胜未中须收住.*放下战书.*不重骰/);
    assert.equal(q.turn.rpgTrait.result,undefined);
    assert.deepEqual(q.turn.rpgTrait.pool,[1,1]);
    settle(c,q,reversal.with(1,'极度好胜'),'林青接过战书。');
    assert.equal(q.report.traitOutcome,'held');assert.match(q.report.traitStatus,/正文待核对/);
    assert.equal(q.personality,null);
    assert.equal(rpgTraitView(c).draws,undefined);
    assert.equal(personalityList(c,true)[0].rows.length,1);
    assert.equal(evaluationHistory(c).filter(x=>x.draws).length,1);
});

test('duration follows the scene across repeated holds, without a floor limit or a growing prompt',()=>{
    const c=ctx(),p=prepare(c);
    settle(c,p,choice);
    let first;
    for(let i=0;i<14;i++){
        const q=prepare(c);
        first??=q.hint.line;
        assert.equal(q.hint.line,first);
        assert.equal(q.turn.rpgTrait.result,undefined);
        settle(c,q,1,'他继续等着。');
        assert.equal(q.report.traitOutcome,'continued');
        assert.match(rpgTraitView(c).status,/冷却.*#2.*好胜未中须收住/);
    }
    assert.equal(personalityList(c,true)[0].rows.length,1);
    c.chat.pop();
    const r=retry(c);
    assert.equal(r.hint.example,1);assert.doesNotMatch(r.hint.line,/d100/);
    const stamp=withTraitRecord('<!--LR-'+r.turn.token+' {"skip":"日常"} -->',r.turn.token,r.hint);
    assert.match(stamp,/"p":1/);
    settle(c,r,1);
    settle(c,prepare(c),0,'第二天清晨。');
    assert.doesNotMatch(prepare(c).hint.line,/放下战书|好胜|前情/);
});

test('either a fresh player fact or visible story event can reopen the choice, no invented turn or recycled quote',()=>{
    for(const [line,body,reason,expected] of [
        ['对方撕毁了协议。','林青接过战书。','对方撕毁了协议','checked'],
        ['我低声说好。','一封急报送到。林青接过战书。','一封急报送到','checked'],
        ['我低声说好。','林青接过战书。','一封急报送到','held'],
        ['我低声说好。','<status_panel>一封急报送到</status_panel>林青接过战书。','一封急报送到','held'],
        ['我低声说好。','林青接过战书。','林青接过战书','held'],
        ['我低声说好。','林青接过战书。','接过战书','held'],
        ['我低声说好。','林青接过战书。一封急报送到。','一封急报送到','held'],
        ['我翻开书。','林青接过战书。','我翻开书','held']
    ]){
        const c=ctx();settle(c,prepare(c),choice);
        const p=prepare(c,line,0);
        settle(c,p,reversal,body,reason);
        assert.equal(p.report.traitOutcome,expected);
        if(expected==='checked'){
            assert.equal(p.personality.check.hit,true);
            assert.match(p.report.traitStatus,/转折重判/);
        }else assert.equal(p.personality,null);
    }
});

test('different actors remain independent, and a joint decision remembers each hit and miss separately',()=>{
    const c=ctx(),p=prepare(c);
    settle(c,p,['林青','谨慎',90,'好胜',20,'放下战书','林青放下战书']);
    assert.deepEqual(p.personality.check.items.map(i=>i.hit),[true,false]);
    const next=prepare(c);
    assert.match(next.hint.line,/谨慎命中、好胜未中须收住/);
    settle(c,next,reversal.with(0,'陆迟').with(4,'陆迟接过战书'),'陆迟接过战书。');
    assert.equal(next.personality.who,'陆迟');
    assert.equal(next.report.traitOutcome,'checked');
    assert.doesNotMatch(prepare(c).hint.line,/林青|放下战书/);
});

test('old preselection, unselected swipes, edits or deletion never restore another branch’s cooldown',()=>{
    const c=ctx(),p=prepare(c);
    const msg=settle(c,p,choice);
    msg.swipe_id=0;msg.swipe_info=[{extra:msg.extra},{extra:{}}];
    settle(c,prepare(c),1);
    const last=()=>previousChoice(c,c.chat.length);
    assert.equal(last().who,'林青');
    msg.swipe_id=1;assert.equal(last(),undefined);
    msg.swipe_id=0;msg.mes='改写。';assert.equal(last(),undefined);
    msg.mes=text;assert.equal(last().who,'林青');
    c.chat[0].mes+='改动';assert.equal(last(),undefined);
    c.chat.splice(0,2);assert.equal(last(),undefined);
});

test('a source changed in flight cannot supply history and the other ledger fields are left untouched',()=>{
    const c=ctx(),m=settle(c,prepare(c),choice),q=prepare(c);
    q.turn.campaign={locked:true};
    m.mes='改写。';
    settle(c,q,1);
    assert.equal(q.report.traitOutcome,'invalid');
    assert.deepEqual(q.turn.campaign,{locked:true});
    assert.match(q.report.traitStatus,/分支/);
});
