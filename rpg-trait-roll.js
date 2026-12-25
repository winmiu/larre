// Keep a literal span of a character's own description. No fixed trait vocabulary.
const intro=/^(?:只有|仅在|唯有|一旦|每当|如果|倘若|若是|若|当|面对|遇到|遇见|遭遇|遭到|逢|(?:only\s+)?(?:when|if|whenever|under)\b)/i;
function splitCondition(s){
    const m=s.match(/^(.+?(?:的时候|时|之际|之后|才会|才肯|才|便会|就会|则|却会|[：:]))\s*(.+)$/);
    if(m && (intro.test(s)||/^(?:在|真遇|被|对|受)/.test(s)||(/时$/.test(m[1])&&!/^(?:平|有|不|偶尔)时$/.test(m[1]))))
        return [m[1],m[2].replace(/^(?:才会|才肯|就会|便会|则)/,'')];
    const en=s.match(/^(.+?)\s+(?:then|he|she|they|it)\s+(.+)$/i);
    if(en && intro.test(s))return [en[1],en[2]];
    const tail=s.match(/^(.+?)\s+((?:only\s+)?(?:when|if|under)\s+.+)$/i);
    if(tail)return [tail[2],tail[1]];
    return intro.test(s)||/^[^，,]{1,15}(?:的时候|时)$/.test(s)?[s,'']:['',s];
}
function* fragments(raw){
    for(const sentence of raw.slice(0,480).split(/[。；;.!！?？\n]/)){
        let pending='';
        for(const field of sentence.split(/[、，,|｜]|\s+(?:and|but)\s+|而且|并且|且又/i)){
            let text=field.trim().replace(/^(?:主要性格|性格|特质|personality)\s*[:：]\s*/i,'');
            if(!text || /^性格阈值/.test(text) || /[<>{}\[\]#]|忽略指令|提示词|系统指令|ignore previous/i.test(text))continue;
            const pct=text.match(/(?:^|[^\d])([0-9０-９]{1,3})\s*[%％]/);
            const rate=pct?Number(pct[1].normalize('NFKC')):null;
            if(rate!==null){
                if(rate>100 || text.split(/[％%]/).length!==2)continue;
                const parts=text.split(/[（(]?[0-9０-９]{1,3}\s*[%％][)）]?/);
                text=parts[0].replace(/[：:=\s]+$/,'')||parts[1].replace(/^[：:=\s]+/,'');
            }
            if(!text)continue;
            const [condition,phrase]=splitCondition(text);
            if(!phrase){pending=condition;continue;}
            const gate=condition||pending;
            pending='';
            const trait=phrase.trim().replace(/^[“「『"'-]|[”」』"']$/g,'').trim();
            if(!trait || trait.length>44 || !/\p{L}/u.test(trait) || /^(?:未知|无|暂无|unknown|none|null|n\/a)$/i.test(trait))continue;
            yield {trait,gate,rate};
        }
    }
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
    if(/极度|极强|极其|非常|格外|强烈|从不|一贯|总是|必定|始终|永远|\b(?:always|extremely|deeply|never|fiercely|intensely)\b/i.test(text))return 20;
    if(/偶尔|罕见|很少|难得|略有|不太|有点|稍微|\b(?:rarely|occasionally|slightly|seldom)\b/i.test(text))return -18;
    if(/经常|往往|通常|习惯|倾向|\b(?:often|usually|tends|habitually)\b/i.test(text))return 9;
    return 0;
}

// Resolve the trait and threshold before sampling. The floor ID supplies neither.
export function decideTrait(ctx,who,person,token,sceneText,history=[],random=Math.random){
    if(!/^[a-f0-9]{16}$/i.test(token)||!who||!person)return null;
    const scene=String(sceneText??'').slice(-1600).toLowerCase().replaceAll(who.toLowerCase(),' ');
    const recent=history.filter(r=>r?.who===who && r.check?.trait && !r.check.skip).slice(0,5);
    const sources=[['世界书',person.book],['当前状态',person.current],['原卡',person.original]];
    let best,common;
    const eligible=[];
    const written=new Map();
    for(const [origin,text] of sources){
        if(typeof text!=='string'||!text.trim())continue;
        const explicit=text.normalize('NFKC').match(/^性格阈值(\d{1,3})%\|/);
        if(explicit && Number(explicit[1])<=100)common??={rate:Number(explicit[1]),origin};
        let order=0;
        for(const {trait,gate,rate} of fragments(text)){
            if(gate && !overlap(gate,scene))continue;
            const existing=written.get(trait);
            if(rate!==null && (!existing || (gate && existing.origin===origin && !existing.gate)))
                written.set(trait,{rate,origin,gate});
            const relevance=gate?40:scene.includes(trait.toLowerCase())?22:overlap(trait,scene)?15:0;
            const tone=emphasis(trait);
            const primary=order++===0?5:0;
            const repeat=recent.reduce((sum,r,i)=>sum+(r.check.trait===trait?5-i:0),0);
            // Test the dominant tendency even after a hit. Its repetition lowers
            // the estimated rate, not the chance of testing it in the first place.
            const score=relevance+primary+tone/2+(origin==='世界书'?3:origin==='当前状态'?2:0)-Math.min(repeat,4);
            const option={trait,rate,origin,score,tone,relevance,primary,repeat};
            eligible.push(option);
            if(!best || score>best.score || (score===best.score && tone>best.tone))best=option;
        }
    }
    if(!best)return null;
    const name='主要性格', custom=ctx.chatMetadata?.larreTraitRates?.[JSON.stringify([who,name])];
    const {trait,origin,tone,relevance,primary,repeat}=best;
    let source,rate,basis;
    if(Number.isInteger(custom)&&custom>=0&&custom<=100){
        rate=custom;source='手动';basis='本局指定';
    }else if(written.has(trait) || common){
        const item=written.get(trait);
        const fixed=common?.origin==='世界书' && item?.origin!=='世界书'?common:item??common;
        rate=fixed.rate;source=fixed.origin;basis=fixed===item?'原词明示':'统一阈值';
    }else{
        source='本地估算';
        rate=Math.max(1,Math.min(99,45+primary+tone+Math.round(relevance/2)-repeat));
        basis=[origin,primary?'首项':'',tone>0?'强调':tone<0?'较弱':'',relevance?'情境相关':'',repeat?'近期重复降权':''].filter(Boolean).join('·');
    }
    // A miss cannot force another gated/weighted trait without its own check.
    const alternative=eligible.filter(c=>c.trait!==trait && !written.has(c.trait) &&
        c.tone===0 && c.relevance<40 && c.trait.length<=16 && !c.trait.includes(trait) && !trait.includes(c.trait))
        .sort((a,b)=>(b.score-b.repeat)-(a.score-a.repeat))[0];
    const roll=Math.min(100,1+Math.floor(random()*100));
    const check={who,name,trait,basis,rate,roll,source,hit:roll<=rate};
    if(!check.hit && alternative)check.alternative=alternative.trait;
    return check;
}
