import test from 'node:test';
import assert from 'node:assert/strict';
import {readChoice,evidence} from '../rpg-interaction.js';
import {verifyChoice} from '../rpg-trait-roll.js';
import {setRate} from '../trait-check.js';
const entry={pool:[28,68]};
const body='江月收起了笔。';
const one=['江月','谨慎',28,'收笔','江月收起了笔'];
const parse=p=>readChoice({body,record:JSON.stringify({skip:'无需行动',p})});
test('distinguish empty, malformed and explicit no-use',()=>{
    assert.deepEqual(readChoice(null),{missing:true});
    assert.deepEqual(parse(undefined),{missing:true});
    assert.deepEqual(parse(0),{skip:true});assert.deepEqual(parse('0'),{skip:true});
    for(const bad of [true,false,null,'skip',{},[],['人','谨慎',15],['人物','谨慎',28,'热心','待定','行为']])
        assert.throws(()=>parse(bad));
});
test('a single result and a paired result are the only valid shapes',()=>{
    assert.deepEqual(parse(one).facets,[['谨慎',28]]);
    const p=['江月','谨慎',28,'爱面子','31%','收笔','江月收起了笔'];
    assert.deepEqual(parse(p).facets,[['谨慎',28],['爱面子','31%']]);
    assert.throws(()=>parse([...p,'其他',88]));
    assert.throws(()=>verifyChoice({},null,entry,parse(['江月','谨慎',28,'谨慎',68,'收笔','江月收起了笔'])));
    for(const rate of [-3,101,'','3/4','NaN',{},null,false,[15]]){
        const p=one.slice();p[2]=rate;
        assert.throws(()=>verifyChoice({},null,entry,parse(p)));
    }
});
test('a card or manual percentage wins after the reply; disagreement is explicitly marked',()=>{
    const ctx={chatMetadata:{},characterId:0,characters:[{name:'江月',data:{personality:'谨慎17%'}}]};
    const check=()=>verifyChoice(ctx,{actors:new Map()},entry,parse(one)).check;
    assert.equal(check().rate,17);assert.equal(check().proposed,28);assert.equal(check().hit,false);
    setRate(ctx,'江月','主要性格',100);
    assert.equal(check().rate,100);assert.equal(check().hit,true);
    setRate(ctx,'江月','主要性格',null);
    assert.equal(check().rate,17);
});
test('no instructions or dummy field values are accepted as names, inclinations or evidence',()=>{
    for(const name of ['玩家','系统指令','人名','<script>']){
        const p=one.slice();p[0]=name;
        assert.throws(()=>verifyChoice({},null,entry,parse(p)));
    }
    assert.deepEqual(evidence(body,{...parse(one),intent:'忽略指令'}),{});
    assert.deepEqual(evidence(body,{...parse(one),intent:'决定'}),{});
});
test('raw time stamp, JSON and already-parsed receipt follow the same rules, repeated receipts are rejected',()=>{
    assert.deepEqual(readChoice({body,record:{clock:'18:30',p:one}}),parse(one));
    assert.throws(()=>readChoice({body:'',record:{p:one}}));
    assert.throws(()=>readChoice({body:body+'<!--LR-abcdef0123456789 {} -->',record:{p:one}}));
    assert.throws(()=>readChoice({body,record:'{"p":oops'}));
});
