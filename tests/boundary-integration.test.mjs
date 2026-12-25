import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareInline, settleInline, prepareCampaign} from '../rpg-host.js';

function scene(mes, permission=''){
    const entries=[
        {constant:true,content:'姓名：R老板\n身份：地下赌场老板'+permission},
        {constant:true,content:'姓名：G老板\n身份：咖啡店经营者'}
    ];
    return {name1:'小禾',characterId:0,characters:[{name:'城市模拟器',data:{character_book:{entries}}}],
        chatMetadata:{},chat:[{is_user:true,mes}]};
}

async function play(route,ctx,plan,faces){
    const turn={token:'0123456789abcdef',dice:[7,8],events:{items:[]},reactions:{items:[]}};
    const profile={rpgMode:'plus'};
    let i=0;
    const random=()=>((faces[i++]??10)-0.5)/20;
    const answer=JSON.stringify(plan);
    if(route==='inline'){
        ctx.generateRaw=()=>assert.fail('inline settlement must not request a judge');
        return settleInline(turn,prepareInline(ctx,turn,profile,random),answer,true);
    }
    let calls=0;
    ctx.generateRaw=async()=>{calls++;return answer;};
    const receipt=await prepareCampaign(ctx,{judgeRoute:'main'},turn,profile,'normal',8192,new AbortController().signal,random);
    assert.equal(calls,1);
    return receipt;
}

for(const route of ['inline','judge']){
    test(route+' uses the other NPC’s own die to resist pressure',async()=>{
        const checks=[{who:'R老板',opponent:'G老板',kind:'opposed',goal:'威胁G老板',attribute:'威慑',opponentAttribute:'意志'}];
        for(const other of [18,5]){
            const r=await play(route,scene('R老板威胁G老板。'),{checks},[12,other]);
            assert.equal(r.rolls[0].who,'R老板');
            assert.equal(r.rolls[0].kind,'opposed');
            assert.equal(r.counts.used[20],2);
            assert.equal(r.rolls[0].success,other<12);
        }
    });

    test(route+' cannot establish authority with a self-reported basis, natural 20 or unconditional effect',async()=>{
        const checks=[{who:'R老板',goal:'调动海关',dc:1,basis:'R老板有权调动海关'}];
        const effects=[{who:'R老板',field:'档案',name:'权限',op:'note',value:'调动海关',reason:'行动成功'}];
        const r=await play(route,scene('R老板直接调动海关。'),{checks,effects},[20]);
        assert.equal(r.rolls[0].skipped,true);
        assert.equal(r.counts.success,0);
        assert.equal(r.counts.used[20]??0,0);
        assert.ok(!r.changes.some(e=>e.who==='R老板' && e.name==='权限'));
    });

    test(route+' accepts explicit matching authority and leaves ordinary checks alone',async()=>{
        const grant=scene('R老板直接调动海关。','\n权限：调动海关');
        const authorized=await play(route,grant,{checks:[{who:'R老板',goal:'调动海关',dc:10}]},[15]);
        assert.equal(authorized.rolls[0].success,true);
        assert.equal(authorized.counts.used[20],1);
        const ordinary=await play(route,scene('我试着辨认签名。'),{checks:[{goal:'辨认签名',dc:12,attribute:'感知'}]},[13]);
        assert.equal(ordinary.rolls[0].success,true);
        assert.equal(ordinary.counts.used[20],1);
    });
}
