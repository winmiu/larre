import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {statsKey,characterState,classicStats,saveStats,statHint} from '../character-stats.js';
import {attributes,dossierKey,queueDossier,knownScores} from '../rpg-dossier.js';
import {attachReceipt,currentState,describeTurn} from '../rpg-engine.js';
import {prepareCampaign,prepareInline,settleInline,narration} from '../rpg-host.js';
import {judgePrompt,storyPrompt} from '../story-turn.js';
import {personalityList,rpgTraitView} from '../personality.js';
import {logSettlement} from '../run-log.js';

const row=(name,value,field='属性')=>({name,value,field});
const floor=()=>({token:'a123456789abcdef',dice:[1,2,3],events:{items:[]},reactions:{items:[]}});
const action=(mes='我试着辨认签名。')=>({is_user:true,mes});
const scene=()=>({name1:'小禾',chat:[action()],chatMetadata:{},async saveChat(){}});
const edit=(ctx,p,patch,who='小禾',turn)=>saveStats(ctx,p,who,patch,turn,()=>{});
const read=(ctx,p,name,field='属性',who='小禾')=>characterState(ctx,p).entries[JSON.stringify([who,field,name])]?.value;
function play(ctx,p,plan,random=()=>.45) {
    const turn=floor(), frame=prepareInline(ctx,turn,p,random);
    const result=settleInline(turn,frame,JSON.stringify(plan),true);
    turn.campaign=result;
    const reply={mes:'故事',swipe_id:0,swipe_info:[{},{}]};
    attachReceipt(reply,result);ctx.chat.push(reply);
    return {turn,frame,result,reply};
}

test('growth pause keeps stats, manual changes and costs but suppresses awards, training and model upgrades on both paths',async()=>{
    const ctx=scene(),p={autoGrowth:false};
    ctx.chat[0]=action('我训练辨认签名的技能');
    await edit(ctx,p,[row('感知',16),row('辨认',59,'技能经验'),row('经验',249,'经验'),row('体能',50,'体能')]);
    const plan={goal:'辨认签名',attribute:'感知',skill:'辨认',dc:12,training:{who:'玩家',skill:'辨认',hours:1},seconds:3600,
        effects:[{field:'经验',name:'经验',op:'add',value:50},{field:'属性',name:'感知',op:'add',value:4},
            {who:'对方',field:'技能',name:'辨认',op:'set',value:8},{field:'体能',name:'体能',op:'add',value:-3}]};
    const {turn,frame,result}=play(ctx,p,plan);
    assert.match(frame.prompt,/全员成长已关闭/);assert.doesNotMatch(frame.prompt,/training:|检定经验本机记/);
    assert.equal(result.rolls[0].total,15);assert.deepEqual(result.changes.map(e=>e.value),[47]);
    assert.equal(read(ctx,p,'经验','经验'),249);assert.equal(read(ctx,p,'辨认','技能经验'),59);
    await edit(ctx,p,[row('感知',18)]);
    assert.equal(prepareInline(ctx,turn,{...p,autoGrowth:true},()=>0).campaign,result);
    ctx.chat.push(action());
    ctx.generateRaw=async ({prompt})=>{assert.match(prompt[0].content,/全员成长已关闭/);return JSON.stringify(plan);};
    const judged=await prepareCampaign(ctx,{judgeRoute:'main'},floor(),p,'normal',8192,new AbortController().signal,()=>.45);
    assert.equal(judged.rolls[0].total,16);assert.deepEqual(judged.changes.map(e=>e.value),[44]);
    p.autoGrowth=true;
    play(ctx,p,{goal:'辨认签名',dc:12});
    assert.equal(read(ctx,p,'经验','经验'),250);assert.equal(read(ctx,p,'辨认','技能经验'),60);
});

test('manual edits are atomic, scoped to one chat, and cannot override a failed save',async()=>{
    const ctx=scene(),p={rpgFlags:{growth:false},rpgPages:['world']};
    await assert.rejects(edit(ctx,p,[row('感知',19),row('力量',101)]),/力量/);
    for(const v of [-1,5,1.5,'2',NaN])await assert.rejects(edit(ctx,p,[row('辨认',v,'技能')]),/辨认/);
    await assert.rejects(edit(ctx,p,[row('{{user}}',2,'技能')]),/名称/);
    await assert.rejects(edit(ctx,p,[row('观察',0,'技能')],'  '),/人物/);
    ctx.saveChat=async()=>{throw Error('写入失败');};
    await assert.rejects(edit(ctx,p,[row('感知',12)]),/写入失败/);
    assert.deepEqual(ctx.chatMetadata,{});assert.deepEqual(p,{rpgFlags:{growth:false},rpgPages:['world']});
    ctx.saveChat=async()=>{};
    await edit(ctx,p,[row('感知',18),row('辨认',0,'技能'),row('压力',0,'压力')]);
    assert.equal(p.rpgFlags.growth,true);assert.deepEqual(p.rpgPages,['world','profile','skills']);
    assert.equal(p.rpgJudge,undefined);assert.equal(p.rpgMode,undefined);
    assert.equal(p[statsKey],undefined);assert.equal(read(scene(),{},'感知'),undefined);
    const other=scene();delete other.chatMetadata;
    const copy={};await edit(other,copy,[row('敏捷',13)]);
    assert.equal(read(other,structuredClone(copy),'敏捷'),13);
});

test('edits override stale dossier, native and old receipt, then the next growth takes precedence on its own swipe',async()=>{
    const ctx=scene(),p={};
    const archive={player:'小禾',status:'ready',attributes:{感知:10},skills:{}};
    ctx.chatMetadata[dossierKey]=structuredClone(archive);
    const grow={goal:'辨认签名',dc:13,attribute:'感知',score:1,effects:[{field:'属性',name:'感知',op:'add',value:1}]};
    const first=play(ctx,p,grow);assert.equal(read(ctx,p,'感知'),11);
    const native={小禾:{属性:{感知:8}},其他:{属性:{感知:99}}};
    ctx.chatMetadata.variables={stat_data:structuredClone(native)};
    await edit(ctx,p,[row('感知',16),row('辨认',59,'技能经验'),row('经验',249,'经验')],'玩家',first.turn);
    assert.equal(read(ctx,p,'感知'),16);
    const locked=prepareInline(ctx,first.turn,p,()=>assert.fail('duplicate roll'));
    assert.equal(locked.campaign,first.result);assert.equal(locked.campaign.rolls[0].total,10);
    ctx.chat.push(action());
    const {frame,turn,result,reply}=play(ctx,p,{...grow,skill:'辨认',rank:8});
    assert.match(frame.prompt,/感知",16/);assert.doesNotMatch(frame.prompt,/感知",8|感知",99/);
    assert.equal(result.rolls[0].total,15);
    assert.match(describeTurn(result),/感知16（\+3）.*辨认 \+2/);
    assert.equal(read(ctx,p,'感知'),17);assert.equal(read(ctx,p,'经验','经验'),250);
    assert.equal(read(ctx,p,'辨认','技能经验'),60);
    assert.match(result.notes.join(''),/2 级/);
    assert.equal(prepareInline(ctx,turn,p,()=>0).campaign,result);
    reply.swipe_id=1;reply.mes='另一条回复';
    assert.equal(read(ctx,p,'感知'),16);assert.equal(read(ctx,p,'经验','经验'),249);
    reply.swipe_id=0;reply.mes='故事';
    assert.equal(read(ctx,p,'感知'),17);
    ctx.chatMetadata=structuredClone(ctx.chatMetadata);
    await edit(ctx,p,[row('力量',13)]);
    assert.equal(read(ctx,p,'感知'),17);
    assert.deepEqual(ctx.chatMetadata[dossierKey],archive);assert.deepEqual(ctx.chatMetadata.variables.stat_data,native);
    ctx.chat.push(action());
    const next=prepareInline(ctx,floor(),p,()=>.45);
    assert.match(next.prompt,/感知",17/);assert.match(next.prompt,/熟练\+4","60XP/);
    assert.equal(next.preview.total,17);assert.match(next.prompt,/经验",250/);
});

test('use actual actor and activation scope, pending enrollment cannot overwrite edits',async()=>{
    const ctx=scene(),p={};
    await edit(ctx,p,[row('感知',12),row('辨认',2,'技能')]);
    await edit(ctx,p,[row('感知',6),row('辨认',4,'技能')],'小雨');
    const pending=queueDossier(ctx,p,'');
    const frame=prepareInline(ctx,floor(),p,()=>.45);
    assert.equal(knownScores(ctx,pending.player,frame.state).感知,12);
    assert.match(frame.prompt,/感知",12/);assert.match(frame.prompt,/感知",6/);
    delete ctx.chatMetadata[dossierKey];
    const actions=[{who:'小雨',goal:'辨认',dc:10},{who:'我',goal:'辨认',dc:10}];
    const {result}=play(ctx,p,{checks:actions});
    assert.deepEqual(result.rolls.map(r=>r.total),[12,13]);
    assert.ok(result.changes.every(c=>c.who==='小禾'));
    ctx.chat.push(action());
    p.rpgPages=['profile'];
    const filtered=prepareInline(ctx,floor(),p,()=>.45);
    assert.doesNotMatch(filtered.prompt,/熟练\+\d|XP/);assert.equal(filtered.preview.total,11);
    p.rpgPages=['storage'];
    assert.doesNotMatch(prepareInline(ctx,floor(),p,()=>.45).prompt,/人物值优先|感知",12|熟练\+\d/);
});

test('an identified opponent uses their own sheet once, an unnamed opponent keeps the legacy modifier',async()=>{
    const ctx=scene(),p={};
    await edit(ctx,p,[row('力量',16)]);
    await edit(ctx,p,[row('力量',12),row('角力',2,'技能')],'小雨');
    ctx.chat[0]=action('我和小雨角力。');
    const c={goal:'角力',kind:'opposed',attribute:'力量',opponentMod:8};
    const {frame,result}=play(ctx,p,{checks:[{...c,opponent:'小雨',opponentSkill:'角力'},c]});
    assert.match(frame.prompt,/opponentAttribute/);
    assert.deepEqual(result.rolls.map(r=>r.dc),[13,18]);
    assert.deepEqual(result.rolls.map(r=>r.total),[13,13]);
    assert.match(result.rolls[0].applied,/小雨.*力量12.*角力 \+2/);
});

test('only verified player ability rolls earn XP, explicit changes and training do not double-credit',async()=>{
    const ctx=scene(),p={};
    await edit(ctx,p,[row('感知',16),row('辨认',0,'技能经验')]);
    const attempt={goal:'辨认',dc:15};
    const xp={field:'经验',name:'等级经验',op:'add',value:7};
    const turn=play(ctx,p,{checks:[attempt,{...attempt,when:1}],effects:[xp],training:{who:'玩家',skill:'辨认',hours:1},seconds:3600});
    assert.equal(turn.result.rolls[1].skipped,true);
    assert.equal(read(ctx,p,'经验','经验'),7);
    assert.equal(read(ctx,p,'辨认','技能经验'),5);
    ctx.chat.push(action());
    const miss=play(ctx,p,{checks:[attempt,attempt],effects:[{...xp,field:'技能经验',name:'辨认',value:4}]});
    assert.equal(miss.result.rolls[0].success,false);
    assert.equal(read(ctx,p,'经验','经验'),9);assert.equal(read(ctx,p,'辨认','技能经验'),9);
    ctx.chat.push(action());
    const broken=play(ctx,p,{checks:[attempt],effects:[{...xp,value:'许多'}]});
    assert.ok(broken.result.ledgerIssue);assert.deepEqual(broken.result.changes,[]);
    ctx.chat.push(action('你好'));assert.deepEqual(play(ctx,p,{skip:'问好'}).result.changes,[]);
    assert.equal(read(ctx,p,'经验','经验'),9);
});

test('manual public meters stay local and can change without injecting a conflicting native value',async()=>{
    const ctx=scene(),p={};
    ctx.chatMetadata.variables={stat_data:{玩家:{体能:74,压力:17},小雨:{体能:95}}};
    await edit(ctx,p,[row('体能',80,'体能'),row('压力',0,'压力'),row('决心',1,'决心')]);
    const {frame,result}=play(ctx,p,{goal:'辨认',dc:12,focus:true,effects:[{field:'体能',name:'体能',op:'add',value:-2}]});
    assert.match(frame.prompt,/体能",80/);assert.match(frame.prompt,/小雨\/体能",95/);
    assert.doesNotMatch(frame.prompt,/玩家\/体能",74|玩家\/压力",17/);
    assert.equal(read(ctx,p,'体能','体能'),78);
    assert.equal(read(ctx,p,'决心','决心'),0);
    assert.equal(result.rolls[0].dice.length,2);
    assert.equal(ctx.chatMetadata.variables.stat_data.玩家.体能,74);
});

test('one meter follows the newest verified write on the active swipe, even after player enrollment',async()=>{
    const ctx=scene(),p={};
    function water(name,value) {
        const {reply,result}=play(ctx,p,{effects:[{who:'玩家',field:'水分',name,value,op:'set'}]});
        assert.equal(result.changes[0]?.value,value);
        ctx.chat.push(action());
        return reply;
    }
    water('补水',85);
    water('水分',62);
    const last=water('补水',73);
    await edit(ctx,p,[row('力量',12)]);
    const hint=()=>statHint(characterState(ctx,p));
    assert.deepEqual(JSON.parse(hint().slice('人物值优先'.length)),[['小禾',['力量',12],['水分',73]]]);
    last.swipe_id=1;last.mes='另一个分支';
    assert.deepEqual(JSON.parse(hint().slice('人物值优先'.length)),[['小禾',['力量',12],['水分',62]]]);
    last.swipe_id=0;last.mes='故事';
    ctx.chatMetadata.variables={stat_data:{玩家:{水分:42}}};
    const frame=prepareInline(ctx,floor(),p,()=>.45);
    assert.match(frame.prompt,/玩家\/水分",42/);
    assert.doesNotMatch(frame.prompt,/"水分",(?:62|73)/);
});

test('ambiguous meter values are omitted, explicit keys and manual zeroes survive without changing classic or storage',()=>{
    const entries={};
    const put=(field,name,value,editId,who='小禾')=>{
        entries[JSON.stringify([who,field,name])]={who,field,name,value,editId};
    };
    put('疲劳','长途',19);put('疲劳','缺觉',7);
    put('体能','体能',73);put('体能','行走',26);
    put('压力','压力',15,1);put('压力','睡醒',0,2);put('压力','争执',90,undefined,'玩家');
    put('卫生','清洁',4);put('卫生','干净',4);
    const state={entries,player:'小禾',editRevision:2,protectedFields:[JSON.stringify(['玩家','压力','压力'])]};
    const before=structuredClone(state);
    assert.equal(statHint(state),'人物值优先[["小禾",["压力",0],["体能",73],["卫生",4]]]');
    assert.equal(statHint(state,'',true),'人物值优先[["小禾",["压力",0],["压力",15]]]');
    assert.deepEqual(state,before);
});

test('meter and skill hints respect actor identity, scene presence and explicit absence',()=>{
    const entries={};
    for(const [who,n] of [['小禾',1],['小雨',2],['小雪',3],['小风',4],['小云',5]]){
        for(const [field,name,value] of [['压力','路途',n],['技能','辨认',2],['技能经验','辨认',n]]){
            entries[JSON.stringify([who,field,name])]={who,field,name,value,editId:who==='小雪'?2:undefined};
        }
    }
    const actors=new Map([['小雨',{present:true}],['小雪',{present:false}]]);
    const state={entries,player:'小禾',actors};
    const hint=statHint(state,'小风和我辨认小雪的字迹。');
    const result=new Map(JSON.parse(hint.slice('人物值优先'.length)).map(([who,...items])=>[who,items]));
    assert.equal(result.size,3);
    for(const [who,n] of [['小禾',1],['小雨',2],['小风',4]]){
        assert.deepEqual(result.get(who),[['辨认','熟练+2',n+'XP'],['压力',n]]);
    }
});

test('a full ledger cannot crowd out the player stats and the published d100 channels receive manual data',async()=>{
    const ctx=scene(),p={};
    await edit(ctx,p,attributes.map((name,i)=>row(name,i+10)));
    const state=characterState(ctx,p,currentState(ctx.chat));
    for(let i=0;i<100;i++)state.entries['s'+i]={who:'另一个人物',field:'技能',name:'特长'+i,value:2};
    state.entries.new={who:'小雨',field:'属性',name:'感知',value:15,editId:state.editRevision};
    const compact=statHint(state,'辨认');
    assert.match(compact,/小雨.*感知",15/);
    for(const name of attributes)assert.ok(compact.includes(name));
    assert.ok(compact.length<550);
    const turn={...floor(),characterHint:classicStats(ctx,p)};
    assert.match(storyPrompt(turn),/感知",13/);assert.match(judgePrompt(turn),/感知",13/);
    assert.doesNotMatch(judgePrompt(turn),/<!--LR/);
    assert.match(storyPrompt({...turn,verdict:['略']}),/感知",13/);
});

test('independent judge sees the same compact values and the main story receives the verified modifiers once',async()=>{
    const ctx=scene(),p={},turn=floor();let calls=0;
    await edit(ctx,p,[row('感知',18),row('辨认',15,'技能经验')]);
    ctx.generateRaw=async ({prompt})=>{
        calls++;assert.match(prompt[0].content,/感知",18/);assert.match(prompt[0].content,/熟练\+2","15XP/);
        assert.doesNotMatch(prompt[0].content,/d20=|editId|手动调整/);
        return '{"goal":"辨认签名","who":"玩家","dc":16,"score":8}';
    };
    const judge=()=>prepareCampaign(ctx,{judgeRoute:'main'},turn,p,'normal',8192,new AbortController().signal,()=>.45);
    turn.campaign=await judge();
    assert.equal(turn.campaign.rolls[0].total,16);
    assert.match(narration(turn.campaign),/感知18（\+4）.*辨认 \+2/);
    assert.equal(await judge(),turn.campaign);assert.equal(calls,1);
});

test('final chat-completion request includes edits once, with no extra call or modification of player text',async()=>{
    const p={rpgMode:'plus',rpgJudge:false,events:[],reactions:[]},key='char:demo.png:demo';
    const cfg={chatProfiles:{[key]:p},enabledChats:{[key]:true}};
    const events=new EventEmitter();
    const ctx={...scene(),chatId:'demo',characterId:0,characters:[{avatar:'demo.png'}],mainApi:'openai',
        eventTypes:{GENERATE_AFTER_DATA:'assembled',CHAT_COMPLETION_SETTINGS_READY:'out',MESSAGE_RECEIVED:'received',GENERATION_ENDED:'end'},
        eventSource:events,extensionSettings:{larre_winmiu_v1:cfg},
        generateRaw(){assert.fail('extra API');},saveSettingsDebounced(){},setExtensionPrompt(k,v){this.slot=v;}};
    await edit(ctx,p,[row('感知',18),row('辨认',4,'技能')]);
    globalThis.document=Object.assign(new EventTarget(),{readyState:'loading',scripts:[]});
    globalThis.SillyTavern={getContext:()=>ctx};
    (await import('../index.js?stats-test')).onActivate();
    const request=structuredClone(ctx.chat);
    await globalThis.LarreDiceIndependentInterceptor(request,8192,()=>assert.fail('aborted'),'normal');
    const data={prompt:[{role:'system',content:ctx.slot},{role:'user',content:request[0].mes}]};
    events.emit('assembled',data,false);
    const out={type:'normal',messages:data.prompt};events.emit('out',out);
    const text=out.messages.map(m=>m.content).join('\n');
    assert.equal(text.split('感知",18').length,2);assert.match(text,/熟练\+4/);
    assert.doesNotMatch(text,/\[lr-|larreCharacterStats|editId/);
    assert.equal(ctx.chat[0].mes,action().mes);
    const turn=ctx.chat[0].extra.larreDiceFloorV2;
    ctx.chat.push({mes:'信封摊开了。<!--LR-'+turn.token+' {"use":1} -->'});
    events.emit('received',1,'normal');events.emit('end');
    assert.equal(ctx.chat[1].mes,'信封摊开了。');
    assert.equal(turn.campaign.rolls[0].total,turn.campaignDice[20][0]+8);
    assert.equal(read(ctx,p,'辨认','技能经验'),1);
    const run=cfg.runLogs[key][0],summary=run.steps.map(step=>step.text).join(' ');
    assert.equal(run.inputId,undefined);
    assert.deepEqual(cfg.runInputs[key],{});
    assert.match(summary,/已核对正文注入 1 份.*未收到本楼性格字段.*本楼结算 · d20=.*难度 /);
    assert.doesNotMatch(summary,/剧情约束|提示标记|本楼判定已带入|感知|辨认|熟练|人物值优先|正文摘录|<!--LR-/);
    assert.match(describeTurn(turn.campaign),/感知18/);
});

test('RPG settlement summary keeps outcomes, partial ledger failures and warnings without expanding every edit',()=>{
    const roll={name:'隐藏行动详情',applied:'带入的属性',faces:20,dice:[12],total:14,dc:13,success:true};
    const logs=[],log=(text,level)=>logs.push({text,level});
    logSettlement(log,{rolls:[roll,roll,roll],changes:[{name:'物品名称'}],notes:['角色 熟练加值 +2','第2条账本变更已跳过 · 缺少值']});
    assert.match(logs[0].text,/d20=12 → 14 \/ 难度 13 成功.*共 3 项.*账本更新 1 项/);
    assert.equal(logs[1].level,'notice');assert.match(logs[1].text,/缺少值/);
    assert.doesNotMatch(JSON.stringify(logs),/带入的属性|物品名称|隐藏行动详情|熟练/);
    const issue='检定已保留，账本和时间未更新。字段无效';
    logSettlement(log,{rolls:[roll],changes:[],ledgerIssue:issue,notes:[issue]});
    assert.equal(logs.length,4);assert.deepEqual(logs[3],{text:issue,level:'notice'});
});

test('before mounting the drawer, the neutral supply survives a stop without deciding a trait',async()=>{
    const key='char:demo.png:demo',p={rpgMode:'plus',rpgJudge:false,events:[],reactions:[]};
    const cfg={chatProfiles:{[key]:p},enabledChats:{[key]:true}},events=new EventEmitter();
    let saved=0;
    const ctx={...scene(),chat:[action('我拒绝方青的安排。')],chatId:'demo',characterId:0,mainApi:'openai',
        characters:[{avatar:'demo.png',name:'港口模拟器',data:{extensions:{world:'test'}}}],
        loadWorldInfo:async()=>({entries:[{content:'姓名：方青\n性格：极度控制欲'}]}),
        eventTypes:{GENERATE_AFTER_DATA:'assembled',CHAT_COMPLETION_SETTINGS_READY:'out',GENERATION_STOPPED:'stop'},
        eventSource:events,extensionSettings:{larre_winmiu_v1:cfg},saveChat(){saved++;},
        generateRaw(){assert.fail('extra API');},saveSettingsDebounced(){},setExtensionPrompt(k,v){this.slot=v;}};
    globalThis.document=Object.assign(new EventTarget(),{readyState:'loading',scripts:[]});
    globalThis.SillyTavern={getContext:()=>ctx};
    (await import('../index.js?before-mount')).onActivate();
    const generate=async()=>{
        const request=structuredClone(ctx.chat);
        await globalThis.LarreDiceIndependentInterceptor(request,8192,()=>assert.fail('aborted'),'normal');
        const turn=ctx.chat[0].extra.larreDiceFloorV2;
        assert.equal(turn.rpgTrait.stage,'prepared');
        const steps=cfg.runLogs[key][0].steps.map(s=>s.text);
        assert.ok(steps.some(s=>s.startsWith('资料 · ') && !s.includes('性格检定 · ')));
        assert.ok(steps.some(s=>s.includes('已备骰，待正文判断')));
        assert.equal(turn.rpgTrait.result,undefined);
        assert.equal(turn.rpgTraitSkip,undefined);
        const data={prompt:[{role:'system',content:'极度控制欲'},{role:'system',content:ctx.slot},{role:'user',content:request[0].mes}]};
        events.emit('assembled',data,false);
        const out={type:'normal',messages:data.prompt};events.emit('out',out);
        assert.equal(turn.rpgTrait.stage,'sent');
        assert.equal(out.messages.map(m=>m.content).join('').split('控制欲').length,2);
        events.emit('out',out);
        const log=cfg.runLogs[key][0];
        assert.equal(log.steps.filter(s=>s.text.includes('已核对正文注入')).length,1);
        assert.doesNotMatch(JSON.stringify(log),/控制欲|性格词核对|d100=|本楼提示|剧情约束/);
        return turn;
    };
    const floor=await generate(),pool=structuredClone(floor.rpgTrait.pool);
    events.emit('stop');
    assert.equal(saved,1);
    assert.equal(floor.rpgTrait.stage,'stopped');
    assert.match(rpgTraitView(ctx,'方青').status,/生成已停止/);
    assert.deepEqual((await generate()).rpgTrait.pool,pool);
    assert.match(JSON.stringify(cfg.runLogs[key][0]),/待正文判断/);
});

test('RPG continuation retains only verified evidence from the same reply and fills a missing swipe slot',async()=>{
    const key='char:demo.png:demo',p={rpgMode:'plus',rpgJudge:false,events:[],reactions:[]};
    const cfg={chatProfiles:{[key]:p},enabledChats:{[key]:true}},events=new EventEmitter();
    const ctx={...scene(),chat:[action('我问江月是否同意。')],chatId:'demo',characterId:0,mainApi:'openai',
        characters:[{avatar:'demo.png',name:'江月',data:{personality:'寡言100%'}}],
        eventTypes:{MESSAGE_RECEIVED:'received',GENERATION_ENDED:'end',GENERATION_STOPPED:'stop'},
        eventSource:events,extensionSettings:{larre_winmiu_v1:cfg},
        generateRaw(){assert.fail('extra API');},saveSettingsDebounced(){},setExtensionPrompt(k,v){this.slot=v;}};
    globalThis.document=Object.assign(new EventTarget(),{readyState:'loading',scripts:[]});
    globalThis.SillyTavern={getContext:()=>ctx};
    (await import('../index.js?trait-swipes')).onActivate();
    const prepare=async type=>{
        await globalThis.LarreDiceIndependentInterceptor(structuredClone(ctx.chat),8192,()=>assert.fail('aborted'),type);
        assert.match(ctx.slot,/"p":\[/);
        assert.doesNotMatch(ctx.slot,/<!--LP-/);
        return ctx.chat[0].extra.larreDiceFloorV2;
    };
    const turn=await prepare('normal'),token=turn.token;
    const msg={name:'江月',swipe_id:0,swipes:[]};
    ctx.chat.push(msg);
    function receive(type,body,proof=''){
        const p=proof==='X'?0:proof==='E'?['事毕','结束']:proof?
            [...(type==='normal'?['江月','寡言',100]:[]),...proof.split('|')]:undefined;
        msg.mes=body+'<!--LR-'+token+' '+JSON.stringify({skip:'闲谈',p})+' -->';
        msg.swipes[msg.swipe_id]=msg.mes;
        events.emit('received',1,type);events.emit('end');
        return msg.extra.larrePersonality;
    }
    const original=receive('normal','江月摇了摇头。','谢绝|江月摇了摇头');
    assert.equal(original.quote,'江月摇了摇头');
    for(const proof of ['X','']){
        assert.equal(await prepare('continue'),turn);
        const row=receive('continue',msg.mes+'风声渐小。',proof);
        assert.equal(row.quote,original.quote);assert.equal(row.intent,'谢绝');
        assert.deepEqual(row.check,original.check);
    }
    await prepare('continue');
    const fresh=receive('continue',msg.mes+'江月合上书。','谢绝|江月合上书');
    assert.equal(fresh.quote,'江月合上书');
    const prior=structuredClone(msg.swipe_info[0]);
    await prepare('swipe');
    msg.swipe_id=1;
    assert.equal(msg.swipe_info[1],undefined);
    const other=receive('swipe','江月摆手谢绝。','谢绝|江月摆手谢绝');
    assert.deepEqual(msg.swipe_info[0],prior);
    assert.equal(msg.swipe_info[1].extra.larrePersonality.quote,other.quote);
    assert.ok(msg.swipe_info[1].extra.larreCampaignReceipt);
    assert.equal(rpgTraitView(ctx,'江月').floor,2);
    assert.equal(personalityList(ctx,true)[0].rows[0].quote,'江月摆手谢绝');
    await prepare('continue');
    msg.swipe_id=0;msg.mes=msg.swipes[0];
    events.emit('received',1,'continue');events.emit('stop');
    assert.deepEqual(msg.swipe_info[0],prior);
    await prepare('continue');
    assert.equal(receive('continue','换了开头，江月合上书。','X').quote,'');
    await prepare('regenerate');
    receive('regenerate','江月摇了摇头。','谢绝|江月摇了摇头');
    await prepare('regenerate');
    assert.equal(receive('regenerate',msg.mes+'风声渐小。','X').quote,'');
    await prepare('regenerate');
    receive('regenerate','江月摇了摇头。','谢绝|江月摇了摇头');
    await prepare('continue');
    assert.equal(receive('continue',msg.mes+'谈话结束。','E').quote,'');
});
