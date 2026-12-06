export const ruleDefaults = Object.freeze({situational:15, difficulty:0, actorWinsTies:false, note:''});

function integer(value, min, max, fallback) {
    return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

export function houseRules(value) {
    return {
        situational:integer(value?.situational,0,35,ruleDefaults.situational),
        difficulty:integer(value?.difficulty,-10,10,ruleDefaults.difficulty),
        actorWinsTies:value?.actorWinsTies === true,
        note:typeof value?.note === 'string' ? value.note.trim().slice(0,600) : ''
    };
}

export function refereeNote(rules) {
    return rules.note ? '本聊天的裁判约定（用于判断何时检定及如何解释后果，仍按已选栏目与本机公式结算）：'+JSON.stringify(rules.note) : '';
}

export function contestRule(rules) {
    return rules.actorWinsTies ? '对抗时总值相同算行动方成功。' : '对抗时行动方总值须大于对方。';
}

export function bindHouseRules(root, {profile, save, busy}) {
    const box = root.querySelector('#lr-house-rules');
    const situation = box.querySelector('#lr-situational');
    const difficulty = box.querySelector('#lr-difficulty');
    const tie = box.querySelector('#lr-tie');
    const note = box.querySelector('textarea');
    const status = box.querySelector('[role="status"]');
    let owner, stored;

    function fill(settings) {
        situation.value = settings.situational;
        difficulty.value = settings.difficulty;
        tie.value = settings.actorWinsTies ? 'actor' : 'defender';
        note.value = settings.note;
    }

    function commit(settings) {
        const p = profile();
        if (!p || p !== owner || busy()) return;
        if (settings) p.houseRules = settings;
        else delete p.houseRules;
        stored = p.houseRules;
        fill(houseRules(stored));
        save();
        status.textContent = settings ? '已保存到本聊天。' : '本聊天已恢复默认规则。';
    }
    box.querySelector('#lr-house-save').addEventListener('click',()=>{
        if (!situation.checkValidity()) { situation.reportValidity(); return; }
        if (!difficulty.checkValidity()) { difficulty.reportValidity(); return; }
        commit(houseRules({situational:situation.valueAsNumber,difficulty:difficulty.valueAsNumber,
            actorWinsTies:tie.value==='actor',note:note.value}));
    });
    box.querySelector('#lr-house-reset').addEventListener('click',()=>commit(null));
    box.addEventListener('input',()=>{status.textContent='有未保存的修改。';});
    return function render(p, locked) {
        box.hidden = !p;
        if (owner !== p || stored !== p?.houseRules) {
            if (owner !== p) box.open = false;
            owner = p; stored = p?.houseRules;
            fill(houseRules(stored)); status.textContent = '';
        }
        box.querySelector('fieldset').disabled = !p || locked;
    };
}
