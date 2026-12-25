import test from 'node:test';
import assert from 'node:assert/strict';
import {decideTrait} from '../rpg-trait-roll.js';
import {setRate} from '../trait-check.js';

const who='江月',token='0000000000000001';
const act=(book,scene='',history=[],random=()=>0.3)=>decideTrait({},who,{book},token,scene,history,random);
const prior=(trait,name=who)=>({who:name,check:{trait,hit:true},intent:'暂待观察'});

test('one draw follows selection, changing the token or draw cannot change the terms',()=>{
    const ctx={chatMetadata:{}},person={book:'性格阈值38%｜安静、直率82%'};
    let calls=0;
    const result=decideTrait(ctx,who,person,token,'她今天会直率地回答吗？',[],()=>{
        calls++;setRate(ctx,who,'主要性格',0);person.book='沉默';
        return .81;
    });
    assert.equal(calls,1);
    assert.equal(result.trait,'直率');assert.equal(result.rate,82);
    assert.equal(result.roll,82);assert.equal(result.hit,true);
    const other=decideTrait({},who,{book:'性格阈值38%｜安静、直率82%'},'ffffffffffffffff','她今天会直率地回答吗？',[],()=>.82);
    assert.equal(other.rate,82);assert.equal(other.trait,result.trait);
    assert.equal(other.roll,83);assert.equal(other.hit,false);
});

test('manual override > exact worldbook percentage > common worldbook rate > estimate',()=>{
    const ctx={chatMetadata:{}};
    const person={book:'性格阈值２４％｜安静、直率（８２％）',current:'直率',original:'直率55%'};
    const choose=()=>decideTrait(ctx,who,person,token,'她今天会直率地回答吗？',[prior('直率')],()=>.99999);
    assert.equal(choose().rate,82);
    setRate(ctx,who,'主要性格',0);assert.equal(choose().rate,0);
    setRate(ctx,who,'主要性格',100);assert.equal(choose().roll,100);assert.equal(choose().hit,true);
    setRate(ctx,who,'主要性格',null);assert.equal(choose().rate,82);
    person.book='性格阈值24%｜安静、直率';
    assert.equal(choose().rate,24);
    assert.equal(act('性格阈值24%｜安静、直率82%','安静').rate,24);
    assert.equal(act('0%沉默、100%健谈','沉默',[],()=>0).hit,false);
    assert.equal(act('0%沉默、100%健谈','健谈').rate,100);
});

test('conditions require matching evidence and outrank unrelated traits',()=>{
    let calls=0;
    const draw=()=>{calls++;return 0;};
    for(const book of ['逢雨才肯赴约','只有下雨时才会赴约','遇到陌生人时，沉默85%','When betrayed, exceptionally wary','cautious when insulted']){
        assert.equal(act(book,'看一眼桌上的账本。',[],draw),null);
    }
    assert.equal(calls,0);
    assert.equal(act('逢雨才肯赴约','下雨了').trait,'赴约');
    assert.equal(act('极度沉默、遭到质疑时，直率85%','对方质疑了证词').rate,85);
    assert.equal(act('温和80%、被激怒时温和10%','同事激怒了她').rate,10);
    assert.equal(act('温和80%、被激怒时温和10%','同事请她喝茶').rate,80);
    assert.equal(act('仗义，只有遇到欺凌时才会愤怒','遇到挚友').trait,'仗义');
    assert.equal(act('平时嘴硬，真遇事却会护短','真遇事了').trait,'护短');
    assert.equal(act('Quiet. When betrayed, exceptionally wary','A friend betrayed her.').trait,'exceptionally wary');
    assert.equal(act('Quiet. When betrayed, exceptionally wary','They open the door.').trait,'Quiet');
    assert.equal(act('Quiet. Bold under pressure','Under pressure').trait,'Bold');
});

test('strength, context and relevant use vary estimates, explicit thresholds stay unchanged',()=>{
    const strong=act('总是维护同伴'),weak=act('偶尔维护同伴');
    assert.ok(strong.rate>weak.rate);
    const base=act('维护同伴');
    assert.ok(act('维护同伴','同伴受到质疑').rate>base.rate);
    assert.ok(act('维护同伴','',[prior('维护同伴')]).rate<base.rate);
    assert.equal(act('维护同伴','',[prior('维护同伴','别的人')]).rate,base.rate);
    const repeat=Array.from({length:5},()=>prior('谨慎'));
    assert.equal(act('谨慎：88%、直率','需要谨慎',repeat).rate,88);
    assert.equal(act('谨慎、直率','',[prior('谨慎')]).trait,'谨慎');
    const prose='She keeps the last seed for spring';
    assert.equal(act(prose).trait,prose);
    assert.ok(act(prose).basis.length<32);
});
