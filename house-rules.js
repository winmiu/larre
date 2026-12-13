import {DIFFICULTY} from './engine.js';

export const ruleDefaults = Object.freeze({
    situational:15, difficulty:0, actorWinsTies:false, natural:true, note:'',
    odds:Object.freeze(Object.values(DIFFICULTY).slice(0,-1).map(d=>d.base)),
    dc:Object.freeze([5,10,15,20,25])
});

// These are the actual, editable referee instructions. Mechanics stay in the engine.
export const guidance = Object.freeze({
    general:'侦察、试探、说服、脱身、交锋等有悬念就逐项判，对话内也判。仅闲聊、既定或未行动免检。',
    growth:'按人设与表现选属性，实际练习才有技能经验。',
    encounter:'探索按地点和已知风险判，已搜完处不重复产出。',
    contest:'对抗看双方能力、人数和状态，每个独立目标分开判。',
    survival:'只记剧情中已发生的消耗、负担与恢复。',
    social:'交涉看双方立场和代价，成功仅限本次目标。',
    home:'只结算已有设施和资源的实际产耗。',
    life:'仅记录成年角色已明确的家庭与照护事实。',
    journal:'只记录已揭晓的变化，不预告剧情。'
});

export function validScale(values,key) {
    return Array.isArray(values) && values.length===5 && values.every((v,i)=>
        Number.isInteger(v) && v>=1 && v<=(key==='odds'?99:80) &&
        (!i || (key==='odds' ? values[i-1]>v : values[i-1]<v)));
}

function integer(value, min, max, fallback) {
    return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

export function houseRules(value) {
    const edits={};
    for (const [id,standard] of Object.entries(guidance)) {
        const line=value?.guidance?.[id];
        if (typeof line==='string' && line.trim() && line.trim()!==standard) edits[id]=line.trim().slice(0,240);
    }
    return {
        odds:[...(validScale(value?.odds,'odds')?value.odds:ruleDefaults.odds)],
        dc:[...(validScale(value?.dc,'dc')?value.dc:ruleDefaults.dc)],
        natural:value?.natural!==false, guidance:edits,
        situational:integer(value?.situational,0,35,ruleDefaults.situational),
        difficulty:integer(value?.difficulty,-10,10,ruleDefaults.difficulty),
        actorWinsTies:value?.actorWinsTies === true,
        note:typeof value?.note === 'string' ? value.note.trim().slice(0,600) : ''
    };
}

export function refereeNote(rules) {
    return rules.note ? '本局约定：'+JSON.stringify(rules.note) : '';
}

export function contestRule(rules) {
    return rules.actorWinsTies ? '对抗时总值相同算行动方成功。' : '对抗时行动方总值须大于对方。';
}
