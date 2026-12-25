import test from 'node:test';
import assert from 'node:assert/strict';
import {cardMeters,snapshotFor,visibleState} from '../scene-data.js';
import {traitRates,setRate,checkText} from '../trait-check.js';
import {expression,floorExpression,settleTrait} from '../expression.js';
import {personalityList,personalityRecord} from '../personality.js';
import {nativeMeters} from '../rpg-sheets.js';
import {prepareInline,settleInline} from '../rpg-host.js';
import {readRecord} from '../story-turn.js';
import {recoverFloor,recoverable} from '../recover.js';
import {stringHash} from '../reply-audit.js';

test('per-character MVU fallback stays below selected message and chat, never across an explicit clear',()=>{
    const data={角色:{林某:{在场:true,主要性格:'耐心'}}};
    const ctx={characterId:0,characters:[{data:{extensions:{tavern_helper:{variables:{stat_data:data}}}}}],chat:[]};
    assert.equal(cardMeters(ctx,-1).actors.get('林某').traits,'耐心');
    ctx.groupId='room';assert.equal(snapshotFor(ctx).data,null);delete ctx.groupId;
    ctx.chatMetadata={variables:{stat_data:{时间:9}}};
    assert.equal(snapshotFor(ctx).source,'聊天变量');
    ctx.chat=[{variables:[{stat_data:{时间:10}}]},{variables:[{}, {stat_data:{}}],swipe_id:1}];
    assert.equal(snapshotFor(ctx).data,null);
    ctx.chat[1].swipe_id=0;assert.equal(snapshotFor(ctx).data.时间,10);
});

test('worldbook names and explicit aliases replace scenario title without exposing unrelated entries',()=>{
    const ctx=context('我问沈先生，能谈谈吗？');
    ctx.characters[0]={name:'城市模拟器',data:{character_book:{entries:[
        {content:'姓名: 未知\n代称: 沈先生\n性格核心:\n 核心特质: 守信、寡言\n 秘密: 禁止展示'},
        {content:'- 姓名：未知，代称为「青总」\n- 性格：风趣'},
        {content:'姓名：李掌柜\n性格：谨慎',disable:true},
        {content:'姓名：其他角色\n性格：不应显示'}
    ]}}};
    ctx.chat.unshift({mes:'青总走近了。李掌柜不在。',extra:{larrePersonality:{who:'城市模拟器'}}});
    const list=personalityList(ctx);
    assert.deepEqual(list.map(p=>p.who),['沈先生','青总']);
    assert.equal(list[0].book,'守信、寡言');
    assert.equal(expression(ctx,turn,cardMeters(ctx,1),1).who,'沈先生');
});

test('missing separator accepts just the matching token, repairs once and never rerolls',()=>{
    const t=structuredClone(turn),ctx=context('等了一会。'),profile={rpgMode:'plus',rpgPages:['profile']};
    const frame=prepareInline(ctx,t,profile,()=>.5);
    const mes='正文<!--LR'+t.token+' {"skip":"等待","seconds":480,"effects":[["饱食","饱食",43]]} -->尾注';
    assert.equal(readRecord(mes,'0123456789abcdef'),null);
    assert.equal(readRecord(mes,t.token).body,'正文尾注');
    const report={supply:{source:'inline'},token:t.token,reason:'未记账'};
    t.campaignIssue={scope:frame.scope.key,text:frame.text,body:stringHash(mes),base:frame.state.head};
    const reply={mes,swipe_id:0,swipes:[mes],swipe_info:[{extra:{larreDiceReports:{plus:report}}}]};
    ctx.chat.push(reply);
    const dice=JSON.stringify(t.campaignDice);
    reply.mes+='x';assert.equal(recoverable(ctx,t,profile),null);reply.mes=mes;
    const receipt=recoverFloor(ctx,t,profile);
    assert.equal(receipt.seconds,480);assert.equal(receipt.changes[0].value,43);
    assert.equal(reply.swipes[0],'正文尾注');assert.equal(JSON.stringify(t.campaignDice),dice);
    assert.throws(()=>recoverFloor(ctx,t,profile),/不匹配/);
});

const turn={token:'0000000000000009',dice:[7,8],events:{items:[]},reactions:{items:[]}};
test('personality records follow the selected reply and only store changed traits',()=>{
    const ctx=context(),facts=cardMeters(ctx,0);
    const hint=expression(ctx,turn,facts,0);
    const record=personalityRecord(ctx,facts,hint);
    assert.equal(record.traits.original,'寡言');
    const reply={mes:'a',swipe_id:0,extra:{larrePersonality:record},swipe_info:[{extra:{larrePersonality:record}},{}]};
    ctx.chat.push(reply,{is_user:true,mes:'继续'});
    assert.equal(personalityList(structuredClone(ctx))[0].rows[0].cue,hint.hint);
    assert.equal(personalityRecord(ctx,facts,hint).traits,undefined);
    reply.swipe_id=1;
    assert.equal(personalityList(ctx)[0].rows.length,0);
    assert.equal(personalityRecord(ctx,facts,hint).traits.original,'寡言');
    ctx.chat.splice(1);assert.equal(personalityList(ctx)[0].rows.length,0);
});
test('personality view separates card, selected MVU and chat records',()=>{
    const ctx=context();
    ctx.chatMetadata={variables:{stat_data:{角色:{裴照:{在场:true,性格:'谨慎'},沈宴:{在场:true,性格:'直率'},侍卫:{在场:true,性格:'直率'}}}}};
    const list=personalityList(ctx);
    assert.deepEqual(list.map(r=>r.who),['裴照','沈宴']);
    assert.equal(list[0].original,'寡言');assert.equal(list[0].current,'谨慎');
    assert.equal(list[1].current,'直率');assert.equal(list[1].original,'');
});
const context=(mes='我问裴照，你怎么看？')=>({characters:[{name:'裴照',data:{personality:'寡言'}}],characterId:0,chat:[{is_user:true,mes}]});
test('local variation keeps the same roll and skips incidental or absent people',()=>{
    const ctx=context(),facts=cardMeters(ctx,0);
    const cue=expression(ctx,turn,facts,0);
    assert.match(cue.line,/裴照.*寡言/);
    assert.deepEqual(cue,expression(ctx,turn,facts,0));
    assert.ok(cue.line.length<190);
    ctx.chat[0].mes='我问裴照，你喜欢我吗？';
    ctx.characters[0].data.personality='多情';
    assert.match(expression(ctx,turn,facts,0).line,/多情/);
    assert.equal(expression(ctx,{token:'0000000000000046'},facts,0).check.hit,null);
    for(const mes of ['我问店小二，酒多少钱？','我想起裴照，问他过得好吗？','我对裴照出招，你怕吗？','我吃饭。']){
        ctx.chat[0].mes=mes;assert.equal(expression(ctx,turn,facts,0).line,'');
    }
    ctx.chat[0].mes='我问裴照，你在吗？';facts.actors.set('裴照',{present:false,aliases:[]});
    assert.equal(expression(ctx,turn,facts,0).line,'');
});
test('only recurrent explicitly present named supporting characters are eligible',()=>{
    const ctx=context('我问少主，你可愿意？');
    ctx.chatMetadata={variables:{stat_data:{角色:{沈宴:{在场:true,性格:'寡言',别名:['少主']}}}}};
    const facts=cardMeters(ctx,0);
    assert.equal(expression(ctx,turn,facts,0).line,'');
    ctx.chat.push({...ctx.chat[0]},{...ctx.chat[0]});
    assert.match(expression(ctx,turn,facts,2).line,/沈宴/);
});
test('current swipe, older than 12 messages, no stale metadata overwrite, active actor after 200 others',()=>{
    const ctx=context();
    const 角色=Object.fromEntries(Array.from({length:200},(_,i)=>['甲'+i,{在场:false,好感度:32}]));
    角色.裴照={在场:true,好感:[0,'说明'],体能:64};
    ctx.chatMetadata={variables:{stat_data:{角色:{裴照:{好感度:98}}}}};
    ctx.chat.unshift({swipe_id:1,swipe_info:[{}, {extra:{stat_data:{角色}}}]},...Array.from({length:14},()=>({mes:'过场'})));
    const facts=cardMeters(ctx,15);
    assert.equal(facts.meters['角色/裴照/好感度'],0);
    assert.equal(Object.keys(facts.meters).length,2);
    assert.equal(nativeMeters(ctx).get('relationships').at(-1)[2],0);
    const frame=prepareInline(ctx,structuredClone(turn),{rpgPages:['party','profile']},()=>.2);
    assert.match(frame.prompt,/裴照\/好感度/);assert.doesNotMatch(frame.prompt,/甲199/);
    const result=settleInline(turn,frame,JSON.stringify({skip:'对话',effects:[['关系','裴照','+2'],['关系','林三','+1']]}));
    assert.deepEqual(result.changes.map(e=>e.name),['林三']);
    ctx.chat[0].swipe_id=0;
    assert.equal(snapshotFor(ctx).source,'聊天变量');
});
test('only the exact actor and item are protected',()=>{
    const ctx=context();ctx.chatMetadata={variables:{stat_data:{角色:{裴照:{背包:{药:4}}}}}};
    const one={field:'物品',name:'药',who:'裴照'};
    const state={entries:{a:one,b:{...one,who:'玩家'},c:{...one,name:'书'}}};
    assert.deepEqual(Object.keys(visibleState(ctx,state).entries),['b','c']);
    assert.equal(Object.keys(state.entries).length,3);
});

test('worldbook traits use d100 boundaries, chat overrides and floor locks',()=>{
    const ctx=context('我向R老板求饶。');
    ctx.chatMetadata={};
    ctx.characters[0]={name:'城市模拟器',data:{character_book:{entries:[
        {content:'姓名：R老板\n性格：伪善、极度控制欲、施虐狂\n性格阈值：70%'}
    ]}}};
    const facts=cardMeters(ctx,0),t={...turn,token:'0000000000000045'};
    const rates=()=>traitRates(ctx,'R老板',personalityList(ctx)[0]);
    assert.deepEqual(rates().map(r=>r.rate),[70]);
    const h=floorExpression(ctx,t,facts,0);
    assert.equal(h.check.roll,70);assert.equal(h.check.hit,true);
    assert.match(h.line,/伪善、极度控制欲、施虐狂/);
    assert.deepEqual(personalityRecord(ctx,facts,h).check,h.check);
    assert.ok(setRate(ctx,'R老板','主要性格',0));
    assert.equal(rates()[0].rate,0);
    assert.deepEqual(floorExpression(ctx,structuredClone(t),facts,0),h);
    assert.ok(setRate(ctx,'R老板','主要性格',null));
    t.token='0000000000000046';
    const miss=floorExpression(ctx,t,facts,0);
    assert.equal(miss.check.roll,71);assert.equal(miss.check.hit,false);
    assert.match(miss.line,/定70%.*另一合理反应/);
    assert.equal(setRate(ctx,'R老板','主要性格',101),false);
    setRate(ctx,'R老板','主要性格',100);
    assert.equal(traitRates(structuredClone(ctx),'R老板',{book:'施虐'})[0].rate,100);
    assert.equal(traitRates(ctx,'其他人',{book:'施虐：35%'})[0].rate,35);
    assert.equal(traitRates(ctx,'其他人',{}).length,0);
    ctx.chat[0].mes='我向R老板问好。';
    assert.match(expression(ctx,t,facts,0).line,/日常跳过/);
    ctx.chat.push({mes:'R老板看向你。'},{is_user:true,mes:'我向他求饶。'});
    assert.equal(expression(ctx,t,facts,2).check.name,'主要性格');
    ctx.characters[0].data.character_book.entries.push({content:'姓名：沈先生\n性格：善良'});
    ctx.chat[1].mes='R老板和沈先生看向你。';
    assert.equal(expression(ctx,t,facts,2).line,'');
    assert.deepEqual(t.dice,[7,8]);
});
test('freeform primary personality remains intact and ignores legacy classes',()=>{
    const ctx=context('裴照，我把东西放这里了。');
    const phrase='平时嘴硬，真遇事却会护短';
    ctx.characters[0].data.personality='';
    ctx.characters[0].data.description='主要性格：'+phrase;
    ctx.chatMetadata={larreTraitRates:{'["裴照","寡言"]':0}};
    const hint=expression(ctx,turn,cardMeters(ctx,0),0);
    assert.ok(hint.line.includes(phrase));assert.equal(hint.check.rate,null);
    ctx.chatMetadata.variables={stat_data:{角色:{裴照:{主要性格:'逢雨才肯赴约'}}}};
    assert.match(expression(ctx,turn,cardMeters(ctx,0),0).line,/逢雨才肯赴约/);
    assert.equal(traitRates(ctx,'裴照',personalityList(ctx)[0]).length,1);
});
test('adaptive receipts preserve accounting, no universal threshold or invented outcome',()=>{
    const ctx=context(),facts=cardMeters(ctx,0);
    for(const [value,hit] of [['10',true],['9',false],['X',null],['123',null],['',null]]){
        const t=structuredClone(turn),h=floorExpression(ctx,t,facts,0);
        assert.equal(h.check.rate,null);
        const row=personalityRecord(ctx,facts,h);
        const stamp='<!--LR-'+t.token+' test -->';
        const mes='正文'+(value?'<!--LP-'+t.token+' '+value+' -->':'')+stamp;
        const msg={mes,swipes:[mes],extra:{display_text:mes}};
        settleTrait(msg,{turn:t,personality:row,log(){}});
        assert.equal(row.check.hit,hit);
        assert.equal(msg.mes,'正文'+stamp);assert.equal(msg.swipes[0],msg.mes);
        assert.equal(readRecord(msg.mes,t.token).record,'test');
        if(value==='X')assert.equal(row.check.skip,true);
        else if(hit===null)assert.equal(row.check.missing,true);
        else assert.equal(expression(ctx,t,facts,0).check.rate,+value);
    }
    for(const [book,rate] of [['慢热',null],['寡言35％',35],['寡言85%',85],['寡言0%',0],['寡言100%',100],['寡言80%、偶尔健谈20%',null],['如果生气则沉默90%',null]]){
        assert.equal(traitRates(ctx,'裴照',{book,current:'克制'})[0].rate,rate);
    }
});

test('implicit interaction selects only the participating worldbook actor, preserving the ledger',()=>{
    const ctx=context('我摇摇头。');
    ctx.characters[0]={name:'城市模拟器',data:{character_book:{entries:[
        {content:'姓名：R老板\n性格：谨慎'}, {content:'姓名：沈先生\n性格：沉默'}
    ]}}};
    ctx.chat.unshift({mes:'<content>他递过来一张纸。</content><status_panel>[R老板态度|平静][沈先生态度|平静]</status_panel>'});
    const facts=cardMeters(ctx,1);
    for(const v of ['1:10','2:9','X','4:99','']){
        const t=structuredClone(turn),h=floorExpression(ctx,t,facts,1);
        assert.equal(h.options.length,2);
        const p={turn:t,personality:null,log(){}};
        const msg={mes:'正文'+(v?'<!--LP-'+t.token+' '+v+' -->':'')+'<!--LR-'+t.token+' test -->'};
        settleTrait(msg,p);
        assert.equal(readRecord(msg.mes,t.token).body,'正文');
        if(v==='1:10'||v==='2:9'){
            const who=v==='1:10'?'R老板':'沈先生';
            assert.equal(p.personality.who,who);
            assert.equal(p.personality.check.hit,v==='1:10');
            assert.equal(floorExpression(ctx,t,facts,1).who,who);
            ctx.chat.push({mes:'正文',extra:{larrePersonality:p.personality}});
            assert.deepEqual(personalityList(ctx).filter(a=>a.rows.length).map(a=>a.who),[who]);
            ctx.chat.pop();
        }else{
            assert.equal(p.personality,null);
            assert.match(t.traitDecision.status,v==='X'?/无需/:/无法核对/);
        }
    }
    facts.actors.set('R老板',{present:false});
    assert.deepEqual(expression(ctx,turn,facts,1).options.map(o=>o.who),['沈先生']);
});

test('decisions follow active swipe and actor, persist through skips, expire on closure',()=>{
    const ctx=context(), prior='暂时放任暗中观察';
    function run(value){
        const index=ctx.chat.length-1,t=structuredClone(turn),facts=cardMeters(ctx,index);
        const h=floorExpression(ctx,t,facts,index);
        const p={turn:t,personality:personalityRecord(ctx,facts,h),log(){}};
        const msg={name:'裴照',mes:'正文<!--LP-'+t.token+' '+value+'-->'};
        settleTrait(msg,p);
        assert.equal(msg.mes,'正文');
        msg.extra={larrePersonality:p.personality};
        ctx.chat.push(msg);
        return {h,msg,t};
    }
    const {msg,t}=run('9|'+prior);
    assert.equal(msg.extra.larrePersonality.check.hit,false);
    assert.ok(expression(ctx,t,cardMeters(ctx,0),0).line.includes(prior));
    msg.swipe_info=[{extra:msg.extra},{extra:{larrePersonality:{who:'裴照',intent:'直接询问'}}}];
    msg.swipe_id=1;
    ctx.chat.push({is_user:true,mes:'我问裴照，接下来呢？'});
    const view=()=>expression(ctx,turn,cardMeters(ctx,2),2).line;
    assert.match(view(),/直接询问/);assert.ok(!view().includes(prior));
    msg.swipe_id=0;assert.ok(view().includes(prior));
    for(let i=0;i<14;i++){
        const {h}=run('X');
        assert.ok(h.line.includes(prior));assert.ok(h.line.length<220);
        ctx.chat.push({is_user:true,mes:'我点点头。'});
    }
    assert.ok(run('35|改为直接谈判').h.line.includes(prior));
    ctx.chat.push({is_user:true,mes:'裴照，谈完了。'});
    assert.match(run('E').h.line,/改为直接谈判/);
    ctx.chat.push({is_user:true,mes:'裴照，明天见。'});
    assert.doesNotMatch(run('X').h.line,/未完/);
});
test('multi-person choice locks a single short decision and ignores other characters',()=>{
    const ctx=context('我摇头。');
    ctx.characters[0]={name:'城市模拟器',data:{character_book:{entries:[
        {content:'姓名：甲某\n性格：谨慎'}, {content:'姓名：乙某\n性格：沉默'}
    ]}}};
    const panel='<status_panel>甲某 乙某</status_panel>';
    ctx.chat.unshift({mes:panel});
    const t=structuredClone(turn),h=floorExpression(ctx,t,cardMeters(ctx,1),1);
    const p={turn:t,personality:null,log(){}};
    const msg={mes:panel+'<!--LP-'+t.token+' 2:50|先观察-->'};
    settleTrait(msg,p);
    assert.equal(p.personality.who,'乙某');
    ctx.chat.push({...msg,extra:{larrePersonality:p.personality}},{is_user:true,mes:'我想了想。'});
    assert.match(expression(ctx,turn,cardMeters(ctx,3),3).line,/乙某「沉默」〔未完：先观察〕/);
    ctx.chat[3].mes='我问甲某。';
    assert.doesNotMatch(expression(ctx,turn,cardMeters(ctx,3),3).line,/先观察/);
    ctx.chat.splice(2,1);
    assert.doesNotMatch(expression(ctx,turn,cardMeters(ctx,2),2).line,/先观察/);
});

test('separate named trait, selected action and visible evidence without leaking hidden text',()=>{
    const ctx=context('我请裴照决定。');
    ctx.characters[0].data.personality='伪善、极度控制欲、施虐狂';
    for(const [word,quote,expected] of [['施虐狂','他见人窘迫反而笑了',true],['伪善','只有准备稿有',false],['施虐狂','藏在状态栏',false],['不存在的特质','他见人窘迫反而笑了',false],['','',false]]){
        const t=structuredClone(turn),facts=cardMeters(ctx,0);
        const h=floorExpression(ctx,t,facts,0);
        const p={turn:t,personality:personalityRecord(ctx,facts,h),log(){}};
        const msg={mes:'<story_prep>只有准备稿有</story_prep><content>他见人窘迫反而笑了。</content><status_panel>藏在状态栏</status_panel><!--LP-'+t.token+' 65|继续调查|'+word+'|'+quote+'--><!--LR-'+t.token+' test -->'};
        settleTrait(msg,p);
        assert.equal(Boolean(p.personality.quote),expected);
        assert.equal(p.personality.intent,'继续调查');
        assert.equal(readRecord(msg.mes,t.token).record,'test');
        if(word==='施虐狂'){
            assert.match(checkText(p.personality.check),/施虐狂.*骰点命中/);
            assert.match(expression(ctx,t,facts,0).line,/施虐狂/);
            assert.doesNotMatch(expression(ctx,t,facts,0).line,/伪善/);
        }
        if(!word||word==='不存在的特质')assert.doesNotMatch(checkText(p.personality.check),/命中/);
    }
});
