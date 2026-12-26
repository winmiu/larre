// The character sheet and ledger already contain the full breakdown.
// Keep results and actionable diagnostics here without copying input data.
export function logSettlement(log,receipt){
    const notes=Array.isArray(receipt?.notes)?receipt.notes.filter(n=>typeof n==='string'):[];
    const rolls=Array.isArray(receipt?.rolls)?receipt.rolls:[];
    const used=rolls.filter(r=>r && !r.skipped && !r.blocked && !r.outOfScope);
    const results=used.slice(0,2).map(r=>{
        if(r.intervention)return r.who+' · '+r.name.slice(0,22)+' d100='+r.total+(r.success?' ≤ ':' > ')+r.dc+'% '+(r.success?'成功':'失败');
        const dc=r.dc==null?'':' / '+(r.kind==='opposed'?'对手 ':'难度 ')+r.dc;
        const dice=Array.isArray(r.dice)?r.dice:[];
        const score=dice.length && r.faces?'d'+r.faces+'='+dice.join(','):'';
        const total=r.total==null || score && dice.length===1 && dice[0]===r.total?'':(score?' → ':'合计 ')+r.total;
        return (score+total+dc+' '+(r.detail || (r.success==null?'结果待核对':r.success?'成功':'失败'))).trim();
    });
    if(used.length>2)results.push('共 '+used.length+' 项，详见本楼结算');
    if(!used.length)results.push(notes.some(n=>n.startsWith('免检'))?'行动免检':
        rolls.some(r=>r?.blocked)?'行动暂缓':Array.isArray(receipt?.rolls)?'未用行动骰':'缺少行动记录');
    if(!receipt?.ledgerIssue && Array.isArray(receipt?.changes))results.push(receipt.changes.length?'账本更新 '+receipt.changes.length+' 项':'账本无变动');
    log('本楼结算 · '+results.join(' · '));
    if(receipt?.ledgerIssue)log(receipt.ledgerIssue,'notice');
    const warnings=notes.filter(n=>n!==receipt.ledgerIssue &&
        /暂缓|未完成|已跳过|未匹配|未记入|漏判|未列出|待核|核对不符|所报结果不符|回执缺少|未返回|未成功|未启用的栏目|未知伤情/.test(n));
    if(warnings.length)log(warnings[0]+(warnings.length>1?' 另有 '+(warnings.length-1)+' 条提示，详见本楼结算。':''),'notice');
}

export function beginRun(settings, chat, title, changed) {
    if (!settings.runLogs || typeof settings.runLogs !== 'object' || Array.isArray(settings.runLogs)) settings.runLogs = {};
    const logs = settings.runLogs;
    const history = Array.isArray(logs[chat]) ? logs[chat] : [];
    const run = { title, at: Date.now(), steps: [] };
    history.unshift(run);
    logs[chat] = history.slice(0, 20);
    settings.runInputs ??= {};
    const inputs = settings.runInputs[chat] ??= {};
    const retained = new Set(logs[chat].map(record => record.inputId));
    for (const id of Object.keys(inputs)) {
        if (!retained.has(id)) delete inputs[id];
    }
    const otherChats = Object.keys(logs).filter(key => key !== chat);
    if (otherChats.length >= 40) {
        otherChats.sort((a, b) => (logs[b]?.[0]?.at || 0) - (logs[a]?.[0]?.at || 0));
        for (const old of otherChats.slice(39)) {
            delete logs[old];
            delete settings.runInputs[old];
        }
    }
    return (text, level = 'info', input) => {
        if (typeof input === 'string') {
            // Identical retries share a single copy of the exact text sent to the host.
            let id = Object.keys(inputs).find(key => inputs[key] === input);
            if (!id) {
                let next = 1;
                while (Object.hasOwn(inputs, String(next))) next++;
                id = String(next);
                inputs[id] = input;
            }
            run.inputId = id;
        }
        run.steps.push({ at: Date.now(), level, text: String(text).slice(0, 550) });
        changed();
    };
}
