import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectReply,inspectVerdict,readRecord,storyPool,storyPrompt,judgePrompt} from '../story-turn.js';
import {houseRules,validScale} from '../house-rules.js';
import {applyDefaultScheme,applyScheme,removeScheme,storeScheme} from '../rule-manager.js';
import {restoreRules,stageRules} from '../rule-recovery.js';
import {checkpoint,undoRules} from '../rule-manager.js';

test('pending rule edits survive immediate refresh and stay isolated by account and chat',t=>{
    const data=new Map();
    const original=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
    Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{
        getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)
    }});
    t.after(()=>{if(original)Object.defineProperty(globalThis,'sessionStorage',original);else delete globalThis.sessionStorage;});
    const key='char:a:chat',cfg={ruleStorageId:'a',chatProfiles:{[key]:{activePreset:'balanced',events:[],reactions:[],dossier:'private'}}};
    const before=structuredClone(cfg),p=cfg.chatProfiles[key];
    checkpoint(p);
    p.houseRules=houseRules({odds:[98,88,50,29,6],dc:[1,2,3,4,5],guidance:{general:'通用'},note:'约定'});
    p.events=[{name:'事件',weight:44}];p.reactions=[{name:'反应',weight:13}];
    storeScheme(cfg,'甲',p,p.houseRules);stageRules(cfg,key);
    cfg.chatProfiles['group:b:c']={events:[],reactions:[],rpgPages:['profile','storage','party']};stageRules(cfg,'group:b:c');
    assert.doesNotMatch([...data.values()].join(''),/private/);
    assert.equal(restoreRules({...before,ruleStorageId:'b'}),false);
    assert.equal(restoreRules(before),true);
    assert.deepEqual(before.chatProfiles,cfg.chatProfiles);
    assert.deepEqual(before.ruleSchemes,cfg.ruleSchemes);
    assert.equal(restoreRules(before),false);
    assert.ok(undoRules(p));assert.equal(p.events.length,0);
    assert.ok(undoRules(p));assert.equal(p.events[0].weight,44);
    assert.equal(p.dossier,'private');assert.equal(p.houseRules.note,'约定');
});
import {prepareInline,prepareCampaign,settleInline} from '../rpg-host.js';
import {describeTurn} from '../rpg-engine.js';
import {pages} from '../rpg-sheets.js';
import {reportPoolText,reportText} from '../dice-report.js';
import {readPlan} from '../rpg-input.js';

const rows=[{name:'延续',id:'a',enabled:true,weight:50},{name:'变化',id:'b',enabled:true,weight:10}];
const floor=()=>({token:'1234567890abcdef',die:68,dice:[68,65,52,55,51,79,57,100,25,71],
    events:storyPool(rows,'E',()=>.4),reactions:storyPool(rows,'N',()=>.4)});
const scene=mes=>({chat:[{is_user:true,mes}]});
const all={rpgPages:pages.map(([key])=>key)};
const reply=record=>inspectReply(floor(),{mes:'正文。'},{record,body:'正文。'},'normal');

test('classic compact conditions and old floor receipts recover missing labels without inventing goals',()=>{
    const turn=floor();
    const output=reply('行|容易|中性|成');
    assert.match(output.verdict[0],/本楼第1项检定.*68 ≤ 70，成功/);
    assert.match(output.notes.join(''),/未给目标名/);
    const main='行|辨别签名|容易|中性；战|抢球／有先手|一般|优势|中性|1';
    const result=reply(main).verdict;
    assert.match(result[0],/辨别签名.*68 ≤ 70，成功/);
    assert.match(result[1],/抢球.*65 ≤ 65，成功/);
    assert.deepEqual(inspectVerdict(turn,main,true).verdict,result);
    assert.match(storyPrompt({...turn,verdict:result}),/抢球 65\/65 成功/);
    assert.doesNotMatch(storyPrompt(turn),/裁定行/);
    assert.doesNotMatch(judgePrompt(turn),/d100=|68,65/);
    for(const bad of ['行|容易|中性|败','行|侦察|容易|中性|败','行|容易|中性|阈值75，成功','行|容易|中性|d100=65≤70，成功','行|容易|中性|擅自放行'])
        assert.equal(reply(bad).verdict,null,bad);
});

test('classic accepts equivalent notation and isolates the optional weighted draw',()=>{
    const review=reply('裁定行：行|一般|临场不利|败|验票；略|无其他选择；事|0|1|转场');
    assert.match(review.verdict[0],/35%，68 > 35/);
    assert.equal(review.verdict.length,2);
    assert.match(reply('行|困难|临场不利-15|败|看清路牌').verdict[0],/15%/);
    assert.equal(reply('行|困难|临场不利-5|败|看清路牌').verdict,null);
    assert.match(reply('人|0|等待答复').verdict[0],/延续/);
    const corrected=reply('行|验票|容易|中性；事|0|E2|转场');
    assert.match(corrected.notes.join(''),/选中编号不符.*重算/);
    assert.match(corrected.verdict[1],/延续/);
    assert.equal(reply('裁定行').verdict,null);
    assert.equal(reply('行|容易|中性|成；行|困难|中性|成').verdict,null);
});

test('a padded comment must still belong to the current floor, and duplicate results never win',()=>{
    const turn=floor(),marker='<!-- LR-'+turn.token+' 行|找钥匙|一般|中性 -->';
    assert.equal(readRecord(marker,'other'),null);
    assert.equal(readRecord('正文。'+marker,turn.token).body,'正文。');
    const msg={mes:marker+'正文。'+marker};
    assert.match(inspectReply(turn,msg,readRecord(msg.mes,turn.token),'normal').problem,/多条/);
});

test('a short RPG check needs no page, module, actor, basis, effects or parallel expected array',()=>{
    for(const profile of [{},all,{rpgPages:['storage','skills']}]) {
        const ctx=scene('我试着辨认签名。'),turn=floor();
        const frame=prepareInline(ctx,turn,profile,()=>.7);
        assert.equal(frame.preview.total,15);
        assert.match(frame.prompt,/预判.*成功/);
        assert.ok(frame.prompt.length<800);
        assert.doesNotMatch(frame.prompt,/expected|checks":\[\]|d6=|d100=|opponentMod/);
        assert.deepEqual(Object.keys(frame.dice),['20']);
        assert.equal(frame.dice[20].length,30);
        const one=settleInline(turn,frame,'{"use":1}');
        assert.equal(one.counts.success,1);
        assert.equal(one.rolls[0].name,'辨认签名');
        assert.deepEqual(one.rolls[0].dice,[15]);
        assert.equal(settleInline(turn,frame,'{"goal":"读懂字迹","dc":"困难"}').counts.failure,1);
        assert.equal(settleInline(turn,frame,'{"checks":[{"goal":"认签名","dc":"ＤＣ１５"}]}').counts.success,1);
        assert.throws(()=>settleInline(turn,frame,'{"checks":[],"seconds":1200}'),/未锁定空结果/);
        assert.throws(()=>settleInline(turn,frame,'{"use":1,"checks":[]}'),/单独确认/);
        assert.throws(()=>settleInline(turn,frame,'{"use":1,"expected":[false]}',true),/核对不符/);
        assert.throws(()=>settleInline(turn,frame,'{"goal":"签名","dc":15,"success":false}',true),/核对不符/);
    }
});

test('a greeting, time-only response and explicit waiver are separate, transparent zero-die outcomes',()=>{
    const turn=floor(),frame=prepareInline(scene('晚上好。'),turn,{},()=>.2);
    assert.equal(frame.preview,undefined);
    assert.throws(()=>settleInline(turn,frame,'{"use":1}'),/无法沿用/);
    assert.throws(()=>settleInline(turn,frame,'{}'),/缺少/);
    const idle=settleInline(turn,frame,'{"skip":"打招呼"}');
    assert.deepEqual(idle.counts.used,{});
    assert.match(describeTurn(idle),/免检.*打招呼/);
    assert.match(describeTurn(settleInline(turn,frame,'{"checks":[],"seconds":1200}')),/仅记录时间.*1200/s);
    assert.throws(()=>readPlan({skip:'没检定',checks:[{}]},frame.scope),/同时/);
    assert.throws(()=>readPlan({skip:'没检定',goal:'开门',dc:10},frame.scope),/同时/);
});

test('public actor data and user-defined d20 values apply without exposing another actor or rerolling',()=>{
    const turn=floor(),ctx=scene('我试着辨认签名。');
    ctx.name1='甲';ctx.chatMetadata={variables:{stat_data:{甲:{属性:{感知:14}},乙:{属性:{感知:60}}}}};
    turn.houseRules={dc:[3,6,9,12,15],difficulty:1,guidance:{general:'关注手写痕迹',home:'未触发的规则'}};
    const f=prepareInline(ctx,turn,{},()=>.35);
    assert.equal(f.preview.total,10);assert.equal(f.preview.dc,10);
    assert.match(f.prompt,/关注手写痕迹/);
    assert.doesNotMatch(f.prompt,/未触发的规则|"乙"/);
    const r=settleInline(turn,f,'{"use":1}');
    assert.equal(r.rolls[0].who,'甲');assert.equal(r.rolls[0].success,true);
    turn.campaign=r;
    assert.equal(prepareInline(ctx,turn,{},()=>assert.fail('rerolled')).campaign,r);
});

test('incomplete ledger cannot partially mutate state or hide a verified roll',()=>{
    const turn=floor(),f=prepareInline(scene('我收下一张车票'),turn,all,()=>.5);
    const plan={checks:[{goal:'认票',dc:10}],effects:[{field:'物品',name:'车票',op:'add',value:1},
        {field:'物品',name:'车票',op:'add',value:'两三张'}],seconds:5};
    const safe=settleInline(turn,f,JSON.stringify(plan),true);
    assert.match(safe.ledgerIssue,/第2条账本变更.*车票/);
    assert.equal(safe.seconds,0);assert.deepEqual(safe.changes,[]);assert.equal(safe.counts.success,1);
    const clock=settleInline(turn,f,'{"goal":"认票","dc":10,"seconds":-1}',true);
    assert.match(clock.ledgerIssue,/seconds/);assert.equal(clock.counts.success,1);
    plan.checks[0].dc=900;
    assert.throws(()=>settleInline(turn,f,JSON.stringify(plan),true),/第1项检定.*难度.*900/);
    plan.checks[0].dc=10;plan.expected=[false];
    assert.throws(()=>settleInline(turn,f,JSON.stringify(plan),true),/核对不符/);
});

test('scene-specific prompts, opposing dice and extra local saves match actual supply',()=>{
    const turn=floor();turn.houseRules={natural:false,guidance:{contest:'双方各自判强弱'}};
    const f=prepareInline(scene('我试图挣脱阻拦，躲入人群。'),turn,{},()=>.99);
    assert.match(f.prompt,/双方各自判强弱/);assert.match(f.prompt,/opponentMod/);
    assert.doesNotMatch(f.prompt,/首项预判/);
    const r=settleInline(turn,f,'{"checks":[{"goal":"挣脱","opponentMod":0},{"goal":"躲开","dc":20,"when":1}]}');
    assert.equal(r.counts.failure,1);assert.equal(r.counts.skipped,1);assert.equal(r.counts.used[20],2);
    const p=settleInline(turn,f,'{"effects":[{"field":"压力","name":"压力","value":50,"op":"set"}]}');
    const report={supply:{confirmed:true,source:'inline',pool:{20:30}},counts:p.counts};
    assert.match(reportText(report),/实际用骰 2 颗.*本机追加 1 颗.*未用 29/);
    assert.match(reportPoolText(report),/d6.*本机追加 1/);
    assert.doesNotMatch(reportPoolText(report),/余 -/);
});

test('independent judge uses the short plan without seeing dice and consumes just one request',async()=>{
    let calls=0;
    const turn=floor(),ctx=scene('我试着说服店主。');
    turn.houseRules={guidance:{general:'新手规则',social:'关注双方利益'}};
    ctx.generateRaw=async ({prompt})=>{
        calls++;
        assert.match(prompt[0].content,/新手规则/);assert.match(prompt[0].content,/关注双方利益/);
        assert.doesNotMatch(JSON.stringify(prompt),/d20=|68,65|<!--LR-|expected/);
        return '{"checks":[{"goal":"争取优惠","dc":"容易"}]}';
    };
    const judge=()=>prepareCampaign(ctx,{judgeRoute:'main'},turn,all,'normal',8000,new AbortController().signal,()=>.8);
    turn.campaign=await judge();
    assert.equal(turn.campaign.counts.success,1);assert.equal(await judge(),turn.campaign);assert.equal(calls,1);
});

test('named schemes preserve isolated snapshots and never copy chat, dossier or API data',()=>{
    const cfg={},a={events:rows,reactions:rows,rpgJudge:true,judgeAddress:'private',larrePlayerDossier:{private:true},chat:'private'};
    const rules=houseRules({odds:[95,80,60,40,20],guidance:{general:'原说明'},note:'约定'});
    const scheme=storeScheme(cfg,'方案甲',a,rules);
    assert.throws(()=>storeScheme(cfg,'方案甲',a,rules),/重复/);
    assert.doesNotMatch(JSON.stringify(scheme),/private|rpgJudge|larrePlayerDossier/);
    cfg.defaultRuleScheme='方案甲';
    const b={},c={};applyScheme(b,scheme);applyDefaultScheme(cfg,c);
    b.houseRules.guidance.general='本局改变';b.events[0].weight=99;
    assert.equal(c.events[0].weight,50);assert.equal(c.houseRules.guidance.general,'原说明');
    const turn={...floor(),houseRules:houseRules(c.houseRules)};
    const updated=storeScheme(cfg,'方案乙',b,b.houseRules,'方案甲');
    assert.equal(cfg.defaultRuleScheme,'方案乙');
    applyScheme(c,updated);assert.equal(c.events[0].weight,99);assert.equal(turn.houseRules.guidance.general,'原说明');
    assert.match(inspectVerdict(turn,'行|检查|一般|中性').verdict[0],/阈值 60%/);
    removeScheme(cfg,'方案乙');
    assert.equal(cfg.defaultRuleScheme,undefined);assert.equal(c.houseRules.guidance.general,'本局改变');
    assert.ok(!validScale([1,5,3,2,1],'odds'));assert.ok(!validScale([2,2,3,4,5],'dc'));
});
