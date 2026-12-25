import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareInline,settleInline,prepareCampaign,confirmCampaign,narration} from '../rpg-host.js';
import {boundaryFor,withNegotiation,checkBoundary} from '../world-boundary.js';
import {classicForecast,confirmClassic} from '../story-turn.js';
import {savedCheck} from '../scene-check.js';

const profile={rpgMode:'plus',rpgPages:['profile','storage','party']};
const prior='<content>天刚亮。</content><status_panel>[甲老板算计计划|到商会会见方青施压，随后回家]</status_panel>';
const exchange='<content>方青读了一遍条款。对方索要两条航线的优先舱位，方青说董事会不会批准。他终于签下了名字。对方又要求码头放行。</content>';
const plan={skip:'玩家没有行动，外部谈判交给NPC'};
const makeTurn=(faces=[4,17,18,2])=>({token:'1234567890abcdef',dice:[88,17],campaignDice:{20:[...faces]},events:{items:[]},reactions:{items:[]}});
function scene(text='我留在家里。',history=prior,extra=''){
    const entries=[
        {content:'姓名：甲老板\n职业：旅馆经理'+extra},
        {comment:'重要角色表',content:'| 姓名 | 性别 | 年龄 | 简介 | 位置 |\n| 方青 | 男 | 45岁 | 摘要 | 店里 |'},
    ];
    return {name1:'小禾',characterId:0,characters:[{name:'城市模拟器',data:{character_book:{entries}}}],
        chatMetadata:{},chat:[{mes:history},{is_user:true,mes:text}]};
}
function inline(ctx,record=plan,body=exchange,t=makeTurn()){
    ctx.generateRaw=()=>assert.fail('unexpected request');
    const frame=prepareInline(ctx,t,profile,()=>.25);
    const receipt=settleInline(t,frame,JSON.stringify(record),true,body);
    return {frame,receipt,t};
}
test('a prior plan previews but does not spend dice until actual terms appear',()=>{
    for(const body of ['我在家读书。','甲老板和方青准备明天谈判。','甲老板和方青取消了谈判。','甲老板与方青谈起天气。',
        '<story_prep>甲老板和方青正在谈判。</story_prep>我在读书。<status_panel>甲老板与方青正在谈判。</status_panel>']){
        const {frame,receipt}=inline(scene(),plan,body);
        assert.ok(frame.preview?.negotiation);
        assert.equal(frame.boundary.people.get('方青').role,'');
        assert.equal(receipt.rolls.length,0);
        assert.deepEqual(receipt.counts.used,{});
        assert.equal(inline(scene(),{use:1},body).receipt.rolls.length,0);
    }
});
test('NPC-only bargaining overrides a blanket exemption once, retains unrelated ledger and locks the floor',()=>{
    const ctx=scene();
    const {frame,receipt,t}=inline(ctx,{...plan,effects:[['物品','雨伞',1],['档案','交易','已经签约','方青'],
        ['档案','优先舱位','已获得','方青'],['档案','货柜','码头放行','甲老板']],seconds:120});
    assert.ok(frame.prompt.includes('4对17'));
    assert.match(frame.prompt,/谈判失败|谈不拢/);
    assert.equal(receipt.rolls.length,1);
    const r=receipt.rolls[0];
    assert.deepEqual([r.who,r.other,r.total,r.dc,r.success],['甲老板','方青',4,17,false]);
    assert.equal(receipt.counts.used[20],2);
    assert.equal(receipt.seconds,120);
    assert.deepEqual(receipt.changes.map(c=>c.name),['雨伞']);
    for(const name of ['船方调配','董事会批准','码头放行','谈判漏判'])assert.ok(receipt.notes.join('').includes(name));
    assert.doesNotMatch(receipt.notes.join(''),/免检/);
    t.campaign=receipt;
    assert.equal(prepareInline(ctx,t,profile,()=>assert.fail('redraw')).campaign,receipt);
});
test('explicit and short reports use the precomputed result and confer no third-party powers on success',()=>{
    for(const record of [{use:1},{checks:[{who:'甲老板',opponent:'方青',goal:'谈判要价',kind:'opposed',mod:19}]}]){
        const {receipt}=inline(scene(),{...record,effects:[['档案','船方调配','优先舱位','甲老板']]},exchange,makeTurn([17,2]));
        assert.deepEqual(receipt.rolls.map(r=>r.success),[true]);
        assert.equal(receipt.counts.used[20],2);
        assert.equal(receipt.changes.length,0);
        assert.doesNotMatch(receipt.notes.join(''),/漏判/);
    }
});
test('an actual deal in prose can be recognized without any plan, an observer is not a contestant',()=>{
    const body='甲老板与方青正在谈判，双方就运费讨价还价。';
    const {receipt}=inline(scene('我在旁听。',''),plan,body);
    assert.deepEqual(receipt.rolls.map(r=>[r.who,r.other]),[['甲老板','方青']]);
    const t=makeTurn();
    const other={checks:[{goal:'辨认笔迹',dc:10,attribute:'感知'}],expected:[false]};
    const after=inline(scene('我试着辨认笔迹。',''),other,body,t).receipt;
    assert.deepEqual(after.rolls.map(r=>r.total),[4,17]);
    assert.equal(after.counts.used[20],3);
    t.dice=[80];
    const full=inline(scene('我试着辨认笔迹。',''),other,body,t).receipt;
    assert.equal(full.counts.used[20],1);
    assert.match(full.notes.join(''),/上限/);
});
test('a mandate applies to a particular decision and actor only',()=>{
    for(const [extra,allowed] of [['',false],['\n权限：码头放行',true],['\n权限：码头放行\n限制：无权指示码头放行',false]]){
        const before=boundaryFor(scene('我看着甲老板和方青谈判。','',extra),1);
        const actual=withNegotiation(before,'甲老板要求码头放行。');
        assert.equal(Boolean(checkBoundary(actual,'码头放行','甲老板')?.hold),!allowed);
        assert.equal(checkBoundary(actual,'码头放行','方青').hold,true);
        assert.equal(checkBoundary(actual,'保证优先舱位','甲老板').hold,true);
    }
});
test('both independent routes defer an offscreen meeting and use no additional API calls',async()=>{
    const ctx=scene(),t=makeTurn();
    let calls=0,i=0;
    ctx.generateRaw=async()=>{calls++;return JSON.stringify(plan);};
    const before=boundaryFor(ctx,1);
    const r=await prepareCampaign(ctx,{judgeRoute:'main'},t,profile,'normal',8192,new AbortController().signal,()=>i++===0?.2:.85);
    assert.equal(calls,1);
    assert.equal(r.rolls.length,0);
    assert.match(narration(r),/若本楼实际写到/);
    assert.equal(confirmCampaign(r,before,'喝茶。').rolls.length,0);
    const c=confirmCampaign(r,before,exchange);
    assert.equal(c.rolls.length,1);
    assert.equal(c.counts.used[20],2);
    assert.equal(c.rolls[0].success,false);
    assert.equal(confirmCampaign(c,before,exchange),c);
    assert.equal(calls,1);
    t.verdict=['本轮无需判定 · 留守。'];
    const f=classicForecast(t,before);
    assert.equal(confirmClassic(t,before,'喝茶。',f),t.verdict);
    assert.equal(confirmClassic(t,before,exchange,f).map(savedCheck).filter(Boolean)[0].die,88);
});
test('an independent judge skipping explicit bargaining cannot turn it into a free agreement',async()=>{
    const ctx=scene('我旁听甲老板与方青谈判，甲老板保证优先舱位。','');
    ctx.generateRaw=async()=>JSON.stringify(plan);
    const r=await prepareCampaign(ctx,{judgeRoute:'main'},makeTurn(),profile,'normal',8192,new AbortController().signal,()=>.5);
    assert.equal(r.rolls.length,1);
    assert.equal(r.rolls[0].other,'方青');
    assert.match(r.notes.join(''),/船方调配/);
    assert.ok(!r.conditional);
});
test('a port scene gives a scoped warning and an eavesdropper keeps their separate check',()=>{
    const ctx=scene();
    ctx.chat.unshift({mes:'有货柜在码头等着。'});
    const {frame,receipt}=inline(ctx,{checks:[{goal:'偷听谈判',dc:15}]});
    assert.match(frame.prompt,/船东调配、码头放行/);
    assert.deepEqual(receipt.rolls.map(r=>r.who),['玩家','甲老板']);
    const planned={checks:[{goal:'能否谈妥',who:'甲老板',opponent:'方青'}]};
    assert.equal(inline(scene(),planned,'只有一封邀请函。').receipt.rolls.length,0);
    assert.equal(inline(scene(),planned).receipt.rolls.length,1);
});
