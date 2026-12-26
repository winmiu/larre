import test from 'node:test';
import assert from 'node:assert/strict';
import {cardMeters} from '../scene-data.js';
import {rpgExpression,settleRpgTrait,withTraitRecord} from '../rpg-traits.js';
import {rpgTraitView,evaluationHistory} from '../personality.js';
import {EventEmitter} from 'node:events';
import {readRecord} from '../story-turn.js';
import {currentState} from '../rpg-engine.js';

const roster='<status_panel>当前互动人物列表\n[方宁|在场]\n[周越|在场]</status_panel>';
const token='f011112233445566';
function prepare(line,entries=[],prior=''){
    const ctx={chatId:'demo',characterId:0,characters:[{name:'船队模拟器',data:{character_book:{entries}}}],
        chat:[{mes:prior+roster},{is_user:true,mes:line}]};
    const turn={token},facts=cardMeters(ctx,1);
    ctx.chat[1].extra={larreDiceFloorV2:turn};
    const hint=rpgExpression(ctx,turn,facts,1,()=>.4);
    const pending={turn,facts,report:{},log(){}};
    return {ctx,hint,turn,pending};
}
test('every type of input gets the same neutral supply; no candidate or skip even with two possible speakers',()=>{
    const actor={content:'姓名：方宁\n性格：内敛、灵活、乐观'},second={content:'姓名：周越\n性格：寡言'};
    const lines=['我垂下眼，看着灯说道“为什么要走”','“怎么又改期了”','我对护士说：“怎么回事？”',
        '我觉得没必要。','我翻着书。','我问周越：“为什么？”','我什么也没说。','（过几天）','我对方宁笑了笑。','夜色。'.repeat(800)];
    const bare=prepare('').hint.line;
    for(const line of lines){
        const {turn,hint}=prepare(line,[actor,second],'方宁问你。周越走过。');
        assert.equal(hint.line,bare);
        assert.doesNotMatch(hint.line,/方宁|周越|内敛|寡言|沿用原设/);
        assert.equal(hint.who,undefined);assert.equal(turn.rpgTraitSkip,undefined);
        assert.deepEqual(turn.rpgTrait.pool,[41,41]);assert.equal(turn.rpgTrait.result,undefined);
    }
});
test('the reply can introduce a participant not in the user input or a local roster',()=>{
    const {ctx,turn,pending}=prepare('天快黑了。');
    settleRpgTrait(ctx,pending,{record:{skip:'无行动',p:['任溪','固执',42,'守门','任溪守在门口']},body:'任溪守在门口。'});
    assert.equal(turn.rpgTrait.result.who,'任溪');
    assert.equal(pending.personality.quote,'任溪守在门口');
    assert.equal(turn.rpgTrait.result.check.hit,true);
});
test('action example and independent-judge time example share exactly one LR with p',()=>{
    const {hint}=prepare('开门');
    for(const fields of [{clock:'HH:mm',date:'原历'},{checks:[{goal:'辨认',dc:8}]},{use:1},{skip:'日常'}]){
        const base='开头\n<!--LR-'+token+' '+JSON.stringify(fields)+' --> 尾注';
        const prompt=withTraitRecord(base,token,hint);
        const {p,...other}=JSON.parse(readRecord(prompt,token).record);
        assert.deepEqual(other,fields);assert.equal(p.length,5);
        assert.equal(prompt.split('<!--LR-').length,2);
        assert.doesNotMatch(prompt,/<!--LP-/);
    }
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
        assert.equal(message.split('【本楼行为】').length,2);
        assert.equal(message.split('<!--LR-').length,2);
        assert.doesNotMatch(message,/<!--LP-/);
        assert.equal(f.rpgTrait.result,undefined);assert.equal(f.rpgTraitSkip,undefined);
        const p=wantDraw?['方宁',trait.replace(/\d+%/,''),Number(trait.match(/\d+/)[0]),'转身','方宁转过了身']:0;
        const text='方宁转过了身。'+roster+'<!--LR-'+f.token+' '+JSON.stringify({skip:'日常',p})+' -->';
        c.chat.push({mes:text,extra:{}});
        events.emit('rx',c.chat.length-1,'normal');events.emit('end');
        assert.equal(rpgTraitView(c).player,c.chat.length-1);
        return message;
    }
    const first=await send('我望着桌上的灯说：“为什么？”',true);
    assert.match(first,/内敛100%/);assert.doesNotMatch(first,/体现「内敛」/);
    await send('我自己在房间里读书。',false);
    trait='随和0%';
    const latest=await send('我望着桌上的灯说：“为什么？”',true);
    assert.doesNotMatch(latest,/内敛/);assert.match(latest,/随和0%/);
    const rows=evaluationHistory(c);
    assert.equal(reads,3);
    assert.deepEqual(rows.map(r=>r.floor),[6,4,2]);
    assert.equal(rows[0].draws[0].rate,0);
    assert.equal(rows[2].draws[0].rate,100);
    assert.match(rows[1].status,/未取用/);
});

test('custom judge handles action only, bad p preserves action and clock, retry uses the same supply',async t=>{
    const key='char:port.png:port',profile={rpgMode:'plus',rpgJudge:true,events:[],reactions:[]};
    const cfg={judgeRoute:'custom',judgeAddress:'https://dice.invalid/v1',judgeModel:'fast',chatProfiles:{[key]:profile},enabledChats:{[key]:true}};
    const events=new EventEmitter(),calls=[];
    const c={chatId:'port',characterId:0,mainApi:'openai',characters:[{avatar:'port.png',name:'港口模拟器'}],
        chat:[{is_user:true,mes:'辨认邀请函上的签名。'}],eventSource:events,extensionSettings:{larre_winmiu_v1:cfg},
        eventTypes:{GENERATE_AFTER_DATA:'assembled',CHAT_COMPLETION_SETTINGS_READY:'out',MESSAGE_RECEIVED:'rx',GENERATION_ENDED:'end'},
        saveSettingsDebounced(){},setExtensionPrompt(k,v){this.slot=v;},getRequestHeaders:()=>({})};
    const original=globalThis.fetch;
    globalThis.fetch=async (url,{body})=>{
        assert.equal(url,'/api/backends/chat-completions/generate');
        assert.equal(JSON.parse(body).reverse_proxy,cfg.judgeAddress);
        calls.push(body);
        const content=JSON.stringify({checks:[{goal:'辨认签名',dc:10}],seconds:5,p:['错误人物','急躁',100,'离开','他离开了']});
        return Response.json({choices:[{message:{content}}]});
    };
    t.after(()=>{globalThis.fetch=original;});
    globalThis.document=Object.assign(new EventTarget(),{readyState:'loading',scripts:[]});
    globalThis.SillyTavern={getContext:()=>c};
    t.after(()=>{delete globalThis.document;delete globalThis.SillyTavern;delete globalThis.LarreDiceIndependentInterceptor;});
    (await import('../index.js?trait-judge')).onActivate();
    let pool;
    for(const type of ['normal','regenerate']){
        const request=structuredClone(c.chat);
        await globalThis.LarreDiceIndependentInterceptor(request,8192,()=>assert.fail('aborted '+type),type);
        const turn=c.chat[0].extra.larreDiceFloorV2;
        assert.equal(calls.length,1);
        assert.doesNotMatch(calls[0],/性格专用|【本楼行为】|<!--LR-/);
        assert.equal(turn.rpgTrait.result,undefined);
        pool??=[...turn.rpgTrait.pool];
        assert.deepEqual(turn.rpgTrait.pool,pool);
        const data={prompt:[{role:'system',content:c.slot},{role:'user',content:request[0].mes}]};
        events.emit('assembled',data,false);
        const out={type,messages:data.prompt};events.emit('out',out);
        const message=out.messages.map(m=>m.content).join('');
        assert.match(message,/本楼已结算/);assert.doesNotMatch(message,/错误人物|<!--LP-/);
        assert.equal(message.split('d100='+pool.join(',')).length,2);
        assert.equal(message.split('【本楼行为】').length,2);
        assert.equal(message.split('<!--LR-').length,2);
        assert.equal(JSON.parse(readRecord(message,turn.token).record).p.length,5);
        const p=type==='normal'?['无效']:['任溪','谨慎',50,'复核','任溪核对了签名'];
        const reply=c.chat[1]={mes:'任溪核对了签名。<!--LR-'+turn.token+' '+JSON.stringify({clock:'08:30',p})+' -->'};
        events.emit('rx',1,type);events.emit('end');
        assert.equal(reply.mes,'任溪核对了签名。');
        const state=currentState(c.chat);
        assert.equal(state.seconds,5);assert.equal(state.clock,30600);
        const report=reply.extra.larreDiceReports.plus;
        assert.equal(report.counts.used[20],1);
        assert.equal(report.traitOutcome,type==='normal'?'invalid':'checked');
        const run=cfg.runLogs[key][0];
        assert.equal(run.inputId,undefined);assert.deepEqual(cfg.runInputs[key],{});
        const summary=run.steps.map(s=>s.text).join(' ');
        assert.match(summary,/已核对正文注入 1 份.*本楼结算 · d20=/);
        assert.doesNotMatch(summary,/错误人物|任溪|谨慎|核对了签名|复核|<!--LR-|【本楼行为】/);
        assert.match(summary,type==='normal'?/未通过核对/:/性格结算 · d100=.*50%/);
        if(type==='normal')assert.equal(reply.extra.larrePersonality,undefined);
        else {
            assert.equal(reply.extra.larrePersonality.who,'任溪');
            assert.equal(reply.extra.larrePersonality.check.roll,pool[0]);
        }
    }
});
