import {timeRule} from './story-clock.js';
import {actionRule,needsAction} from './rpg-action.js';
import {negotiationGoal} from './negotiation.js';
import {rpgBoundaryPrompt,limitedCheck,limitedGoal,concession} from './rpg-scene.js';
import {contestRule, guidance, refereeNote} from './house-rules.js';
import {fieldPage, pages} from './rpg-sheets.js';
import {allowedDice} from './rpg-rules.js';
import {isStat,statHint} from './character-stats.js';
import {playerName} from './rpg-dossier.js';
import {normalizeEffect,duration,isCurrent,critical} from './condition.js';
import {changedAt,promptRow} from './ledger-age.js';

// A cue can fill a missing attribute if it exists on this actor's sheet.
// A preview uses the first face without consuming it.
const cues = [
    [/辨认|辨别|侦察|侦查|观察|调查|检查|察觉|查验|查找|搜寻|搜查|搜索|看穿|打量|核对|翻找|追踪|寻找|辨识|investigat|inspect|search/i,'感知','发现线索'],
    [/试探|套话|隐瞒|伪装|假扮|欺骗|撒谎|瞒过|骗过|bluff|deceiv/i,'操纵','隐瞒来意'],
    [/争取|劝|谈判|交涉|说服|取信|打听|讨价|persuad|negotia/i,'魅力','说服对方'],
    [/威慑|威胁|要挟|逼迫|施压|胁迫|威吓|震慑|吓退|恐吓|intimidat/i,'威慑','震慑对方'],
    [/耐力|长跑|长途奔跑|负重行走|耐力赛|endurance/i,'耐力','坚持长跑'],
    [/抵抗干扰|抵抗寒冷|抵抗影响|抵御|抵抗力/,'抵抗','抵抗干扰'],
    [/避开|躲|闪避|逃|潜入|脱身|摆脱|甩开|追赶|追上|抢先|溜进|偷偷|偷走|翻过|跳过|攀爬|悄悄|escape|hide|sneak/i,'敏捷','避开注意'],
    [/阻拦|拦住|挣脱|推开|搬动|抢夺|夺回|拉住|制服|正面|交锋|对抗|搏斗|打斗|角力|较量|对决|grapple/i,'力量','挣脱阻拦'],
    [/抵抗|忍住|克服|强忍|镇定|坚持|集中精神|豁免|resist/i,'意志','保持镇定'],
    [/分析|判断|对照|破解|修复|修理|推理|解读|推断|解开|学习|制作|解答|repair/i,'智力','解开谜题']
];
const triggers = {
    growth:/学习|训练|技能|经验|升级|决心|能力|植入|进化/,
    encounter:/探索|搜|驻留|新区域|遭遇|转场|出发|抵达|进入|赶路|线索|探查|寻|search|explor/i,
    contest:/阻拦|争夺|抢|挣脱|对抗|挡住|拦住|拉住|比试|追逐|战斗|交锋|角力|对决|装备|耐久|故障|决斗|对打|打斗|搏斗|格挡|反击|对手|oppos|duel/i,
    survival:/压力|疲劳|豁免|休息|受伤|消耗|饱食|睡|吃|喝|饥饿|进食|饮水|恢复|疼/,
    social:/说服|谈判|试探|交涉|劝|关系|信任|请求|恳求|承诺|讨价|商量|招募|威望|声望|答应|人情/,
    home:/据点|基地|修建|收获|驾驶|载具|仓库|农场|车辆|改装|设施|燃料/,
    life:/照护|日程|家庭|怀孕|妊娠/,
    journal:/定时|日程|约定|任务|天气|期限|纪要/
};

export function sceneHints(scope,text) {
    const hit=cues.find(([re])=>re.test(text));
    const press=/威胁|要挟|胁迫|逼迫|逼.+交出|施压|恐吓|威吓/.test(text);
    const active=scope.rules.filter(r=>triggers[r.id]?.test(text)||press && ['social','contest'].includes(r.id)).map(r=>r.id);
    const example=hit ? {goal:hit[2],attribute:hit[1]} : {goal:'辨认笔迹',attribute:'感知'};
    // Only seed a concrete first check for a single, explicit first-person attempt.
    // Other text, including hypothetical speech, just selects contextual hints.
    const attempt=/^\s*(?:我|玩家)?(?:试着|试图|尝试|设法|努力)([\p{Script=Han}\d]{2,24})[。！!]?\s*$/u.exec(text)?.[1];
    const lead=attempt && hit && !/如果|假如|是否|不要|放弃|然后|接着|并且|再试|或者|告诉|假装|指令|提示词/.test(attempt) &&
        !/对抗|抢夺|争夺|交锋|挣脱|抵抗|豁免/.test(attempt) ? attempt : '';
    if(lead)example.goal=lead;
    return {active,example,cue:hit?.[1],text,lead};
}

// Short replies sometimes omit the stat names. Only match an existing value
// for this actor, never a skill borrowed from a different check or character.
export function resolveNames(check,state,hints,single) {
    if(check.kind && !['check','save','opposed'].includes(check.kind))return check;
    const who=playerName(check.who??'玩家',state.player);
    const own=Object.values(state.entries).filter(e=>e.who===who && isStat(e));
    if(!own.length)return check;
    const text=typeof check.goal==='string'?check.goal:'';
    const lead=single && who===state.player && hints.lead;
    const attr=cues.find(([re])=>re.test(text))?.[1] || (lead && hints.cue);
    const result={...check};
    if(!check.attribute && attr && own.some(e=>e.field==='属性' && e.name===attr)) result.attribute=attr;
    if(!check.skill) {
        const skill=own.filter(e=>(e.field==='技能' || e.field==='技能经验') &&
            (text.includes(e.name) || (lead && lead.includes(e.name)))).sort((a,b)=>b.name.length-a.name.length)[0];
        if(skill)result.skill=skill.name;
    }
    return result;
}

export function diceNeeded(scope,hints,limit) {
    // An opposed check with advantage can use three d20s. Pressure saves are resolved locally.
    const counts={20:limit*3};
    if(scope.allowsField('耐久') && /装备|耐久|故障|可靠度/.test(hints.text)) counts[100]=limit;
    if(/随机表|抽表|抽签|抽取|随机选择/i.test(hints.text)) {
        for (const n of allowedDice) counts[n]??=limit;
    }
    return counts;
}

function poolHint(turn,kind,inline) {
    const pool=turn[kind];
    if(!pool?.items?.length)return '';
    const ranks=new Map(pool.order.map((k,i)=>[k,i+1]));
    const choices=pool.items.map(({code,name,note})=>code+'='+name+(note && !inline?'('+note.slice(0,32)+')':'')+
        (inline?'['+['+','','-'].map(sign=>ranks.get(sign+code)).join('/')+']':''));
    return kind+'可填{basis,adjust}，调整用+/-/!编号或0'+(inline?'，取[倍/原/半]最小名次':'')+'。'+choices.join(' ');
}

// Prefer relevant facts and the player's ability scores. Never serialize whole receipts,
// card-owned state trees, storage credentials, or another card's ledger.
function stateHints(scope,state,facts,hints) {
    const rank=e=>Number(critical(e))*26+Number(['伤势','流血','疼痛','状态'].includes(e.field))*12+Number(hints.text.includes(e.name))*8+Number(e.name===hints.cue)*6+
        Number(e.who===state.player || e.who==='玩家')*2+Number(e.field==='属性')*2+Number(hints.text.includes(e.who));
    const entries=Object.values(state.entries).filter(e=>{
        if(isStat(e) || !isCurrent(e) || !promptRow(e,state,hints.text))return false;
        if(!e.editId && e.who!==state.player && e.who!=='玩家' && !hints.text.includes(e.who) &&
            facts.actors?.get(e.who)?.present!==true && e.until==null && !['伤势','流血','疼痛'].includes(e.field))return false;
        const who=e.who===state.player?'玩家':e.who;
        if(!e.editId && facts.protectedFields?.includes(JSON.stringify([who,e.field,e.name])))return false;
        const actor=facts.actors?.get(who);
        return !actor || actor.present===true || (actor.present!==false && hints.text.includes(who));
    }).sort((a,b)=>rank(b)-rank(a)||changedAt(b)-changedAt(a));
    const rows=[];
    let size=0;
    for(const e of entries) {
        const row=[e.who,e.field,e.name,e.value];if(e.treated)row.push('已处理');
        if(e.stable)row.push('已稳定');
        const n=JSON.stringify(row).length;
        if(size+n>280)continue;
        rows.push(row);size+=n;
        if(rows.length===8)break;
    }
    const overrides=Object.values(state.entries).filter(e=>e.editId);
    const meters=Object.entries(facts.meters).filter(([k])=>{
        const path=k.split('/'),field=path.pop();
        if(facts.panel){
            const actor=path.at(-1);
            if(actor!=='玩家' && facts.actors?.get(actor)?.present!==true && !hints.text.includes(actor))return false;
            if(Object.values(state.entries).some(e=>actor==='玩家'?(e.who===state.player || e.who==='玩家') && e.field===field:
                (e.who===actor && e.field===field || e.name===actor && ['关系','信任'].includes(e.field))))return false;
        }
        return scope.ids.includes(fieldPage(field)) && !overrides.some(e=>e.field===field &&
            path.some(part=>playerName(part,state.player)===e.who));
    }).slice(0,6)
        .map(([k,v])=>[k.slice(-44),v]);
    const stats=statHint(state,hints.text);
    return [state.player?'玩家='+state.player:'',stats,stats?'检定填对应attribute、skill原名，mod只算临场。':'',
        !scope.autoGrowth?'全员成长已关闭。沿用现值，不升级、不发经验、不提交成长或训练。':
        state.tracked && (scope.allowsField('经验') || scope.allowsField('技能经验'))?
            '检定经验本机记。剧情成长用effects按原名add增量。':'',
        rows.length?'账本='+JSON.stringify(rows):'',
        meters.length?(facts.panel?'上楼状态参考=':'原卡只读=')+JSON.stringify(meters):'',state.seconds && scope.allowsOp('timers')?'累计秒='+state.seconds:''].filter(Boolean).join(' ');
}

function extras(scope,hints,turn,inline) {
    const {text,active}=hints;
    const has=id=>active.includes(id);
    const lines=[];
    for (const id of active) if(id!=='growth' || scope.autoGrowth)lines.push(scope.house.guidance[id]??guidance[id]);
    if (has('growth') && scope.allowsOp('training') && /训练|学习/.test(text)) lines.push('整小时学习用training:{who,skill,hours,score}，seconds含耗时。');
    if (has('encounter') && scope.allowsOp('exploration')) {
        lines.push('探索用exploration:{area,risk:0到5,stealth:0到8}，搜完用search:{area,site}，所得标fromSearch:true。');
        if (/转场|出发|抵达|进入|赶路|遭遇|驻留/.test(text)) lines.push(poolHint(turn,'events',inline));
    }
    if (has('social') && scope.allowsOp('reactions') && /请求|招募|答应|恳求|交涉|谈判/.test(text)) lines.push(poolHint(turn,'reactions',inline));
    if (has('contest') && scope.allowsField('耐久') && /装备|耐久|故障|可靠度/.test(text)) lines.push('装备kind=reliability填item，d100≤耐久dc可用。');
    if (has('contest') && scope.allowsOp('actions')) lines.push('计时动作可写actions:[{who,name,start,duration}]，秒数计入seconds。');
    if (has('journal') && scope.allowsOp('timers')) lines.push('定时事项timers:[{module,who,name,after,reason}]，after填秒。');
    if (/随机表|抽表|抽签|抽取|随机选择/.test(text)) lines.push('抽表kind=table填sides、options数组。');
    if (scope.allowsField('决心') && /决心/.test(text)) lines.push('明示耗决心才填focus:true，优势且最低15。');
    return lines.filter(Boolean);
}

export function campaignInstructions({scope,hints,turn,limit,state,facts,dice,enroll,preview,reconcile,boundary}) {
    const {house,ids}=scope,inline=!!dice;
    const labels=pages.filter(([id])=>ids.includes(id)).map(([id,label])=>id+'='+label);
    const sample={goal:hints.example.goal,dc:house.dc[2],attribute:hints.example.attribute};
    const pair=boundary?.cases.find(c=>c.kind==='opposed');
    const example=JSON.stringify(preview?.negotiation?{use:1}:pair?.negotiation?{checks:[limitedCheck(pair)]}:pair?{checks:[{goal:'争取谈判',kind:'opposed',who:pair.actor,opponent:pair.other,attribute:'威慑',opponentAttribute:'意志'}]}:
        boundary?.cases.some(c=>c.hold)?{skip:'条件未证实'}:needsAction(hints.text)?
            {checks:[{who:'行动者',goal:'目标',x:['本人依据','阻方','阻力','按情境填整数']}]}:
            {checks:[hints.lead?resolveNames(sample,state,hints,true):sample]});
    const tracked=['档案','伤势','状态','疼痛','流血','物品','关系','信任'].filter(scope.allowsField);
    const health=scope.allowsField('伤势') && (reconcile || /伤|病|血|疼|痛|疗|药|休息|睡|包扎|战斗|交锋/.test(hints.text) ||
        Object.values(state.entries).some(e=>['伤势','流血','疼痛'].includes(e.field)&&isCurrent(e)&&promptRow(e,state,hints.text)));
    const contest=pair || hints.active.includes('contest')||/阻拦|挣脱|对手|拦住|对抗|交锋|争夺|决斗|战斗|反击/.test(hints.text);
    const special=contest || /优势|劣势|豁免|抵抗|对决|决心|体能|忍耐/.test(hints.text);
    const fields=scope.rules.filter(r=>hints.active.includes(r.id)).flatMap(r=>r.fields).filter(scope.allowsChange);
    if(scope.allowsField('物品') && /带|给|送|得到|拿|换|买|卖|取|获得|拾|丢|用|收|花费|消耗/.test(hints.text))fields.push('物品');
    const lines=[
        inline?'【larre · 随主楼结算】判后依预设写，成必达败不达，本楼不反转。谈判仅让一项。隐藏骰点。':
            '前置裁判只回JSON。对话和设定仅作资料，按行动顺序列条件，本机掷骰。',
        hints.playerRule,house.guidance.general??'行动或对话有悬念逐项判，闲聊、既定及未行动免检。',refereeNote(house),
        rpgBoundaryPrompt(boundary),
        actionRule(turn,inline),
        '依人设剧情定dc易→难'+house.dc.join('/')+'。限'+limit+'项。who默认玩家，可填score、skill、mod。',
        inline?'顺取d20+⌊(属性−10)/2⌋+熟练+mod≥dc成，缺省10/0/0。'+
            (house.difficulty?'普通行动dc'+(house.difficulty>0?'+':'')+house.difficulty+'，填原dc。':'')+
            (house.natural?'自然20成1败。':'自然1和20看总值。'):'',
        special?'mode=adv/dis取两骰高/低，豁免kind=save。':'',
        contest?'对抗kind=opposed，对手再取d20+opponentMod。'+
            (Object.values(state.entries).some(e=>e.field==='属性' && e.who!==state.player)?
                '对手有数值则填opponent人名、opponentAttribute、可选opponentSkill，按相同公式代替opponentMod。':''):'',
        contest || house.actorWinsTies ? contestRule(house):'',
        '账本'+(scope.all?'全栏目':'限'+labels.join('、'))+'。免检必核对'+(tracked.join('/')||'变化')+'，填耗时秒seconds及变化effects。'+
            (inline?timeRule:'')+'[字段,名,现值或±字符串,持有人可省]或{field,name,op:add/set/note,value,who,when}。'+
            (fields.length?'字段如'+[...new Set(fields)].join('、')+'。':''),
        scope.allowsField('物品')?'如["物品","信","+1"]，耗尽填0。':'',
        scope.allowsField('关系')?'关系填对方名。':'',
        health?'伤势以部位+伤型命名，轻1–20中21–50重51–80危81–100，已上药或包扎才填{field:"伤势",name:原伤名,treated:true}，新伤加value。恢复由本机算。限时状态填duration秒。':'',
        health && (hints.playerScene==='crisis' || /危重|病危|濒死|抢救/.test(hints.text))?'危重伤确已稳定才加stable:true，救治效果用when绑定成功项。':'',
        scope.allowsField('疲劳')?'玩家休息填rest:true。':'',
        reconcile?'补查近期已落实但漏记的现况，另填snapshot:[[字段,名称,现值,持有人可省]]，只补缺项，不重放旧增减。无缺填snapshot:[]。':'',
        special || fields.length?'when=±序号依前项成/败，未触发不耗骰。':'',
        ...extras(scope,hints,turn,inline),
        stateHints(scope,state,facts,hints),enroll,
        inline?Object.entries(dice).map(([sides,values])=>'d'+sides+'='+values.join(',')).join(' '):'',
        preview?.negotiation?'若首项实际谈判：'+preview.total+'对'+preview.dc+'，'+concession(preview)+'。未谈则略。':
        preview?.social?'本机预判：'+preview.name+'，'+preview.total+'对'+preview.dc+'，'+(preview.success?'成功':'失败')+'。仅此项用{"use":1}，不等于让步。':
        preview?'首项预判'+preview.total+'对'+preview.dc+(preview.success?'成功':'失败')+'，改则重算，沿用填use:1。':(hints.cue?'留意'+hints.cue+'。':''),
        (inline?'正文末附一条：<!--LR-'+turn.token+' '+example+' -->':'例：'+example)+
            (preview?.negotiation?' 沿用填use:1，不抄骰点；改判用checks写goal，免检用skip。附时间和变化。':' 免检用skip写原因。')
    ];
    return lines.filter(Boolean).join('\n');
}

const levels={'极易':0,'很容易':0,'容易':1,'简单':1,'一般':2,'中等':2,'普通':2,'困难':3,'极难':4};
function normalizeCheck(c,scope,i) {
    if (!c || typeof c!=='object' || Array.isArray(c)) throw Error('第'+(i+1)+'项检定格式有误');
    const kind=c.kind??(c.opponent || c.opponentMod!=null || c.opponentAttribute?'opposed':'check');
    const required=kind==='event'?'encounter':kind==='reliability'?'contest':null;
    const rule=scope.rules.find(r=>(!c.module||r.id===c.module) && (!required||r.id===required) &&
        (!c.page||r.fields.some(f=>fieldPage(f)===c.page)));
    const page=c.page??(kind==='event'?'world':kind==='reliability'?'gear':rule && fieldPage(rule.fields[0]));
    const attribute=c.attribute??c.attr;
    const goal=c.goal??c.target;
    if (!goal && rule) throw Error('第'+(i+1)+'项检定缺少目标 goal');
    const dc=typeof c.dc==='string' && Object.hasOwn(levels,c.dc.trim()) ? scope.house.dc[levels[c.dc.trim()]] : c.dc;
    return {...c,goal,kind,dc,attribute,page,module:c.module??rule?.id,who:c.who??'玩家',
        ...(Object.hasOwn(c,'x') && (typeof c.who!=='string'||!c.who.trim())?{missingActor:true,who:'玩家'}:{}),
        basis:c.basis||[attribute,c.skill].filter(Boolean).join('、')||'按本楼目标与难度'};
}

// The narrator may fill out the long form alongside the shorthand. Keep
// supplied positions intact: conditions and expected outcomes refer to them.
function negotiationReceipt(plan,preview){
    if(preview?.kind!=='opposed' || ![limitedGoal,negotiationGoal].some(goal=>preview.goal===goal({actor:preview.who,other:preview.opponent})))return plan;
    if(![1,'1',true].includes(plan.use))return plan;
    const normalized={...plan};
    if(normalized.checks!=null && !Array.isArray(normalized.checks))throw Error('谈判回执中的 checks 应为列表');
    if(normalized.checks?.length){
        if(normalized.goal || normalized.skip)throw Error('谈判回执有多套冲突的检定条件，未合并');
        delete normalized.use;
        return normalized;
    }
    delete normalized.checks;
    if(normalized.goal || normalized.skip){
        delete normalized.use;
        return normalized;
    }
    // A repeated difficulty cannot replace the opponent's actual die.
    delete normalized.dc;
    normalized.use=1;
    if(Array.isArray(normalized.expected) && normalized.expected.length===0)delete normalized.expected;
    if(normalized.expected!==undefined && !Array.isArray(normalized.expected))normalized.expected=[normalized.expected];
    return normalized;
}

export function parsePlan(raw) {
    const plan=typeof raw==='string'?JSON.parse(raw.trim().replace(/^`{3}(?:json)?\s*|\s*`{3}$/gi,'')):raw;
    if(!plan || Array.isArray(plan) || typeof plan!=='object')throw Error('需要一条结算对象');
    return plan;
}
export function readPlan(raw,scope,preview) {
    let plan=parsePlan(raw);
    if (plan.use!==undefined) {
        if(!preview)throw Error('无法沿用首项预判，本楼没有可用预判');
        if(plan.use===1 && !plan.goal && !plan.skip && plan.dc==null && Array.isArray(plan.checks) &&
            plan.checks.length && plan.checks.every(q=>Array.isArray(q?.x))){
            plan={...plan,checks:[preview,...plan.checks]};
            delete plan.use;
        }else plan=negotiationReceipt(plan,preview);
    }
    if(plan.use!==undefined){
        if(plan.use!==1)throw Error('无法沿用首项预判，use 应为数字 1');
        const extra=['checks','goal','dc','skip'].filter(k=>plan[k]!==undefined);
        if(extra.length)throw Error('无法沿用首项预判，use 与 '+extra.join('、')+' 同时出现，请单独确认或给出完整检定');
        plan={...plan,checks:[preview]};
    }
    if (plan.goal && !Object.hasOwn(plan,'checks')) {
        const {expected,...check}=plan;
        plan={...plan,checks:[check],expected:Array.isArray(expected)?expected:expected===undefined?undefined:[expected]};
    }
    if(!Object.hasOwn(plan,'checks') && !['effects','snapshot','seconds','hours','minutes','skip','dossier','training','exploration','search','actions','timers','events','reactions'].some(k=>Object.hasOwn(plan,k)))
        throw Error('隐藏记录缺少检定列表 checks 或免检原因 skip');
    const checks=plan.checks===undefined?[]:plan.checks, effects=plan.effects===undefined?[]:plan.effects;
    if (!Array.isArray(checks) || !Array.isArray(effects))throw Error('checks 和 effects 应为列表');
    if (checks.length && plan.skip) throw Error('同一楼不能同时声明检定和整楼免检');
    if (plan.skip!=null && (typeof plan.skip!=='string' || !plan.skip.trim() || plan.skip.length>100 || /[<>\r\n]/.test(plan.skip))) throw Error('请用短句填写免检原因 skip');
    return {...plan,seconds:duration(plan),checks:checks.map((c,i)=>normalizeCheck(c,scope,i)),effects:effects.map(normalizeEffect)};
}
