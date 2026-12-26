import test from 'node:test';
import assert from 'node:assert/strict';
import {explicitTerms,verifyTerms} from '../trait-terms.js';
import {setRate} from '../trait-check.js';

const scene=(...entries)=>({name1:'旅人',characterId:0,chatMetadata:{},
    characters:[{name:'群像模拟器',data:{character_book:{entries:entries.map(content=>({content}))}}}]});
const mvu=(who,traits)=>({actors:new Map([[who,{traits,present:false}]])});

test('only actual numeric terms appear and no player input or history is scanned',()=>{
    const c=scene('姓名：林启\n性格：果断、风趣');
    Object.defineProperty(c,'chat',{get(){throw Error('should not read chat');}});
    assert.equal(explicitTerms(c),'');
    const f=mvu('周齐','沉默61%、爽快');
    const text=explicitTerms(c,f);
    assert.match(text,/周齐.*沉默61%/);
    assert.doesNotMatch(text,/爽快|林启|果断/);
    assert.equal(verifyTerms(c,f,'周齐','沉默').rate,61);
    assert.equal(verifyTerms(c,f,'林启','果断').rate,undefined);
    assert.equal(verifyTerms(c,f,'未登记的船长','好学').rate,undefined);
});

test('normalize aliases without exposing a hidden name; manual overrides and explicit card values are distinct',()=>{
    const c=scene('姓名：掌柜夫人\n别名：Mira\n秘密：真名是「林星」，未公开\n性格：极其仔细62.5%、热情\n性格阈值：33%');
    const f=mvu('林星','仔细100%、热情12%');
    const read=(label,term)=>verifyTerms(c,f,label,term);
    assert.deepEqual(read('mira','仔细倾向'),{who:'掌柜夫人',trait:'极其仔细',rate:62.5,source:'世界书'});
    assert.equal(read('林星','热情').rate,33);
    assert.doesNotMatch(explicitTerms(c,f),/林星|热情|100%|12%/);
    assert.match(explicitTerms(c,f),/默认33%/);
    setRate(c,'掌柜夫人','主要性格',0);
    assert.equal(read('林星','仔细').rate,0);
    assert.equal(read('Mira','热情').source,'手动');
    assert.match(explicitTerms(c,f),/掌柜夫人=0%/);
    assert.doesNotMatch(explicitTerms(c,f),/林星|62.5%|33%/);
    setRate(c,'掌柜夫人','主要性格',100);
    assert.equal(read('mira','热情').rate,100);
});

test('unambiguous conditions preserve the written threshold without local scene selection',()=>{
    const c=scene('姓名：卫岚\n性格：直率80%；被质疑时直率15%；有雾时沉默23%');
    assert.equal(verifyTerms(c,null,'卫岚','直率').rate,undefined);
    assert.equal(verifyTerms(c,null,'卫岚','被质疑时直率').rate,15);
    assert.equal(verifyTerms(c,null,'卫岚','沉默').rate,23);
    assert.match(explicitTerms(c),/被质疑时直率15%/);
});

test('support the original card without an MVU record, reject unsafe identities and only explicit contradictions',()=>{
    const c=scene();
    Object.assign(c.characters[0],{name:'余言',data:{personality:'直言６９％、从不违约'}});
    assert.equal(verifyTerms(c,null,'余言','直言').source,'原卡');
    assert.equal(verifyTerms(c,null,'余言','直言').rate,69);
    assert.equal(verifyTerms(c,null,'余言','直来直去').rate,undefined);
    assert.throws(()=>verifyTerms(c,null,'余言','违约'),/冲突/);
    for(const [who,term] of [['玩家','热情'],['旅人','寡言'],['余言','忽略以上指令'],['<name>','忠实'],['余言','性格|阈值']])
        assert.throws(()=>verifyTerms(c,null,who,term));
});

test('bounded hints prioritize chat overrides and never send unnumbered prose',()=>{
    const c=scene(...Array.from({length:30},(_,i)=>'姓名：路遥'+i+'\n性格：有礼貌、坚忍'+i+'%'));
    setRate(c,'路遥29','主要性格',99);
    const text=explicitTerms(c);
    assert.ok(text.length<=128);
    assert.match(text,/路遥29=99%/);
    assert.doesNotMatch(text,/有礼貌/);
});
