import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {newState,settle,describeTurn,currentState,attachReceipt} from '../rpg-engine.js';
import {enabledRules,levelInfo,skillRank} from '../rpg-rules.js';
import {prepareInline,sceneFacts,settleInline} from '../rpg-host.js';
import {stringHash} from '../reply-audit.js';
import {storyPool} from '../story-turn.js';
import {collectTables,currentTables,fieldSheet,nativeMeters,pages,sheets} from '../rpg-sheets.js';
import {classicCounts,poolSizes,reportText} from '../dice-report.js';
import {floorReport} from '../rpg-panel.js';

const who='玩家', goal='辨认歌单上的签名', basis='对照已经见过的笔迹';
const check=(x={})=>({module:'growth',who,goal,basis,dc:12,...x});
const change=(x={})=>({who,field:'物品',name:'邀请函',op:'add',value:1,reason:'收到邀请',...x});
const run=(checks,effects,options={},extra={})=>settle({checks,effects,...extra},{state:newState(),random:()=>.53,...options});

test('count physical dice separately from outcomes including opposed, pressure and skipped checks',()=>{
 const r=run([check({mode:'adv',kind:'opposed'}),check({when:1}),check({kind:'table',sides:4,options:['甲','乙']})],
   [change({field:'压力',name:'压力',value:40})]);
 assert.deepEqual(r.counts,{used:{4:1,6:1,20:4},success:0,failure:2,draws:2,skipped:1});
 const text=reportText({counts:r.counts,supply:{source:'inline',confirmed:true,pool:{4:2,6:2,20:6}}});
 assert.match(text,/已注入 10 颗/);assert.match(text,/用骰 6 颗　未用 4 颗/);assert.match(text,/成功 0 项　失败 2 项/);
 assert.match(reportText({counts:r.counts,supply:{source:'judge',confirmed:true,pool:{}}}),/预注入候选骰 0 颗/);
 assert.equal(classicCounts(['行动 · 尝试。d100=7，成功阈值 50%，7 ≤ 50，成功。']).success,1);
});

test('accept equivalent model values and report the invalid field without committing changes',()=>{
 const ctx={chat:[{is_user:true,mes:'观察'}]},turn={dice:[1,2],events:{items:[],order:[]},reactions:{items:[],order:[]}};
 const frame=prepareInline(ctx,turn,{rpgPages:pages.map(([id])=>id)},()=>.55);
 const plan={seconds:'2',checks:[check({dc:'ＤＣ １２',score:'１０',mod:'+0',when:'0'})],expected:['成功'],
   effects:[change({field:'档案',name:'身份',op:'set',value:'馆员'}),change({value:'２',when:'1'})]};
 const receipt=settleInline(turn,frame,JSON.stringify(plan));
 assert.deepEqual(receipt.changes.map(e=>e.value),['馆员',2]);assert.equal(receipt.counts.success,1);
 const broken={...plan,effects:[change({value:'两三张'})]};
 assert.throws(()=>settleInline(turn,frame,JSON.stringify(broken)),err=>
   /第1条账本变更.*物品.*value/.test(err.message) && err.checked.used[20]===1 && err.checkedRolls[0].dice[0]===12);
 for(const dc of [false,{},'',-1,81])assert.throws(()=>run([check({dc})],[]),/第1项检定.*难度 dc.*1～80/);
 assert.equal(currentState(ctx.chat).head,'start');
});

test('dice report follows the current reply and never carries a result across a swipe or edit',()=>{
 const text=stringHash('观察'),floor={token:'group'},scope={matches:r=>r.scope==='active'};
 const report={text,token:floor.token,base:'start',scope:'active',body:stringHash('甲'),reason:'无效'};
 const ctx={chat:[{is_user:true,mes:'观察'},{mes:'甲',swipe_id:0,swipe_info:[{extra:{larreDiceReports:{plus:report}}},{}]}]};
 assert.equal(floorReport(ctx,floor,'plus',scope,false),report);
 ctx.chat[1].swipe_id=1;ctx.chat[1].mes='乙';assert.equal(floorReport(ctx,floor,'plus',scope,false),null);
 ctx.chat[1].swipe_id=0;ctx.chat[1].mes='甲';ctx.chat[0].mes='离开';assert.equal(floorReport(ctx,floor,'plus',scope,false),null);
});

test('terminal maps 22 native sheet formats and carries public card values without inventing records',async()=>{
 assert.equal(pages.length,9);assert.equal(sheets.length,22);
 for(const group of enabledRules({life:true})) for(const field of group.fields) assert.ok(fieldSheet(field),field);
 const md={name:'汇总',content:'# 仓库表\n|物品|数量|\n|---|---|\n|纸张|3|'};
 const json={content:JSON.stringify({chatSheets:{sheet_alt:{name:'仓库表',content:[['物品','数量'],['纸张','3']]}}})};
 const {tables}=await currentTables({characters:[{data:{character_book:{entries:[md]},extensions:{world:'only-this-card'}}}],characterId:0,
  loadWorldInfo:async name=>{assert.equal(name,'only-this-card');return {entries:{x:json}};}});
 assert.deepEqual(tables.get('warehouse')[0].rows,[['纸张','3']]);
 assert.equal(collectTables([{...md,disable:true}]).size,0);
 const msg={swipe_id:1,variables:[{stat_data:{角色:{甲:{好感度:32}}}},{stat_data:{角色:{甲:{好感度:0,在场:false}}}}]};
 assert.deepEqual(nativeMeters({chat:[msg]}).get('relationships'),[['角色 / 甲','好感度',0]]);
 assert.equal(nativeMeters({chat:[]}).size,0);
});

test('local training, exploration, repeated searches, capacity and parallel actions',()=>{
 const state=newState();
 const commit=r=>{for(const e of r.changes)state.entries[JSON.stringify([e.who,e.field,e.name])]=e;state.seconds+=r.seconds;};
 const exp={area:'图书馆',risk:0}, search={area:'图书馆',site:'前台'};
 const item=change({fromSearch:true});
 const first=run([],[item],{state},{seconds:3600,training:{who,skill:'鉴定',hours:1,score:14},exploration:exp,search});
 assert.equal(first.rolls.length,1);assert.equal(first.changes.find(x=>x.field==='技能经验').value,9);commit(first);
 const again=run([],[item],{state},{seconds:60,exploration:exp,search});assert.equal(again.rolls.length,0);assert.ok(!again.changes.some(e=>e.field==='物品'));
 assert.ok(run([],[],{state},{seconds:11*3600,exploration:exp}).rolls.length);
 assert.throws(()=>run([],[change({field:'动力',name:'上限',op:'set',value:4}),change({field:'动力',name:'已用',op:'set',value:5})]),/上限/);
 const actions=[{who:'甲',name:'观察',start:0,duration:2.5},{who:'乙',name:'示意',start:0,duration:1}];
 const result=run([],[],{state},{seconds:3,actions});assert.match(result.notes[0],/乙/);
 assert.throws(()=>run([],[],{state},{seconds:1,actions}),/超出/);
 const pressure=run([],[change({field:'压力',name:'压力',value:40})],{random:()=>.99});
 assert.equal(pressure.changes.find(x=>x.field==='压力').value,20);assert.match(pressure.notes[0],/d6=6/);
});

test('d20 advantage, opposed checks, skipping and protected card-owned fields',()=>{
 const seq=[0,.8,.15,.90];const r=run([check({mode:'adv'}),check({when:-1}),check({kind:'opposed',opponentMod:2,when:1})],
 [change({when:1}),change({when:-1,value:9}),change({field:'关系',name:'关系',value:10})],{random:()=>seq.shift(),readOnly:['关系']});
 assert.deepEqual(r.rolls[0].dice,[1,17]);assert.equal(r.rolls[0].success,true);
 assert.ok(r.rolls[1].skipped);assert.equal(r.rolls[2].success,false);assert.equal(r.changes.length,1);assert.equal(r.changes[0].value,1);assert.equal(seq.length,0);
 assert.throws(()=>run([check({when:2})],[]));assert.throws(()=>run([],[change({value:-2})]),/库存/);
});
test('saves, tables, progress thresholds and module boundaries',()=>{
 const r=run([check({kind:'save'}),check({kind:'event',module:'encounter',mod:2}),check({kind:'table',sides:6,options:['访客','来信']})],
 [change({field:'技能经验',name:'观察',value:15})]);assert.equal(r.rolls[1].detail,'实体遭遇');assert.equal(r.rolls[2].detail,'来信');assert.match(describeTurn(r),/熟练加值 \+2/);
 assert.equal(skillRank(60),4);assert.equal(levelInfo(250).level,2);
 assert.ok(!enabledRules({}).some(r=>r.id==='life'));assert.throws(()=>run([],[change({field:'妊娠'})]),/未启用/);
 assert.throws(()=>run([check({module:'home'})],[],{flags:{home:false}}),/未启用/);
});
test('equipment rolls, card-weighted events and fractional risk stay in game state',()=>{
 const pools={events:storyPool([{id:'a',name:'来信',weight:1,enabled:true},{id:'b',name:'相邀',weight:1,enabled:true}],'E',()=>.5)};
 const r=run([check({kind:'reliability',module:'contest',item:'计时器',dc:54})],[change({field:'风险',name:'剧院',value:.3})],{pools},{events:{basis:'演出散场',adjust:'!E2'}});
 assert.equal(r.rolls[0].faces,100);assert.equal(r.rolls[0].success,true);assert.match(r.notes[0],/来信/);assert.equal(r.changes[0].value,.3);
});
test('branch-local clock and resources persist once; reroll, edit, delete, and swipe follow visible history',()=>{
 const player={is_user:true,mes:'去赴约'};
 const result=run([],[change()],{}, {seconds:8,timers:[{module:'home',who,name:'订单',after:10,reason:'取件'}]});
 const receipt={...result,id:'abc',base:'start',text:stringHash(player.mes)};
 const reply={mes:'约定成立。',swipe_id:0,swipe_info:[{extra:{}}]};attachReceipt(reply,receipt);attachReceipt(reply,receipt);
 const chat=[player,reply];const s=currentState(chat);assert.equal(s.seconds,8);assert.equal(s.head,'abc');
 const later=run([],[],{state:s},{seconds:2});assert.match(describeTurn(later),/已到期/);
 assert.equal(currentState([]).seconds,0);assert.equal(currentState([player]).seconds,0);
 assert.equal(currentState([player,{...reply,mes:'另一个候选'}]).seconds,0);assert.equal(currentState([{...player,mes:'改口'},reply]).seconds,0);
});
test('current native lore is scanned, disabled embedded rules do not enter fallback, MVU fields stay read-only',async()=>{
 const ctx={chat:[{mes:'去剧院',is_user:true,variables:[{stat_data:{角色:{甲:{好感度:8}}}}]}],getWorldInfoPrompt:async (ch,n,dry,opt)=>{assert.deepEqual(ch,['去剧院']);assert.equal(n,9000);assert.equal(dry,true);assert.equal(opt.trigger,'normal');return {worldInfoDepth:[{entries:['剧院在东岸。']}]};}};
 const f=await sceneFacts(ctx,'normal',9000);assert.match(f.lore,/东岸/);assert.ok(f.owned.includes('关系'));
 assert.equal(f.meters['角色/甲/好感度'],8);
 delete ctx.getWorldInfoPrompt;ctx.characterId=0;ctx.characters=[{data:{character_book:{entries:[{enabled:false,constant:true,content:'秘密'},{enabled:true,selective:true,secondary_keys:[],extensions:{characterFilter:{names:[],tags:[]}},keys:['剧院'],content:'门房认识玩家'}]}}}];
 assert.equal((await sceneFacts(ctx,'normal',8000)).lore,'门房认识玩家');
});
test('real generation interceptor prepares one judge request, preserves floor on retries, commits after narration, isolates chats',async()=>{
 const key='char:card.png:one';const config={enabledChats:{[key]:true},chatProfiles:{[key]:{rpgMode:'plus',rpgPages:pages.map(p=>p[0]),rpgJudge:true,events:[],reactions:[]}},judgeRoute:'main'};
 let requests=0, persisted=0,fail=true;
 const events=new EventEmitter();
 const ctx={chatId:'one',characterId:0,characters:[{avatar:'card.png',data:{description:'乐谱修复师'}}],chat:[{is_user:true,mes:'检查邀请函'}],
 extensionSettings:{larre_winmiu_v1:config},extensionPrompts:{},eventTypes:{MESSAGE_RECEIVED:'received',GENERATION_ENDED:'ended',CHAT_CHANGED:'changed'},eventSource:events,
 generateRaw:async req=>{requests++;assert.match(JSON.stringify(req.prompt),/乐谱修复师/);if(fail)return 'oops';return JSON.stringify({checks:[check({dc:1})],effects:[change()],seconds:5});},
 async saveChat(){persisted++;},saveSettingsDebounced(){},setExtensionPrompt(id,value){this.extensionPrompts[id]={value};}};
 globalThis.SillyTavern={getContext:()=>ctx};
 globalThis.document=Object.assign(new EventTarget(),{readyState:'loading',scripts:[]});
 const mod=await import('../index.js?campaign-test');mod.onActivate();
 let stopped=0;const hook=globalThis.LarreDiceIndependentInterceptor;const generate=type=>hook([],8000,()=>stopped++,type);
 await generate('normal');assert.equal(stopped,1);assert.deepEqual(ctx.extensionPrompts,{});
 fail=false;await generate('normal');assert.equal(stopped,1);assert.match(Object.values(ctx.extensionPrompts)[0].value,/本楼已结算/);assert.equal(currentState(ctx.chat).seconds,0);
 ctx.chat.push({mes:'门房收下了邀请函。'});events.emit('received',1,'normal');events.emit('ended');assert.equal(currentState(ctx.chat).seconds,5);
 await generate('regenerate');assert.equal(requests,2);ctx.chat[1]={mes:'门房点了点头。'};events.emit('received',1,'regenerate');assert.equal(currentState(ctx.chat).seconds,5);
 ctx.chatId='two';ctx.chat=[];events.emit('changed');await generate('normal');assert.deepEqual(ctx.extensionPrompts,{});assert.equal(currentState(ctx.chat).seconds,0);assert.ok(persisted>=2);
});

test('default RPG uses only the main reply, rejects missing or conflicting records, and locks the valid swipe',async()=>{
 const key='char:card.png:one';
 const config={enabledChats:{[key]:true},chatProfiles:{[key]:{rpgMode:'plus',rpgPages:pages.map(p=>p[0]),events:[],reactions:[]}},
  judgeEnabled:true,judgeRoute:'custom',judgeAddress:'https://unused.invalid'};
 const events=new EventEmitter(), unexpected=[];
 const forbidden=name=>()=>{unexpected.push(name);throw Error(name);};
 const ctx={chatId:'one',characterId:0,characters:[{avatar:'card.png'}],chat:[{is_user:true,mes:'检查邀请函'}],
  extensionSettings:{larre_winmiu_v1:config},extensionPrompts:{},eventTypes:{MESSAGE_RECEIVED:'received',GENERATION_ENDED:'ended',CHAT_CHANGED:'changed'},eventSource:events,
  generateRaw:forbidden('generateRaw'),generateQuietPrompt:forbidden('generateQuietPrompt'),getWorldInfoPrompt:forbidden('duplicate lore scan'),
  async saveChat(){},saveSettingsDebounced(){},setExtensionPrompt(id,value){this.extensionPrompts[id]={value};}};
 globalThis.SillyTavern={getContext:()=>ctx};
 globalThis.document=Object.assign(new EventTarget(),{readyState:'loading',scripts:[]});
 const mod=await import('../index.js?inline-campaign');mod.onActivate();
 const generate=async type=>{await globalThis.LarreDiceIndependentInterceptor([],8000,forbidden('abort'),type);return Object.values(ctx.extensionPrompts)[0].value;};
 const receive=(mes,type)=>{
  ctx.chat[1]={mes,swipes:['旧候选',mes],swipe_id:1,swipe_info:[{},{}],extra:{display_text:mes}};
  events.emit('received',1,type);events.emit('ended');
 };
 const oldFetch=globalThis.fetch;globalThis.fetch=forbidden('extra fetch');
 try{
  const prompt=await generate('normal');
  assert.match(prompt,/随主楼结算/);
  const turn=ctx.chat[0].extra.larreDiceFloorV2;
  const expected=turn.campaignDice[20][0]>=12;
  const marker=plan=>'<!--LR-'+turn.token+' '+JSON.stringify(plan)+' -->';
  const plan={checks:[check()],effects:[change()],seconds:5,expected:[expected]};
  receive('一楼正文','normal');assert.match(turn.campaignIssue.reason,/缺少/);assert.equal(currentState(ctx.chat).seconds,0);
  assert.equal(await generate('regenerate'),prompt);
  receive('保留这句。'+marker({...plan,expected:[!expected]}),'regenerate');
  const disputed=ctx.chat[1].extra.larreDiceReports.plus;
  assert.equal(disputed.partial,true);assert.equal(disputed.counts.used[20],1);
  assert.match(reportText(disputed),/主楼已注入 \d+ 颗/);
  assert.ok(!/未用 \d+ 颗/.test(reportText(disputed)));
  assert.match(turn.campaignIssue.reason,/核对不符/);assert.equal(ctx.chat[1].mes,'保留这句。');assert.equal(turn.campaign,undefined);
  assert.equal(turn.campaignIssue.receipt.swipe,1);
  assert.deepEqual(JSON.parse(turn.campaignIssue.receipt.record).expected,[!expected]);
  await generate('swipe');
  receive('检查了笔迹。'+marker(plan),'swipe');
  assert.equal(ctx.chat[1].swipe_info[1].extra.larreDiceReports.plus.settled,true);
  const supplied={...poolSizes(turn.campaignDice),100:turn.dice.length};
  assert.deepEqual(turn.diceReports.plus.supply.pool,supplied);
  assert.equal(currentState(ctx.chat).seconds,5);assert.equal(turn.campaignIssue,undefined);
  assert.equal(ctx.chat[1].swipes[0],'旧候选');assert.equal(ctx.chat[1].swipes[1],'检查了笔迹。');assert.equal(ctx.chat[1].extra.display_text,'检查了笔迹。');
  assert.equal(turn.campaign.rolls[0].dice[0],turn.campaignDice[20][0]);
  assert.match(await generate('continue'),/本楼已结算/);
  receive('检查了笔迹。他收好信。','continue');assert.equal(currentState(ctx.chat).seconds,5);
  assert.equal(turn.diceReports.plus.reused,true);assert.deepEqual(turn.diceReports.plus.supply.pool,supplied);
  ctx.chat.push({is_user:true,mes:'晚上好。'});await generate('normal');
  const next=ctx.chat[2].extra.larreDiceFloorV2;
  ctx.chat.push({mes:'晚上好。<!--LR-'+next.token+' {"checks":[],"effects":[],"expected":[]} -->'});
  events.emit('received',3,'normal');assert.equal(next.campaign.rolls.length,0);assert.equal(currentState(ctx.chat).seconds,5);
  assert.deepEqual(unexpected,[]);
 }finally{globalThis.fetch=oldFetch;}
});

test('inline dice queues are independent by die type and survive a JSON round trip',()=>{
 const ctx={chat:[{is_user:true,mes:'看看展品'}]}, turn={token:'0123456789abcdef',dice:[20,38,89,70],events:{items:[],order:[]},reactions:{items:[],order:[]}};
 const frame=prepareInline(ctx,turn,{},()=>.99), saved=JSON.parse(JSON.stringify(turn));
 const checks=[check({kind:'table',sides:6,options:['来信','纪念章']}),check({mode:'adv',kind:'opposed',opponentMod:0}),check({when:-2})];
 const plan={checks,effects:[],expected:['纪念章',true,null]};
 assert.equal(prepareInline(ctx,saved,{},()=>{throw Error('unexpected redraw');}).prompt,frame.prompt);
 const result=settleInline(saved,frame,JSON.stringify(plan));assert.deepEqual(result.rolls[1].dice,[20,20]);assert.equal(result.rolls[0].total,6);assert.ok(result.rolls[2].skipped);
 assert.throws(()=>settleInline(saved,frame,JSON.stringify({...plan,expected:['来信',true,null]})),/核对不符/);
});

test('selected pages constrain prompts, dice consumption, dependent effects, timers and cached narration',()=>{
 const ctx={chat:[{is_user:true,mes:'查看自己的状态'}]},turn={token:'0123456789abcdef',dice:[5,15,80,40],events:{items:[],order:[]},reactions:{items:[],order:[]}};
 const frame=prepareInline(ctx,turn,{},()=>.5);assert.match(frame.prompt,/profile=个人档案/);
 assert.doesNotMatch(frame.prompt,/载具改装|基地农牧|训练经验|物资仓库|探索与遭遇|"events"|"reactions"/);
 const plan={checks:[check({page:'skills'}),check({page:'profile',dc:10}),check({page:'profile',when:-1})],expected:[true,true,null],
  effects:[change(),change({field:'档案',name:'身份',op:'note',value:'来访者'}),change({field:'属性',name:'意志',value:1,when:-1})],
  training:{who,skill:'观察',hours:1,score:12},exploration:{area:'甲',risk:2},timers:[{module:'growth',who,name:'测试',after:2,reason:'旧事项'}],seconds:3600};
 const c=settleInline(turn,frame,JSON.stringify(plan));assert.deepEqual(c.rolls.filter(r=>!r.skipped).map(r=>r.dice),[[11]]);
 assert.deepEqual(c.changes.map(e=>e.field),['档案']);assert.equal(c.notes.length,0);turn.campaign=c;
 assert.equal(prepareInline(ctx,turn,{},()=>.1).campaign,c);
 const other=prepareInline(ctx,turn,{rpgPages:['storage']},()=>.1);assert.ok(other.prompt);assert.doesNotMatch(other.prompt,/profile=|本楼已结算/);
 const s=settleInline(turn,other,JSON.stringify({checks:[],effects:[change(),...plan.effects.slice(1)],expected:[]}));assert.deepEqual(s.changes.map(e=>e.field),['物品']);
 const multiple=prepareInline(ctx,turn,{rpgPages:['skills','vehicle']},()=>.1);assert.match(multiple.prompt,/skills=能力技能、vehicle=载具改装/);
 const guarded=settleInline(turn,multiple,JSON.stringify({checks:[check({page:'base',module:'home'}),check({page:'skills',dc:10})],expected:[false,true],effects:[]}));
 assert.equal(guarded.rolls.length,1);assert.deepEqual(guarded.rolls[0].dice,[11]);
});
test('empty page selection bypasses pre-judge and main injection, even when the judge is on',async()=>{
 const key='char:c.png:c', cfg={enabledChats:{[key]:true},chatProfiles:{[key]:{rpgMode:'plus',rpgJudge:true,rpgPages:[]}}};
 const calls=[];const ctx={chatId:'c',characterId:0,characters:[{avatar:'c.png'}],chat:[{is_user:true,mes:'发言'}],extensionSettings:{larre_winmiu_v1:cfg},extensionPrompts:{},eventSource:new EventEmitter(),eventTypes:{},setExtensionPrompt:()=>calls.push('inject'),generateRaw:()=>calls.push('judge')};
 globalThis.SillyTavern={getContext:()=>ctx};globalThis.document=Object.assign(new EventTarget(),{readyState:'loading',scripts:[]});
 (await import('../index.js?empty-pages')).onActivate();await globalThis.LarreDiceIndependentInterceptor([],8000,()=>calls.push('abort'),'normal');
 assert.deepEqual(calls,[]);assert.equal(ctx.chat[0].extra,undefined);assert.deepEqual((await currentTables(ctx,[])).tables.size,0);
});
test('pre-judge and home data apply the same page selection',async()=>{
 const {prepareCampaign}=await import('../rpg-host.js');let calls=0;const turn={token:'0123456789abcdef',dice:[5],events:{items:[],order:[]},reactions:{items:[],order:[]}};
 const ctx={chat:[{is_user:true,mes:'查阅纸张'}],generateRaw:async req=>{calls++;assert.match(req.prompt[0].content,/storage=物资仓库/);assert.doesNotMatch(req.prompt[0].content,/基地农牧|个人档案|exploration:/);return JSON.stringify({checks:[],effects:[change(),change({field:'信任'})]});}};
 const r=await prepareCampaign(ctx,{judgeRoute:'main',diceLimit:5},turn,{rpgPages:['storage']},'normal',8000,new AbortController().signal,()=>.5);assert.equal(calls,1);assert.deepEqual(r.changes.map(e=>e.field),['物品']);
 const card={data:{character_book:{entries:[{name:'仓库表',content:'|物品|数量|\n|---|---|\n|纸张|3|'},{name:'主角状态表',content:'|姓名|称号|\n|---|---|\n|甲|读者|'}]}}};
 assert.deepEqual([...(await currentTables({characters:[card],characterId:0},['profile'])).tables.keys()],['protagonist_status']);
});

test('campaign uses the floor’s rules for normal difficulty and opposed ties, and keeps existing receipts',()=>{
 const ctx={chat:[{is_user:true,mes:'检查印章'}]}, profile={rpgPages:['profile']};
 const turn={token:'cafe',dice:[11,11,11],events:{items:[],order:[]},reactions:{items:[],order:[]},
     houseRules:{difficulty:-3,actorWinsTies:true,note:'普通对话免检定。'}};
 const frame=prepareInline(ctx,turn,profile,()=>.5);
 assert.match(frame.prompt,/普通对话免检定/);assert.match(frame.prompt,/总值相同算行动方成功/);
 const checks=[check({kind:'check',dc:13}),check({kind:'opposed',opponentMod:0}),check({kind:'save',dc:13})];
 const result=settleInline(turn,frame,JSON.stringify({checks,effects:[],expected:[true,true,false]}));
 assert.deepEqual(result.rolls.map(r=>r.dc),[10,11,13]);
 turn.campaign=result;profile.houseRules={difficulty:7,actorWinsTies:false,note:'新规则'};
 assert.equal(prepareInline(ctx,turn,profile,Math.random).campaign,result);
 const old={...turn,campaign:undefined,houseRules:undefined};
 const oldFrame=prepareInline(ctx,old,profile,()=>.5);
 assert.doesNotMatch(oldFrame.prompt,/普通对话免检定|新规则/);
 assert.deepEqual(settleInline(old,oldFrame,JSON.stringify({checks,effects:[],expected:[false,false,false]})).rolls.map(r=>r.dc),[13,11,13]);
});
