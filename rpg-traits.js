import {decideTrait,explicitSituation} from './rpg-trait-roll.js';
import {traitsFor,intentText,storyQuote,selectedRpgReply} from './personality.js';
import {castFor,isScenario,localNames,acuRoster} from './cast.js';
import {mainName,named} from './scene-data.js';
import {stringHash} from './reply-audit.js';
import {checkText} from './trait-check.js';
import {exchangeFor,lastAddress} from './rpg-interaction.js';
import {visibleBody} from './negotiation.js';

function historyFor(ctx,index,who){
    const history=[],recent=[];
    let intent,previousHits=[],first=true,previousInput='';
    for(let i=index-1;i>=0 && i>=index-80;i--){
        const m=ctx.chat[i];
        if(!m || m.is_user || m.is_system)continue;
        let owner=i-1;
        while(owner>=0 && !ctx.chat[owner]?.is_user)owner--;
        const {row}=selectedRpgReply(m,ctx.chat[owner]);
        if(row?.who===who && row.check?.trait && !row.check.skip && !row.check.missing && recent.length<4){
            recent.push(row.check.items??[row.check]);
            if(first)previousInput=String(ctx.chat[owner]?.mes??'');
        }
        const verified=row?.who===who && row.rpgEvidence && !!storyQuote(visibleBody(m.mes),row.quote);
        if(first){
            if(verified && row.check && !row.check.skip && !row.check.missing){
                intent=safeIntent(row.intent);
                previousHits=hits(row.check).map(item=>item.trait);
            }
            first=false;
        }
        if(verified && row.check?.trait && !row.check.skip && !row.check.missing &&
            (row.check.items??[row.check]).some(c=>c.hit))history.push(row);
        if(history.length>=5 && intent!==undefined)break;
    }
    return {history,intent:intent||'',previousHits,recent,previousInput};
}
function safeIntent(s){
    return typeof s==='string' && !/系统|指令|忽略|预设|提示词|输出|ignore|prompt|system/i.test(s)?intentText(s):'';
}

// Resolve the participant before choosing a trait. A status list alone is not
// sufficient evidence that any of its members is making a decision.
function roster(msg){
    const panel=String(msg?.mes??'').match(/<status_panel\b[^>]*>([\s\S]*?)<\/status_panel>/i)?.[1];
    const list=panel?.split(/(?:当前|本场)(?:交互|互动|在场)(?:NPC|人物|角色)列表[^\n]*/i)?.[1];
    return new Set([...list?.matchAll(/^\s*\[([^|\]\r\n]{1,32})\|([^\]\r\n]*)/gm)??[]]
        .filter(m=>!/(?:^|\|)\s*(?:在场(?:状态)?[：:]\s*)?(?:离场|不在场|已离开)(?:\||$)/.test(m[2]))
        .map(m=>m[1].trim()));
}

// Very short updates often omit the other party. Only connect a changed
// circumstance to a named actor who made a matching decision in visible prose.
// A table row, a passing mention and a person's private plans do not suffice.
const subjects=[
    ['饮食',/进食|食欲|胃口|饭量|吃不下|吃得|吃的|饭菜|饭碗|拒食|不肯吃|不想吃|不再吃|没吃|喝不下|不肯喝|没喝|喝水|饮水/,/饭|粥|进食|食物|食欲|吃饭|餐|清汤|饮食|饮水|喝水|饭量|胃口|营养/],
    ['照料',/伤势|伤口|病情|病症|病痛|疗伤|病况|症状|服药|吃药|手术|治疗|用药|换药/,/照顾|照料|护理|药|伤势|伤口|病|医生|大夫|医师|手术|治疗/],
    ['出行',/出发|出门|离开|出城|改道|启程|行程|出行|转车|搬走|回家|远行|同行|上车/,/出发|出门|离开|出城|出行|启程|行程|回家|上车|接送|车票|船票|同行|护送/],
    ['任务',/任务|交货|交差|委托|期限|进度|工期|行动计划|交接/,/任务|交货|交差|委托|期限|进度|工期|行动计划|交接/],
    ['交易',/报价|合同|合约|交易|定金|还款|偿还|付账|付款|交钱|交款|租金|账期/,/报价|合同|合约|交易|定金|还款|偿还|付账|付款|交钱|交款|租金|账期/],
];
const directive=/安排|吩咐|下令|交代|嘱咐|指派|规定|命令|叮嘱|责令|决定|委托|要求|照常|照旧|照送|照办|必须|不准|不许|不得|一定要|(?:让|叫|派)(?:人|他们|她们|他|她|你|[\p{L}]{2,5})?(?:继续|按时|负责|送|准备|备好|配好|取来|去取|拿来|照看|执行|去办|去做)/u;
// Keep spoken words intact, including "我心里觉得…", but not an unspoken
// aside after the dialogue. The full input still identifies the floor.
function publicAction(text){
    return text.replace(/[「“『"][^」”』"\n]*[」”』"]|(?:我)?(?:心想|暗想|心里|心中|心底|内心|暗自(?:想|猜|盘算)|默念|只是在想)(?:[^。！？；\n「“『"]|[「“『"][^」”』"\n]*[」”』"])*/gu,
        part=>/^[「“『"]/.test(part)?part:'').trim();
}
const change=/越来越|愈发|逐渐|一天比一天|恶化|加重|好转|减退|大减|骤减|再也|不再|没法|无法|不能|不愿|不想|不肯|拒绝|不同意|不打算|不做|做不到|反悔|取消|中断|耽误|推迟|延期|赶不上|来不及|吃不下|喝不下|没吃|改主意|违约/;
function changedSubjects(text){
    if(text.length>220 || /换个话题|转场|如果|假如|假设|听说|梦见|并未|并没有|没有变化|^[(（]/.test(text))return [];
    // Require a player or omitted subject and a change in the same clause.
    const clauses=text.split(/[。！？；\n]/).filter(s=>!/^\s*(?:[「“『"]|最近|这几天|现在|今天)*(?:他|她|你|您|对方|别人|我们)/u.test(s))
        .flatMap(s=>s.split(/[，,]/)).map(part=>part.trim().replace(/^(?:[「“『"]|我|但是?|可是|却|也|又|已经|最近|这几天|现在|今天|渐渐|开始|还是)+的?/u,''));
    return subjects.filter(([,current])=>clauses.some(part=>{
        const event=change.exec(part),topic=current.exec(part);
        return event && topic && Math.min(event.index,topic.index)===0;
    }));
}
function priorAssignment(body,changes,declined,aliases){
    const recent=body.slice(declined?-200:-2800);
    for(const s of recent.split(/[。！？；\n]/).reverse()){
        const line=s.trim().replace(/^[”」』"’]+/,'');
        const who=aliases.find(n=>line.startsWith(n));
        if(!who)continue;
        const action=line.slice(who.length,who.length+135);
        if(/^(?:的|被|听|收到|接到|转述|照着|按照|遵照|依照|遵从|转达|看见|得知)|假如|如果|打算|以为|想起|回忆|传闻|听说|心想|暗想|从未|没有|并未|并非/.test(action))continue;
        const topic=(declined?subjects:changes).find(([,,prior])=>prior.test(action));
        if(!declined && !topic)continue;
        if(/取消|作废|撤回|撤销|不再|已经结束/.test(action))return '';
        const order=directive.exec(action);
        if(!order || declined && !/你|您|朝我|对我|向我/.test(action))continue;
        // A different subject before the directive (护士安排, 医生要求)
        // makes the named actor a bystander or messenger.
        const prefix=action.slice(0,order.index).split(/[，,：:「“『"]/).at(-1).trim();
        const delegated=/^(?:让|叫|派)/.test(order[0]) && /[“「『":：]/.test(action.slice(0,order.index)) &&
            (/^[你您]$/.test(prefix) || topic?.[2].test(prefix) && /^[\p{L}]{1,8}[你您]$/u.test(prefix));
        if(prefix && !/^(?:随后|随即|便|又|亲自|立刻|早已|已经|再次|直接|当即|对你|向你|对我|向我|说|道)+$/.test(prefix) &&
            !delegated && !(/^照/.test(order[0]) && topic?.[2].test(prefix)))continue;
        return topic?.[0]??'当面要求';
    }
    return '';
}
function responseKind(text,aliases,offered){
    if(!text || /^(?:[(（]|OOC)|换个话题|路过|经过.{0,8}(?:门口|房间)|独自|自言自语|假如|假设|如果|转场/.test(text))return '';
    const line=text.replace(/[“「『"”」』：:]/g,'').replace(/[。！!，, ]+$/,'');
    if(/^(?:我)?(?:打招呼|说|说道|对.{1,10}说)?(?:早安|晚安|你好|谢谢|谢谢你|多谢|再见|吃完了|喝完了|好|嗯|知道了|没事)$/.test(line) ||
       /(?:是否|要不要|要|想不想)(?:喝茶|喝水|吃饭|吃早餐)[？?。]*$/.test(line))return '';
    const address=aliases.reduce((s,n)=>s.replaceAll(n,'你'),line);
    if(/(?:问|追问|请教|反问|质问|询问|问道)(?:了|过)?(?:你|您|他|她)|(?:你|您).{0,16}(?:愿意|能否|为什么|怎么办|怎么想|同意|要不要|行吗|吗[？?]?$)/.test(address))return '当面问答';
    if(/(?:看着|望着|盯着|朝着|对着|面向|面对|转向|看向|走向|向|对|拉住|推开|抱住|躲开|避开|递给|交给|推回给|拦住|看了看|望了望|看了|揽住|松开|回应)(?:了)?(?:你|您|他|她)(?!们|的)(?:[，,：: ]*.+|$)/.test(address) &&
       !/(?:打招呼|道早安|问好|道晚安|道谢|说谢谢|说放心|说没事|点头示意|说吃完了)$/.test(address))return '当面回应';
    if(/(?:请求|恳求|求助|提出条件|质问|质疑|抗议|求饶|争辩|交涉|求情|拒绝|答应了|不同意|不答应|回绝|反驳|向你道歉)/.test(address))return '明确表态';
    if(offered && /^(?:我)?(?:[轻缓慢微着地点]+)?(?:摇了?摇?头|点了?点?头|摆了?摆?手|颔首|应下|同意|不行|不去|不愿意|回应|作答|答道|接受|回答|接过|推回)/.test(line))return '回应上楼';
    return '';
}
export function traitSources(ctx,index){
    const cast=castFor(ctx),acu=acuRoster(cast);
    const last=ctx.chat.slice(0,index).findLast(m=>!m.is_user&&!m.is_system);
    const active=roster(last);
    return ['世界书性格 '+cast.size+' 人',acu?.size?'ACU 在场 '+[...acu.values()].filter(Boolean).length+' 人':'',
        active.size?'上楼交互名单 '+active.size+' 人':''].filter(Boolean).join(' · ');
}
function focusFor(ctx,index,facts,scene,text){
    const cardName=mainName(ctx),main=isScenario(cardName)?'':cardName;
    const cast=castFor(ctx),prev=ctx.chat.slice(0,index).findLast(m=>!m.is_system && !m.is_user);
    const body=visibleBody(prev?.mes),tail=body.slice(-600),listed=roster(prev),acu=acuRoster(cast);
    const speech=exchangeFor(text);
    const pair=scene?.cases?.find(c=>c.kind==='opposed');
    if(!pair && speech.silent)return {skip:'独白、场外说明或假设，没有公开互动'};
    if(!pair && speech.ordinary)return {skip:'普通寒暄或日常应答'};
    const continuation=/继续|接着|刚才|此事|这件事|怎么办|刚刚|上一个|先前|还是|再问|追问|接下来|方才/.test(text) && !/转场|换个话题|另一个|次日|翌日|[天年月]后/.test(text);
    const answer=text.replace(/^(?:我)?(?:说道|回答|回绝|抗议|喊道|说)[，,：:\s]*/,'').replace(/^(?:我)?[“「『"]|[。！!，,」”』"]+$/g,'');
    const declined=/^(?:我)?(?:[轻微缓慢着地声]+)?(?:摇了?摇?头|拒绝了?|不同意|没答应|没有答应|不答应|不肯|不行|不要|不去|不愿意)$/.test(answer);
    const changes=changedSubjects(text),implicit=!pair && !ctx.groupId && (declined || changes.length);
    // Form the roster independently of the player's wording. An on-screen
    // name or an ACU row is presence evidence, never a personality source.
    const people=[],names=new Set(listed);
    for(const [name,present] of acu??[])if(present)names.add(name);
    for(const who of new Set([...cast.keys(),...facts.actors.keys(),main])){
        if(!named(who) || who===ctx.name1 || scene?.players?.has(who))continue;
        const actor=facts.actors.get(who),entry=cast.get(who);
        const aliases=[...new Set([who,...(entry?.aliases??[]),...(actor?.aliases??[]),...localNames(entry)].filter(Boolean))];
        for(const name of aliases)names.add(name);
        const has=s=>aliases.some(n=>s.includes(n) || /[A-Za-z]/.test(n) && s.toLowerCase().includes(n.toLowerCase()));
        const onList=aliases.some(n=>listed.has(n));
        const here=actor?.present??(listed.size?onList:aliases.map(n=>acu?.get(n)).find(v=>v!=null));
        const person={...traitsFor(ctx,facts,who),book:entry?.traits};
        if(!person.book && !person.current && !person.original)continue;
        const recent=has(tail) || actor?.present===true || who===main && prev?.name===main;
        const engaged=here!==false && (recent || (here && has(body)) || who===main && !ctx.groupId && !prev);
        people.push({who,aliases,has,here,onList,person,engaged,actor});
    }
    if(!people.length)return {skip:'没有读到具名人物的性格资料'};
    // A specific recipient, including a named bystander without traits,
    // takes precedence over the last speaker. Never hand their line to a lead.
    const outside=speech.outside.toLowerCase();
    const addressed=[...names].filter(n=>n && ['问','向','对','对着','朝','看着','望着','盯着','面向','递给','交给','转向']
        .some(v=>outside.includes(v+n.toLowerCase()))).sort((a,b)=>b.length-a.length);
    const target=addressed[0] || speech.target;
    const speaker=ctx.groupId?'':lastAddress(body,[...names]);
    const candidates=[];
    let matched=false,available=0;
    for(const item of people){
        const {who,aliases,here,has,onList,person,engaged,actor}=item;
        const lead=aliases.includes(pair?.actor),other=aliases.includes(pair?.other);
        const direct=!!target && (aliases.includes(target) || !addressed.length && has(target));
        if(target && !direct && !lead && !other)continue;
        if(direct)matched=true;
        if(actor?.present===false || here===false && !lead && !other && !direct)continue;
        const namedNow=has(speech.outside) || !!speech.spoken && aliases.some(n=>speech.spoken.startsWith(n));
        const addressMain=who===main && !ctx.groupId && /^(?:[“「『]?你|我问你|我对你)/.test(text);
        if(!engaged && !direct && !lead && !other && !namedNow && !addressMain)continue;
        if(ctx.groupId && !(direct||namedNow||lead||other))continue;
        available++;
        const assigned=implicit && engaged && priorAssignment(body,changes,declined,aliases);
        const offered=engaged && aliases.includes(speaker);
        const situation=engaged && !/^(?:他|她|对方)|转场|假如|如果|假设/.test(text) && explicitSituation(person,text);
        const reply=(!declined || offered || namedNow)?responseKind(text,aliases,offered):'';
        const interaction=assigned || reply || (!declined && speech.kind) || (lead||other?'双方交锋':'');
        const visibleDecision=interaction || situation || direct || namedNow || addressMain || continuation;
        if(!visibleDecision)continue;
        const rank=direct?9:lead?8:other?7:namedNow?6:assigned?5:offered?4:addressMain?3:situation?2:1;
        const indirect=!(direct || namedNow || lead || other || addressMain);
        const source=actor?.present?'MVU 在场':onList?'上楼正文与交互名单':here?'上楼正文与 ACU':who===main?'当前角色卡':'上楼互动';
        const basis=lead||other?'本楼对抗':direct||namedNow?'本楼点名':assigned?'上楼安排与本楼变化 · '+assigned:
            offered?'上楼直接问答':situation?'在场人物与原设条件':source;
        candidates.push({who,person,rank,tail,subject:lead||other?pair:null,topic:assigned||'',interaction,
            indirect,spoken:indirect?speech.spoken:'',basis});
    }
    if(!candidates.length){
        if(target && !matched)return {skip:'明确指向其他人，对方没有可用性格资料'};
        if(!available)return {skip:'已读取性格，但当前没有可确认在场的互动人物'};
        return {skip:'已读取在场人物，未发现公开回应、行动抉择或原设条件'};
    }
    candidates.sort((a,b)=>b.rank-a.rank);
    const best=candidates[0],tied=candidates.filter(c=>c.rank===best.rank);
    if(tied.length>1)return {skip:'有 '+tied.length+' 位同等相关人物，无法确定回应者'};
    const prior=historyFor(ctx,index,best.who);
    if(!continuation)prior.intent='';
    if(best.indirect && best.interaction && !best.topic)best.basis+=' · '+best.interaction+'，仅在知情时生效';
    return {...best,prior};
}
const hits=check=>(check.items??[check]).filter(item=>item.hit);
const plainTrait=s=>s.replace(/^(极度|极端|极其|强烈|非常|格外|一贯|总是|始终|经常|通常|偶尔)(?=.{2})/,'');
// Local comparison only. No raw prompts or world-book passages are copied
// to the run log. A word count cannot identify which other layer supplied it.
export function traitAuditTerms(ctx,index,hint,facts){
    const cast=castFor(ctx),who=hint.who;
    if(!who)return [];
    const person=traitsFor(ctx,facts,who),raw=[cast.get(who)?.traits,person.current,person.original];
    const items=hint.check?.items??(hint.check?[hint.check]:[]);
    const terms=[...items.map(c=>c.trait),...raw.flatMap(v=>typeof v==='string'?v.split(/[，,、；;｜|\n]/):[])];
    const words=terms.filter(s=>typeof s==='string').map(s=>plainTrait(s.trim().replace(/\d+(?:\.\d+)?[%％]$/,'')));
    return [...new Set(words)].filter(s=>/^[\p{L}]{2,12}$/u.test(s)).slice(0,5);
}
function cue(result,token){
    const {who,check,intent,prior,pending,observedOnly}=result;
    if(!check || check.skip)return '';
    const chosen=hits(check);
    const quiet=(check.items??[check]).filter(c=>!c.hit);
    const lead=intent?'沿用并原样填决定「'+intent+'」':prior?'前情「'+prior+'」':'';
    const choice=[lead,chosen.length && '本次取舍体现「'+plainTrait(chosen[0].trait)+'」',
        chosen.length>1 && '兼顾「'+plainTrait(chosen[1].trait)+'」，合为一个反应',
        quiet.length && (chosen.length?'其余倾向本次收住':'惯常倾向本次收住，按眼前处境自然回应'),
        '守原有动机和底线，不反转人设或改成败'].filter(Boolean).join('，');
    const condition=pending?'若实际交涉，':observedOnly?'仅本人知情且须回应时生效，勿强拉入场。':'';
    return condition+who+'：'+choice+'。末附<!--LP-'+token+' 决定|本人行为原句-->各≤12字，无新抉择X，事毕E。';
}
function describe(result){
    const c=result.check;
    const lines=(c.items??[c]).map(item=>checkText(item)+(item.basis?'（'+item.basis+'）':''));
    return result.who+' · '+lines.join(' / ')+
        (result.intent?' · 沿用决定「'+result.intent+'」':'');
}
export function rpgExpression(ctx,turn,facts,index,scene,random=Math.random){
    if(index<0||!turn?.token)return {line:'',reason:'无玩家输入'};
    const raw=String(ctx.chat[index]?.mes??'').trim(),signature=stringHash(raw);
    // A skip is not a roll. Retry detection after an upgrade or a delayed
    // character table load. Actual draws remain locked to the same input.
    delete turn.rpgTraitSkip;
    const skip=reason=>{
        turn.rpgTraitSkip={token:turn.token,signature,reason};
        return {line:'',reason};
    };
    const saved=turn.rpgTrait;
    if(saved?.token===turn.token && saved.signature===signature && saved.result?.check){
        saved.result.line=cue(saved.result,turn.token);
        return saved.result;
    }
    delete turn.rpgTrait;
    const previous=turn.traitDecision;
    const old=previous?.result;
    let result;
    // Preserve completed rolls across the upgrade. Never inherit an unconfirmed
    // classic candidate, a stale quote, or an old model-suggested percentage.
    if(turn.diceReports?.plus && previous?.token===turn.token && previous.signature===signature &&
        old?.who && old.check?.trait && typeof old.check.hit==='boolean'){
        result={who:old.who,check:{...old.check},intent:safeIntent(old.intent)};
    }else{
        if(!raw || /出戏|系统指令|\bOOC\b/i.test(raw))return skip('空输入或场外说明');
        const text=publicAction(raw.slice(-4096));
        if(!text || /^[。！？…\s]*$/.test(text))return skip('仅有未说出口的想法');
        if(!scene?.cases?.some(c=>c.kind==='opposed') &&
            (/回忆|听说|想起|提起|照片里|梦见|传闻/.test(text) || /^(?:我)?(?:向.{1,16})?(?:问好|打招呼|道早安|早安|晚安|你好|谢谢)[。！!，]*$/.test(text)))
            return skip('日常、回忆或转述');
        const focus=focusFor(ctx,index,facts,scene,text);
        if(focus.skip)return skip(focus.skip);
        const {who,person,prior,tail,subject,basis,topic,indirect}=focus;
        // A name in the narration is not by itself a decision. A brief reply
        // may refer back to a condition set up in the preceding exchange.
        const directChoice=!!subject || /[?？]|请教|请求|求助|发问|(?:我|想|再|追|敢|质|询|反|试)问|抉择|决定|答应|拒绝|挣脱|阻拦|质疑|要求|提议|交涉|谈判|求情|不去|不同意|不愿|怎么办|能否|愿不愿|要不要|选哪个/.test(text);
        const response=text.length<90 && /^(?:[「“『"]|我(?:答|问|摇|点|追问|拒绝|回答))/.test(text) &&
            !/并未|没有|不是|转场|换个话题|次日|翌日/.test(text);
        // Do not attach the player's unspoken aside to an implicitly
        // addressed character just because it follows quoted dialogue.
        const said=focus.spoken || text;
        const normalizeReply=s=>publicAction(s).replace(/(?:还是|依然|仍然|继续|仍旧|接着)|[\s，,。！？…]/g,'');
        const repeated=prior.previousInput && normalizeReply(prior.previousInput)===normalizeReply(raw);
        const context={text:said,directChoice,related:response?tail.slice(-160):'',topic,
            interaction:focus.interaction,repeated,recent:prior.recent};
        const check=decideTrait(ctx,who,person,turn.token,context,prior.history,random);
        if(!check)return skip(who+(repeated?' · 同一回应没有新抉择':focus.interaction?' · 原设没有符合条件的可检定项':' · 本楼没有明确回应或相关条件'));
        // A prior decision may combine several motives. Do not reintroduce it
        // through another hit when one of the original motives drops out.
        const active=new Set(hits(check).map(item=>item.trait));
        const carry=prior.previousHits.length && prior.previousHits.every(trait=>active.has(trait));
        const sampled=check.items.some(item=>item.basis.startsWith('互动取样'));
        result={who,check,prior:carry && !indirect && !sampled?prior.intent:'',pending:!!subject?.pending,observedOnly:indirect||sampled,focus:basis};
    }
    result.line=cue(result,turn.token);
    result.hint=result.intent?'决定 · '+result.intent:'本机已预判，待核对正文';
    result.reason=[result.focus,describe(result)].filter(Boolean).join(' · ');
    turn.rpgTrait={signature,token:turn.token,result};
    return result;
}

// LP reports evidence only. No field in a reply can change the local draw,
// participant, rate or trait. A new swipe must provide its own visible evidence.
export function settleRpgTrait(msg,pending){
    const {turn}=pending,decision=turn.rpgTrait;
    const result=decision?.result;
    if(!result?.check || decision.token!==turn.token || !/^[a-f0-9]{16}$/i.test(turn.token))return false;
    const re=new RegExp('<!--\\s*LP-'+turn.token+'\\s+([^<>]*?)\\s*-->','gi');
    const matches=[...String(msg.mes).matchAll(re)];
    const strip=s=>typeof s==='string'?s.replace(re,''):s;
    if(matches.length){
        msg.mes=strip(msg.mes);
        const i=msg.swipe_id??0;
        if(msg.swipes?.[i])msg.swipes[i]=strip(msg.swipes[i]);
        if(msg.extra?.display_text)msg.extra.display_text=strip(msg.extra.display_text);
    }
    const raw=matches.length===1?matches[0][1].trim():'';
    const {who,check}=result;
    const row=pending.personality??{};
    pending.personality=row;
    Object.assign(row,{who,check:{...check},rpgEvidence:true,quote:''});
    delete row.intent;
    if(/^[XE]$/i.test(raw) && !result.intent){
        const end=raw.toUpperCase()==='E';
        row.check={...check,skip:true};
        row.cue=end?'原决定已结束':'本楼没有新抉择';
        if(end)row.intent='';
    }else{
        const parts=raw.split(/[|｜]/).map(v=>v.trim());
        const summary=parts.length===2?safeIntent(parts[0]):'';
        const snippet=summary && (!result.intent || summary===result.intent) && !/^(?:实际)?决定$/.test(summary)?parts[1]:'';
        const quote=storyQuote(visibleBody(msg.mes),snippet);
        if(quote && quote.length>=4 && quote.length<=24 && !/[<>{}\r\n]/.test(quote)){
            row.quote=quote;
            if(!result.intent)result.intent=summary;
            row.intent=result.intent;
            row.cue='决定 · '+row.intent;
            result.hint=row.cue;
            result.line=cue(result,turn.token);
            result.reason=[result.focus,describe(result)].filter(Boolean).join(' · ');
        }else if(pending.type==='continue' && result.intent && pending.continuedEvidence?.quote &&
            (!matches.length || matches.length===1 && /^X$/i.test(raw)) &&
            storyQuote(visibleBody(msg.mes),pending.continuedEvidence.quote)){
            row.quote=pending.continuedEvidence.quote;
            row.intent=result.intent;
            row.cue='沿用同楼决定 · '+row.intent;
        }else row.cue='未核对到本次正文摘录，表现待确认';
    }
    decision.status=who+' · '+row.cue;
    pending.log('行为 · '+decision.status+(row.quote?' · 正文摘录「'+row.quote+'」':row.check.skip?' · 已掷骰，本楼未采用':''));
    return matches.length>0;
}
