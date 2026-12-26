import test from 'node:test';
import assert from 'node:assert/strict';
import {cardMeters} from '../scene-data.js';
import {rpgExpression,settleRpgTrait,traitAuditTerms} from '../rpg-traits.js';
import {personalityList,rpgTraitView,evaluationHistory} from '../personality.js';
import {EventEmitter} from 'node:events';
import {stringHash} from '../reply-audit.js';

const token='f011112233445566';
const nobody=()=>assert.fail('unexpected character draw');
const actor={content:'姓名：方宁\n称呼：掌柜夫人\n性格：内敛30%、灵活、乐观'};
const second={content:'姓名：周越\n性格：寡言88%'};
const roster='<status_panel>当前互动人物列表\n[方宁|在场]\n[周越|在场]</status_panel>';
function scene(line,prev='',entries=[actor]){
    return {chatId:'test',characterId:0,characters:[{name:'船队模拟器',data:{character_book:{entries}}}],
        chat:[{mes:'<content>'+prev+'</content>'+roster},{is_user:true,mes:line,extra:{larreDiceFloorV2:{token}}}]};
}
function run(ctx,draw=()=>.2){
    const i=ctx.chat.length-1;
    return rpgExpression(ctx,ctx.chat[i].extra.larreDiceFloorV2,cardMeters(ctx,i),i,{},draw);
}
test('looking at an object cannot redirect dialogue; one eligible actor out of two responds only when informed',()=>{
    const prev='方宁在前舱看图纸。周越把钥匙交到你的手里，转身离开了。';
    for(const line of ['我垂下眼，看着灯说道“为什么要走”','我扶着栏杆，望着桌上的怀表轻声问道：「究竟发生了什么？」',
        '我凝视那张地图，开口问道：为何还要绕道','“怎么又改期了”','我盯着窗户，低声道：“我不接受。”']){
        const c=scene(line,prev),floor=c.chat[1].extra.larreDiceFloorV2;
        floor.rpgTraitSkip={token,signature:stringHash(line),reason:'旧版跳过'};
        let n=0;
        const h=run(c,()=>{n++;return .6;});
        assert.equal(h.who,'方宁',line);assert.equal(n,1);
        assert.match(h.line,/仅本人知情且须回应时/);
        assert.doesNotMatch(h.line,/周越/);
        assert.equal(floor.rpgTraitSkip,undefined);
        assert.equal(rpgTraitView(c).draws[0].roll,61);
        assert.deepEqual(run(c,nobody).check,h.check);
    }
});
test('last actual question outranks bystanders independent of paragraph breaks; direct names take priority',()=>{
    for(const split of ['','\n','\n\n']){
        const prev='方宁坐下。'+split+'周越问你：“你还想继续吗？”';
        assert.equal(run(scene('我看着地板说：“为什么要停下？”',prev,[actor,second])).who,'周越');
        assert.equal(run(scene('我对掌柜夫人说：“为什么要停下？”',prev,[actor,second])).who,'方宁');
        assert.equal(run(scene('我对医生说：“手术还要多久？”',prev,[actor,second]),nobody).line,'');
        assert.equal(run(scene('我看着店员说道：“为什么？”',prev,[actor,second]),nobody).line,'');
    }
});
test('explicit MVU traits work immediately; absence and ambiguous ties stay distinct',()=>{
    const ctx=scene('我问方宁：“你是否想听听理由？”','方宁递给你一封信。',[]);
    const who={在场:true,性格:'谨慎42%'};
    ctx.chatMetadata={variables:{stat_data:{主要人物:{方宁:who}}}};
    const check=run(ctx).check;
    assert.equal(check.rate,42);
    assert.equal(check.source,'当前状态');
    const away=structuredClone(ctx);delete away.chat[1].extra.larreDiceFloorV2.rpgTrait;
    away.chatMetadata.variables.stat_data.主要人物.方宁.在场=false;
    assert.match(run(away,nobody).reason,/在场/);
    const tied=scene('“为什么不能明天再走？”','方宁和周越坐在窗边。',[actor,second]);
    const skip=run(tied,nobody);
    assert.match(skip.reason,/同等相关/);
    assert.deepEqual(traitAuditTerms(tied,1,skip,cardMeters(tied,1)),[]);
});
test('private text, greetings, ordinary drinks and hidden status cannot trigger a reaction',()=>{
    for(const line of ['我心里想：“为什么偏偏是今天？”','我自言自语：“这可怎么办？”','（为什么要这样）',
        '我对方宁说：“早上好。”','我问方宁是否喝茶。','我对护士说：“怎么回事？”','我在屋里翻着书。',
        '我琢磨着怎么修好这条船。','于是哪里都不去了。','第二天我怎么来的就怎么回去。']){
        const c=scene(line,'方宁问你想不想留下。');
        assert.equal(run(c,nobody).line,'',line);
    }
    const c=scene('“谁能告诉我为什么？”','海面上只有风声。');
    assert.equal(run(c,nobody).line,'');
});
test('a reply without a decision keeps the draw separate and cannot suppress a new question',()=>{
    const c=scene('“为什么要停船？”','方宁坐着。');
    const h=run(c),turn=c.chat[1].extra.larreDiceFloorV2;
    const pending={turn,personality:{},log(){}},msg={mes:'方宁走到甲板上。'+roster+'<!--LP-'+token+' X-->'};
    settleRpgTrait(msg,pending);
    msg.extra={larrePersonality:pending.personality};c.chat.push(msg);
    assert.equal(personalityList(c,true)[0].unused.length,1);
    assert.match(rpgTraitView(c).status,/已预掷/);
    c.chat.push({is_user:true,mes:c.chat[1].mes,extra:{larreDiceFloorV2:{token:'118855ffaa000000'}}});
    assert.equal(run(c).who,h.who);
});
test('the same miss rule applies to every tendency without a special action or a repeated label',()=>{
    const messages=['极度控制欲','积极进取','优柔寡断','开朗'].map(trait=>{
        const c=scene('我问方宁：“应该怎么办？”','方宁走近。',[{content:'姓名：方宁\n性格：'+trait+'0%'}]);
        const r=run(c);assert.equal(r.check.hit,false);
        assert.ok(!r.line.includes(trait));
        return r.line;
    });
    assert.equal(new Set(messages).size,1);
});

test('nonverbal responses can constitute an exchange without asking a question',()=>{
    for(const line of ['我看了看她，扭头转身。','我看了他半天，默默放下钥匙。']){
        const h=run(scene(line,'方宁在门口等你。'));
        assert.equal(h.who,'方宁');
        assert.equal(h.check.items.length,1);
    }
});

test('an ASCII alias can be addressed in another case without losing the identity of the actor',()=>{
    const c=scene('我问mira：“你愿意留下吗？”','方宁走进屋。',[{content:'姓名：方宁\n代称：Mira\n性格：直率42%'}]);
    const h=run(c);
    assert.equal(h.who,'方宁');
    assert.equal(h.check.rate,42);
});

test('consecutive generations refresh the source and keep an uneventful turn between two different decisions',async t=>{
    const key='char:test.png:demo',p={rpgMode:'plus',rpgJudge:false,events:[],reactions:[]};
    const cfg={chatProfiles:{[key]:p},enabledChats:{[key]:true}};
    const events=new EventEmitter();
    let reads=0,trait='内敛100%';
    const c={chatId:'demo',name1:'玩家',characterId:0,mainApi:'openai',chat:[{mes:'方宁在船头。'+roster}],
        characters:[{name:'海岛模拟器',avatar:'test.png',data:{extensions:{world:'海岛'}}}],
        eventTypes:{GENERATE_AFTER_DATA:'assembled',CHAT_COMPLETION_SETTINGS_READY:'out',MESSAGE_RECEIVED:'rx',GENERATION_ENDED:'end'},
        eventSource:events,extensionSettings:{larre_winmiu_v1:cfg},saveSettingsDebounced(){},
        loadWorldInfo(){reads++;return {entries:[{content:'姓名：方宁\n性格：'+trait}]};},
        generateRaw(){assert.fail('extra model request');},setExtensionPrompt(k,v){this.slot=v;}};
    globalThis.document=Object.assign(new EventTarget(),{readyState:'loading',scripts:[]});
    globalThis.SillyTavern={getContext:()=>c};
    t.after(()=>{delete globalThis.document;delete globalThis.SillyTavern;delete globalThis.LarreDiceIndependentInterceptor;});
    (await import('../index.js?consecutive')).onActivate();
    async function send(line,wantDraw){
        c.chat.push({is_user:true,mes:line});
        const request=structuredClone(c.chat);
        await globalThis.LarreDiceIndependentInterceptor(request,8192,()=>assert.fail('aborted'),'normal');
        const f=c.chat.at(-1).extra.larreDiceFloorV2;
        const data={prompt:[{role:'system',content:c.slot},{role:'user',content:request.at(-1).mes}]};
        events.emit('assembled',data,false);
        const out={type:'normal',messages:data.prompt};events.emit('out',out);
        const message=out.messages.map(m=>m.content).join('');
        assert.equal(message.split('【本楼行为】').length-1,Number(wantDraw));
        const text='方宁转过了身。'+roster+(wantDraw?'<!--LP-'+f.token+' 转身|方宁转过了身-->':'')+
            '<!--LR-'+f.token+' {"skip":"日常"} -->';
        c.chat.push({mes:text,extra:{}});
        events.emit('rx',c.chat.length-1,'normal');events.emit('end');
        assert.equal(rpgTraitView(c).player,c.chat.length-1);
        return message;
    }
    const first=await send('我望着桌上的灯说：“为什么？”',true);
    assert.match(first,/体现「内敛」/);
    await send('我自己在房间里读书。',false);
    trait='随和0%';
    const latest=await send('我望着桌上的灯说：“为什么？”',true);
    assert.doesNotMatch(latest,/内敛|随和/);
    const rows=evaluationHistory(c);
    assert.equal(reads,3);
    assert.deepEqual(rows.map(r=>r.floor),[6,4,2]);
    assert.equal(rows[0].draws[0].rate,0);
    assert.equal(rows[2].draws[0].rate,100);
    assert.match(rows[1].status,/未掷骰/);
});
