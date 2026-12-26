import {intentText,storyQuote} from './personality.js';
import {visibleBody} from './negotiation.js';
import {parsePlan} from './rpg-input.js';

const label=(s,n)=>typeof s==='string' && s.trim().length>0 && s.trim().length<=n &&
    !/[<>{}\r\n\[\]|｜]|系统指令|忽略指令|提示词|ignore previous|system prompt/i.test(s);
export function safeIntent(value){
    return label(value,18) && !/指令|忽略|预设|提示词|输出|ignore|prompt|system/i.test(value)?intentText(value):'';
}
export function evidence(body,choice,locked){
    const intent=safeIntent(choice.intent);
    const snippet=typeof choice.quote==='string'?choice.quote.trim():'';
    if(!intent || locked && intent!==locked || /^(?:实际)?决定$/.test(intent) ||
        !label(snippet,32) || snippet.length<3)return {};
    const quote=storyQuote(visibleBody(body),snippet);
    return quote?{intent,quote}:{};
}

// Read only the p member of the existing LR record. The action ledger
// parses the same object independently; neither can suppress the other.
export function readChoice(item,locked=false){
    if(!item)return {missing:true};
    if(!item.body?.trim() || /<!--\s*LR(?:-|\w{16})/.test(item.body))throw Error('正文为空或存在重复结算');
    let fields;
    try{fields=parsePlan(item.record);}
    catch{throw Error('本楼结算 JSON 无法读取');}
    if(!Object.hasOwn(fields,'p'))return {missing:true};
    const p=fields.p;
    if(p===0 || p==='0')return {skip:true};
    if(p===1 || p==='1')return {carry:true};
    if(!Array.isArray(p))throw Error('性格字段 p 应为列表或 0');
    if(locked && p.length===2)return {intent:p[0],quote:p[1]};
    if(![5,7].includes(p.length))throw Error('性格字段 p 应含人物、倾向、阈值、决定和原句');
    const [who,word,rate]=p,facets=[[word,rate]];
    if(p.length===7)facets.push([p[3],p[4]]);
    if(!label(who,32) || facets.some(([trait])=>!label(trait,48)))throw Error('性格人物或倾向格式无效');
    return {who:who.trim(),facets,intent:p.at(-2),quote:p.at(-1),change:fields.转};
}
