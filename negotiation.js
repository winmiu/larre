// Identify an exchange, not a winner. A plan is a cue for the next reply only.
const bargaining=/谈判|议价|谈条件|谈价|交涉|谈生意|谈合作|谈合同|商谈|磋商|讨价还价|开价|还价|要价|压价|让价|议和|谈妥|逼签|逼.+签字|(?:要求|劝说|说服).{1,20}(?:签字|签约|让步|接受条件)/;
const stakes=/优先[仓舱]位|让利|让步|要价|开价|还价|底价|分成|报价|筹码|交换条件|议价|合同|条款|董事会|协议|转让/;
const deal=/签下|签了|签字|落笔|签署|盖章|签名|成交|同意|拒签|让步|拍板|达成一致/;
const hypothetical=/打算|将要|计划|明天再|准备|即将|还没|尚未|并未|没有|未曾|取消|不再|放弃|如果|假如|听说|回忆|提起|复述|上次|昨天的|拒绝赴约|没去|拒绝谈判|谈判取消|谈判尚未/;
const mention=/旁听|旁观|看着|看见|听着|注视|留守|目睹|围观|听见|转述|等待|静候/;
const title=/(?:[a-zA-Z][a-zA-Z0-9]*|[甲乙丙丁])(?:老板|经理|先生|小姐|总|队长)/g;
const same=(a,b)=>a.actor===b.actor && a.other===b.other || a.actor===b.other && a.other===b.actor;
const clean=s=>String(s??'').replace(/<!--[\s\S]*?(?:-->|$)|<(story_prep|think|thinking|analysis|details|reasoning)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi,'');
export function visibleBody(s){
    const text=clean(s).replace(/<status_panel\b[^>]*>[\s\S]*?(?:<\/status_panel>|$)/gi,'');
    const parts=[...text.matchAll(/<content\b[^>]*>([\s\S]*?)<\/content>/gi)];
    return (parts.length?parts.map(m=>m[1]).join('\n'):text).slice(-16000);
}
function addTitles(scene,s){
    scene.names=[...new Set([...scene.names,...s.match(title)??[]])].sort((a,b)=>b.length-a.length);
}
function namesIn(scene,text,npcOnly){
    const hits=[];
    for(const name of scene.names){
        if(scene.players.has(name) && (npcOnly || mention.test(text) || name==='我' && /我们|自我/.test(text)))continue;
        const i=text.indexOf(name);
        if(i<0 || hits.some(h=>h.i<=i && i+name.length<=h.end))continue;
        hits.push({i,end:i+name.length,who:scene.players.has(name)?'玩家':name});
    }
    return [...new Set(hits.sort((a,b)=>a.i-b.i).map(h=>h.who))];
}
export const negotiationGoal=p=>p.actor+'与'+p.other+'谈判争取对方接受条件';
export const negotiationCheck=p=>({who:p.actor,opponent:p.other,kind:'opposed',goal:negotiationGoal(p),attribute:'魅力',opponentAttribute:'意志'});
function pairOf(actor,other,pending=false){
    return {kind:'opposed',actor,other,negotiation:true,pending,
        reason:(pending?'仅当正文实际谈到条件才判，未发生则略：':'')+actor+'与'+other+'谈判，旁听或留守不免检。成仅限对方接受条件，败不签；第三方执行另需授权'};
}
function unique(pairs){
    return pairs.length && pairs.every(p=>same(p,pairs[0]))?pairs[0]:null;
}
function direct(scene,text,source){
    const pairs=[];
    for(const line of text.split(/[。！？；\n]/)){
        if(!bargaining.test(line) && !(stakes.test(line)&&deal.test(line)))continue;
        if(hypothetical.test(line) && !/正在|当场|终于|讨价还价/.test(line))continue;
        const names=namesIn(scene,line,source==='body');
        if(names.length===2)pairs.push(pairOf(...names));
    }
    return unique(pairs);
}
function forecast(scene,prior){
    const text=clean(prior),pairs=[];
    addTitles(scene,text);
    for(const m of text.matchAll(/\[([^\[\]|\n]{1,24}?)(?:算计计划|当前计划|行动计划|计划|打算)[|｜]([^\]\n]{1,200})\]/g)){
        const actor=m[1].trim(),line=m[2].split(/[，。；]/)[0];
        if(!scene.names.includes(actor) || scene.players.has(actor) || /取消|放弃|不再/.test(line))continue;
        if(!bargaining.test(line) && !/(会见|约见|面见).{1,20}(?:施压|逼签)/.test(line))continue;
        const others=namesIn(scene,line,true).filter(n=>n!==actor);
        // External rosters may not have finished loading. Use a tightly
        // delimited name only, never infer its role or rights from a plan.
        if(!others.length){
            const target=line.match(/(?:会见|约见|面见)([\p{Script=Han}a-zA-Z]{2,6})(?:施压|谈判|议价|交涉|逼签)$/u)?.[1];
            if(target && target!==actor && !scene.players.has(target) && !/系统|指令|对方|某人|众人|他们|代表|客户|双方|老板们|要求|忽略/.test(target)){
                others.push(target);
                scene.names=[...scene.names,target];
            }
        }
        if(others.length===1)pairs.push(pairOf(actor,others[0],true));
    }
    if(pairs.length)return unique(pairs);
    for(const line of visibleBody(text).split(/[。！？；\n]/)){
        if(!bargaining.test(line) || !/正要|准备|打算|计划|即将|正在|尚未谈妥|僵持/.test(line) || /取消|放弃|已经签/.test(line))continue;
        const who=namesIn(scene,line,true);
        if(who.length===2)pairs.push(pairOf(...who,true));
    }
    return unique(pairs);
}

// Each outside decision needs its own evidence. A signature cannot authorize
// another organization, and a proposed deal is not a standing resource.
const topics=[
    ['码头放行',/(?:码头|海关|港口|复检|货柜|报关)[^。！？\n]{0,32}?(?:放行|提货|放货|放.{0,12}货出来)|(?:放行|提货|放货).{0,14}(?:码头|海关|港口)/],
    ['船方调配',/优先[舱仓]位|(?:分配|调配|调动|控制|转让|占用|锁定|划拨|取得|交出|掌控|保证|匀出|让出|腾出|调拨|让渡|拨出|预留)[^。！？\n]{0,15}(?:运力|船只|航线|[舱仓]位|船队)|(?:船方|船东|船主|船公司)[^。！？\n]{0,18}(?:调配|同意|执行|交出|让出|服从|派船|承诺)/],
    ['董事会批准',/董事会.{0,16}(?:签|批准|交代|同意|通过|授权|答应)|(?:替|代表)董事会/],
];
export function outside(scene,pair,text,who){
    if(!pair || pair.pending)return [];
    const claims=[];
    for(const [subject,re] of topics){
        const hit=re.exec(text);
        if(!hit || /(?:无法|未能|没有|拒绝|尚未|未获|不能|查证|打听|调查|询问|能否|尝试联系)$/.test(text.slice(0,hit.index)))continue;
        const head=text.slice(0,hit.index).split(/[。！？；\n]/).at(-1);
        const actors=namesIn(scene,head,false).filter(n=>[pair.actor,pair.other].includes(n));
        const actor=actors.sort((a,b)=>head.lastIndexOf(b)-head.lastIndexOf(a))[0]??(who && scene.players.has(who)?'玩家':who)??pair.actor;
        const person=scene.people.get(actor);
        const allowed=person?.resources.some(v=>[subject,hit[0]].includes(v.replace(/^(?:有权|可以|允许|获准)/,''))) &&
            !person.limits.some(v=>v.includes(subject.slice(0,2))||v.includes(hit[0]));
        if(!allowed)claims.push({kind:'thirdParty',hold:true,actor,subject,reason:subject+'未核实授权，不随双方签字生效'});
    }
    return claims;
}
function attach(scene,pair,text){
    if(!pair)return;
    scene.cases=scene.cases.filter(c=>c.kind!=='opposed'||!same(c,pair));
    scene.cases.push(pair);
    for(const c of outside(scene,pair,text))
        if(!scene.cases.some(x=>x.kind==='thirdParty' && x.subject===c.subject))scene.cases.push(c);
}
export function startNegotiation(scene,text,prior,history=[]){
    const pair=direct(scene,text,'player');
    if(pair)attach(scene,pair,text);
    else if(!scene.cases.length)attach(scene,forecast(scene,prior),'');
    const current=scene.cases.find(c=>c.negotiation);
    if(!current)return;
    // The topic can carry over, never the permission or a past outcome.
    if([text,...history.filter(m=>!m.is_system).map(m=>visibleBody(m.mes))].some(s=>/码头|船方|航线|船东|货柜|海运|航运|[舱仓]位|货轮/.test(s))){
        current.context='船东调配、码头放行各需独立依据，不得一句话办成';
        current.reason+='。'+current.context;
    }
}
export function withNegotiation(scene,mes){
    if(!scene || typeof mes!=='string')return scene;
    const body=visibleBody(mes);
    const next={...scene,cases:scene.cases.filter(c=>!c.pending)};
    const known=scene.cases.find(c=>c.negotiation);
    addTitles(next,body);
    const current=direct(next,body,'body');
    let pair=known && !known.pending?known:current;
    if(known?.pending && (!current || same(known,current))){
        // The negotiator may now be addressed by a different title. Require
        // the named counterpart and an actual exchange, never a future plan.
        const local=body.split(/[。！？；\n]/).filter(s=>!hypothetical.test(s)).join('\n');
        if(current || local.includes(known.other) && (local.includes(known.actor) && bargaining.test(local) ||
            stakes.test(local) && deal.test(local) && /开价|还价|让步|条款|报价|优先[舱仓]位|分成|交换条件|要价/.test(local)))
            pair=pairOf(known.actor,known.other);
    }
    attach(next,pair,body);
    return next;
}
