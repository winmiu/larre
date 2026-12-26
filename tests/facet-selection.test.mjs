import test from 'node:test';
import assert from 'node:assert/strict';
import {decideTrait} from '../rpg-trait-roll.js';

const token='0123456789abcdef';
const noDie=()=>assert.fail('an ineligible facet consumed a die');
function select(person,text,extra={},draw=()=>0.5){
    return decideTrait({},'守门人',person,token,{text,interaction:'当面回应',...extra},[],draw);
}

test('a clear exchange without matching terms selects one card facet before the roll',()=>{
    const person={book:'性格阈值37%｜爱开玩笑、惜墨如金、冷淡；风沙袭来时紧张；绝不毁约'};
    let n=0;
    const a=select(person,'我递给他那张旧照片。',{},()=>{n++;return 0;});
    const b=select(person,'我递给他那张旧照片。',{},()=>{n++;return .99;});
    assert.equal(n,2);
    for(const r of [a,b]){
        assert.equal(r.items.length,1);
        assert.ok(['爱开玩笑','惜墨如金','冷淡'].includes(r.trait));
        assert.equal(r.rate,37);
        assert.match(r.basis,/互动取样/);
    }
    assert.equal(a.trait,b.trait);
    assert.equal(a.hit,true);assert.equal(b.hit,false);
    assert.equal(select(person,'我递给他那张旧照片。',{repeated:true},noDie),null);
    assert.equal(select(person,'桌上有一张照片。',{interaction:''},noDie),null);
});

test('ordinary refusals do not single out one trait or override written conditions',()=>{
    const text='我拒绝对方的安排。';
    const book='极端控制欲70%、沉稳40%、爱开玩笑20%';
    const r=select({book},text);
    assert.equal(r.items.length,1);
    assert.match(r.basis,/互动取样/);
    for(const hit of [false,true]){
        const next=select({book},text,{recent:[[{trait:r.trait,hit}]]});
        assert.notEqual(next.trait,r.trait);
    }
    const explicit=select({book:'被拒绝时反复核对17%；'+book},text);
    assert.equal(explicit.items.length,1);
    assert.equal(explicit.trait,'反复核对');
    assert.equal(explicit.rate,17);
    assert.match(explicit.basis,/原设条件/);
});

test('a lower-priority summary cannot bypass a book condition or an explicit denial',()=>{
    const person={book:'钟声响起时极端警觉43%',current:'警觉100%',original:'警觉'};
    assert.equal(select(person,'我向他递出钥匙。',{},noDie),null);
    assert.equal(select(person,'钟声并没有响起。',{related:'刚刚钟声响起。'},noDie),null);
    assert.equal(select(person,'没有钟声响起。',{related:'刚刚钟声响起。'},noDie),null);
    const r=select(person,'起先没有钟声响起，过了片刻钟声响起。');
    assert.equal(r.trait,'极端警觉');assert.equal(r.rate,43);
    assert.equal(r.items.length,1);
});

test('two separate conditions can draw twice, but synonyms sharing a trigger draw only once',()=>{
    const person={book:'被拒绝时沉默75%、退让17%；灯光熄灭时警觉25%'};
    let n=0;
    const result=select(person,'灯光熄灭，我拒绝了他。',{},()=>{
        n++;
        person.book='其他描述';
        return .49;
    });
    assert.equal(n,2);
    assert.deepEqual(result.items.map(({trait,rate,hit})=>[trait,rate,hit]),
        [['沉默',75,true],['警觉',25,false]]);
});

test('a single natural sentence can be a facet even if it is longer than a short tag',()=>{
    const sentence='习惯把自己的打算藏在话里，绝不毁约';
    const long='习惯将未做完的手工放在窗台旁最显眼的位置提醒自己完成';
    assert.ok(long.length>24);
    assert.equal(select({original:long},'我向他递出钥匙。').trait,long);
    assert.equal(select({original:sentence},'我向他递出钥匙。').trait,'习惯把自己的打算藏在话里');
});
