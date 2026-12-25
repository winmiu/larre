import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareInline,settleInline,prepareCampaign,narration} from '../rpg-host.js';
import {rpgScene,rememberRpgScene,collectRpgEvidence} from '../rpg-scene.js';
import {reviewBargain} from '../rpg-terms.js';
import {boundaryFor,boundaryPrompt} from '../world-boundary.js';
import {currentTables} from '../rpg-sheets.js';

const profile={rpgMode:'plus',rpgPages:['profile','storage','party'],autoGrowth:false};
const turn=(dice=[15,10,11,18])=>({token:'1234567890abcdef',dice:[88,17,32],campaignDice:{20:dice},events:{items:[]},reactions:{items:[]}});
const world=[
    {comment:'🌍NPC生成',constant:true,content:'NPC生成规则:\n - 每次出场需有自己的利益\n - 在山间寻找隐秘的石门\n互动原则:\n - NPC不会无条件对{{user}}好，所有让步都需要代价'},
    {content:'姓名：青岚\n职业：使者\n魅力：14\n筹码：原始印信\n退路：有备选方案'},
    {content:'姓名：平川\n职业：领主\n意志：16\n时间压力：紧急'},
];
function ctx(entries=world,text='青岚与平川谈判。'){
    return {characterId:0,chatId:'test',characters:[{name:'林海模拟器',data:{character_book:{entries}}}],
        chatMetadata:{},chat:[{mes:'冬季到来。'},{is_user:true,mes:text}],generateRaw:()=>assert.fail('no calls in inline mode')};
}
const play=(record,body='青岚与平川正在谈判。',faces,source=ctx())=>{
    const t=turn(faces),f=prepareInline(source,t,profile,()=>.5);
    return {f,r:settleInline(t,f,JSON.stringify(record),true,body)};
};

test('one supported concession, no automatic approval of other conditions even on a natural 20',()=>{
    const {f,r}=play({use:1,effects:[
        ['状态','议和','同意赔偿并承担全部责任','平川'],
        ['状态','承诺','无条件接受所有要求','平川'],
        ['状态','赔款','同意一次赔款','平川'],
        ['状态','利润分红','额外分成三成','平川'],
        ['状态','议会','保证议会批准','青岚'],
        ['物品','油灯',1],
    ]},'青岚与平川谈判。协议规定需支付赔偿。每年须交出三成利润。平川盖章签署了协议。',[20,1]);
    assert.match(f.prompt,/让步须有对价/);
    assert.match(f.prompt,/自身目的/);
    assert.doesNotMatch(f.prompt,/接受条件|原始印信|石门/);
    assert.match(f.prompt,/一项权限内/);
    assert.deepEqual(r.changes.map(e=>e.name),['赔款','油灯']);
    assert.match(r.notes.join(''),/正文待核/);
    assert.deepEqual(r.counts.used,{20:2});
    assert.match(narration(r),/一项权限内/);
    assert.doesNotMatch(narration(r),/正文待核/);
});
test('modifiers are tied to the right owners and identical for preview, full plan and short receipt',()=>{
    for(const record of [{use:1},{checks:[{who:'青岚',opponent:'平川',goal:'谈判要价',mod:19,opponentMod:-15,score:88}]}]){
        const {f,r}=play(record);
        for(const row of [f.preview,r.rolls[0]]){
            assert.deepEqual([row.total,row.dc],[19,12]);
            assert.match(row.applied,/魅力14.*临场 \+2.*意志16.*临场 -1/);
        }
    }
    const {r}=play({checks:[{who:'平川',opponent:'青岚',goal:'谈判要价'}]});
    assert.deepEqual([r.rolls[0].total,r.rolls[0].dc],[14,12]);
    assert.match(r.rolls[0].concession,/小让步/);
});
test('no extra roll or second chance for the pair; unrelated checks keep their original indices',()=>{
    const {r}=play({checks:[{goal:'谈判'},{goal:'同一谈判追加条件'},{goal:'辨认印记',dc:10}],
        effects:[['状态','协议','已签约','青岚'],['状态','赔偿','答应赔偿','平川'],['物品','钥匙',1,'玩家',3]]},
        '平川签下了协议。',[1,20,13]);
    assert.equal(r.rolls[0].success,false);
    assert.ok(r.rolls[1].blocked);
    assert.equal(r.rolls[2].dice[0],13);
    assert.deepEqual(r.changes.map(e=>e.name),['钥匙']);
    assert.match(r.notes.join(''),/结果仍为失败/);
});
test('one separate judge call only, narration carries the same limit and old placeholder states are omitted',async()=>{
    const source=ctx();let count=0;
    source.generateRaw=async()=>{count++;return JSON.stringify({checks:[{goal:'青岚与平川交涉'}],
        effects:[['状态','协议','全盘接受','平川']]});};
    const receipt=await prepareCampaign(source,{judgeRoute:'main'},turn(),profile,'normal',8192,new AbortController().signal,()=>.7);
    assert.equal(count,1);
    assert.equal(receipt.rolls[0].success,true);
    assert.equal(receipt.changes.length,0);
    const text=narration({...receipt,ongoing:'平川·状态·旧协议·set，青岚·伤势·脚·轻伤'});
    assert.match(text,/小让步/);assert.match(text,/轻伤/);
    assert.doesNotMatch(text,/旧协议|接受条件/);
});
test('external book data is scoped to this chat; classic prompt does not inherit RPG constraints',async()=>{
    const source=ctx([]);source.chatMetadata.world_info='world';
    source.loadWorldInfo=async()=>({entries:world});
    const {boundaries}=await currentTables(source,['profile']);
    rememberRpgScene(source,boundaries);
    const f=prepareInline(source,turn(),profile,()=>.5);
    assert.equal(f.preview.total,19);
    assert.match(f.prompt,/让步须有对价/);
    const classic=boundaryPrompt(boundaryFor(source,1),true);
    assert.match(classic,/对方接受条件/);
    assert.doesNotMatch(classic,/让步须有对价|只让一项/);
    source.chatId='new';
    assert.equal(rpgScene(source,1).principle,'');
});
test('a rejected package, a draft, or a hidden summary is not proof of a signed deal',()=>{
    const rows=[{negotiation:true,who:'青岚',other:'平川',success:true}];
    for(const text of ['平川拒绝了赔偿与分成。平川只同意降价。','青岚提出赔偿和认责。平川只答应延期。',
        '<think>平川接受了全部条件。</think><content>平川只同意赔偿。</content>'])
        assert.equal(reviewBargain(rows,text),'');
});
test('a named pair needs no titles, and an unattributed deadline never gives either side a bonus',()=>{
    const source=ctx([{content:'姓名：青岚\n性格：谨慎'},{content:'姓名：平川\n性格：热心'}]);
    source.chat[0].mes='对方发来最后通牒。';
    const {f,r}=play({use:1},undefined,[13,12],source);
    assert.match(f.prompt,/核对期限/);
    assert.deepEqual([r.rolls[0].total,r.rolls[0].dc],[13,12]);
    assert.match(r.rolls[0].concession,/小让步/);
    const quiet=ctx(source.characters[0].data.character_book.entries,'我向邻居求助。');
    assert.equal(rpgScene(quiet,1).principle,'');
});
