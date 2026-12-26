import test from 'node:test';
import assert from 'node:assert/strict';
import {reserveTraitDice,verifyChoice} from '../rpg-trait-roll.js';
import {rpgExpression} from '../rpg-traits.js';
import {stringHash} from '../reply-audit.js';

const token='1234567890abcdef',text='我开门。';
const fail=()=>assert.fail('unrequested die');
test('only two dice are reserved, no check or target, zero and 100 percent boundaries work',()=>{
    const turn={token},rolls=[0,.999];
    const entry=reserveTraitDice(turn,text,()=>rolls.shift());
    assert.deepEqual(entry.pool,[1,100]);assert.equal(rolls.length,0);
    assert.equal(entry.result,undefined);
    const c=verifyChoice({},null,entry,{who:'顾青',facets:[['谨慎',0],['守信',100]]});
    assert.deepEqual(c.check.items.map(i=>[i.roll,i.rate,i.hit]),[[1,0,false],[100,100,true]]);
    assert.deepEqual(entry.pool,[1,100]);
});
test('a floor owns its supply until a different input or manual token, never the ordinary dice',()=>{
    const ordinary=[28,19,7],turn={token,campaignDice:{100:ordinary}};
    const a=reserveTraitDice(turn,text,()=>.11);
    assert.equal(reserveTraitDice(turn,text,fail),a);
    assert.deepEqual(reserveTraitDice(structuredClone(turn),text,fail).pool,[12,12]);
    const b=reserveTraitDice(turn,text+'又关了门',()=>.6);
    assert.notEqual(a,b);assert.deepEqual(b.pool,[61,61]);
    turn.token='eeeeffffeeff0000';
    assert.deepEqual(reserveTraitDice(turn,text+'又关了门',()=>0).pool,[1,1]);
    assert.deepEqual(ordinary,[28,19,7]);
});
test('upgrading a preselected target without evidence keeps only its die, never the candidate or skip',()=>{
    const signature=stringHash(text);
    const turn={token,rpgTraitSkip:{signature,token,reason:'未确认人物'},
        rpgTrait:{signature,token,result:{who:'江月',check:{trait:'谨慎',roll:6,rate:20,hit:true}}}};
    const hint=rpgExpression({chat:[{is_user:true,mes:text}]},turn,{actors:new Map()},0,()=>.5);
    assert.equal(turn.rpgTraitSkip,undefined);assert.equal(turn.rpgTrait.result,undefined);
    assert.deepEqual(turn.rpgTrait.pool,[6,51]);
    assert.doesNotMatch(hint.line,/江月|谨慎|未确认/);
});
test('legacy confirmed decisions are preserved only for the original turn',()=>{
    const turn={token,rpgTrait:{token,signature:stringHash(text),result:{who:'江月',intent:'等候',
        check:{trait:'谨慎',roll:6,rate:20,hit:true}}}};
    const hint=rpgExpression({chat:[{is_user:true,mes:text}]},turn,{actors:new Map()},0,()=>.5);
    assert.match(hint.line,/江月.*等候/);assert.equal(hint.check.roll,6);
    assert.equal(reserveTraitDice(turn,'我回去了。',()=>0).result,undefined);
});
test('the model chooses the relevance and threshold, but cannot change dice order',()=>{
    const entry={pool:[50,51]},choice={who:'江月',facets:[['谨慎','50%'],['好胜',50]],rolls:[1,1],hit:true};
    const c=verifyChoice({},null,entry,choice).check;
    assert.deepEqual(c.items.map(i=>[i.roll,i.hit]),[[50,true],[51,false]]);
    assert.equal(verifyChoice({},null,entry,{...choice,facets:[['谨慎','49.5％']]}).check.hit,false);
    assert.deepEqual(entry.pool,[50,51]);
});
test('unselected die is never counted and arbitrary short phrases need no keyword dictionary',()=>{
    const e={pool:[17,99]};
    for(const trait of ['善于观察','说话总留三分余地','做事会留一手','有始有终']){
        const result=verifyChoice({},null,e,{who:'江月',facets:[[trait,37]]});
        assert.equal(result.check.trait,trait);
        assert.equal(result.check.items.length,1);
        assert.equal(result.check.roll,17);
        assert.equal(result.check.rate,37);
    }
});
