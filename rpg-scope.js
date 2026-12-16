import {houseRules} from './house-rules.js';
import {enabledRules} from './rpg-rules.js';
import {fieldPage, pages, selectedPages} from './rpg-sheets.js';

const operations = {
    training:'skills', exploration:'world', search:'world', actions:'world', timers:'world',
    events:'world', reactions:'party'
};
const sharedFields = new Set(['计时','驻留']);
const progression = new Set(['经验','技能经验','属性','技能','能力','特性','植入','进化','位阶','生物点']);
export function campaignScope(profile, floorRules) {
    const autoGrowth=profile?.autoGrowth!==false;
    const ids = selectedPages(profile), all = ids.length === pages.length;
    const rules = enabledRules(profile?.rpgFlags).map(rule=>({
        ...rule, fields:rule.fields.filter(field=>ids.includes(fieldPage(field)))
    })).filter(rule=>rule.fields.length);
    const fields = new Set(rules.flatMap(rule=>rule.fields));
    const allowsField = field => fields.has(field) || (ids.includes('world') && sharedFields.has(field));
    const key = JSON.stringify([ids,rules.map(rule=>rule.id)]);
    return {
        ids, all, rules, key, allowsField, house:houseRules(floorRules),
        autoGrowth,
        allowsChange:field=>allowsField(field) && (autoGrowth || !progression.has(field)),
        matches:receipt=>receipt?.scope === key || receipt?.scopeAfterEdit===key || (all && receipt && !receipt.scope),
        allowsOp:op=>ids.includes(operations[op]) && (op!=='training' || autoGrowth),
        state(state) {
            return {...state,entries:Object.fromEntries(Object.entries(state.entries).filter(([,e])=>allowsField(e.field)))};
        },
        allowsCheck(check) {
            const rule=rules.find(r=>r.id===check.module);
            if (!rule || (check.kind==='event' && !ids.includes('world')) ||
                (check.kind==='reliability' && !ids.includes('gear'))) return false;
            const page=check.page ?? (ids.length === 1 ? ids[0] : null);
            return page ? ids.includes(page) && rule.fields.some(f=>fieldPage(f)===page) : all;
        }
    };
}
