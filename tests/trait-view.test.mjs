import test from 'node:test';
import assert from 'node:assert/strict';
import {bindPersonality,personalityList,rpgTraitView,selectedRpgReply} from '../personality.js';
import {stringHash} from '../reply-audit.js';

const ctx=(...chat)=>({chatId:'sample',characterId:0,characters:[{name:'沈云',data:{personality:'谨慎'}}],chat});
const player=(n=1)=>({is_user:true,mes:'我问他们是否愿意参与。',extra:{larreDiceFloorV2:{token:n.toString(16).padStart(16,'0')}}});
function reply(p,who='沈云'){
    const mes=who+'低头思考片刻。';
    const plus={text:stringHash(p.mes),token:p.extra.larreDiceFloorV2.token,body:stringHash(mes)};
    const check={trait:'谨慎',roll:28,rate:40,hit:true};
    const larrePersonality={who,rpgEvidence:true,quote:'低头思考片刻',cue:'决定 · 先考虑',intent:'先考虑',check};
    return {mes,extra:{larrePersonality,larreDiceReports:{plus}}};
}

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
});
