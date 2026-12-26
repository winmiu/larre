import test from 'node:test';
import assert from 'node:assert/strict';
import {collectBoundaryFacts} from '../boundary-facts.js';
import {hasAccess,accessEntries} from '../rpg-access.js';

const actor={content:'姓名：沈舟\n代称：沈掌柜\n身份：货运行会成员\n可用资源：会馆通行证、商行船队'};
function check({entries=[],chat=[],index=chat.length,who='沈舟',ledger=[],card}={}){
    const scene={people:collectBoundaryFacts(accessEntries(entries)),players:new Set(['我','玩家','夏雨'])};
    const state={player:'夏雨',seconds:100,entries:ledger};
    const ctx={chat,characterId:0,characters:[card??{name:'边城模拟器',data:{character_book:{entries}}}]};
    return proof=>hasAccess(ctx,index,scene,state,who,proof);
}
test('public means belong to their specific actor including an unambiguous alias',()=>{
    const entries=[actor,{content:'姓名：方青\n资源：私人关系'}];
    const ask=check({entries,who:'沈掌柜'});
    for(const proof of ['货运行会成员','会馆通行证','商行船队'])assert.equal(ask(proof),true,proof);
    for(const proof of ['私人关系','未设定','人脉','身份','<script>','会',null,{},'证'.repeat(40)])assert.equal(ask(proof),false);
    const ambiguous=[...entries,{content:'姓名：王珂\n代称：沈掌柜\n资源：门票'}];
    assert.equal(check({entries:ambiguous,who:'沈掌柜'})('会馆通行证'),false);
});
test('private, disabled, speculative or revoked sources cannot supply credentials',()=>{
    for(const entry of [{...actor,hidden:true},{...actor,disabled:true},{...actor,extensions:{private:true}},
        {...actor,comment:'剧情回顾'},{content:'姓名：沈舟\n秘密：\n  资源：商行船队'},
        {content:'姓名：沈舟\n资源：没有商行船队'},{content:'姓名：沈舟\n资源：计划购入商行船队'},
        {...actor,content:actor.content+'\n限制：无权使用商行船队'}]){
        assert.equal(check({entries:[entry]})('商行船队'),false);
    }
    assert.equal(check({entries:[actor],chat:[{mes:'沈舟失去商行船队。'}]})('商行船队'),false);
});
test('only the actor’s own public description supplies evidence',()=>{
    const card={name:'沈舟',data:{description:'身份：货运行会成员\n资源：会馆通行证\n秘密：下文\n权限：立法权'}};
    assert.equal(check({card})('货运行会成员'),true);
    assert.equal(check({card})('立法权'),false);
    assert.equal(check({card,who:'夏雨'})('货运行会成员'),false);
    assert.equal(check({card:{name:'沈舟',description:'沈舟是货运行会成员。'}})('货运行会成员'),true);
});
test('current assets only, including player names and no transaction reasons',()=>{
    const item={field:'物品',who:'夏雨',name:'通行证',value:1,reason:'城防授权'};
    const ledger=[item];
    for(const who of ['玩家','夏雨','我'])assert.equal(check({ledger,who})('通行证'),true);
    assert.equal(check({ledger})('通行证'),false);
    assert.equal(check({ledger,who:'我'})('城防授权'),false);
    for(const change of [{value:0},{until:100},{field:'纪要'},{value:'已吊销'}])
        assert.equal(check({ledger:[{...item,...change}],who:'我'})('通行证'),false);
});
test('only selected preceding facts can establish means, never user proposals or generated additions',()=>{
    const fact='沈舟早已委托律师办理此事。';
    const chat=[{swipes:[fact,'沈舟沉默。'],mes:fact,swipe_id:1},{is_user:true,mes:fact},{mes:fact}];
    assert.equal(check({chat,index:1})('委托律师'),false);
    chat[0].swipe_id=0;
    assert.equal(check({chat,index:1})('委托律师'),true);
    for(const mes of ['“'+fact+'”','<think>'+fact+'</think>','<status_panel>'+fact+'</status_panel>',
        '沈舟说他已委托律师。','方青已经委托律师。','沈舟看见方青已委托律师。','沈舟正打算委托律师。',
        '沈舟没有委托律师。','沈舟否认已委托律师。','沈舟要求方青委托律师。','沈舟准备明天委托律师。','沈舟委托律师了吗？']){
        assert.equal(check({chat:[{mes}]})('委托律师'),false,mes);
    }
    assert.equal(check({chat:[{mes:fact,is_user:true}]})('委托律师'),false);
    assert.equal(check({chat:[{mes:fact},...Array(12).fill({mes:'过场。'})]})('委托律师'),false);
});
