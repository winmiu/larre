import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {attributes, confirmDossier, dossierFor, dossierKey, knownScores, nativeScores, queueDossier, withDossier} from '../rpg-dossier.js';
import {bindDossier} from '../rpg-panel.js';
import {campaignScope} from '../rpg-scope.js';
import {newState, currentState} from '../rpg-engine.js';

const scores = Object.fromEntries(attributes.map(name=>[name, name==='感知' ? 16 : 10]));
const scope = campaignScope({rpgPages:['profile']});

test('native scores follow the selected reply while generation stops at the player and prefers the ledger',()=>{
    const reply={swipe_id:0,variables:[
        {stat_data:{人物:{雨:{属性:{力量:[15,'锻炼后'],敏捷:'17'}},管家:{属性:{意志:99}}}}},
        {stat_data:{角色:{玩家:{基础属性:{感知:['21','专注']}}}}},
        {stat_data:{}}
    ]};
    const ctx={chat:[{is_user:true,variables:{stat_data:{雨:{力量:12,感知:'16'}}}},reply]};
    const state={entries:{one:{who:'玩家',field:'属性',name:'力量',value:13},
        two:{who:'管家',field:'属性',name:'感知',value:99}}};
    assert.deepEqual(nativeScores(ctx,'雨'),{力量:15,敏捷:17});
    assert.deepEqual(nativeScores(ctx,'雨',1),{力量:12,感知:16});
    reply.swipe_id=1;
    assert.deepEqual(nativeScores(ctx,'雨'),{感知:21});
    reply.swipe_id=2;
    assert.deepEqual(nativeScores(ctx,'雨'),{});
    for(const id of [0,1,2]){
        reply.swipe_id=id;
        assert.deepEqual(knownScores(ctx,'雨',state),{力量:13,感知:16});
    }
});

test('native scores accept only bounded integers or short digit strings and preserve player lookup order',()=>{
    const actor={力量:8,敏捷:'100',感知:'1'};
    const data={雨:{力量:4},角色:{玩家:{力量:6}},人物:{'{{user}}':actor},NPC:{雨:{智力:88}}};
    const ctx={chat:[],chatMetadata:{variables:{stat_data:data}}};
    for(const invalid of [0,101,1.5,true,'1e1',' 9','10.0','-5','4点','0010','100%',[12],[8,9],[8,'说明',9]]){
        actor.智力=invalid;
        assert.deepEqual(nativeScores(ctx,'雨'),{力量:8,敏捷:100,感知:1});
    }
});

test('one-time home entry survives settings changes, separates chats, and can be used at the opening', () => {
    const nodes = new Map();
    const root = {querySelector(key) {
        if (!nodes.has(key)) nodes.set(key,Object.assign(new EventTarget(),{value:'',parentElement:{},querySelector:root.querySelector}));
        return nodes.get(key);
    }};
    const first={name1:'乙',chat:[],chatMetadata:{},getCharacterCardFields:()=>({persona:'乐师'}),saveMetadataDebounced(){}};
    let ctx=first, profile={}, enabled=true;
    const draw=bindDossier(root,{ctx:()=>ctx,profile:()=>profile,save(){},changed(){draw(profile,false);},enabled:()=>enabled,busy:()=>false});
    const box=root.querySelector('#lr-dossier'), button=root.querySelector('#lr-dossier-start');
    draw(profile,false);assert.equal(box.hidden,false);
    root.querySelector('#lr-dossier-note').value='擅长听音';
    button.dispatchEvent(new Event('click'));
    const pending=dossierFor(ctx,profile);
    assert.equal(profile.rpgMode,'plus');assert.equal(pending.persona,'乐师');assert.equal(pending.note,'擅长听音');
    button.dispatchEvent(new Event('click'));assert.equal(dossierFor(ctx,profile),pending);
    assert.throws(()=>confirmDossier(ctx,profile,pending,{attributes:{感知:6}},scope),/建档属性/);
    assert.equal(dossierFor(ctx,profile).status,'pending');
    const archive=confirmDossier(ctx,profile,pending,{attributes:scores,skills:{乐理:8}},scope);
    assert.deepEqual(archive.skills,{});draw(profile,false);assert.equal(box.hidden,true);
    ctx.chatMetadata=JSON.parse(JSON.stringify(ctx.chatMetadata));
    enabled=false;draw(profile,false);enabled=true;draw(profile,false);assert.equal(box.hidden,true);
    assert.deepEqual(queueDossier(ctx,profile,'新的描述'),archive);
    ctx={chatMetadata:{},chat:[]};profile={rpgPages:['storage']};
    draw(profile,false);assert.equal(box.hidden,true);profile.rpgPages=['profile'];draw(profile,false);
    assert.equal(box.hidden,false);assert.equal(root.querySelector('#lr-dossier-note').value,'');
    assert.equal(dossierFor(ctx,profile),undefined);assert.deepEqual(first.chatMetadata[dossierKey],archive);
});

test('late enrollment uses the main reply and applies the baseline on that action, through retries and swipes', async () => {
    const key='char:c.png:late', profile={rpgMode:'plus',rpgPages:['profile','skills'],events:[],reactions:[],rpgJudge:true};
    const config={enabledChats:{[key]:true},chatProfiles:{[key]:profile}};
    const previous=[{mes:'旧开场'},{is_user:true,mes:'进门'},{mes:'见到管家'},{is_user:true,mes:'拿信'},{mes:'已拿到信'}];
    const events=new EventEmitter(),ctx={name1:'小夏',chatId:'late',characterId:0,characters:[{avatar:'c.png'}],
        chat:structuredClone(previous),chatMetadata:{},extensionSettings:{larre_winmiu_v1:config},extensionPrompts:{},
        getCharacterCardFields:()=>({persona:'年轻的笔迹鉴定师',description:'管家是一位画家'}),
        eventSource:events,eventTypes:{MESSAGE_RECEIVED:'received',GENERATION_ENDED:'ended',CHAT_CHANGED:'changed'},
        setExtensionPrompt(id,value){this.extensionPrompts[id]={value};},saveSettingsDebounced(){},async saveChat(){},
        generateRaw(){assert.fail('extra judge request while enrolling');}};
    globalThis.SillyTavern={getContext:()=>ctx};
    globalThis.document=Object.assign(new EventTarget(),{readyState:'loading',scripts:[]});
    (await import('../index.js?dossier-test')).onActivate();
    const hook=globalThis.LarreDiceIndependentInterceptor;
    const generate=async type=>{await hook([],8192,()=>assert.fail('generation aborted'),type);return Object.values(ctx.extensionPrompts)[0].value;};
    const reply=(type,turn,record)=>{
        const body='她认出了笔迹。<!--LR-'+turn.token+' '+JSON.stringify(record)+' -->';
        ctx.chat[6]={mes:body,swipe_id:0,swipes:[body],swipe_info:[{}]};
        events.emit('received',6,type);events.emit('ended');
    };
    const pending=queueDossier(ctx,profile,'近视');
    ctx.chat.push({is_user:true,mes:'仔细辨认签名'});
    assert.match(await generate('normal'),/年轻的笔迹鉴定师/);
    const turn=ctx.chat[5].extra.larreDiceFloorV2;
    reply('normal',turn,{checks:[],effects:[],expected:[]});
    assert.equal(dossierFor(ctx,profile),pending);assert.match(pending.issue,/缺少/);
    assert.match(await generate('regenerate'),/一次性玩家建档/);
    const die=turn.campaignDice[20][0];
    const action={page:'profile',module:'growth',who:'玩家',goal:'辨认签名',basis:'对照原件',attribute:'感知',dc:12};
    const record={dossier:{attributes:scores,skills:{辨认笔迹:2}},checks:[action],effects:[],expected:[die===20 || (die!==1 && die+3>=12)]};
    reply('regenerate',turn,record);
    assert.equal(turn.campaign.rolls[0].total,die+3);assert.equal(turn.campaign.rolls[0].who,'小夏');
    const archive=structuredClone(dossierFor(ctx,profile));assert.equal(archive.skills['辨认笔迹'],2);
    assert.equal(archive.status,'ready');assert.equal(ctx.chat[6].mes,'她认出了笔迹。');assert.equal(ctx.chat[6].swipes[0],ctx.chat[6].mes);
    assert.deepEqual(ctx.chat.slice(0,5),previous);
    config.enabledChats[key]=false;await hook([],8192,()=>{},'normal');
    config.enabledChats[key]=true;profile.rpgJudge=false;ctx.chatMetadata=structuredClone(ctx.chatMetadata);
    assert.doesNotMatch(await generate('swipe'),/一次性玩家建档/);
    ctx.chat[6].mes='另一种叙述';events.emit('received',6,'swipe');events.emit('ended');
    ctx.chat.push({is_user:true,mes:'检查另一封信'});
    const next=await generate('normal');assert.match(next,/感知",16/);assert.doesNotMatch(next,/一次性玩家建档|年轻的笔迹鉴定师/);
    assert.deepEqual(dossierFor(ctx,profile),archive);
});

test('existing player values override inferred scores without copying another character’s values', () => {
    const ctx={name1:'雨',chat:[],chatMetadata:{variables:{stat_data:{雨:{属性:{感知:18}},管家:{属性:{力量:20}}}}}};
    const state=newState(), profile={};
    const row={who:'玩家',field:'属性',name:'意志',value:13,reason:'之前已记账'};
    state.entries[JSON.stringify([row.who,row.field,row.name])]=row;
    const known=knownScores(ctx,'雨',state);
    assert.deepEqual(known,{感知:18,意志:13});
    const pending=queueDossier(ctx,profile,'');
    const archive=confirmDossier(ctx,profile,pending,{attributes:scores},scope,known);
    assert.equal(archive.attributes.感知,18);assert.equal(archive.attributes.力量,10);
    const changed=withDossier({...state,entries:{one:{...row,value:15}}},archive);
    assert.equal(changed.entries[JSON.stringify(['雨','属性','意志'])].value,15);
    assert.equal(currentState([]).head,changed.head);
});
