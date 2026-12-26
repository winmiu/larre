import test from 'node:test';
import assert from 'node:assert/strict';
import {rpgExpression,settleRpgTrait} from '../rpg-traits.js';
import {personalityRecord,rpgTraitView} from '../personality.js';
import {traitSources,traitAuditTerms} from '../rpg-traits.js';
import {cardMeters} from '../scene-data.js';
import {stringHash} from '../reply-audit.js';

const token='000000000000000a';
const user=mes=>({is_user:true,mes});
const actor={name:'江月',data:{personality:'寡言65%'}};
const tableCard={name:'城市模拟器',data:{character_book:{entries:[
    {content:'姓名：方安\n代称：方先生\n性格：谨慎75%'},
    {content:'姓名：余曦\n性格：外向'},
]}}};
const chat=(text,card=actor)=>({characterId:0,characters:[structuredClone(card)],chat:[user(text)]});
const start=(ctx,t,rand,scene)=>{
    const i=ctx.chat.findLastIndex(m=>m.is_user),facts=cardMeters(ctx,i);
    const hint=rpgExpression(ctx,t,facts,i,scene,rand);
    return {hint,pending:{turn:t,personality:personalityRecord(ctx,facts,hint),log(){}}};
};
const noDraw=()=>assert.fail('unexpected d100');
function receive(pending,body,record){
    const tag=record?'<!--LP-'+pending.turn.token+' '+record+'-->':'';
    const accounting='<!--LR-'+pending.turn.token+' keep-->';
    const mes=body+tag+accounting;
    const m={mes,swipe_id:1,swipes:['旧分支',mes],extra:{display_text:mes}};
    settleRpgTrait(m,pending);
    assert.equal(m.mes,body+accounting);
    assert.equal(m.extra.display_text,m.mes);
    assert.deepEqual(m.swipes,['旧分支',m.mes]);
    return pending.personality;
}

test('RPG picks one actual participant; absent, quoted, status-only or unrelated people do not draw',()=>{
    const ctx=chat('我向方先生请教。',tableCard);
    const {hint}=start(ctx,{token},()=>0);
    assert.equal(hint.who,'方安');
    assert.equal(hint.check.trait,'谨慎');
    assert.doesNotMatch(hint.line,/余曦/);
    ctx.chatMetadata={variables:{stat_data:{角色:{方安:{在场:false}}}}};
    assert.equal(start(ctx,{token},noDraw).hint.line,'');
    ctx.chatMetadata={};
    ctx.chat.unshift({mes:'<content>店员倒了茶。</content><status_panel>方安 余曦</status_panel>'});
    for(const text of ['我向他摇头。','我想起方安。','我向店员点头。','我问方安和余曦之间的传闻。']){
        ctx.chat[1]=user(text);
        assert.equal(start(ctx,{token},noDraw).hint.line,'');
    }
    ctx.chat[1]=user('余曦与方安交涉。');
    const scene={cases:[{kind:'opposed',actor:'方安',other:'余曦'}]};
    let count=0;
    assert.equal(start(ctx,{token},()=>{count++;return .6;},scene).hint.who,'方安');
    assert.equal(count,1);
});

test('RPG same-floor swipes reuse one draw and require new evidence in visible prose',()=>{
    const ctx=chat('我问江月要不要出门。'),t={token};
    const first=start(ctx,t,()=>.64),check=structuredClone(first.hint.check);
    assert.equal(check.roll,65);assert.equal(check.rate,65);assert.equal(check.hit,true);
    const row=receive(first.pending,'<content>江月垂眼看表。</content>','先等片刻|江月垂眼看表');
    assert.equal(row.quote,'江月垂眼看表');assert.equal(row.intent,'先等片刻');
    const saved=structuredClone(t);
    for(const [body,record] of [
        ['他起身了。','先等片刻|江月垂眼看表'],
        ['他冲过去了。','立即出手|他冲过去了'],
        ['<story_prep>江月垂眼看表</story_prep><content>他起身了。</content>','先等片刻|江月垂眼看表'],
        ['他起身了。<status_panel>江月垂眼看表</status_panel>','先等片刻|江月垂眼看表'],
        ['他起身了。',''],
        ['他起身了。','99|改判|其他性格|他起身了'],
    ]){
        const retry=start(ctx,saved,noDraw);
        assert.ok(retry.hint.line.includes('先等片刻'));
        assert.ok(retry.hint.line.includes('LP-'+token));
        assert.ok(!retry.hint.line.includes('江月垂眼看表'));
        const fresh=receive(retry.pending,body,record);
        assert.equal(fresh.quote,'');assert.equal(fresh.intent,undefined);
        assert.deepEqual(fresh.check,check);
        assert.equal(saved.rpgTrait.result.intent,'先等片刻');
    }
    const newRow=receive(start(ctx,saved,noDraw).pending,'他摁下计时器。','先等片刻|他摁下计时器');
    assert.equal(newRow.quote,'他摁下计时器');
    assert.deepEqual(newRow.check,check);assert.equal(row.quote,'江月垂眼看表');
    saved.token='000000000000000b';
    const reroll=start(ctx,saved,()=>.99).hint;
    assert.equal(reroll.check.roll,100);assert.equal(reroll.check.hit,false);
    assert.equal(reroll.intent,undefined);
});

test('upgraded RPG hit with saved intent but no quote can verify a new response without rerolling',()=>{
    const ctx=chat('我问江月。');
    const check={who:'江月',name:'主要性格',trait:'寡言',roll:5,rate:51,hit:true};
    const t={token,diceReports:{plus:{}},traitDecision:{token,signature:stringHash(ctx.chat[0].mes),
        result:{who:'江月',check,intent:'先等片刻',line:'过期提示',reason:'过期摘录',quote:''}}};
    const {hint,pending}=start(ctx,t,noDraw);
    assert.ok(hint.line.includes('LP-'+token));
    assert.doesNotMatch(hint.reason+hint.line,/过期/);
    const row=receive(pending,'江月抬手看表。','先等片刻|江月抬手看表');
    assert.deepEqual(row.check,check);assert.equal(row.quote,'江月抬手看表');
});

test('RPG next turn follows only the selected, still visible decision; closing it clears inertia',()=>{
    const ctx=chat('我问江月。');
    const first=receive(start(ctx,{token},()=>0).pending,'他垂眼看表。','先等片刻|他垂眼看表');
    const msg={name:'江月',mes:'他垂眼看表。',extra:{larrePersonality:first},swipe_id:0,
        swipe_info:[{extra:{larrePersonality:first}},{extra:{}}]};
    ctx.chat.push(msg,user('我问江月接下来怎么办。'));
    const next=()=>start(ctx,{token:'abcd000000000000'},()=>.2);
    assert.match(next().hint.line,/先等片刻/);
    msg.swipe_id=1;assert.doesNotMatch(next().hint.line,/先等片刻/);
    msg.swipe_id=0;msg.mes='他转身离开。';
    assert.doesNotMatch(next().hint.line,/先等片刻/);
    msg.mes='他垂眼看表。';
    const ended=receive(next().pending,'车来了。','E');
    assert.equal(ended.intent,'');
    ctx.chat.push({mes:'车来了。',extra:{larrePersonality:ended}},user('我向江月告别。'));
    assert.doesNotMatch(next().hint.line,/先等片刻/);
});
test('editing a floor into an unrelated memory clears the obsolete decision',()=>{
    const ctx=chat('我问江月。'),t={token};
    start(ctx,t,()=>0);
    assert.ok(t.rpgTrait);
    ctx.chat[0].mes='我想起江月。';
    const {pending}=start(ctx,t,noDraw);
    assert.equal(t.rpgTrait,undefined);
    assert.equal(settleRpgTrait({mes:'天色晚了。'},pending),false);
    assert.equal(pending.personality.check,undefined);
});

test('scenario aliases stay local and a miss cannot appoint an untested replacement',()=>{
    const ctx=chat('“不去，除非你赢了比赛。”',{name:'城市模拟器',data:{character_book:{entries:[
        {content:'姓名：未知\n代称：店长\n秘密：真名字是「陈知」，尚未公开\n性格：精明、极度好胜、偶尔冲动'},
        {comment:'TavernDB-ACU-CustomExport-重要角色表-1',content:'| 店长 | 门店 | 在场 | 其他 |'}
    ]}}});
    const prev={mes:'<content>陈知问她要不要去。'+'风声。'.repeat(165)+'</content><status_panel>---当前交互NPC列表---\n[店长|交谈]\n</status_panel>'};
    ctx.chat.unshift(prev);
    const t={token};
    const h=start(ctx,t,()=>.99).hint;
    assert.equal(h.who,'店长');assert.equal(h.check.trait,'极度好胜');assert.equal(h.check.hit,false);
    assert.equal(h.check.items.length,1);assert.equal(h.check.hit,false);
    assert.match(h.line,/本次收住/);assert.doesNotMatch(h.line,/好胜/);
    assert.doesNotMatch(h.line,/精明|偶尔冲动/);
    assert.doesNotMatch(JSON.stringify(t),/陈知|尚未公开/);
    assert.match(traitSources(ctx,1),/世界书性格 1 人.*ACU 在场 1 人.*交互名单 1 人/);
    assert.deepEqual(start(ctx,t,noDraw).hint,h);
    const hit=start(ctx,{token},()=>0).hint;
    assert.equal(hit.check.rate,h.check.rate);assert.match(hit.line,/体现「好胜」/);
    assert.equal(hit.check.trait,'极度好胜');
    ctx.chat[1]=user('我对医生说：“你能帮忙吗？”');
    assert.equal(start(ctx,{token},noDraw).hint.line,'');
    ctx.chat[1]=user('我自己睡下了。');
    assert.equal(start(ctx,{token},noDraw).hint.line,'');
    ctx.chat[1]=user('我摇头拒绝比赛。');prev.mes='<content>路人走过。</content><status_panel>[店长态度|冷静]</status_panel>';
    assert.equal(start(ctx,{token},noDraw).hint.line,'');
    prev.mes='<content>陈知问她要不要去。'+'风声。'.repeat(165)+'</content>';
    assert.match(start(ctx,{token},()=>0).hint.focus,/ACU/);
});

test('a short change can refer to the previous decision maker without naming them',()=>{
    const card={name:'远航模拟器',data:{character_book:{entries:[
        {content:'姓名：领队\n秘密：本名是「安宁」，未公开\n性格：体贴60%、谨慎、好胜'},
        {content:'姓名：同伴\n性格：谨慎'},
    ]}}};
    const ctx=chat('我最近的胃口越来越差。',card);
    const before='<content>安宁放下杯子，“午饭照送。”同伴关好窗户。</content>';
    const list='<status_panel>当前互动人物列表\n[领队|在场]\n[同伴|在场]</status_panel>';
    ctx.chat.unshift({mes:before+list});
    const t={token},h=start(ctx,t,()=>.2).hint;
    assert.equal(h.who,'领队');
    assert.equal(h.check.items.length,1);
    assert.equal(h.check.rate,60);
    assert.match(h.reason,/上楼安排.*饮食/);
    assert.match(h.line,/知情且须回应/);
    assert.doesNotMatch(JSON.stringify(t),/安宁|同伴|好胜|午饭照送/);
    assert.equal(start(ctx,t,noDraw).hint.line,h.line);
    ctx.chat[0].mes='安宁转身整理背包，“先收好雨衣，午餐照送。”'+list;
    ctx.chat[1]=user('我的饭量逐渐减退。');
    const indirect=start(ctx,{token},()=>.5).hint;
    assert.equal(indirect.who,'领队');
    assert.match(indirect.reason,/饮食/);
    assert.doesNotMatch(indirect.line,/安宁|照送/);
    ctx.chat[0].mes='<content>安宁答道：“餐食你让人准备好。”同伴安静地走了。</content>'+list;
    ctx.chat[1]=user('我还是吃不下饭。');
    assert.equal(start(ctx,{token},()=>.5).hint.who,'领队');
    for(const [previous,now] of [
        [before,'我吃完了饭。'],[before,'我无法按时付款。'],[before,'假如我吃不下饭。'],
        [before,'转场，我越来越吃不下。'],[before,'我对医生说：“我吃不下了。”'],
        ['<content>安宁看了看钟。</content><status_panel>安宁安排了晚饭。</status_panel>','我吃不下了。'],
        ['安宁没有安排晚饭。','我吃不下了。'],['安宁安排晚饭。同伴安排送饭。','我吃不下了。'],
        ['安宁听从同伴的安排送饭。','我吃不下了。'],
        [before,'她的饭量逐渐减退。'],[before,'他吃不下了。'],[before,'我的妹妹胃口越来越差。'],
        [before,'她最近胃口不好，吃不下了。'],
        ['安宁安排晚饭。安宁随后取消晚饭安排。','我吃不下了。'],
        ['安宁坐在一旁，护士安排晚饭。','我吃不下了。'],
        ['安宁说：“医生要求你按时吃药。”','我拒绝。'],
        ['安宁要求你按时喝水。','我按时喝水，但无法出发了。'],
    ]){
        ctx.chat[0].mes=previous+list;ctx.chat[1]=user(now);
        assert.equal(start(ctx,{token},noDraw).hint.line,'',now);
    }
    ctx.chat[0].mes=before+'<status_panel>当前互动人物列表\n[同伴|在场]</status_panel>';
    ctx.chat[1]=user('我吃不下了。');
    assert.equal(start(ctx,{token},noDraw).hint.line,'');
});

test('a short refusal keeps the subject of a direct request, including care and commitments',()=>{
    const ctx=chat('我摇头。',{name:'方安',data:{personality:'体贴、守信'}});
    ctx.chat.unshift({name:'方安',mes:'方安叮嘱你必须按时服药。'});
    for(const text of ['我摇了摇头。','我不愿意。','“我不愿意。”','我说：“不行。”']){
        ctx.chat[1]=user(text);
        const h=start(ctx,{token},()=>.3).hint;
        assert.equal(h.check.trait,'体贴',text);
        assert.match(h.reason,/照料/);
    }
    ctx.chat[0].mes='方安安排明早出发。';
    ctx.chat[1]=user('我没吃饭，也赶不上出发了。');
    assert.equal(start(ctx,{token},()=>.3).hint.check.trait,'守信');
});

test('a short scene can use a custom condition or direct accusation without a name',()=>{
    const ctx=chat('钟楼鸣响了。',{name:'城镇模拟器',data:{character_book:{entries:[
        {content:'姓名：方安\n性格：钟楼鸣响时保持沉默；伪善；控制欲'},
    ]}}});
    const roster='<status_panel>当前互动人物列表\n[方安|在场]</status_panel>';
    ctx.chat.unshift({mes:'方安走上台阶。'+roster});
    assert.equal(start(ctx,{token},()=>.2).hint.check.trait,'保持沉默');
    ctx.chat[1]=user('钟楼并没有鸣响。');
    assert.equal(start(ctx,{token},noDraw).hint.line,'');
    ctx.chat[1]=user('“你少在我面前假惺惺的。”');
    assert.deepEqual(start(ctx,{token},()=>.2).hint.check.items.map(i=>i.trait),['伪善']);
    ctx.chat[1]=user('我自己决定。');
    const openChoice=start(ctx,{token},()=>.2).hint.check;
    assert.equal(openChoice.items.length,1);
    assert.ok(['伪善','控制欲'].includes(openChoice.trait));
    assert.match(openChoice.basis,/互动取样/);
    ctx.chat[0].mes='风声。'+roster;
    ctx.chat[1]=user('钟楼鸣响了。');
    assert.equal(start(ctx,{token},noDraw).hint.line,'');
});

test('a private aside cannot trigger a draw through a pronoun or named addressee',()=>{
    const ctx=chat('',tableCard);
    ctx.chat.unshift({mes:'方安坐了下来。<status_panel>当前互动人物列表\n[方安|在场]</status_panel>'});
    for(const text of ['我说：“谢谢你。”心里猜这里有陷阱。','我对方安说：“放心。”我暗想这里有陷阱。',
        '我心想：“方安会不会察觉陷阱？”','我对方安说：“谢谢。”心想：“不该说。但这里有陷阱。”']){
        ctx.chat[1]=user(text);
        assert.equal(start(ctx,{token},noDraw).hint.line,'',text);
    }
    ctx.chat[1]=user('我对方安说：“这里有陷阱。”我暗想他会如何反应。');
    assert.equal(start(ctx,{token},()=>.3).hint.check.trait,'谨慎');
});

test('a changed plan, direct refusal or active dialogue works with different cards',()=>{
    const ctx=chat('我赶不上出发了。',tableCard);
    ctx.chat.unshift({mes:'方先生安排明早出发。'});
    assert.equal(start(ctx,{token},()=>.8).hint.who,'方安');
    ctx.chat[0].mes='方安嘱咐你：“必须带上印章。”';
    ctx.chat[1]=user('我摇了摇头。');
    assert.equal(start(ctx,{token},()=>.8).hint.who,'方安');
    ctx.chat[0].mes='方先生低头思索。<status_panel>当前互动人物列表\n[方安|在场]</status_panel>';
    ctx.chat[1]=user('我说道：“这里有陷阱。”');
    assert.equal(start(ctx,{token},()=>.8).hint.who,'方安');
    ctx.chat[1]=user('我说道：“吃完了。”');
    assert.equal(start(ctx,{token},noDraw).hint.line,'');
    ctx.chat[1]=user('我说道：“吃完了。”我心里觉得有陷阱。');
    assert.equal(start(ctx,{token},noDraw).hint.line,'');
});

test('two distinct cues, one choice, no extra draws on retry or continuation',()=>{
    const ctx=chat('我当众拒绝江月的安排。',{name:'江月',data:{personality:'被拒绝时沉默80%；爱面子60%、多疑、从不背叛'}});
    for(const values of [[.01,.01],[.01,.99],[.99,.01],[.99,.99]]){
        const t={token};let n=0;
        const {hint,pending}=start(ctx,t,()=>values[n++]);
        assert.equal(n,2);assert.equal(hint.check.items.length,2);
        assert.deepEqual(hint.check.items.map(i=>i.hit),values.map(v=>v<.5));
        assert.doesNotMatch(hint.line,/多疑|背叛|d100|%/);
        assert.equal(hint.line.split('<!--LP-').length,2);
        assert.match(hint.line,/不反转人设/);
        assert.equal(hint.line.includes('合为一个反应'),values.every(v=>v<.5));
        const row=receive(pending,'江月合上了书。','暂停讨论|江月合上了书');
        const frozen=start(ctx,structuredClone(t),noDraw).hint;
        assert.deepEqual(frozen.check.items,row.check.items);
        assert.equal(frozen.intent,'暂停讨论');
        ctx.chat[0].mes='我路过江月的书房。';
        assert.equal(start(ctx,t,noDraw).hint.line,'');
        assert.equal(t.rpgTrait,undefined);
        ctx.chat[0].mes='我当众拒绝江月的安排。';
    }
});

test('a different hit cannot bring a missed motive back via the last decision',()=>{
    const ctx=chat('我拒绝江月的安排。',{name:'江月',data:{personality:'被拒绝时沉默80%；爱面子60%'}});
    const prior=receive(start(ctx,{token},()=>0).pending,'江月收走了钥匙。','收走钥匙|江月收走了钥匙');
    ctx.chat.push({mes:'江月收走了钥匙。',extra:{larrePersonality:prior}},user('我接着当众拒绝江月的安排。'));
    const next=values=>start(ctx,{token:'abcd000000000000'},()=>values.shift()).hint;
    const h=next([.99,.01]);
    assert.match(h.line,/本次收住/);assert.doesNotMatch(h.line,/沉默/);
    assert.match(h.line,/体现「爱面子」/);
    assert.doesNotMatch(h.line,/收走钥匙/);
    assert.match(next([.01,.01]).line,/收走钥匙/);
});

test('selected reply, skip and unrelated scene do not inherit an older hit',()=>{
    const ctx=chat('我问江月。'),t={token};
    const prior=receive(start(ctx,t,()=>0).pending,'江月收好信。','收好信|江月收好信');
    ctx.chat.push({mes:'江月收好信。',extra:{larrePersonality:prior}},user('我问江月明日安排。'));
    assert.doesNotMatch(start(ctx,{token},()=>.8).hint.line,/收好信/);
    const f={token};ctx.chat[2]={is_user:true,mes:'我在家吃饭。',extra:{larreDiceFloorV2:f}};
    start(ctx,f,noDraw);
    ctx.chat.push({mes:'午餐结束。'});
    assert.match(rpgTraitView(ctx,'江月').status,/本楼跳过/);
    ctx.chat.push(user('我接着问江月。'));
    assert.doesNotMatch(start(ctx,{token},()=>.1).hint.line,/收好信/);
    ctx.chat[2].mes='已改';assert.equal(rpgTraitView({...ctx,chat:ctx.chat.slice(0,4)},'江月').status,undefined);
});

test('an old skipped floor retries after the cast loads; a miss stays locked and its trait is absent from the cue',()=>{
    const ctx=chat('我望着她流下泪来。',{name:'小镇模拟器',data:{character_book:{entries:[]}}});
    ctx.chat.unshift({mes:'陈青走到你面前。<status_panel>当前互动人物列表\n[陈青|在场]</status_panel>'});
    const t={token,campaign:{locked:true}};
    assert.equal(start(ctx,t,noDraw).hint.line,'');
    assert.ok(t.rpgTraitSkip);
    ctx.characters[0].data.character_book.entries.push({content:'姓名：陈青\n性格：极度控制欲32%；听到钟声时沉默'});
    const {hint}=start(ctx,t,()=>.98);
    assert.equal(hint.who,'陈青');
    assert.equal(hint.check.items.length,1);
    assert.equal(hint.check.rate,32);
    assert.equal(hint.check.roll,99);
    assert.match(hint.check.basis,/当面回应/);
    assert.doesNotMatch(hint.line,/控制欲|沉默/);
    assert.match(hint.line,/本次收住/);assert.doesNotMatch(hint.line,/自行选择/);
    assert.ok(traitAuditTerms(ctx,1,hint,cardMeters(ctx,1)).includes('控制欲'));
    assert.equal(t.rpgTraitSkip,undefined);
    assert.deepEqual(start(ctx,structuredClone(t),noDraw).hint,hint);
    assert.deepEqual(t.campaign,{locked:true});
});

test('an exchange can select a single eligible facet, never a whole list or an absent bystander',()=>{
    const ctx=chat('我把委托书推回给他。',{name:'小镇模拟器',data:{character_book:{entries:[
        {content:'姓名：方青\n性格：伪善、极度控制欲、好面子；遇到大雨时发怒'},
        {content:'姓名：柯宁\n性格：谨慎'},
    ]}}});
    ctx.chat.unshift({mes:'柯宁刚离开。方青坐在对面。<status_panel>当前互动人物列表\n[方青|在场]</status_panel>'});
    let n=0;
    const h=start(ctx,{token},()=>{n++;return 0;}).hint;
    assert.equal(n,1);assert.equal(h.who,'方青');assert.equal(h.check.items.length,1);
    assert.doesNotMatch(h.line,/发怒|谨慎|极度/);
    ctx.chat[0].mes='方青和柯宁在你面前坐下。<status_panel>当前互动人物列表\n[方青|在场]\n[柯宁|在场]</status_panel>';
    assert.equal(start(ctx,{token},noDraw).hint.line,'');
});
