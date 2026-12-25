import test from 'node:test';
import assert from 'node:assert/strict';
import {boundaryFor,negotiationGoal} from '../world-boundary.js';
import {inspectReply,inspectVerdict,readRecord} from '../story-turn.js';
import {judgeFloor} from '../profile-judge.js';
import {savedCheck} from '../scene-check.js';

const turn=(dice=[80,10])=>({token:'1234567890abcdef',dice,events:{items:[]},reactions:{items:[]}});
const pair={kind:'opposed',negotiation:true,actor:'甲老板',other:'乙老板',reason:'双方就报价谈判'};
const third={kind:'thirdParty',hold:true,reason:'船主尚未授权'};
const body='甲老板与乙老板正在谈判，双方就运费价格讨价还价。';
function scenario(cases=[]){
    const entries=[{content:'姓名：甲老板\n身份：商行经理'},{content:'姓名：乙老板\n身份：仓库经营者'}];
    const ctx={characterId:0,name1:'小禾',characters:[{name:'商行模拟器',data:{character_book:{entries}}}],
        chat:[{is_user:true,mes:'我在屏风后旁听。'}],chatMetadata:{}};
    const scene=boundaryFor(ctx,0);
    return {ctx,scene:{...scene,cases}};
}
const checks=review=>review.verdict.map(savedCheck).filter(Boolean);

test('classic only covers confirmed negotiation once and reserves third-party consent',()=>{
    const {scene}=scenario([pair,third]);
    const review=inspectVerdict(turn(),'略|旁听',false,true,scene);
    assert.deepEqual(checks(review).map(c=>[c.goal,c.die,c.outcome]),[[negotiationGoal(pair),80,'失败']]);
    assert.match(review.verdict.join(''),/暂缓判定.*船主尚未授权/);
    assert.doesNotMatch(review.verdict.join(''),/无需判定|玩家|小禾/);
    const existing=inspectVerdict({...turn(),houseRules:{situational:6}},'战|甲老板与乙老板谈判|一般|优势|有利|1',true,true,scene);
    assert.deepEqual(checks(existing).map(c=>c.goal),[negotiationGoal(pair)]);
    assert.equal(checks(existing)[0].chance,71);
});

test('classic keeps prior checks and applies the floor limit without inventing dice',()=>{
    const {scene}=scenario([pair]);
    const review=inspectVerdict(turn(),'行|辨认签名|一般|中性',true,true,scene);
    assert.deepEqual(checks(review).map(c=>c.die),[80,10]);
    const limit=inspectVerdict(turn([80]),'行|辨认签名|一般|中性',true,true,scene);
    assert.deepEqual(checks(limit).map(c=>c.die),[80]);
    assert.match(limit.verdict.join(''),/无剩余骰/);
    const pending=scenario([{...pair,pending:true}]).scene;
    assert.equal(checks(inspectVerdict(turn(),'略|寒暄',true,true,pending)).length,0);
    const ambiguous=scenario([pair,{...pair,other:'丙老板'}]).scene;
    assert.equal(checks(inspectVerdict(turn(),'略|寒暄',true,true,ambiguous)).length,0);
});

test('classic detects an actual negotiation in visible prose, including a missing receipt',()=>{
    const {scene}=scenario();
    const t=turn();
    for(const stamp of ['', '<!--LR-'+t.token+' 略|我只是旁听 -->']){
        const msg={mes:'<content>'+body+'</content>'+stamp};
        const review=inspectReply(t,msg,readRecord(msg.mes,t.token),'normal',scene);
        assert.deepEqual(checks(review).map(c=>c.goal),[negotiationGoal(pair)]);
    }
    assert.equal(scene.cases.length,0);
    for(const msg of [{mes:'<think>'+body+'</think>我在喝茶。'},{mes:body+'<!--LR-aaaaaaaaaaaaaaaa 略|旁听 -->'}])
        assert.equal(inspectReply(t,msg,null,'normal',scene).verdict,null);
});

test('classic independent judge supplements a missed confirmed negotiation without another request',async()=>{
    const {ctx,scene}=scenario([pair,third]);
    let calls=0;
    ctx.generateRaw=async({prompt})=>{
        calls++;
        assert.ok(prompt[0].content.includes(negotiationGoal(pair)));
        assert.doesNotMatch(prompt[0].content,/d100=|80,10/);
        return '略|只是旁听';
    };
    const verdict=await judgeFloor(ctx,{judgeRoute:'main'},turn(),new Set(),new AbortController().signal,undefined,scene);
    assert.equal(calls,1);
    assert.deepEqual(checks({verdict}).map(c=>c.die),[80]);
    assert.match(verdict.join(''),/暂缓判定.*船主尚未授权/);
});
