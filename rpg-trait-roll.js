import {stringHash} from './reply-audit.js';
import {verifyTerms} from './trait-terms.js';

const die=n=>Number.isInteger(n) && n>=1 && n<=100;

// Bind the supply to the player's turn. No interpretation of the input,
// roster, card, previous scene or dice is permitted at this point.
export function reserveTraitDice(turn,input,random=Math.random){
    const signature=stringHash(String(input??'').trim()),token=turn.token;
    const old=turn.rpgTrait;
    const same=old?.token===token && old.signature===signature;
    delete turn.rpgTraitSkip;
    if(same && Array.isArray(old.pool) && old.pool.length===2 && old.pool.every(die))return old;
    const previous=same && old.result?.check;
    const items=previous?(previous.items??[previous]):[];
    const pool=[0,1].map(i=>die(items[i]?.roll)?items[i].roll:1+Math.floor(random()*100));
    const entry={token,signature,pool};
    // A legacy prediction without a confirmed decision is only a supply,
    // never evidence of who should be involved in the new story.
    if(previous && old.result.intent && !previous.skip && items.length<=2 && items.every(c=>die(c.roll) &&
        Number.isFinite(c.rate) && c.hit===(c.roll<=c.rate))){
        const {who,check,intent}=old.result;
        entry.result={who,check,intent,focus:'同楼已确认的决定'};
    }
    turn.rpgTrait=entry;
    return entry;
}

function percent(value){
    if(typeof value!=='string' && typeof value!=='number')throw Error('性格阈值格式无效');
    const s=String(value).normalize('NFKC').trim();
    if(!/^\d{1,3}(?:\.\d+)?\s*%?$/.test(s))throw Error('性格阈值应为 0 到 100 的百分数');
    const n=Number(s.replace('%',''));
    if(n>100)throw Error('性格阈值超过 100%');
    return n;
}

// Resolve only fields the writer actually used. Rolls, outcomes and any
// fixed rate supplied by the card or player are not model-editable.
export function verifyChoice(ctx,facts,entry,choice){
    const items=[];
    let who;
    for(const [i,[word,value]] of choice.facets.entries()){
        const term=verifyTerms(ctx,facts,choice.who,word);
        if(who && who!==term.who)throw Error('同次性格检定的人物不一致');
        who=term.who;
        if(items.some(c=>c.trait===term.trait))throw Error('同一性格重复取骰');
        const proposed=percent(value),rate=term.rate??proposed,roll=entry.pool[i];
        const item={trait:term.trait,rate,roll,hit:roll<=rate,source:term.source||'正文定阈值',basis:'本楼剧情选取'};
        if(rate!==proposed){
            item.proposed=proposed;
            item.basis='正文填 '+proposed+'%，按已设阈值复核';
        }
        items.push(item);
    }
    return {who,check:{who,name:'主要性格',...items[0],items},focus:'正文同次判定'};
}
