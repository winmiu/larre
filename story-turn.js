import {houseRules, refereeNote} from './house-rules.js';
import {classicBoundary,checkBoundary,withNegotiation,negotiationGoal} from './world-boundary.js';
import { auditText, briefVerdict, checkInstructions, checkVerdict, floorDice, quoted, RecordIssue } from './scene-check.js';

const floorOutcomeRule = '逐项目标成功须达成，失败不得变相达成，同楼不得抵消；续写沿用，挽回等下条玩家消息。篇幅、文风、格式与其余剧情依主预设，正文隐藏检定。';

// In an exponential race the smallest clock wins with probability w_i / sum(w).
// Scaling a clock by 1/factor implements the new weight using the same random draw.
export function storyPool(rows, prefix, random) {
    const items = rows.filter(r => r.enabled && r.weight > 0 && r.name.trim()).map((r, i) => ({
        code:prefix + (i + 1), id:r.id, name:r.name, note:r.note, weight:r.weight,
    }));
    const ranks = [];
    for (const row of items) {
        const u = Math.max(Number.EPSILON, 1 - random());
        const clock = -Math.log(u) / row.weight;
        for (const [sign, factor] of [['+', 2], ['', 1], ['-', 0.5]]) {
            ranks.push({ code:sign + row.code, score:clock / factor });
        }
    }
    return { items, order:ranks.sort((a,b) => a.score - b.score).map(r=>r.code) };
}


function describe(pool, omittedNotes, judge) {
    const rank = new Map(pool.order.map((code, i) => [code, i + 1]));
    const customNotes = pool.items.filter(r => r.note && !omittedNotes?.has(r.note)).length;
    const limit = Math.floor(320 / Math.max(1, customNotes));
    return pool.items.map(row => {
        const note = row.note && !omittedNotes?.has(row.note) ? '（' + (row.note.length > limit ? row.note.slice(0,limit-1) + '…' : row.note) + '）' : '';
        return row.code + '=' + row.name + note + (judge ? '' : '[' + ['+', '', '-'].map(s => rank.get(s + row.code)).join('/') + ']');
    }).join(' ');
}

const sceneRules = '有悬念的行动含试探说服按序判，NPC谈判也判，成仅及双方。闲聊/既定事实略过。行看任务专长，战看双方状态人数，无数值用已知表现。';
const recordFormat = '行|目标／依据|难度|临场 或 战|目标／依据|世界|强弱|临场|敌人数。目标必写，依据可省。分行，只写条件，整楼免检才写略|原因。';

export function judgePrompt(turn, omittedNotes, boundary) {
    const pairs=boundary?.cases?.filter(c=>c.kind==='opposed' && c.negotiation && !c.pending && !c.hold)??[];
    const example=pairs.length===1?'战|'+negotiationGoal(pairs[0])+'|一般|相当|中性|1':'行|辨认签名／有原件|容易|中性';
    const lines = [
        '【larre·独立裁判】最多' + floorDice(turn).length + '骰。' + sceneRules,
        '只交条件。'+recordFormat+'例：'+example,
        '有前提时在行首写 ?1成: 或 ?1败:（1指所列第1个行/战），条件未满足不耗骰。',
        '难度=很容易/容易/一般/困难/极难/客观不可能；世界=现实/一般/严格阶位；强弱=明显劣势/劣势/相当/优势/明显优势；临场=不利/中性/有利。',
    ];
    const rules = houseRules(turn.houseRules);
    if (turn.characterHint) lines.push('按数值评估难度和强弱。'+turn.characterHint);
    if (rules.note) lines.push(refereeNote(rules));
    if (turn.events.items.length) lines.push('转场看时地未完事务：事|调整|事实 ' + describe(turn.events, omittedNotes, true));
    if (turn.reactions.items.length) lines.push('NPC未决看动机代价：人|调整|事实 ' + describe(turn.reactions, omittedNotes, true));
    if (turn.events.items.length || turn.reactions.items.length) lines.push('事/人不占骰；调整填0或空格分隔的+/-/!编号（加倍/减半/排除）。');
    return lines.join('\n');
}

export function storyPrompt(turn, omittedNotes) {
    if (turn.verdict?.length) {
        const verdict = '【larre·本楼裁定】'+(turn.characterHint?turn.characterHint+'\n':'')+'动笔前沿用：' + turn.verdict.map(briefVerdict).join('；');
        if (!auditText(turn.verdict)) return verdict + ' 依主预设写故事。';
        return verdict + '（点数/阈值）本楼不补判。' + floorOutcomeRule;
    }
    const lines = [
        '【larre】先判后写，按序取骰。' + sceneRules, checkInstructions(floorDice(turn),turn.houseRules),
    ];
    const rules = houseRules(turn.houseRules);
    if (turn.characterHint) lines.push('按数值评估难度和强弱。'+turn.characterHint);
    if (rules.note) lines.push(refereeNote(rules));
    if (turn.events.items.length) lines.push('事：自然转场按时地、未完事务。' + describe(turn.events, omittedNotes, false));
    if (turn.reactions.items.length) lines.push('人：未决NPC选择按动机、关系和代价。' + describe(turn.reactions, omittedNotes, false));
    if (turn.events.items.length || turn.reactions.items.length) {
        lines.push('事/人可省，不耗骰。事或人|调整|事实。调整填0或+/-/!编号（加倍/减半/排除），取[倍/原/半]最小名次，全排除填0项。');
    }
    lines.push(floorOutcomeRule + recordFormat);
    lines.push('末附一条，照例换目标和条件：<!--LR-' + turn.token + ' 行|辨认签名|容易|中性 -->');
    return lines.join('\n');
}

export function poolVerdict(pool, fields, resolveLocally) {
    const [kind, changes, selected, fact] = fields;
    const pick = /^[1-9]\d*$/.test(selected) ? (kind==='事'?'E':'N')+selected : selected;
    if (!pool?.items?.length) throw new RecordIssue('本楼没有这一类可用候选。');
    if (fields.length !== 4) throw new RecordIssue('需填写分支、调整、选中编号、依据四栏，收到 ' + fields.length + ' 栏。');
    const factors = new Map(pool.items.map(item => [item.code, '']));
    const seen = new Set();
    for (const change of changes === '0' ? [] : changes.split(/\s+/)) {
        const code = change.slice(1), sign = change[0];
        if (!'+-!'.includes(sign) || !factors.has(code) || seen.has(code)) throw new RecordIssue('权重调整无效或重复，收到' + quoted(change) + '。');
        seen.add(code);
        factors.set(code, sign);
    }
    const eligible = new Map();
    const adjusted = [];
    for (const item of pool.items) {
        const sign = factors.get(item.code);
        if (sign !== '!') eligible.set(sign + item.code, item);
        if (sign) adjusted.push(item.name + ({'+':'×2','-':'×0.5','!':'排除'})[sign]);
    }
    const chosen = eligible.get(pool.order.find(ticket => eligible.has(ticket)));
    if (!(resolveLocally && pick === '*') && pick !== (chosen?.code ?? '0')) throw new RecordIssue('选中编号不符，记录写了' + quoted(pick) + '，按本楼权重应为 ' + (chosen?.code ?? '0') + '。');
    return (kind === '事' ? '事件' : 'NPC 反应') + ' · ' + fact + '。' + (chosen?.name ?? '全部排除，跳过') + '。' + (adjusted.join('、') || '沿用基础权重') + '。';
}

const skipExtras = /^事\s*[／/]\s*人(?:按剧情自然推进)?(?:略过|跳过)[。.]?$/u;
const kinds = {行:'行动',战:'交锋',事:'事件',人:'NPC 反应',略:'无需判定',缓:'暂缓判定'};
const aliases = {行动:'行',交锋:'战',战斗:'战',事件:'事',NPC反应:'人'};

// A labelled, complete receipt: no inference from narrative or surrounding model prose.
function receiptParts(row) {
    if (row.length > 600) return null;
    const m = /^(?:[-*]\s*)?(?:\*\*)?(?:larre|雪初音跑团)\s*(?:检定|判定)(?:\*\*)?\s*[：:]\s*([^<>|｜\r\n]{1,140}?)[（(]((?:行|战)[|｜][^\r\n]{1,280})[)）][。.]?\s*(.*)$/u.exec(row);
    if (!m || (m[3] && !skipExtras.test(m[3]))) return null;
    const fields = m[2].split(/[|｜]/).map(v => v.trim());
    if (fields.length !== (fields[0] === '战' ? 6 : 4)) return null;
    return {row:[...fields,m[1].trim()].join('|'),skipped:!!m[3]};
}

function validFact(fact) {
    if (!fact) throw new RecordIssue('缺少「目标或依据」。');
    if (fact.length > 140) throw new RecordIssue('「目标或依据」超过 140 字。');
    if (/[<>]|风险[：:]|(?:成功|失败)(?:则|的话会|后将)/u.test(fact)) throw new RecordIssue('「目标或依据」含标记或剧情后果，请只填目标和现场事实。');
}

// Normalize target-first conditions to the old layout. Only a genuinely omitted
// result may be computed locally. Reported comparisons still go through verifyReported.
function conditionRow(fields,kind) {
    const combat=kind==='战', size=combat?6:4;
    if (fields.length!==size && fields.length!==size+1) return null;
    const state=fields[combat?4:3];
    if (!/^(?:临场(?:修正)?[：:]?\s*)?(?:有利|中性|不利)/u.test(state)) return null;
    if (combat && !/^(?:现实|一般|严格阶位)$/u.test(fields[2])) return null;
    return [kind,...fields.slice(2,size),fields[size]??'*',fields[1]];
}

const pairKey=pair=>JSON.stringify([pair.actor,pair.other].sort());

// A judge may return a valid skip before the narration cuts to another scene.
export function classicForecast(turn,scene){
    const pair=scene?.cases.find(c=>c.negotiation && c.pending);
    if(!pair || !turn.verdict?.some(v=>v.startsWith('本轮无需判定')) || !floorDice(turn).length)return null;
    const line=checkVerdict(['战','一般','相当','中性','1','*',negotiationGoal(pair)],floorDice(turn)[0],true,1,turn.houseRules);
    return {pair,line,prompt:'仅若正文实际写到谈判，按此判双方意向：'+briefVerdict(line)+'。'+(pair.context||'不得代第三方授权或履约')+'，未发生则略。'};
}
export function confirmClassic(turn,scene,body,forecast){
    const actual=withNegotiation(scene,body);
    if(!actual.cases.some(c=>c.negotiation && !c.pending && pairKey(c)===pairKey(forecast.pair)))return turn.verdict;
    return [forecast.line,...actual.cases.filter(c=>c.kind==='thirdParty').map(c=>'暂缓判定 · '+c.reason+'。')];
}

// An omitted negotiation can use only an unused face on this floor. An observer,
// a pending meeting or a third party's signature is never the opposing side.
function completeNegotiation(turn,boundary,summaries,notes,cursor,covered){
    const cases=boundary?.cases??[];
    const pairs=new Map();
    for(const c of cases){
        if(c.kind==='opposed' && c.negotiation && !c.pending && !c.hold && c.actor && c.other && c.actor!==c.other)
            pairs.set(pairKey(c),c);
    }
    if(pairs.size===1){
        const [key,pair]=pairs.entries().next().value;
        if(!covered.has(key)){
            const dice=floorDice(turn),goal=negotiationGoal(pair);
            if(cursor<dice.length){
                summaries.push(checkVerdict(['战','一般','相当','中性','1','*',goal],dice[cursor],true,cursor+1,turn.houseRules));
                notes.push('谈判漏判，沿用本楼第'+(cursor+1)+'颗骰，双方按相当、中性补判，仅限双方意向。');
            }else{
                summaries.push('暂缓判定 · '+goal+'，本楼无剩余骰。');
                notes.push('谈判漏判，本楼骰序已用完，不另掷骰。');
            }
        }
    }
    for(const c of cases){
        if(c.kind!=='thirdParty' || !c.hold || !c.reason)continue;
        const line='暂缓判定 · '+c.reason+'。';
        if(!summaries.includes(line)){
            summaries.push(line);
            notes.push('本机暂缓 · '+c.reason+'，不耗骰。');
        }
    }
    if(summaries.length>1 && summaries[0].startsWith('本轮无需判定 · '))summaries.shift();
}

export function inspectVerdict(turn, record, local = false, floor = false, boundary) {
    const dice = floorDice(turn), summaries = [], notes = [], seen = new Set(), planned = [];
    const covered=new Set();
    let cursor = 0, where = '', extrasSkipped = false;
    try {
        if (typeof record !== 'string' || !record.trim()) throw new RecordIssue('裁定记录为空。');
        if (record.trim()==='裁定行') throw new RecordIssue('模型只复制了旧模板的「裁定行」，没有提供实际条件。');
        if (record.length > 1400 + (dice.length-1)*220) throw new RecordIssue('裁定记录过长。');
        const rows = record.trim().split(/[；;\n]+/).map(row => row.trim().replace(/^裁定行(?:\s*[|｜:：]\s*|\s+|$)/u,'')).filter(Boolean);
        if (!rows.length || rows.length > dice.length*(local ? 2 : 1)+4) throw new RecordIssue('裁定行数为空或超出本楼上限。');
        for (const [i,raw] of rows.entries()) {
            where = '第 ' + (i+1) + ' 行';
            const receipt = receiptParts(raw);
            const row = receipt?.row ?? raw;
            if (skipExtras.test(raw) || receipt?.skipped) {
                if (seen.has('事') || seen.has('人')) throw new RecordIssue('说明写了跳过事件和 NPC，但前面已有相应裁定。');
                extrasSkipped = true;
                if (!receipt) continue;
            }
            const gate = local && /^\?([1-9]\d?)(成|败)[:：]\s*/u.exec(row);
            let fields = (gate ? row.slice(gate[0].length) : row).split(/[|｜]/).map(s=>s.trim());
            const kind = Object.hasOwn(aliases,fields[0]) ? aliases[fields[0]] : fields[0];
            if (!Object.hasOwn(kinds,kind)) throw new RecordIssue('分支无法识别，收到' + quoted(fields[0]) + '。应为行、战、事、人、略或缓。');
            const check = kind === '行' || kind === '战';
            where += '（' + kinds[kind] + (check ? '，第 '+(cursor+1)+' 颗骰' : '') + '）';
            if (gate) {
                const prior = Number(gate[1])-1;
                if (!check || prior >= planned.length) throw new RecordIssue('前置条件没有对应的先前行动或交锋。');
                if (planned[prior] !== gate[2]) { planned.push(null); continue; }
            }
            if (check) {
                if (cursor >= dice.length) throw new RecordIssue('骰序超出本楼 ' + dice.length + ' 颗上限。');
                const count = kind === '战' ? 7 : 5;
                fields[0] = kind;
                const compact=conditionRow(fields,kind);
                if (compact) fields=compact;
                const indexed=floor && (fields.length===count-1 || (fields.length===count && !fields[count-1]));
                if (indexed) fields[count-1]='本楼第'+(cursor+1)+'项检定（'+kinds[kind]+'）';
                if (fields.length === count) {
                    fields[count-1] = fields[count-1].replace(/[。.!！]+$/u,'').trim();
                    if (fields[count-1]) validFact(fields[count-1]);
                }
                if(boundary && fields.length===count){
                    const goal=fields[count-1];
                    const blocked=classicBoundary(boundary,goal,kind);
                    if(blocked){
                        summaries.push('暂缓判定 · '+blocked+'。');
                        notes.push('本机暂缓 · '+blocked+'，不耗骰。');
                        if(local)planned.push(null);
                        continue;
                    }
                    const contest=checkBoundary(boundary,goal);
                    if(contest?.kind==='opposed' && contest.negotiation){
                        fields[count-1]=negotiationGoal(contest);
                        covered.add(pairKey(contest));
                        notes.push('交涉仅判双方意向，不能替第三方作承诺。');
                    }else if(contest?.kind==='opposed'){
                        fields[count-1]=contest.actor+'向'+contest.other+'施压争取谈判';
                        notes.push('仅判能否争取谈判，不同时裁定让步或效忠。');
                    }
                }
                const summary = checkVerdict(fields,dice[cursor],local || !!compact,cursor+1,turn.houseRules);
                cursor++;
                summaries.push(summary);
                if (indexed) notes.push('第 '+(i+1)+' 行未给目标名，按本楼检定顺序绑定第 '+cursor+' 项'+kinds[kind]+'，不推测具体目标。');
                if (local) planned.push(summary.endsWith('，成功。') ? '成' : '败');
                if (/通过$/.test(fields[count-2])) notes.push('第 '+(i+1)+' 行结果栏为'+quoted(fields[count-2])+'，已按「'+(summary.endsWith('，成功。')?'成功':'失败')+'」核对。');
                if (compact && fields[count-2]==='*') notes.push('第 '+(i+1)+' 行已按条件和本楼骰序计算，未另报成败。');
                else if (receipt || /\d/.test(fields[kind === '战' ? 2 : 1]+fields[kind === '战' ? 3 : 2]) || /d100/i.test(fields[count-2]))
                    notes.push('第 '+(i+1)+' 行已识别带数值的'+kinds[kind]+'写法，所报数值已核对。');
            } else {
                if (kind === '略' && rows.some(s=>/^(?:行|行动|战|战斗|交锋|事|事件|人|NPC反应)\s*[|｜]/u.test(s))) {
                    notes.push('第 '+(i+1)+' 行为附加略过说明，保留已列出的裁定。');
                    continue;
                }
                if (seen.has(kind)) throw new RecordIssue('该分支重复出现。');
                seen.add(kind);
                if (kind === '事' || kind === '人') {
                    if (extrasSkipped) throw new RecordIssue('同时记录了跳过和选中该分支。');
                    const short=fields.length===3;
                    if (short) fields.splice(2,0,'*');
                    if (fields.length === 4) validFact(fields[3]);
                    fields[0] = kind;
                    const pool = kind === '事' ? turn.events : turn.reactions;
                    try {
                        summaries.push(poolVerdict(pool,fields,local || short));
                    } catch (error) {
                        if (!floor || !(error instanceof RecordIssue) || !error.message.startsWith('选中编号不符')) throw error;
                        notes.push(where+'：'+error.message+'已按本楼权重重算，原文未改写。');
                        fields[2]='*';
                        summaries.push(poolVerdict(pool,fields,true));
                    }
                } else {
                    if (fields.length !== 2) throw new RecordIssue('应填写分支和事实两栏，收到 '+fields.length+' 栏。');
                    if (kind === '略' && rows.some(s => s!==raw && !skipExtras.test(s))) throw new RecordIssue('整楼「略过」与其他裁定并存。');
                    const fact = fields[1].replace(/[。.!！]+$/u,'').trim();
                    validFact(fact);
                    summaries.push((kind === '略' ? '本轮无需判定' : '暂缓判定')+' · '+fact+'。');
                }
            }
        }
        where = '';
        completeNegotiation(turn,boundary,summaries,notes,cursor,covered);
        if (!summaries.length) throw new RecordIssue('只说明跳过了附加分支，缺少本楼行动或无需判定记录。');
        if (extrasSkipped) notes.push('事件与 NPC 反应已略过，不占骰。');
        return {verdict:summaries,notes};
    } catch (e) {
        if (!(e instanceof RecordIssue)) throw e;
        return {verdict:null,notes,checked:summaries,problem:where + (where?'：':'') + e.message};
    }
}

export function confirmVerdict(turn,record,local=false) {
    return inspectVerdict(turn,record,local).verdict;
}

export function readRecord(text, token) {
    if (typeof text !== 'string' || !token) return null;
    const match = [...text.matchAll(/<!--\s*LR(?:-([\w-]+)|([a-f0-9]{16}))(?=\s)/g)].find(m=>(m[1]??m[2])===token);
    if (!match) return null;
    const start=match.index,marker=match[0];
    const end = text.indexOf('-->', start + marker.length);
    if (end < 0 || text.slice(start + marker.length, end).includes('<!--')) return null;
    const before = text.slice(0, start);
    const after = text.slice(end + 3).replace(/^[ \t]*\r?\n/, '');
    return {body:before + after, record:text.slice(start + marker.length, end).trim()};
}

// Only use a single, explicit, fully numerical receipt from this reply. Ignore general prose.
function replyReceipt(body, reasoning) {
    const lines = new Set();
    let extraCheck = false;
    for (const text of [body, reasoning]) {
        if (typeof text !== 'string') continue;
        let seen = false;
        for (const line of text.split('\n')) {
            if (/^\s*(?:[-*]\s*)?(?:\*\*)?(?:larre|雪初音跑团)\s*(?:检定|判定)(?:\*\*)?\s*[：:]/u.test(line)) {
                if (seen) return {problem:'本次回复列了多条检定说明，无法用单项说明确认整楼。'};
                if (line.length > 600) return {problem:'检定说明超过 600 字，无法识别为单项记录。'};
                seen = true;
                lines.add(line.trim());
                if (lines.size > 1) return {problem:'本次回复有不同的检定说明，无法唯一确认。'};
            } else if (/(?:^|[（(;；])\s*(?:行|战|行动|交锋)\s*[｜|]/u.test(line)) {
                // Another check outside this receipt makes it unsafe to lock the whole floor from one line.
                extraCheck = true;
            }
        }
    }
    if (lines.size !== 1) return null;
    if (extraCheck) return {problem:'检定说明以外还有其他检定项，单项说明不足以确认整楼。'};
    const receipt = receiptParts([...lines][0]);
    if (!receipt) return {problem:'检定说明缺少可识别的目标和分栏条件。'};
    if (!receipt.skipped) return {problem:'检定说明没有明确事件和 NPC 是否跳过，无法确认整楼。'};
    if (!/d100\s*=\s*\d+\s*(?:≤|<=|>)/i.test(receipt.row.normalize('NFKC'))) return {problem:'检定说明缺少明确的 d100 骰点与阈值比较式。'};
    return receipt;
}

export function inspectReply(turn, message, item, type, boundary) {
    if (!(item?.body ?? message.mes)?.trim()) return {verdict:null,problem:'回复没有正文，本楼未锁定。',notes:[]};
    if (/<!--\s*LR(?:-|[a-f0-9]{16})/.test(item?.body)) return {verdict:null,notes:[],problem:'本次回复含多条裁定记录，本楼未锁定。'};
    if(boundary)boundary=withNegotiation(boundary,item?.body??message.mes);
    const primary = item && inspectVerdict(turn,item.record,false,true,boundary);
    const marker = '<!--LR-' + turn.token;
    if (!item && message.mes.includes(marker)) return {verdict:null,problem:'本楼隐藏记录的分隔或结束标记不完整。',notes:[]};
    if (!item && /<!--\s*LR-/i.test(message.mes)) return {verdict:null,problem:'回复只含其他楼层或其他骰组的隐藏标记。',notes:[]};
    if (type === 'continue' && !item) return {verdict:null,notes:[],problem:'续写未附本楼隐藏记录，无法把上段的检定说明认作本次裁定。'};
    const receipt = type !== 'continue' && replyReceipt(item?.body ?? message.mes,message.extra?.reasoning);
    if (receipt?.problem) {
        if (primary) {
            if (!primary.verdict) primary.notes.push('另附说明无法补全记录。'+receipt.problem);
            return primary;
        }
        return {verdict:null,notes:[],problem:'未附本楼隐藏记录。'+receipt.problem};
    }
    if (receipt) {
        const reviewed = inspectVerdict(turn,receipt.row + '；事/人略过',false,false,boundary);
        if (primary?.verdict) {
            // Only use a matching named receipt from this very reply to improve an ordinal label.
            if (reviewed.verdict && primary.verdict.length===1 &&
                primary.verdict[0].replace(/ · 本楼第1项检定（(?:行动|交锋)）。/u,()=> ' · '+receipt.row.split('|').at(-1)+'。')===reviewed.verdict[0] &&
                primary.verdict[0]!==reviewed.verdict[0]) {
                reviewed.notes.unshift('隐藏记录缺少行动目标，已用本次检定说明补全并交叉核对。');
                return reviewed;
            }
            if (!reviewed.verdict || auditText(reviewed.verdict) !== auditText(primary.verdict)) {
                primary.notes.push('隐藏记录已核对；另附检定说明与它不一致。' +
                    (reviewed.problem ?? ('说明列出：' + auditText(reviewed.verdict))) + ' 本楼按隐藏记录锁定。');
            }
            return primary;
        }
        if (!item) {
            reviewed.notes.unshift('回复未附本楼隐藏记录，改为核对本次回复明确标出的检定说明。');
            return reviewed;
        }
        if (reviewed.verdict) {
            primary.notes.push('检定说明单独复核：' + auditText(reviewed.verdict) + ' 隐藏记录仍有问题。');
        }
    }
    if(!primary){
        const verdict=[],notes=[];
        completeNegotiation(turn,boundary,verdict,notes,0,new Set());
        if(verdict.length)return {verdict,notes};
    }
    return primary || {verdict:null,notes:[],problem:'本次回复未附可识别的本楼裁定，也没有可用于确认的新检定说明。'};
}

