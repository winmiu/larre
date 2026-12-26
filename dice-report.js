import {savedCheck} from './scene-check.js';

export function classicCounts(verdict) {
    if (!Array.isArray(verdict)) return null;
    const checks=verdict.map(savedCheck).filter(Boolean);
    const success=checks.filter(check=>check.outcome==='成功').length;
    return {used:{100:checks.length},success,failure:checks.length-success,skipped:0,
        draws:verdict.filter(line=>/^(事件|NPC 反应) · /.test(line)).length};
}

export function gameNumber(value) {
    if (typeof value !== 'string') return value;
    const text = value.trim().normalize('NFKC').replace(/^−/, '-');
    return /^[+-]?\d+(?:\.\d+)?$/.test(text) ? Number(text) : value;
}

export function poolSizes(pool) {
    return Object.fromEntries(Object.entries(pool).map(([sides, dice]) => [sides, dice.length]));
}

export function rollCounts(rolls, used) {
    const counts = {used:{...used}, success:0, failure:0, draws:0, skipped:0};
    for (const roll of rolls) {
        if (roll.outOfScope) continue;
        if (roll.skipped) counts.skipped++;
        else if (roll.kind === 'event' || roll.kind === 'table') counts.draws++;
        else if (roll.success) counts.success++;
        else counts.failure++;
    }
    return counts;
}

export function reportText(report) {
    if (!report) return '这一楼还没有骰子记录。';
    const {supply, counts, reason, partial, reused} = report;
    const lines = [];
    const sum = values => Object.values(values).reduce((a,b) => a+b, 0);
    const injected = supply?.confirmed ? sum(supply.pool) : null;
    if (reused) lines.push('本次沿用已确认的结算。下面是原判定的用骰记录。');
    if (supply?.source === 'judge') lines.push(supply.late?'独立裁判 · 主楼另备 '+supply.late+' 颗干预骰。':'独立裁判 · 主楼只接收裁定，预注入候选骰 0 颗。');
    else if (injected !== null) lines.push('主楼已注入 ' + injected + ' 颗候选骰。');
    else if (supply) lines.push('已备 ' + sum(supply.pool) + ' 颗候选骰，尚未确认送达主楼。');
    else lines.push('这条旧记录没有保存注入数量。');
    if (report.limit) lines.push('本楼可安排 '+report.limit+' 项检定。');
    if (reason) lines.push('本楼未记账 · ' + reason);
    if (!counts) {
        lines.push(reason ? '已用、未用和成败均未确认。' : '尚无可核对的结算结果。');
        return lines.join('\n');
    }
    const used = counts.used ? sum(counts.used) : null;
    if (partial) lines.push('以下是本机已复算的部分，整楼尚未确认。');
    if (used !== null) {
        const remaining = !partial && injected !== null && supply.source === 'inline';
        const local = remaining ? Object.entries(counts.used).reduce((n,[sides,count])=>n+Math.max(0,count-(supply.pool[sides]??0)),0) : 0;
        lines.push((partial ? '已复算用骰 ' : '实际用骰 ') + used + ' 颗' + (local?'（含本机追加 '+local+' 颗）':'') + (remaining ? '　未用 ' + (injected-used+local) + ' 颗' : '') + '。');
    }
    lines.push('检定成功 ' + counts.success + ' 项　失败 ' + counts.failure + ' 项');
    if (counts.draws || counts.skipped) lines.push('抽表／事件 ' + counts.draws + ' 项　前提未触发 ' + counts.skipped + ' 项');
    return lines.join('\n');
}

export function reportPoolText(report) {
    if (!report?.supply?.confirmed || report.supply.source !== 'inline') return '';
    return Object.keys({...report.supply.pool,...report.counts?.used}).map(sides=>{
        const total=report.supply.pool[sides]??0;
        const used=report.counts?.used;
        const n=used?.[sides]??0;
        return 'd'+sides+'　注入 '+total+(n>total?'　本机追加 '+(n-total):'')+(used?'　用 '+n+(report.partial?'':'　余 '+Math.max(0,total-n)):'');
    }).join('\n');
}
