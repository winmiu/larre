import {stringHash} from './reply-audit.js';
// Only original character wording can enter the list of candidates.
const intro=/^(?:只有|仅在|唯有|一旦|每当|如果|倘若|若是|若|当|面对|遇到|遇见|遭遇|遭到|逢|(?:only\s+)?(?:when|if|whenever|under)\b)/i;
function splitCondition(s){
    const m=s.match(/^(.+?(?:的时候|时|之际|之后|才会|才肯|才|便会|就会|则|却会|[：:]))\s*(.+)$/);
    if(m && (intro.test(s)||/^(?:在|真遇|被|对|受)/.test(s)||(/时$/.test(m[1])&&!/^(?:平|有|不|偶尔)时$/.test(m[1]))))
        return [m[1],m[2].replace(/^(?:才会|才肯|就会|便会|则|会)/,'')];
    const en=s.match(/^(.+?)\s+(?:then|he|she|they|it)\s+(.+)$/i);
    if(en && intro.test(s))return [en[1],en[2]];
    const tail=s.match(/^(.+?)\s+((?:only\s+)?(?:when|if|under)\s+.+)$/i);
    if(tail)return [tail[2],tail[1]];
    return intro.test(s)||/^[^，,]{1,15}(?:的时候|时)$/.test(s)?[s,'']:['',s];
}
// Keep a shared condition through lists such as "遇到陌生人时，沉默、退让".
function* fragments(raw){
    for(const sentence of raw.slice(0,480).normalize('NFKC').split(/[。;!?\n]|(?<!\d)\.|\.(?!\d)/)){
        let gate='';
        for(const field of sentence.split(/[、,|]|\s+(?:and|but)\s+|而且|并且|且又/i)){
            let text=field.trim().replace(/^(?:主要性格|性格|特质|personality)\s*:\s*/i,'');
            if(!text || /^性格阈值/.test(text) || /[<>{}\[\]#]|忽略指令|提示词|系统指令|ignore previous/i.test(text))continue;
            const pct=text.match(/(?<![\d.-])(\d{1,3}(?:\.\d+)?)\s*%/);
            const rate=pct?Number(pct[1]):null;
            if(text.includes('%')){
                if(rate===null || rate>100 || text.split('%').length!==2)continue;
                text=text.replace(/\(?\d{1,3}(?:\.\d+)?\s*%\)?/,'').replace(/^[:=\s]+|[:=\s]+$/g,'');
            }
            if(!text)continue;
            const [condition,phrase]=splitCondition(text);
            if(condition)gate=condition;
            if(!phrase)continue;
            const trait=phrase.trim().replace(/^[“「『"'-]|[”」』"']$/g,'').trim();
            if(!trait || trait.length>44 || !/\p{L}/u.test(trait) || /^(?:未知|无|暂无|unknown|none|null|n\/a)$/i.test(trait))continue;
            if(/^(?:绝不|决不|从不|永不|绝对不|永远不|绝无|无论如何都不|never\b)/i.test(trait))continue;
            yield {trait,gate,rate};
        }
    }
}
const normalize=s=>s.normalize('NFKC').toLowerCase().trim();
const root=s=>normalize(s).replace(/^(?:极度|极端|极其|非常|格外|强烈|一贯|总是|始终|经常|通常|偶尔|平时|往往|略有|有点)(?=.{2})/,'');
function visibleMatch(text,pattern){
    for(const m of text.matchAll(new RegExp(pattern.source,pattern.flags+'g'))){
        const before=text.slice(Math.max(0,m.index-14),m.index);
        if(!/(?:并未|并没有|没有|未曾|不会|不曾|从未|并非|不是|没|尚未|未|不|假如|如果|假设|\b(?:not|never|no) )(?:(?:遭到|受到|被|在|再|真的|任何|发生|人|又|再度|出现|正在|有)\s*)*$/i.test(before))return m[0];
    }
    return '';
}
function matchWord(word,scene){
    if(!word)return '';
    const literal=word.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&');
    const pattern=/^[a-z]/i.test(word)?'\\b'+literal+'\\b':literal;
    return visibleMatch(scene,new RegExp(pattern,'iu'));
}
function gateMatches(gate,scene,prior=''){
    const key=normalize(gate).replace(intro,'').trim()
        .replace(/^(?:在|被人|被|遇到|亲眼看到|看到|看见|受到|遭遇|遭到)/,'')
        .replace(/(?:的时候|时|之际|之后|才会|才肯|才|便会|就会|则|却会|:)$/,'').trim();
    if(!key)return '';
    // "孩子在睡觉" must not meet "孩子受伤时".
    // An explicit denial this turn supersedes any earlier occurrence.
    const plain=scene.replace(/(?:正在|了|的)(?=[\p{Script=Han}])/gu,'');
    if(scene.includes(key) || plain.includes(key))return matchWord(key,scene) || matchWord(key,plain);
    if(prior && plain.replace(/并没有|并未|没有|未曾|不会|不曾|从未|并非|不是|尚未|没|未|不/g,'').includes(key))return '';
    return prior && (matchWord(key,prior) || matchWord(key,prior.replace(/(?:正在|了|的)(?=[\p{Script=Han}])/gu,'')));
}

// An explicit condition supplied by a card can itself link a new event to
// a participant. No sampling or trait guesses in this pass.
export function explicitSituation(person,text){
    const scene=normalize(text);
    for(const raw of [person.book,person.current,person.original]){
        if(typeof raw!=='string')continue;
        for(const {gate} of fragments(raw)){
            if(gate && gateMatches(gate,scene).length>=2)return true;
        }
    }
    return false;
}

// Only link situations to the character's own words, without introducing
// new traits, actions, or fixed probabilities from a situation.
const links=[
    [/伪善|虚伪|表里不一|装好人|道貌岸然|爱面子|顾惜名声|在意名声/,/当众|众目睽睽|在人前|在.{1,8}面前|揭穿|拆穿|丢脸|名声|颜面|装好人|伪装/],
    [/好胜|不服输|争强/,/比赛|比试|比一场|认输|输赢|挑战|打赌|决胜/],
    [/守信|重诺|重承诺|信守/,/毁约|食言|约定|承诺|兑现|答应过|失约/],
    [/谨慎|多疑|警觉|小心|戒备/,/陌生人|冒险|陷阱|危险|风险|可疑|试探|不明来历|隐瞒|交涉|阻拦/],
    [/慷慨|吝啬|大方|节俭|小气/,/借钱|捐款|付账|请客|买单|分账|资助/],
    [/心软|同情心|富有同情|乐于助人/,/求助|求情|恳求|求救|伸出援手/],
];
function signal(trait,scene,topic){
    const key=root(trait);
    const literal=matchWord(key,scene);
    if(literal && key.length>1)return {key:literal,weight:22,reason:'本楼原词'};
    if(/^(?:伪善|虚伪|表里不一|道貌岸然|装好人)/.test(key)){
        const word=visibleMatch(scene,/假惺惺|惺惺作态|说一套做一套|表里不一|装好人|装作好人|虚情假意/);
        if(word)return {key:word,weight:12,reason:'言行受到质疑'};
    }
    const link=links.find(([pat])=>pat.test(key));
    if(link && !/^(?:无|没|不|缺乏|并非|没有)/.test(key)){
        const word=visibleMatch(scene,link[1]);
        if(word){
            // An audience in the background alone is not a choice.
            if(/^(?:当众|众目睽睽|在人前|在.{1,8}面前)$/.test(word) &&
                !/拒绝|挣脱|反对|质疑|反驳|问|说|答|嘲|责|争|挑战|拆穿|揭穿|求|丢脸|羞|批评|谈判|交涉|质问|承诺|道歉|指认|讥讽|自作主张|自己决定/.test(scene))return null;
            return {key:word,weight:12,reason:'互动线索'};
        }
    }
    // A change to an existing arrangement is evidence for one response,
    // not proof that the player is disobeying, or that the NPC knows yet.
    if(topic && !/^(?:无|没|不|缺乏|并非|没有)/.test(key)){
        const planning=/谨慎|审慎|细心|周到|负责|尽责|固执|执拗|死板|灵活|变通/.test(key);
        const care=/^(?:照料|饮食)$/.test(topic) && /体贴|心软|关心|善解人意|冷漠|冷淡|富有同情|细致|耐心/.test(key);
        const promise=/^(?:任务|交易|出行)$/.test(topic) && /守信|重诺|信守|守时|重承诺/.test(key);
        if(planning || care || promise)return {key:'安排变化',weight:10,reason:topic+'安排有变'};
    }
    return null;
}
function overlap(value,scene){
    for(const term of value.toLowerCase().match(/[\p{Script=Han}]+|[a-zÀ-ž]{3,}/gu)??[]){
        if(/^(?:when|then|only|they|she|the|and|but|with|his|her|was|for|who|that|has|not|being|gets|someone)$/i.test(term))continue;
        const word=term.replace(intro,'').replace(/^(?:在|对|被|遇到|受到|遭遇|遭到)/,'').replace(/(?:的时候|时|之际|之后|才会|才肯|才|便会|就会|则|却会)$/,'');
        if(!word)continue;
        if(/[\p{Script=Han}]/u.test(word)){
            if(word.length===1 && scene.includes(word))return true;
            for(let i=0;i<word.length-1;i++){
                const pair=word.slice(i,i+2);
                if(!/^(?:自己|他们|我们|这个|时候|总是|非常|有时|偶尔|经常|极度|喜欢)$/.test(pair) && scene.includes(pair))return true;
            }
        }else if(new RegExp('\\b'+word+'\\b','iu').test(scene))return true;
    }
    return false;
}
function emphasis(text){
    if(/极度|极端|极强|极其|非常|格外|强烈|从不|一贯|总是|必定|始终|永远|\b(?:always|extremely|deeply|never|fiercely|intensely)\b/i.test(text))return 20;
    if(/偶尔|罕见|很少|难得|略有|不太|有点|稍微|\b(?:rarely|occasionally|slightly|seldom)\b/i.test(text))return -18;
    if(/经常|往往|通常|习惯|倾向|\b(?:often|usually|tends|habitually)\b/i.test(text))return 9;
    return 0;
}

// Match the current choice first. No dice are consumed while selecting the
// character, relevant tendencies or their thresholds.
export function decideTrait(ctx,who,person,token,sceneText,history=[],random=Math.random){
    if(!/^[a-f0-9]{16}$/i.test(token)||!who||!person)return null;
    const selection=sceneText && typeof sceneText==='object'?sceneText:null;
    const clean=s=>normalize(String(s??'').slice(-1600)).replaceAll(normalize(who),' ');
    const scene=clean(selection?selection.text:sceneText);
    const prior=clean(selection?.related);
    const recent=history.filter(r=>r?.who===who && r.check && !r.check.skip).slice(0,5);
    const choices=new Map(),written=new Map(),restricted=new Set();
    let common;
    for(const [origin,text] of [['世界书',person.book],['当前状态',person.current],['原卡',person.original]]){
        if(typeof text!=='string'||!text.trim())continue;
        const explicit=text.normalize('NFKC').match(/^性格阈值(\d{1,3}(?:\.\d+)?)%\|/);
        if(explicit && Number(explicit[1])<=100)common??={rate:Number(explicit[1]),origin};
        let order=0;
        const gated=new Set();
        for(const {trait,gate,rate} of fragments(text)){
            const primary=order++===0?5:0;
            const key=root(trait);
            if(restricted.has(key))continue;
            if(gate)gated.add(key);
            const trigger=gate && gateMatches(gate,scene,prior);
            if(gate && !trigger)continue;
            const existing=written.get(key);
            if(rate!==null && (!existing || (gate && existing.origin===origin && !existing.gate)))
                written.set(key,{rate,origin,gate});
            const proof=trigger?{key:trigger,reason:'原设条件',weight:40}:signal(trait,scene,selection?.topic);
            const tone=emphasis(trait);
            const repeat=recent.reduce((sum,r,i)=>{
                const items=r.check.items??[r.check];
                return sum+(items.some(c=>c.hit && c.trait && root(c.trait)===key)?5-i:0);
            },0);
            // An indirect link can select a trait without boosting its probability.
            const relevance=proof?(proof.weight<=12?0:proof.weight):(overlap(trait,scene)?8:0);
            const score=primary+(origin==='世界书'?3:origin==='当前状态'?2:0)-Math.min(repeat,4);
            const option={trait,key,origin,proof,score,tone,relevance,primary,repeat};
            const old=choices.get(key);
            if(!old || (proof?.weight??0)>(old.proof?.weight??0))choices.set(key,option);
        }
        // A summary in another source must not unlock a conditional trait.
        // Any default and conditional variants in this source were resolved together.
        for(const key of gated)restricted.add(key);
    }
    const ranked=[...choices.values()].sort((a,b)=>(b.proof?.weight??0)-(a.proof?.weight??0)||b.score-a.score);
    const chosen=[];
    for(const row of ranked){
        if(!row.proof)continue;
        // A second tendency needs independent evidence. Two synonyms or
        // repeated entries must not consume a second die for one signal.
        if(chosen.some(a=>a.key.includes(row.key)||row.key.includes(a.key)||
            a.proof.key.includes(row.proof.key)||row.proof.key.includes(a.proof.key)))continue;
        chosen.push(row);
        if(chosen.length===2)break;
    }
    if(!chosen.length && !selection && ranked.length)chosen.push(ranked[0]);
    if(!chosen.length && selection?.directChoice && /请教|(?:我|追|询|反|质)问|回答|答复/.test(scene)){
        const response=ranked.find(r=>/寡言|直率|直言|健谈|口风紧|少言|惜字如金/.test(r.key) ||
            (/请教/.test(scene) && /谨慎/.test(r.key)));
        if(response){
            response.proof={reason:'当面问答'};
            chosen.push(response);
        }
    }
    // A clear interaction can call for a reaction even if the author used
    // words not in our small set of links. Sample ONE eligible facet.
    // Intensity affects only the later probability, never this selection.
    if(!chosen.length && selection?.interaction && !selection.repeated){
        const use=selection.recent??recent.map(r=>r.check.items??[r.check]);
        const pool=ranked.filter(r=>!/[。；<>|]|(?:必须|绝对|禁止|不得|不能|永远|只会|从来不)/.test(r.trait));
        const rank=r=>{
            const count=use.reduce((sum,items,i)=>sum+(items.some(item=>item.trait && root(item.trait)===r.key)?Math.max(1,use.length-i):0),0);
            const tie=parseInt(stringHash(JSON.stringify([who,scene,r.key])),36)/4294967296;
            return (r.relevance?8:0)-count+tie;
        };
        const candidate=pool.sort((a,b)=>rank(b)-rank(a))[0];
        if(candidate){
            candidate.proof={reason:'互动取样·'+selection.interaction};
            chosen.push(candidate);
        }
    }
    if(!chosen.length)return null;
    const name='主要性格', custom=ctx.chatMetadata?.larreTraitRates?.[JSON.stringify([who,name])];
    const items=chosen.map(({key,trait,origin,tone,relevance,primary,repeat,proof})=>{
        let source,rate,basis;
        if(Number.isInteger(custom)&&custom>=0&&custom<=100){
            rate=custom;source='手动';basis='本局指定';
        }else if(written.has(key)||common){
            const item=written.get(key);
            const fixed=common?.origin==='世界书' && item?.origin!=='世界书'?common:item??common;
            rate=fixed.rate;source=fixed.origin;basis=fixed===item?'原词明示':'统一阈值';
        }else{
            source='本地估算';
            rate=Math.max(1,Math.min(99,45+primary+tone+Math.round(relevance/2)-repeat));
            basis=[origin,primary?'首项':'',tone>0?'强调':tone<0?'较弱':'',repeat?'近期重复降权':''].filter(Boolean).join('·');
        }
        basis=[proof?.reason??'单项互动',basis].filter(Boolean).join('·');
        return {trait,basis,rate,source};
    });
    for(const item of items){
        item.roll=Math.min(100,1+Math.floor(random()*100));
        item.hit=item.roll<=item.rate;
    }
    return {who,name,...items[0],items};
}
