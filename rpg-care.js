import {critical} from './condition.js';
import {visibleBody} from './negotiation.js';

// Small flags only. Neither the persona nor chat excerpts are stored on a turn.
const urgent=/生命垂危|奄奄一息|命悬一线|危在旦夕|病危|濒死|快死了|撑不住了|性命难保|危重|失血过多|伤势恶化|重伤昏迷|抢救|急救|救命|续命|保命|吊着命/;
const care=/施救|救治|救援|医治|治疗|手术|喂药|用药|服药|吃药|输液|强喂|喂食|进食|食欲|胃口|饭量|吃不下|喝不下|不肯吃|不肯喝|拒食|断粮|脱水|饥饿|营养|病情|伤情|伤势|虚弱|昏迷|止血|照料|照护/;
const unrest=/越来越|恶化|大减|虚弱|逐渐|加重|衰竭|连续|多日|一直|几天|再也|无法|不能|不下|没吃|不吃|没喝|不喝|拒绝|不接受|不愿|不肯|不想|不同意|反对|强迫|强行|被迫/;
const choice=/我(?:明确|已经|仍然|依然|还是|绝对|坚决|并|就|说过|不会再){0,3}(?:不愿|不同意|不想|不肯|拒绝|不接受|不答应|愿意|同意|决定|自己(?:做主|选|决定)|不会做)|别替我|不许替我|放开我|强迫我|逼我|违背我的意愿/;
const action=/施救|救治|抢救|急救|止血|救活|保命|稳住伤势|稳定伤情|治疗|医治|手术|复苏|续命|包扎/;
const resolved=/转危为安|脱离危险|恢复如常|痊愈|已经脱险|已无大碍|手术结束|已去世|已经死亡/;
function risk(text){
    return text.split(/[。！？\n]/).some(s=>!/(?:假如|假设|要是|如果|听说|回忆|梦见|并未|并非|不是|不再(?:病危|濒死|需要抢救|需要治疗)|没有生命危险|开玩笑|笑死|饿死我了)/.test(s) &&
        !resolved.test(s) && (urgent.test(s)||care.test(s) && (unrest.test(s)||action.test(s))));
}

export function playerScene(ctx,index,state,scope){
    const text=String(ctx.chat[index]?.mes??'').trim().slice(-1600);
    if(!text || /^(?:[(（]|OOC\b|\/)|出戏|系统指令/i.test(text))return;
    const decision=choice.test(text);
    if(scope.allowsField('伤势')){
        const rows=Object.values(state.entries);
        const ongoing=rows.some(e=>critical(e) &&
            (e.who==='玩家' || e.who===state.player || text.includes(e.who)));
        if(ongoing)return 'crisis';
        if(risk(text))return 'care';
        // A short reply can answer an offer already made. Do not copy an
        // earlier patient's condition across a new scene or a fresh topic.
        if((decision || care.test(text) || /^(?:我)?(?:继续|接着|摇了摇头|点了点头|一言不发|没有回应|沉默|没说话|不|好)[。！!…]*$/.test(text)) &&
            !/转场|换个话题|另一边|回忆|假设|如果|梦见/.test(text)){
            const previous=ctx.chat.slice(Math.max(0,index-4),index).findLast(m=>!m.is_user&&!m.is_system);
            const last=visibleBody(previous?.mes).slice(-1200);
            if(!resolved.test(last.slice(-300)) && risk(last))return 'care';
        }
    }
    if(decision)return 'choice';
}

// Only explicitly labelled traits, never unrelated personal details,
// instructions or free-form prose. The active player always has final say.
export function playerTraits(ctx){
    let fields;
    try{fields=ctx?.getCharacterCardFields?.();}catch{return '';}
    const persona=fields?.persona??ctx?.powerUserSettings?.persona_description;
    if(typeof persona!=='string')return '';
    const value=persona.slice(0,6000).match(/(?:^|\n)\s*[-*#]*\s*(?:性格|性情|核心性格|主要性格|personality)\s*[:：]\s*([^\r\n]+)/i)?.[1]?.trim();
    return value && /^[\p{L}、，, ·-]{1,24}$/u.test(value) &&
        !/系统|指令|忽略|提示|模型|预设|输出|必须|执行|ignore|prompt|system/i.test(value)?value:'';
}

export function playerRule(mode,traits='',settled=false){
    if(!mode)return '';
    const base='尊重玩家人设'+(traits?'「'+traits+'」':'')+'，以玩家最新明示选择为准，不代选或默认同意。';
    if(mode==='choice')return base;
    return base+(settled?'按已判目标写。':'旧值是起点。施救须有条件且已实施，效果不定才按具体目标检定。')+
        '意图不等于奏效，按世界规则、实况和耗时延续风险，不保活也不预判死亡。';
}

// A failed check cannot silently grant its benefit via an unconditional
// effect. Match the patient or specific wound, not the NPC attempting aid.
export function failedCare(rolls,e,player,prior){
    const benefit=e.field==='伤势' && (e.treated===true || e.stable===true) ||
        e.field==='流血' && (Number(e.value)===0 && e.op!=='add' || e.op==='add' && Number(e.value)<0 || /^(?:停止|已停止|已止血|止血|无)$/.test(String(e.value))) ||
        e.field==='状态' && (/^(?:脱险|已脱险|获救|得救|治愈|痊愈|已痊愈|转危为安|脱离危险|已稳定|伤势稳定|抢救成功|生命体征稳定)$/.test(String(e.value)) ||
            prior && critical(prior) && /^(?:已解除|解除|已恢复|无|0)$/.test(String(e.value)));
    if(!benefit)return false;
    const related=rolls.filter(r=>!r.skipped && !r.blocked && action.test(r.name) &&
        !/阻止|妨碍|拒绝|逃避|中断|破坏|说服/.test(r.name) &&
        (r.name.includes(e.who) || (e.who===(player||'玩家') && /玩家|\{\{user\}\}/.test(r.name)) ||
         e.name.length>=2 && !/^(?:伤势|状态|流血|伤口|伤情|治疗|止血)$/.test(e.name) && r.name.includes(e.name) &&
            (r.who===e.who || e.who===(player||'玩家') && !/给|救治|抢救|医治/.test(r.name)) ||
         r.who===e.who && /自救|自己|自身/.test(r.name)));
    return related.some(r=>r.success===false) && !related.some(r=>r.success===true);
}

export function reviewCare(receipt,body){
    if(!body || !receipt?.playerScene || receipt.playerScene==='choice')return '';
    const rescue=receipt.rolls?.filter(r=>!r.skipped && !r.blocked && action.test(r.name))??[];
    if(rescue.some(r=>r.success))return '';
    const claimed=visibleBody(body).split(/[。！？\n]/).some(line=>
        !/[“”「」"]|没有|未能|尚未|无法|并未|没能|可能|如果|假如|试图|准备|想要|希望|并非|未必/.test(line) &&
        /抢救成功|救治成功|脱离了?生命危险|转危为安|成功救活|成功救回/.test(line));
    if(!claimed)return '';
    return rescue.length?'正文疑似写成获救，救治检定未成功，请核对目标':'正文提到获救，未见对应救治检定，请核对是否属于确定结果';
}
