import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareInline,settleInline,narration} from '../rpg-host.js';
import {describeTurn} from '../rpg-engine.js';

const entries=[
    {content:'姓名：沈舟\n身份：商会代表\n资源：引荐信'},
    {content:'姓名：白羽\n身份：星港守卫\n资源：巡航密钥'},
    {content:'姓名：林峰\n身份：商会会长\n资源：特使令牌',private:true}
];
const first={who:'沈舟',goal:'撤销调查',x:['引荐信','董事会','须多数同意',25]};
const next={who:'白羽',goal:'调动舰队',x:['巡航密钥','星港议会','调兵限制',48]};
const observe={goal:'察觉幕后干预',dc:10,when:1};
const effect={field:'状态',name:'撤销调查',op:'set',value:'已完成',when:1};
const profile={rpgPages:['profile','party','storage'],autoGrowth:false};
function setup(dice=[25,52,1],mes='几周过去了。'){
    const ctx={name1:'小禾',chatId:'demo',characterId:0,characters:[{name:'群像模拟器',data:{character_book:{entries}}}],
        chat:[{mes:'天快亮了。'},{is_user:true,mes}]};
    const t={token:'abcdef1234567890',dice,events:{items:[]},reactions:{items:[]}};
    const f=prepareInline(ctx,t,profile,()=>.5);
    const run=(checks,effects=[],body='天亮了。')=>settleInline(t,f,JSON.stringify({checks,effects}),true,body);
    return {run,f,t,ctx};
}

test('offscreen intervention and its observation are separate conditional checks',()=>{
    const {run,f,t,ctx}=setup();
    assert.match(f.prompt,/NPC自发、幕后、跳时.*先核.*比双方.*先定率再骰.*25,52,1/);
    const a=run([first,observe],[effect],'数天后，董事会撤销了调查。');
    assert.deepEqual(a.rolls.map(r=>r.success),[true,true]);
    assert.deepEqual(a.counts.used,{100:1,20:1});
    assert.ok(a.changes.some(e=>e.name===effect.name));
    assert.doesNotMatch(a.notes.join(''),/漏判/);
    assert.match(describeTurn(a),/引荐信 对 董事会.*d100=25 ≤ 25% · 成功/);
    t.campaign=a;
    assert.equal(prepareInline(ctx,t,profile,()=>assert.fail()).campaign,a);
    assert.doesNotMatch(narration(a,ctx,t),/25,52,1/);
    const b=setup([26,1,1]).run([{...first,success:true},observe],[effect],'董事会撤销了调查。');
    assert.equal(b.rolls[0].success,false);
    assert.ok(b.rolls[1].skipped);
    assert.deepEqual(b.counts.used,{100:1});
    assert.equal(b.changes.length,0);
    assert.match(b.notes.join(''),/按本楼骰点记为失败.*正文待核/);
});
test('omitted actor, borrowed or invented means and absent opposition cannot spend a die',()=>{
    for(const bad of [
        {who:''},{who:null},{who:42},{who:'白羽'},{who:'林峰',x:['特使令牌','董事会','须表决',35]},
        {x:['私人关系','董事会','须表决',25]},{x:['引荐信','沈舟','反对',25]},
        {x:['引荐信','董事会','无',25]},{x:['引荐信','董事会','须表决',100]},
        {x:undefined},{x:null},{kind:'opposed',x:undefined}
    ]){
        const a=setup([48,1]).run([{...first,...bad},next]);
        assert.ok(a.rolls[0].blocked,JSON.stringify(bad));
        assert.equal(a.rolls[1].total,48);
        assert.equal(a.rolls[1].success,true);
        assert.deepEqual(a.counts.used,{100:1});
    }
});
test('observation cannot retroactively authorize an action or launder it into a ledger effect',()=>{
    const {run}=setup();
    const a=run([{...observe,when:undefined},{goal:'辨认笔迹',dc:5}],[{...effect,when:2},['物品','纸张','+1']],'董事会撤销了调查。');
    assert.match(a.rolls[0].blocked,/只判察觉/);
    assert.deepEqual(a.changes.map(e=>e.name),['纸张']);
    assert.match(a.notes.join(''),/漏判/);
    const b=run([first,{...first}],[{...effect,name:'永久指挥权'}]);
    assert.equal(b.changes.length,0);
    assert.match(b.rolls[1].blocked,/不重复/);
    assert.deepEqual(b.counts.used,{100:1});
});
test('a newly obtained channel is conditional, belongs to its owner and cannot depend on a failed check',()=>{
    const lead={who:'沈舟',goal:'争取引荐',dc:10};
    const after={...first,when:1,x:['#1','董事会','须表决',25]};
    const {run}=setup();
    const a=run([lead,after]);
    assert.equal(a.rolls[1].success,true);
    const b=run([{...lead,dc:18},after]);
    assert.ok(b.rolls[1].skipped);
    assert.deepEqual(b.counts.used,{20:1});
    assert.ok(run([{...lead,who:'白羽'},after]).rolls[1].blocked);
    assert.ok(run([{...lead,goal:'取得午餐'},after]).rolls[1].blocked);
});
test('player and NPC share the same authority check and an uneventful time skip spends nothing',()=>{
    const {run,f}=setup([25,8],'我试着调取内部档案。');
    assert.equal(f.preview,undefined);
    assert.ok(run([{...first,who:'玩家'}]).rolls[0].blocked);
    const b=setup().run([],[],'一周过去，照常营业。');
    assert.deepEqual(b.counts.used,{});
    assert.doesNotMatch(b.notes.join(''),/漏判/);
});
test('player persona and prior MVU resources stay actor-bound across a time jump',()=>{
    const {t,ctx}=setup();
    ctx.getCharacterCardFields=()=>({persona:'身份：渡船船长\n可用资源：船只通行证'});
    ctx.chat[0].extra={stat_data:{人物:{莫离:{资源:'采掘许可证'},林峰:{资源:'白手套'}}}};
    const frame=prepareInline(ctx,t,profile,()=>.5);
    ctx.chat.push({mes:'莫离获得巡航密钥。',extra:{stat_data:{人物:{莫离:{资源:'巡航密钥'}}}}});
    const run=(who,proof)=>settleInline(t,frame,JSON.stringify({checks:[
        {goal:'争取通行',who,x:[proof,'关卡守卫','严格盘查',51]}]})).rolls[0];
    assert.equal(run('玩家','船只通行证').success,true);
    assert.equal(run('莫离','采掘许可证').success,true);
    assert.ok(run('莫离','船只通行证').blocked);
    assert.ok(run('林峰','特使令牌').blocked);
    assert.ok(run('莫离','巡航密钥').blocked);
});
test('a regular preview and a new offscreen action share the receipt but not a die',()=>{
    const {t,f}=setup([25,1],'我试着辨认签名。');
    const a=settleInline(t,f,JSON.stringify({use:1,checks:[first]}));
    assert.deepEqual(a.rolls.map(r=>r.total),[11,25]);
    assert.deepEqual(a.counts.used,{20:1,100:1});
});
