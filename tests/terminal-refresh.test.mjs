import test from 'node:test';
import assert from 'node:assert/strict';
import {setupTerminal} from '../rpg-terminal.js';
import {stringHash} from '../reply-audit.js';

class Element extends EventTarget {
    constructor(tag,cls=''){
        super();
        this.tag=tag;this.className=cls;this.dataset={};this.children=[];this.own='';
        this.classList={add:c=>{this.className+=' '+c;}};
    }
    set textContent(v){this.own=String(v);this.children=[];}
    get textContent(){return this.own+this.children.map(e=>e.textContent).join(' ');}
    append(...children){this.children.push(...children);}
    replaceChildren(...children){this.children=children;if(this.tag==='select')this.value=children[0]?.value;}
    setAttribute(){}
    focus(){}
    closest(){return null;}
    contains(){return false;}
    all(){return [this,...this.children.flatMap(e=>e.all())];}
    querySelectorAll(s){return this.all().filter(el=>s.startsWith('#')?el.id===s.slice(1):
        s.startsWith('.')?el.className.split(' ').includes(s.slice(1)):
        s==='[data-sheet]'?el.dataset.sheet:s==='tbody tr'?el.tag==='tr':el.tag===s);}
    querySelector(s){return this.querySelectorAll(s)[0];}
    add(tag){const child=new Element(tag);this.append(child);return child;}
    createCaption(){return this.add('caption');}
    createTHead(){return this.add('thead');}
    createTBody(){return this.add('tbody');}
    insertRow(){return this.add('tr');}
    insertCell(){return this.add('td');}
    click(){this.dispatchEvent(new Event('click'));}
}
function setup(t,ctx){
    globalThis.document={createElement:name=>new Element(name)};
    globalThis.Option=class extends Element{constructor(label,value){super('option');this.textContent=label;this.value=value;}};
    globalThis.getComputedStyle=()=>({content:'icon'});
    t.after(()=>{delete globalThis.document;delete globalThis.Option;delete globalThis.getComputedStyle;});
    const root=new Element('div'),home=root.add('section');home.id='lr-home';
    home.append(new Element('button','lr-edit-stats'));
    const shell=root.add('details');shell.className='lr-shell';shell.open=true;
    const profile={rpgMode:'plus'},panel=setupTerminal(root,()=>ctx,()=>ctx.chatId,
        ()=>['profile','storage','party'],()=>profile);
    return {panel,home,profile,open:id=>home.all().find(b=>b.dataset.app===id).click(),
        refresh:()=>home.querySelector('.lr-terminal-tools').children.at(-1).click()};
}
function addTurn(ctx,changes){
    const id=String(ctx.chat.length+2),mes='消息'+id;
    const receipt={id,base:ctx.chat.at(-1)?.extra.larreCampaignReceipt.id??'start',text:stringHash('继续'),
        body:stringHash(mes),seconds:60,changes:changes.map(([field,name,value])=>({who:'玩家',field,name,value}))};
    ctx.chat.push({is_user:true,mes:'继续'},{mes,extra:{larreCampaignReceipt:receipt}});
}
const scenario=()=>({name1:'沈云',chatId:'test',characterId:0,characters:[{name:'徐青'}],chat:[],chatMetadata:{}});
const book=name=>({entries:[{name:'背包物品表',content:'|物品|数量|私密备注|\n|---|---|---|\n|'+name+'|1|不应展示|'}]});

test('refresh updates chat synchronously and archives earlier statuses separately from live meters',async t=>{
    const c=scenario();
    addTurn(c,[['压力','赶路',3],['状态','旧警戒','提高警惕']]);
    addTurn(c,[['物品','信件',1]]);
    const {panel,home,profile,open,refresh}=setup(t,c);
    await panel.ready();open('profile');
    assert.match(home.textContent,/结算 #4/);
    addTurn(c,[['压力','遇险',7],['伤势','手背',10],['关系','林先生',5]]);
    refresh();
    assert.ok(profile.reconcile);
    assert.match(home.textContent,/结算 #6/);
    const current=home.querySelectorAll('.lr-person').map(el=>el.textContent).join('');
    assert.match(current,/手背.*结算 #6.*10\/100/);
    assert.match(current,/遇险/);
    assert.doesNotMatch(current,/赶路|旧警戒/);
    const archive=home.querySelector('.lr-archive');
    assert.ok(!archive.open);
    assert.match(archive.textContent,/仅供回看.*旧警戒/);
    assert.match(archive.textContent,/赶路.*#2/);
    await panel.ready();open('party');
    assert.match(home.textContent,/林先生.*5.*结算 #6/);
    open('storage');
    assert.match(home.textContent,/信件.*1.*结算 #4/);
    c.chat.length=2;refresh();
    assert.doesNotMatch(home.textContent,/信件|结算 #6/);
    await panel.ready();
});

test('out of order and failed table reads cannot restore stale rows or hide newer MVU data',async t=>{
    const c=scenario();
    c.chatMetadata.world_info='资料';
    c.loadWorldInfo=async()=>book('初始参考');
    const {panel,home,open,refresh}=setup(t,c);
    await panel.ready();open('storage');
    const reference=home.querySelector('.lr-reference');
    assert.match(reference.textContent,/聊天世界书.*初始参考/);
    assert.doesNotMatch(home.textContent,/不应展示/);
    assert.ok(!reference.open);
    let release;
    c.loadWorldInfo=()=>new Promise(resolve=>{release=resolve;});
    c.chatMetadata.variables={stat_data:{背包:{纸鹤:2}}};
    refresh();
    const waiting=panel.ready();
    assert.match(home.textContent,/纸鹤/);
    assert.doesNotMatch(home.textContent,/初始参考/);
    c.loadWorldInfo=async()=>book('更新参考');
    refresh();await panel.ready();
    release(book('延迟返回'));await waiting;
    assert.match(home.textContent,/更新参考/);
    assert.doesNotMatch(home.textContent,/延迟返回/);
    c.loadWorldInfo=async()=>{throw Error('synthetic');};
    c.chatMetadata.variables.stat_data={};
    refresh();await panel.ready();
    assert.match(home.textContent,/部分资料读取失败.*暂无可显示/);
    assert.doesNotMatch(home.textContent,/更新参考|纸鹤/);
});

test('profile and party follow the selected status panel until that reply receives MVU data',async t=>{
    const c=scenario();
    const first='<status_panel>\n[存款|39|+1]\n[任溪好感度|43]\n---当前交互NPC列表---\n[NPC_任溪|职业:学徒|计划:保密内容]\n</status_panel>';
    const second=first.replace('39','58').replace('43','64').replaceAll('任溪','何松');
    const reply={mes:first,swipe_id:0,swipes:[first,second],variables:[{},{}]};
    c.chat.push({is_user:true,mes:'继续'},reply);
    const {panel,home,open,refresh}=setup(t,c);
    await panel.ready();open('profile');
    assert.match(home.textContent,/状态栏 #2.*存款.*39/);
    assert.doesNotMatch(home.textContent,/MVU|学徒|保密内容/);
    open('party');
    assert.match(home.textContent,/任溪.*在场.*是/);
    assert.match(home.textContent,/任溪.*好感度.*43/);
    assert.doesNotMatch(home.textContent,/何松|学徒|保密内容/);

    reply.swipe_id=1;reply.mes=second;
    reply.variables[0]={stat_data:{角色:{旧候选:{好感度:77}}}};
    refresh();await panel.ready();
    assert.match(home.textContent,/状态栏 #2.*何松.*好感度.*64/);
    assert.doesNotMatch(home.textContent,/任溪|旧候选|MVU|保密内容/);
    open('profile');
    assert.match(home.textContent,/存款.*58/);
    assert.doesNotMatch(home.textContent,/存款.*39/);

    reply.variables[1]={stat_data:{玩家:{体能:92},角色:{何松:{好感度:81,秘密:'未公开内容'}}}};
    panel.refresh();
    assert.match(home.textContent,/MVU #2.*体能.*92/);
    assert.doesNotMatch(home.textContent,/状态栏 #2|存款/);
    open('party');
    assert.match(home.textContent,/MVU #2.*何松.*好感度.*81/);
    assert.doesNotMatch(home.textContent,/状态栏 #2|好感度.*64|旧候选|保密内容|未公开内容/);
});

test('a book read finishing after a chat switch can only render the new chat',async t=>{
    const c=scenario();
    let release;
    c.chatMetadata.world_info='先前';
    c.loadWorldInfo=name=>name==='先前'?new Promise(resolve=>{release=resolve;}):book('新聊天资料');
    const {panel,home,open}=setup(t,c);
    const pending=panel.ready();
    c.chatId='second';c.chatMetadata={world_info:'新资料'};
    release(book('先前聊天资料'));await pending;
    open('storage');
    assert.match(home.textContent,/新聊天资料/);
    assert.doesNotMatch(home.textContent,/先前聊天资料/);
});

test('a card attribute and its copied baseline are shown once, then manual edits win',async t=>{
    const c=scenario();
    c.chatMetadata.variables={stat_data:{玩家:{属性:{力量:15}}}};
    const {panel,home,open,refresh}=setup(t,c);
    await panel.ready();open('profile');
    const values=()=>home.querySelectorAll('tbody tr').filter(r=>r.textContent.includes('力量'));
    assert.equal(values().length,1);
    assert.match(values()[0].textContent,/15/);
    c.chatMetadata.larreCharacterStats={player:'沈云',rows:[
        {who:'沈云',field:'属性',name:'力量',value:18,editId:1,reason:'手动调整'}
    ]};
    refresh();await panel.ready();
    assert.equal(values().length,1);
    assert.match(values()[0].textContent,/手动调整.*18/);
});

test('each new player input rereads linked traits without a manual refresh or book update event',async t=>{
    const c=scenario();
    c.chatMetadata.world_info='人物';
    let calls=0,trait='直率';
    c.loadWorldInfo=async()=>{calls++;return {entries:[{content:'姓名：徐青\n性格：'+trait}]};};
    const {panel,home,open}=setup(t,c);
    c.chat.push({is_user:true,mes:'为什么？'});
    await panel.ready(true);open('personality');
    const page=home.querySelector('#lr-personality');
    assert.match(page.textContent,/直率/);
    await panel.ready(true);assert.equal(calls,1);
    c.chat.push({mes:'他摇了摇头。'},{is_user:true,mes:'为什么？'});
    trait='谨慎';
    await panel.ready(true);
    assert.equal(calls,2);
    assert.match(page.textContent,/谨慎/);
    assert.doesNotMatch(page.textContent,/直率/);
    c.chat.at(-1).mes='怎么回事？';trait='随和';
    await panel.ready(true);
    assert.match(page.textContent,/随和/);
    trait='果断';c.chat.splice(-1,1,{is_user:true,mes:'怎么回事？'});
    await panel.ready(true);
    assert.match(page.textContent,/果断/);
});

test('the open personality panel cannot carry the previous book through a forced or failed refresh',async t=>{
    const c=scenario();
    c.chatMetadata.world_info='人物';
    const cast=trait=>({entries:[{name:'人物设定',content:'姓名：徐青\n性格：'+trait}]});
    c.loadWorldInfo=async()=>cast('直率');
    const {panel,home,open,refresh}=setup(t,c);
    await panel.ready();open('personality');
    const traits=home.querySelector('#lr-personality');
    assert.match(traits.textContent,/直率/);
    let release;
    c.loadWorldInfo=()=>new Promise(resolve=>{release=resolve;});
    refresh();
    assert.doesNotMatch(traits.textContent,/直率/);
    release(cast('谨慎'));await panel.ready();
    assert.match(traits.textContent,/谨慎/);
    c.loadWorldInfo=async()=>{throw Error('synthetic');};
    refresh();await panel.ready();
    assert.doesNotMatch(traits.textContent,/直率|谨慎/);
});

test('ACU uses the active chat export and falls back to clearly marked reference tables',async t=>{
    const c=scenario();
    c.chatMetadata.world_info='资料';
    c.loadWorldInfo=async()=>book('静态表格');
    let chatId=c.chatId;
    globalThis.AutoCardUpdaterAPI={exportTableAsJson:()=>({chatId,chatSheets:{
        sheet_a:{name:'背包物品表',content:[['名称','数量'],['当前物资',3]]}
    }})};
    t.after(()=>{delete globalThis.AutoCardUpdaterAPI;});
    const {panel,home,open,refresh}=setup(t,c);
    await panel.ready();open('storage');
    assert.match(home.textContent,/ACU 1 张.*ACU · 当前表格.*当前物资/);
    assert.doesNotMatch(home.textContent,/静态表格/);
    chatId='other';
    refresh();await panel.ready();
    assert.doesNotMatch(home.textContent,/当前物资/);
    assert.match(home.querySelector('.lr-reference').textContent,/静态表格/);
});
