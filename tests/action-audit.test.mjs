import test from 'node:test';
import assert from 'node:assert/strict';
import {actionWarnings} from '../rpg-action-audit.js';

const scene='七周过去，董事会撤销了调查。';
const win={intervention:true,who:'商会代表',other:'董事会',name:'要求董事会撤销调查',success:true};

test('a completed off-screen action needs a matching check even in an uneventful time skip',()=>{
    for(const text of [
        scene,
        '数日后，查账的事被一份保密令压了下去。',
        '到了月底，他动用议会的私人关系为商团铺平了道路。',
        '掌柜当夜就让守军封锁了全城。',
        '她说服港务局冻结了商船的账户。',
        '他私下调阅了船长的出入境记录。',
        '密使已经拿到御史台的密卷。'
    ])assert.match(actionWarnings(text,[])[0],/^正文待核 · .*漏判/,text);
    assert.equal(actionWarnings(scene.repeat(4),[]).length,1);
});

test('detecting an intervention cannot establish that it succeeded',()=>{
    const observer={...win,name:'察觉董事会撤销调查的幕后干预'};
    for(const result of [false,true]){
        assert.match(actionWarnings(scene,[{...observer,success:result}])[0],/漏判/);
        assert.match(actionWarnings(scene,[{...win,success:false},{...observer,success:result}])[0],/未通过/);
    }
    assert.match(actionWarnings(scene,[{...win,skipped:true}])[0],/未通过/);
    assert.match(actionWarnings(scene,[{...win,blocked:'无授权'}])[0],/未通过/);
    assert.match(actionWarnings(scene,[{...win,negotiation:true}])[0],/漏判/);
});

test('a matching success covers only the checked action, legacy rolls included',()=>{
    assert.deepEqual(actionWarnings(scene,[win]),[]);
    assert.deepEqual(actionWarnings(scene,[{name:'说服董事会撤销调查',success:true}]),[]);
    const access={name:'调阅守卫的通话记录',success:true};
    assert.deepEqual(actionWarnings('她调阅了守卫的通话记录。',[access]),[]);
    assert.match(actionWarnings('她调阅了守卫的银行流水。',[access])[0],/漏判/);
    assert.match(actionWarnings(scene+'她调阅了守卫的通话记录。',[win])[0],/漏判/);
});

test('ordinary acts, quotations, conditional plans, failures, past recollections and metadata are not evidence',()=>{
    for(const text of [
        '他写完一封信，托朋友牵线。','她约了律师，办理了普通手续。','船长拿到了自己的病历。','他让客人交出了门票。',
        '他想起当年董事会撤销了调查。','他回忆道，董事会撤销了调查。','据说董事会撤销了调查。',
        '如果董事会撤销了调查，他就离开。','董事会撤销了调查吗？','董事会并没有撤销调查。',
        '大臣试图让守军封锁全城。','她没能拿到密卷。','他准备调阅银行流水。','他想让守军封锁全城。',
        '他从未拿到密卷。','议会未撤销调查。','她将调阅她的病历。',
        '“董事会撤销了调查。”他笑了。','「'+scene+'」','「甲」说：“他已经拿到了密卷。”',
        '<story_prep>'+scene+'</story_prep>船还没开。','<!--'+scene+'-->',
        '<status_panel>'+scene+'</status_panel>','<plugin_story>'+scene+'</plugin_story>',
        '<content>船还没开。</content>'+scene,''
    ])assert.deepEqual(actionWarnings(text),[],text);
});
