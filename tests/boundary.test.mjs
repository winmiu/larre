import test from 'node:test';
import assert from 'node:assert/strict';
import {boundaryFor,boundaryPrompt,checkBoundary,unverified,rememberBoundaries} from '../world-boundary.js';
import {currentTables} from '../rpg-sheets.js';
import {prepareInline,settleInline} from '../rpg-host.js';
import {inspectVerdict,inspectReply,readRecord} from '../story-turn.js';
import {judgeFloor} from '../profile-judge.js';

function fixture(mes,extra=''){
    const entries=[{content:'姓名：未知\n代称：R老板\n身份：地下赌场老板\n性格：强势'+extra},
        {content:'G老板：\n - 咖啡店店主\n - 性别：未知'},
        {comment:'纪要-42',content:'姓名：R老板\n权限：调动海关'}];
    return {characterId:0,name1:'小禾',chatId:'a',characters:[{name:'城市模拟器',data:{character_book:{entries}}}],
        chat:[{is_user:true,mes}],chatMetadata:{}};
}
const floor=()=>({token:'0000000000000001',dice:[10,40,25,62],events:{items:[]},reactions:{items:[]}});
function run(ctx,plan){
    const t=floor(),f=prepareInline(ctx,t,{rpgMode:'plus',rpgPages:['profile','storage','party']},()=>0.95);
    return settleInline(t,f,JSON.stringify(plan),true);
}
test('same scope applies to player, scene lead and less frequent actors, not questions or negotiation',()=>{
    for(const name of ['我','R老板','G老板','小禾']){
        const s=boundaryFor(fixture(name+'试图调动海关。'),0);
        assert.equal(s.cases[0].hold,true);
        assert.equal(s.cases[0].actor,['我','小禾'].includes(name)?'玩家':name);
    }
    for(const text of ['R老板只想打听海关的事','我拒绝了R老板的威胁','我试着辨认签名','他向G老板施压','我不知道G老板的密码','R老板找人打听G老板的秘密'])
        assert.equal(boundaryPrompt(boundaryFor(fixture(text),0)),'',text);
    const s=boundaryFor(fixture('我看到R老板威胁G老板。'),0);
    assert.equal(s.cases[0].actor,'R老板');
    assert.equal(s.cases[0].other,'G老板');
    assert.match(boundaryPrompt(s),/地下赌场老板.*咖啡店店主/);
});
test('no general authority from prior success and no transfer of actor-specific secrets',()=>{
    const ctx=fixture('R老板知道密信内容。','\n已知信息：密信内容');
    const scene=boundaryFor(ctx,0);
    assert.equal(scene.cases[0].hold,false);
    assert.equal(checkBoundary(scene,'G老板知道密信内容').hold,true);
    assert.equal(checkBoundary(scene,'我知道密信内容').hold,true);
    assert.equal(checkBoundary(scene,'R老板知道密信密码').hold,true);
    assert.equal(checkBoundary(scene,'R老板调动海关').hold,true);
    assert.equal(checkBoundary(scene,'R老板切断G老板三家洋酒行供货').hold,true);
    assert.equal(checkBoundary(scene,'G老板无条件效忠玩家').hold,true);
    assert.equal(checkBoundary(scene,'R老板想调查线索'),null);
    assert.doesNotMatch(boundaryPrompt(scene),/G老板|密码/);
});
test('selected MVU can revoke or grant scoped authority and independent known information',()=>{
    const ctx=fixture('R老板调动海关。');
    const entry=v=>({stat_data:{角色:{R老板:v}}});
    ctx.chat.unshift({swipe_id:0,variables:[entry({权限:'调动海关'}),entry({限制:'无权调动海关'})]});
    assert.equal(boundaryFor(ctx,1).cases[0].hold,false);
    ctx.chat[0].swipe_id=1;
    assert.equal(boundaryFor(ctx,1).cases[0].proof,'原设限制');
    ctx.chat[0].variables[1]=entry({权限:'曾经调动海关'});
    assert.equal(boundaryFor(ctx,1).cases[0].hold,true);
});
test('external tables retained only for their own chat; analyst notes and hidden fields never create evidence',async()=>{
    const ctx=fixture('R老板调动海关');
    ctx.characters[0].data.extensions={world:'extra'};
    ctx.loadWorldInfo=async()=>({entries:[{content:'姓名：R老板\n权限：调动海关'}]});
    rememberBoundaries(ctx,(await currentTables(ctx,['profile'])).boundaries);
    assert.equal(boundaryFor(ctx,0).cases[0].hold,false);
    ctx.chatId='other';
    const scene=boundaryFor(ctx,0);
    assert.equal(scene.cases[0].hold,true);
    assert.equal(unverified(scene,'<think>R老板调动海关。</think><content>我走了。</content>').length,0);
    assert.equal(unverified(scene,'<content>我走了。<!--LR-0000000000000001 R老板调动海关--></content>').length,0);
    assert.equal(unverified(scene,'<content>R老板调动海关。</content>').length,1);
    ctx.chat.unshift({mes:'<content>R老板调动海关。</content>'});
    ctx.chat[1].mes='接着怎么办？';
    assert.match(boundaryPrompt(boundaryFor(ctx,1)),/上文待核/);
});
test('local preview equals settlement, model cannot convert solo roll into unconditional obedience',()=>{
    const ctx=fixture('R老板威胁G老板。');
    const t=floor();let i=0;
    const f=prepareInline(ctx,t,{rpgPages:['profile','party']},()=>i++===0?0.45:0.85);
    assert.equal(f.preview.success,false);
    assert.match(f.prompt,/本机预判.*R老板.*G老板/);
    const campaign=settleInline(t,f,JSON.stringify({use:1,effects:[['关系','G老板','永久效忠','R老板']]}));
    assert.deepEqual(campaign.rolls[0].dice,[10]);
    assert.equal(campaign.rolls[0].dc,18);
    assert.equal(campaign.rolls[0].success,false);
    assert.equal(campaign.changes.length,0);
    assert.match(campaign.notes.join(''),/未记入.*永久关系/);
    const corrected=settleInline(t,f,JSON.stringify({checks:[{goal:'威胁G老板',dc:1,mod:20,rank:8,score:100,expected:true}]}));
    assert.match(corrected.notes.join(''),/按双方实际骰点记为失败/);
    assert.equal(corrected.rolls[0].kind,'opposed');
    assert.equal(corrected.rolls[0].who,'R老板');
    assert.equal(corrected.rolls[0].total,10);
    assert.equal(corrected.rolls[0].success,false);
    assert.equal(corrected.counts.used[20],2);
});
test('no die or either conditional branch on hold; allow unrelated time, ledger and checks',()=>{
    const ctx=fixture('R老板直接调动海关。随后我观察路牌。');
    const r=run(ctx,{checks:[{who:'R老板',goal:'调动海关',dc:1,expected:true},{goal:'代办放行',when:1,dc:1},{goal:'补偿',dc:5,when:-1},{goal:'观察路牌',dc:8}],
        effects:[['物品','橙子',1],['物品','徽章',1,'玩家',1],['档案','权限','调动海关','R老板'],['档案','人脉','店员','G老板']],seconds:60});
    assert.equal(r.counts.used[20],1);assert.equal(r.seconds,60);
    assert.deepEqual(r.changes.map(c=>c.name),['橙子','人脉']);
    assert.equal(r.rolls[0].skipped,true);
    assert.equal(r.rolls[3].name,'观察路牌');
});
test('classic check runs before a d100; no free authority via opponent and no surrender via solo success',async()=>{
    const ctx=fixture('R老板调动海关。'),t=floor(),s=boundaryFor(ctx,0);
    const record='行|R老板调动海关|很容易|有利';
    const msg={mes:'正文<!--LR-'+t.token+' '+record+' -->'};
    const r=inspectReply(t,msg,readRecord(msg.mes,t.token),'normal',s);
    assert.match(r.verdict[0],/暂缓/);assert.doesNotMatch(r.verdict[0],/d100=/);
    ctx.generateRaw=async({prompt})=>{assert.match(JSON.stringify(prompt),/本机边界/);return record;};
    const judged=await judgeFloor(ctx,{judgeRoute:'main'},t,new Set(),new AbortController().signal);
    assert.deepEqual(judged,r.verdict);
    const pair=boundaryFor(fixture('R老板威胁G老板'),0);
    assert.match(inspectVerdict(t,'行|R老板威胁G老板|很容易|有利',true,true,pair).verdict[0],/暂缓/);
    assert.match(inspectVerdict(t,'战|R老板威胁G老板|现实|相当|中性|1',true,true,pair).verdict[0],/争取谈判/);
});

test('a passive lead cannot quietly transfer privileges to the player or anyone else',()=>{
    const ctx=fixture('G老板无条件保护玩家。');
    const f=boundaryFor(ctx,0);
    assert.equal(f.cases[0].kind,'favor');
    assert.equal(f.cases[0].hold,true);
    const unrelated=run(ctx,{skip:'对话',effects:[['关系','G老板','无条件保护玩家'],['物品','雨伞',1]]});
    assert.deepEqual(unrelated.changes.map(x=>x.name),['雨伞']);
    assert.equal(boundaryFor(fixture('G老板主动借我一把伞。'),0).cases.length,0);
});
test('claims in ordinary replies can be held without a matching player request',()=>{
    const ctx=fixture('我在门外等。');
    const c=run(ctx,{checks:[{who:'R老板',goal:'知道G老板的真实身份',dc:1}],effects:[['档案','情报','知道G老板的真实身份','R老板']]});
    assert.equal(c.counts.success,0);
    assert.equal(c.rolls[0].skipped,true);
    assert.equal(c.changes.length,0);
});
