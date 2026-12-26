import test from 'node:test';
import assert from 'node:assert/strict';
import {bindPersonality,personalityList,rpgTraitView,selectedRpgReply,evaluationHistory} from '../personality.js';
import {stringHash} from '../reply-audit.js';

const ctx=(...chat)=>({chatId:'sample',characterId:0,characters:[{name:'沈云',data:{personality:'谨慎'}}],chat});
const player=(n=1)=>({is_user:true,mes:'我问他们是否愿意参与。',extra:{larreDiceFloorV2:{token:n.toString(16).padStart(16,'0')}}});
function prepare(p,who='沈云'){
    const f=p.extra.larreDiceFloorV2;
    const items=[{trait:'谨慎',roll:28,rate:40,hit:true,source:'原设'},{trait:'守信',roll:75,rate:65,hit:false,source:'世界书'}];
    f.rpgTrait={token:f.token,signature:stringHash(p.mes.trim()),stage:'prepared',
        result:{who,check:{...items[0],items},intent:'其他候选的决定'}};
    return f.rpgTrait;
}
function reply(p,who='沈云'){
    const mes=who+'低头思考片刻。';
    const plus={text:stringHash(p.mes),token:p.extra.larreDiceFloorV2.token,body:stringHash(mes)};
    const check={trait:'谨慎',roll:28,rate:40,hit:true};
    const larrePersonality={who,rpgEvidence:true,quote:'低头思考片刻',cue:'决定 · 先考虑',intent:'先考虑',check};
    return {mes,extra:{larrePersonality,larreDiceReports:{plus}}};
}

function pool(p){
    const f=p.extra.larreDiceFloorV2;
    return f.rpgTrait={signature:stringHash(p.mes.trim()),token:f.token,pool:[28,75],stage:'prepared'};
}

test('a prepared personality pool has no selected actor or used dice before the same reply arrives',()=>{
    const p=player(),c=ctx(p),d=pool(p);
    for(const [stage,status] of [['prepared',/已备骰.*待正文判断/],['sent',/已发送.*等待回复/],
        ['stopped',/已停止/],['missing',/未收到正文回执/]]){
        d.stage=stage;
        const current=rpgTraitView(c,'沈云'),[row]=evaluationHistory(c);
        assert.match(current.status,status);
        assert.equal(row.status,current.status);
        assert.equal(current.target,undefined);
        assert.equal(current.draws,undefined);
        assert.equal(row.draws,undefined);
        assert.doesNotMatch(JSON.stringify(current),/已检定|已掷骰|未掷骰|跳过|沈云|28|75/);
        assert.equal(personalityList(c,true)[0].rows.length,0);
    }
    const a=reply(p);
    d.stage='received';
    d.outcome='checked';
    d.result={who:'沈云',check:a.extra.larrePersonality.check};
    a.extra.larreDiceReports.plus.traitOutcome='checked';
    c.chat.push(a);
    assert.deepEqual(rpgTraitView(c).draws.map(v=>v.roll),[28]);
    assert.deepEqual(evaluationHistory(c)[0].draws.map(v=>v.roll),[28]);
    assert.match(rpgTraitView(c).status,/已检定/);
    assert.equal(rpgTraitView(c).target,'沈云');
    assert.equal(personalityList(c,true)[0].rows.length,1);
    assert.match(rpgTraitView(c,'另一人').status,/属于「沈云」/);
});

test('same-response no-use, missing and invalid verdicts do not consume dice or borrow a prior actor',()=>{
    const c=ctx();
    for(const [i,[traitOutcome,traitStatus]] of [['skipped','本楼未取用性格骰'],['missing','没有性格回执'],['invalid','概率超出范围']].entries()){
        const p=player(i+1),d=pool(p),a=reply(p);
        Object.assign(d,{stage:'received',outcome:traitOutcome,status:traitStatus});
        Object.assign(a.extra.larreDiceReports.plus,{traitOutcome,traitStatus,counts:{action:1}});
        delete a.extra.larrePersonality;
        c.chat.push(p,a);
        assert.equal(rpgTraitView(c).status,traitStatus);
        assert.equal(rpgTraitView(c).draws,undefined);
        assert.equal(rpgTraitView(c).target,undefined);
        assert.equal(personalityList(c,true)[0].rows.length,0);
    }
    assert.deepEqual(evaluationHistory(c),[
        {floor:5,status:'概率超出范围'},{floor:3,status:'没有性格回执'},{floor:1,status:'本楼未取用性格骰'}
    ]);
    c.chat[2].mes+='变化';
    assert.deepEqual(evaluationHistory(c).map(r=>r.floor),[5,1]);
});

test('the selected receipt controls the pooled timeline even after swiping to an empty or mismatched candidate',()=>{
    const p=player(),d=pool(p),a=reply(p),c=ctx(p,a);
    Object.assign(d,{stage:'received',outcome:'checked',status:'旧记录',result:{who:'沈云',check:a.extra.larrePersonality.check}});
    const prior=structuredClone(a.extra);
    prior.larreDiceReports.plus.traitOutcome='checked';
    const unused={larreDiceReports:{plus:{...prior.larreDiceReports.plus,traitOutcome:'skipped',traitStatus:'本楼无需取骰'}}};
    Object.assign(a,{swipes:[a.mes,a.mes,a.mes],swipe_id:1,swipe_info:[{extra:prior},{extra:unused},{}]});
    assert.equal(rpgTraitView(c).status,'本楼无需取骰');
    assert.deepEqual(evaluationHistory(c),[{floor:1,status:'本楼无需取骰'}]);
    assert.equal(personalityList(c,true)[0].rows.length,0);
    a.swipe_id=2;
    assert.match(rpgTraitView(c).status,/所选回复未记录/);
    assert.doesNotMatch(JSON.stringify(evaluationHistory(c)),/旧记录|沈云|谨慎|本楼无需取骰/);
    a.swipe_id=0;
    assert.equal(rpgTraitView(c).target,'沈云');
    assert.equal(evaluationHistory(c)[0].draws[0].roll,28);
    a.mes+='修改';
    assert.match(rpgTraitView(c).status,/不符/);
    assert.equal(evaluationHistory(c)[0].draws,undefined);
    c.chat.pop();
    assert.doesNotMatch(rpgTraitView(c).status,/旧记录|已检定/);
});

test('system messages and other speakers do not split the player turn',()=>{
    const p=player(),a=reply(p),b=reply(p,'徐青');
    const c=ctx(p,{is_system:true,mes:'时间变化'},a,{mes:'另一个人开口。'},b,{is_system:true});
    assert.equal(rpgTraitView(c,'沈云').floor,3);
    assert.equal(rpgTraitView(c,'徐青').floor,5);
    assert.equal(rpgTraitView(c).floor,5);
    assert.match(rpgTraitView(c,'林先生').status,/徐青/);
    assert.equal(rpgTraitView(c,'徐青').player,1);
    b.extra.larrePersonality.check.skip=true;
    b.extra.larrePersonality.cue='无新抉择';
    assert.equal(rpgTraitView(c,'沈云').floor,3);
    assert.match(rpgTraitView(c,'徐青').status,/跳过/);
});

test('per-turn review moves forward on a skipped floor and a stop; changing input invalidates only that floor',()=>{
    const a=player(1),b=player(2),c=player(3),skipped=b.extra.larreDiceFloorV2;
    prepare(a).stage='received';prepare(c).stage='stopped';
    skipped.rpgTraitSkip={signature:stringHash(b.mes),token:skipped.token,reason:'普通寒暄'};
    const chat=ctx(a,reply(a),b,{mes:'你好。'},c);
    const list=evaluationHistory(chat);
    assert.deepEqual(list.map(e=>e.floor),[5,3,1]);
    assert.match(list[0].status,/停止/);
    assert.match(list[1].status,/未掷骰.*普通寒暄/);
    assert.match(list[2].status,/已核对/);
    assert.equal(list[0].draws.length,2);
    b.mes+='编辑';
    assert.deepEqual(evaluationHistory(chat).map(e=>e.floor),[5,1]);
});

test('a single empty swipe slot can use message evidence, other swipes cannot borrow it',()=>{
    const p=player(),a=reply(p);
    Object.assign(a,{swipe_id:0,swipes:[a.mes],swipe_info:[{extra:{}}]});
    assert.equal(selectedRpgReply(a,p).row.who,'沈云');
    const c=ctx(p,a);
    a.swipe_info[0]={extra:a.extra};
    a.swipes.push(a.mes);
    a.swipe_id=1;
    assert.equal(personalityList(c,true)[0].rows.length,0);
    a.swipe_id=0;
    assert.equal(personalityList(c,true)[0].rows.length,1);
    a.swipe_info[0].extra={};
    assert.equal(personalityList(c,true)[0].rows.length,0);
});

test('old report cannot reappear in history after message edit, player edit or reroll',()=>{
    for(const edit of [(p,a)=>{a.mes+='改';},p=>{p.mes+='改';},p=>{p.extra.larreDiceFloorV2.token='abcd000000000000';}]){
        const p=player(),a=reply(p),c=ctx(p,a);
        edit(p,a);
        assert.match(rpgTraitView(c,'沈云').status,/不符/);
        c.chat.push(player(2));
        assert.equal(personalityList(c,true)[0].rows.length,0);
    }
});

test('preparation, absent evidence, X/E and explicit skip have distinct states',()=>{
    const p=player(),f=p.extra.larreDiceFloorV2,c=ctx(p),a=reply(p);
    const signature=stringHash(p.mes);
    f.rpgTrait={token:f.token,signature,result:{who:'沈云'}};
    assert.match(rpgTraitView(c,'沈云').status,/等待回复/);
    Object.assign(a.extra.larrePersonality,{quote:'',cue:'未核对到本次正文摘录，表现待确认'});
    c.chat.push(a);
    assert.match(rpgTraitView(c,'沈云').status,/待核对/);
    assert.equal(personalityList(c,true)[0].rows.length,1);
    a.extra.larrePersonality.check.skip=true;
    a.extra.larrePersonality.cue='无新抉择，沿用剧情';
    assert.match(rpgTraitView(c,'沈云').status,/跳过.*无新抉择/);
    assert.equal(personalityList(c,true)[0].rows.length,0);
    delete a.extra.larrePersonality;
    assert.match(rpgTraitView(c,'沈云').status,/未记录/);
    f.rpgTraitSkip={token:f.token,signature,reason:'日常或转述，沿用剧情'};
    assert.match(rpgTraitView(c,'沈云').status,/跳过.*日常/);
});

test('progress retains the floor draw without inventing a received reply, history or branch decision',()=>{
    const p=player(),c=ctx(p),d=prepare(p);
    for(const [stage,pattern] of [['prepared',/等待发送/],['sent',/等待回复/],['stopped',/已停止/],['missing',/未收到/],['received',/没有对应回复/]]){
        d.stage=stage;
        const view=rpgTraitView(c,'沈云');
        assert.match(view.status,pattern);
        assert.equal(view.target,'沈云');
        assert.deepEqual(view.draws.map(r=>[r.roll,r.rate,r.hit]),[[28,40,true],[75,65,false]]);
        assert.equal(view.record,undefined);
        assert.equal(view.floor,undefined);
        assert.doesNotMatch(JSON.stringify(view),/其他候选的决定/);
        assert.equal(personalityList(c,true)[0].rows.length,0);
        assert.equal(rpgTraitView(c,'徐青').draws,undefined);
    }
    delete d.stage;
    assert.doesNotMatch(rpgTraitView(c).status,/已停止|已发送|未收到/);
    p.mes+='编辑';
    assert.equal(rpgTraitView(c).draws,undefined);
    p.mes=p.mes.slice(0,-2);
    p.extra.larreDiceFloorV2.token='1234567890123456';
    assert.equal(rpgTraitView(c).draws,undefined);
});

test('the selected X/E or missing LP keeps its own roll, a vacant swipe cannot borrow a quote',()=>{
    const p=player(),d=prepare(p),a=reply(p),c=ctx(p,a);
    d.stage='received';
    const row=a.extra.larrePersonality;
    row.check={...d.result.check,skip:true};
    Object.assign(row,{cue:'无新抉择',quote:'',intent:''});
    const skip=rpgTraitView(c);
    assert.match(skip.status,/跳过.*预掷/);
    assert.equal(skip.draws.length,2);
    assert.equal(skip.record,undefined);
    assert.equal(personalityList(c,true)[0].rows.length,0);
    assert.equal(personalityList(c,true)[0].unused[0].floor,2);
    assert.equal(personalityList(c,true)[0].unused[0].check.items[0].roll,28);
    delete row.check.skip;
    assert.equal(personalityList(c,true)[0].unused,undefined);
    row.cue='未核对到本次正文摘录，表现待确认';
    assert.match(rpgTraitView(c).status,/待核对/);
    assert.equal(rpgTraitView(c).draws.length,2);
    Object.assign(row,{quote:'低头思考片刻',cue:'决定 · 先考虑',intent:'先考虑'});
    Object.assign(a,{swipe_id:1,swipes:[a.mes,a.mes],swipe_info:[{extra:a.extra},{}]});
    assert.equal(rpgTraitView(c).record,undefined);
    assert.match(rpgTraitView(c).status,/预掷.*未记录/);
    assert.doesNotMatch(JSON.stringify(rpgTraitView(c)),/先考虑|低头思考片刻/);
    a.swipe_id=0;
    assert.equal(rpgTraitView(c).record.quote,'低头思考片刻');
    d.stage='stopped';
    a.mes+='新正文';
    const changed=rpgTraitView(c);
    assert.match(changed.status,/停止.*不符/);
    assert.equal(changed.draws.length,2);
    assert.equal(changed.record,undefined);
    p.extra.larreDiceFloorV2.rpgTraitSkip={token:d.token,signature:d.signature,reason:'日常'};
    assert.match(rpgTraitView(c).status,/未掷骰.*未注入/);
    assert.equal(rpgTraitView(c).draws,undefined);
});

test('continuation requires directly adjacent, matching selected evidence',()=>{
    const p=player(),a=reply(p),q=player(2),b=reply(q),f=q.extra.larreDiceFloorV2;
    f.rpgTrait={token:f.token,signature:stringHash(q.mes),result:{who:'沈云',prior:'先考虑'}};
    const c=ctx(p,a,q,b);
    assert.match(rpgTraitView(c,'沈云').status,/延续 #2/);
    a.mes+='改';
    assert.doesNotMatch(rpgTraitView(c,'沈云').status,/延续/);
    a.mes=a.mes.slice(0,-1);
    c.chat.splice(3,0,{is_system:true});
    assert.doesNotMatch(rpgTraitView(c,'沈云').status,/延续/);
});

test('panel follows newest actual actor until manually selected, and separates skips from history',t=>{
    class Element extends EventTarget {
        constructor(tag){super();this.tag=tag;this.children=[];}
        append(...children){this.children.push(...children);}
        replaceChildren(...children){this.children=children;if(this.tag==='select')this.value=children[0]?.value;}
        setAttribute(){}
        contains(){return false;}
        all(){return [this,...this.children.flatMap(child=>child.all())];}
    }
    globalThis.document={createElement:tag=>new Element(tag)};
    globalThis.Option=class extends Element{constructor(name,value){super('option');this.value=value;}};
    t.after(()=>{delete globalThis.document;delete globalThis.Option;});
    const p=player(),q=player(2),s=player(3),f=s.extra.larreDiceFloorV2;
    const c=ctx(p,reply(p)),panel=new Element('section');
    const refresh=bindPersonality({querySelector:()=>panel},()=>c,()=>true);
    const text=()=>panel.all().map(el=>el.textContent).join(' ');
    refresh();
    const select=panel.all().find(e=>e.tag==='select');
    assert.equal(select.value,'沈云');
    c.chat.push(q,reply(q,'徐青'));
    refresh();
    assert.equal(select.value,'徐青');
    assert.match(text(),/本楼记录 · #4/);
    select.value='沈云';select.dispatchEvent(new Event('change'));
    refresh();
    assert.equal(select.value,'沈云');
    assert.match(text(),/记录属于「徐青」/);
    f.rpgTraitSkip={token:f.token,signature:stringHash(s.mes),reason:'未确认主要互动对象'};
    c.chat.push(s,{mes:'天黑了。'});
    refresh();
    assert.match(text(),/本楼 #5.*跳过.*未确认主要互动对象/);
    assert.match(text(),/历史最近记录 · #2/);
    assert.doesNotMatch(text(),/本楼记录 · #2/);
    c.chatId='other';
    refresh();
    assert.equal(select.value,'徐青');
    assert.match(text(),/历史最近记录 · #4/);
    const next=player(4),d=prepare(next,'林先生');
    c.chat.push(next);
    refresh();
    assert.equal(select.value,'林先生');
    assert.match(text(),/本楼 #7.*林先生.*等待发送/);
    assert.match(text(),/谨慎 d100=28 ≤ 40% 命中/);
    assert.match(text(),/守信 d100=75 > 65% 未命中/);
    assert.doesNotMatch(text(),/其他候选的决定|低头思考片刻/);
    assert.match(text(),/0 次检定/);
    d.stage='sent';
    globalThis.document.activeElement={matches:()=>true};
    panel.contains=()=>true;
    refresh();
    assert.match(text(),/已发送.*等待回复/);
    d.stage='stopped';
    refresh();
    assert.match(text(),/已停止.*谨慎/);
    panel.contains=()=>false;
    select.value='沈云';select.dispatchEvent(new Event('change'));
    refresh();
    assert.equal(select.value,'沈云');
    assert.match(text(),/历史最近记录 · #2/);
    assert.doesNotMatch(text(),/d100=|低头思考片刻/);
    const last=player(5);pool(last);c.chat.push(last);
    refresh();
    assert.match(text(),/本楼 #8.*已备骰.*待正文判断/);
    assert.match(text(),/主模型写本楼时判断/);
    assert.doesNotMatch(text(),/d100=|已掷骰|已检定/);
});
