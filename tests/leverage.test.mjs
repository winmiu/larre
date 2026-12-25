import test from 'node:test';
import assert from 'node:assert/strict';
import {collectLeverage,copyLeverage,leverageFor} from '../rpg-leverage.js';

const scene=()=>({people:new Map(),players:new Set(['玩家','我','安安'])});
const empty={charm:null,will:null,mod:0,reasons:[]};
const read=(s,who,chat=[],end=chat.length)=>leverageFor({chat},end,s,who);

test('leverage follows the explicit owner and alias across books, without changing the public map',()=>{
    const s=scene();
    s.people.set('甲老板',{role:'经理',resources:[],knowledge:['保密消息'],limits:[]});
    const original=structuredClone(s.people);
    collectLeverage([{content:'姓名：方舟\n代称：甲老板\n属性：魅力 14，意志 9\n谈判筹码：未公开凭证\n姓名：周寒\n代称：乙老板\n意志：16\n退路：无'}],s.people);
    collectLeverage({next:{content:'姓名：方舟\n退路：备用供应商\n时间压力：紧急'}},s.people);
    assert.deepEqual(s.people,original);
    const copy=scene();
    copyLeverage(s.people,copy.people);
    const a=read(copy,'甲老板');
    assert.deepEqual(a,{charm:14,will:9,mod:1,reasons:['有谈判筹码','另有退路','时间紧迫']});
    assert.deepEqual(read(copy,'方舟'),a);
    assert.doesNotMatch(JSON.stringify(a),/凭证|供应商|保密消息/);
    assert.deepEqual(read(copy,'乙老板'),{charm:null,will:16,mod:-1,reasons:['无退路']});
    assert.deepEqual(read(copy,'玩家'),empty);
});

test('only the selected MVU before this floor can override the actor’s own card attributes',()=>{
    const s=scene();
    const snap=(charm,will)=>({stat_data:{角色:{甲老板:{属性:{魅力:[charm,'描述'],意志:will}},乙老板:{魅力:19},安安:{属性:{魅力:8}}}}});
    const ctx={characterId:0,characters:[{name:'甲老板',data:{description:'魅力：12\n意志：14',character_book:{entries:[
        {content:'姓名：甲老板\n退路：第二家买家'},
        {content:'姓名：乙老板\n谈判筹码：已签约订单'}
    ]}}}],chat:[{mes:'见面。',swipe_id:1,variables:[snap(4,4),snap(11,15)]},
        {is_user:true,mes:'甲老板有关键证据。',variables:[snap(90,90)]},{mes:'甲老板另有其他选择。',variables:[snap(91,91)]}],
        chatMetadata:{variables:snap(99,99)}};
    assert.deepEqual(leverageFor(ctx,0,s,'甲老板'),{charm:12,will:14,mod:1,reasons:['另有退路']});
    assert.deepEqual(leverageFor(ctx,1,s,'甲老板'),{charm:11,will:15,mod:1,reasons:['另有退路']});
    assert.equal(leverageFor(ctx,1,s,'玩家').charm,8);
    assert.equal(leverageFor(ctx,1,s,'乙老板').charm,19);
    assert.equal(leverageFor(ctx,1,s,'乙老板').mod,1);
});

test('only established visible actor-specific facts count, with small capped adjustments',()=>{
    const s=scene();
    const chat=[{mes:'甲老板手握关键证据。甲老板另有买家。乙老板期限将至。乙老板没有退路。乙老板筹码不足。'},
        {mes:'甲老板另有备选方案。甲老板时间充裕。'},
        {mes:'甲老板无路可退。',is_user:true},{is_system:true,mes:'甲老板失去筹码。'},
        {mes:'<think>甲老板失去筹码。</think><content>甲老板说：“乙老板有谈判筹码。”甲老板打算放弃。若甲老板失去筹码，后果难料。</content>'},
        {is_user:true,mes:'乙老板手握关键证据。'},{mes:'甲老板时间紧迫。乙老板另有备选方案。'}];
    assert.equal(read(s,'甲老板',chat,4).mod,2);
    assert.equal(read(s,'乙老板',chat,4).mod,-2);
    assert.deepEqual(read(s,'玩家',chat,4),empty);
    assert.equal(read(s,'甲老板',[...chat.slice(0,4),{mes:'甲老板没有退路。甲老板失去筹码。'}]).mod,-1);
});

test('prominence, role, claims, plans, offscreen content and disputed aliases confer no bonus',()=>{
    const s=scene();
    s.people.set('甲老板',{role:'唯一主角、董事长',knowledge:['秘密'],resources:['店内座椅'],limits:[]});
    collectLeverage([{disabled:true,content:'姓名：甲老板\n魅力：20'},
        {comment:'剧情回顾',content:'姓名：甲老板\n意志：20'},
        {content:'姓名：乙老板\n代称：老陈\n魅力：18\n姓名：丙老板\n代称：老陈\n魅力：8'},
        {content:'姓名：甲老板\n属性：魅力101 意志0\n筹码：希望拿到合同\n退路：可能还有别的卖家'}],s.people);
    const chat=[{mes:'甲老板声称自己拥有独家货源。甲老板想要关键证据。甲老板见到乙老板手握关键证据。'},
        {mes:'“甲老板手握关键证据。甲老板时间充裕。”<details>甲老板没有退路。</details>甲老板可能另有退路。'}];
    assert.deepEqual(read(s,'甲老板',chat),empty);
    assert.deepEqual(read(s,'老陈'),empty);
    assert.deepEqual(read(s,'玩家'),empty);
});

test('explicit strengths and constraints apply only to the specified party',()=>{
    const s=scene();
    s.people.set('甲老板',{resources:['独家货源'],limits:[]});
    collectLeverage([{content:'姓名：甲老板\n专长：善于谈判\n性格：意志薄弱\n姓名：乙老板\n谈判底线：不低于三成'}],s.people);
    assert.deepEqual(read(s,'甲老板'),{charm:12,will:8,mod:1,reasons:['有谈判筹码']});
    assert.deepEqual(read(s,'乙老板'),{charm:null,will:null,mod:1,reasons:['有明确底线']});
});
