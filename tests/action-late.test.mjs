import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {prepareCampaign,narration,settleAddedActions} from '../rpg-host.js';
import {rpgScene} from '../rpg-scene.js';

const first={who:'江屿',goal:'查阅封存账册',x:['巡查员','商会','保管人监督',40]};
const second={who:'林青',goal:'暂停调查',x:['商会顾问','稽核部','独立审查',25]};
function fixture(){
    const turn={token:'0123456789abcdef',die:12,dice:[12,83,37],events:{items:[],order:[]},reactions:{items:[],order:[]}};
    const entries=[{constant:true,content:'姓名：江屿\n身份：巡查员'},{constant:true,content:'姓名：林青\n身份：商会顾问'}];
    const profile={rpgMode:'plus',rpgJudge:true,rpgPages:['profile','storage']},calls=[];
    const ctx={name1:'小禾',characterId:0,characters:[{name:'港口模拟器',data:{character_book:{entries}}}],
        chatMetadata:{},chat:[{is_user:true,mes:'几天过去，我在海边散步。',extra:{larreDiceFloorV2:turn}}],
        generateRaw:async request=>{
            calls.push(request);
            return JSON.stringify({checks:[first],seconds:90,effects:[['物品','纸条','+1']]});
        }};
    return {ctx,turn,profile,calls};
}
async function setup(){
    const {ctx,turn,profile,calls}=fixture();
    const judge=type=>prepareCampaign(ctx,{judgeRoute:'main'},turn,profile,type,8192,new AbortController().signal,()=>assert.fail('unexpected draw'));
    const receipt=turn.campaign=await judge('normal');
    const boundary=rpgScene(ctx,0,ctx.name1);
    return {ctx,turn,profile,receipt,boundary,judge,calls};
}

test('the selected reply merges a late action into the existing LR and protects it on continue',async t=>{
    const {ctx,turn,profile,calls}=fixture();
    const events=new EventEmitter(),key='char:port.png:port';
    const cfg={judgeRoute:'main',chatProfiles:{[key]:{...profile,events:[],reactions:[]}},enabledChats:{[key]:true}};
    ctx.characters[0].avatar='port.png';
    Object.assign(ctx,{chatId:'port',mainApi:'textgenerationwebui',eventSource:events,
        extensionSettings:{larre_winmiu_v1:cfg},saveSettingsDebounced(){},setExtensionPrompt(k,v){this.slot=v;},
        eventTypes:{MESSAGE_RECEIVED:'rx',GENERATION_ENDED:'end'}});
    globalThis.document=Object.assign(new EventTarget(),{readyState:'loading',scripts:[]});
    globalThis.SillyTavern={getContext:()=>ctx};
    t.after(()=>{delete globalThis.document;delete globalThis.SillyTavern;delete globalThis.LarreDiceIndependentInterceptor;});
    (await import('../index.js?action-late')).onActivate();
    for(const type of ['normal','continue']){
        await globalThis.LarreDiceIndependentInterceptor(structuredClone(ctx.chat),8192,()=>assert.fail('aborted '+type),type);
        assert.equal(calls.length,1);
        assert.equal(ctx.slot.split('<!--LR-').length,2);
        if(type==='normal')assert.match(ctx.slot,/83,37/);
        else assert.doesNotMatch(ctx.slot,/83,37/);
        const check=type==='normal'?second:{...second,x:[...second.x.slice(0,3),99]};
        const body=type==='normal'?'林青提出的暂停申请遭到拒绝。':ctx.chat[1].mes+'审查继续。';
        const msg=ctx.chat[1]??={extra:{}};
        msg.mes=body+'<!--LR-'+turn.token+' '+JSON.stringify({checks:[check],p:0,clock:'17:30'})+' -->';
        events.emit('rx',1,type);events.emit('end');
        assert.equal(msg.mes,body);
        assert.equal(msg.extra.larreCampaignReceipt.clock,'17:30');
        assert.equal(msg.extra.larreCampaignReceipt.id,turn.campaign.id);
        assert.equal(msg.extra.larreDiceReports.plus.counts.used[100],2);
        assert.deepEqual(turn.campaign.rolls.map(r=>[r.total,r.success]),[[12,true],[83,false]]);
    }
});

test('independent action judge and narrator use consecutive percentile dice without a second judge call',async()=>{
    const {ctx,turn,profile,receipt,boundary,judge,calls}=await setup();
    assert.equal(calls.length,1);
    assert.equal(receipt.rolls.length,1);
    assert.deepEqual(receipt.rolls[0].dice,[12]);
    assert.equal(receipt.rolls[0].success,true);
    assert.equal(receipt.actionSlots,2);
    const prompt=narration(receipt,ctx,turn);
    assert.match(prompt,/83,37/);
    assert.doesNotMatch(prompt,/12,83/);
    const original=structuredClone(receipt);
    const result=settleAddedActions(ctx,turn,profile,receipt,boundary,{checks:[second],seconds:3600,effects:[['物品','后添物品','+1']]});
    assert.deepEqual(result.rolls[0],original.rolls[0]);
    assert.equal(result.rolls.length,2);
    assert.equal(result.rolls[1].who,'林青');
    assert.deepEqual(result.rolls[1].dice,[83]);
    assert.equal(result.rolls[1].dc,25);
    assert.equal(result.rolls[1].success,false);
    assert.equal(result.counts.used[100],2);
    assert.equal(result.counts.success,1);
    assert.equal(result.counts.failure,1);
    assert.equal(result.seconds,90);
    assert.deepEqual(result.changes,original.changes);
    assert.notEqual(result.id,original.id);
    turn.campaign=result;
    for(const type of ['continue','regenerate']){
        const prior=structuredClone(result);
        const repeated=await judge(type);
        assert.deepEqual(repeated,prior);
        assert.doesNotMatch(narration(repeated,ctx,turn),/83,37/);
        const conflicting=settleAddedActions(ctx,turn,profile,repeated,boundary,{checks:[{...second,x:[...second.x.slice(0,3),99]}]});
        assert.deepEqual(conflicting.rolls,prior.rolls);
        assert.deepEqual(conflicting.counts,prior.counts);
    }
    assert.equal(calls.length,1);
    assert.deepEqual(turn.dice,[12,83,37]);
});

test('missing or malformed late checks cannot erase a completed action or reset time and inventory',async()=>{
    for(const written of [{},{p:0,clock:'19:30'},{checks:{goal:'暂停调查'}},{checks:[null]},{checks:[{...second,x:['商会顾问','稽核部','独立审查',111]}]}]){
        const {ctx,turn,profile,receipt,boundary,calls}=await setup();
        const prior=structuredClone(receipt);
        const result=settleAddedActions(ctx,turn,profile,receipt,boundary,written);
        assert.deepEqual(result.rolls[0],prior.rolls[0]);
        assert.equal(result.rolls.filter(r=>!r.skipped).length,1);
        assert.equal(result.counts.used[100],1);
        assert.equal(result.counts.success,1);
        assert.equal(result.seconds,prior.seconds);
        assert.deepEqual(result.changes,prior.changes);
        assert.equal(calls.length,1);
    }
});
