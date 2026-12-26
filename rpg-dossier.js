import {snapshotFor} from './scene-data.js';
import {gameNumber} from './dice-report.js';
import {changedAt,markChange} from './ledger-age.js';

export const dossierKey = 'larrePlayerDossier';
export const attributes = ['力量','敏捷','耐力','感知','智力','意志','魅力','威慑','操纵','抵抗'];

export function dossierFor(ctx, profile) {
    return ctx?.chatMetadata?.[dossierKey] ?? profile?.[dossierKey];
}

function writeDossier(ctx, profile, value) {
    (ctx.chatMetadata ?? profile)[dossierKey] = value;
    return value;
}

export function queueDossier(ctx, profile, note) {
    const existing = dossierFor(ctx, profile);
    if (existing) return existing;
    const fields = ctx.getCharacterCardFields?.() ?? {};
    const persona = fields.persona || ctx.powerUserSettings?.persona_description || '';
    const name = ctx.name1 || ctx.chat.findLast(m=>m?.is_user)?.name || '玩家';
    const player = String(name).replace(/[<>\u0000-\u001f]/g,'').trim().slice(0,64) || '玩家';
    return writeDossier(ctx, profile, {
        status:'pending', player, persona:String(persona).trim().slice(0,6000), note:note.trim().slice(0,600)
    });
}

export function playerName(name, player) {
    return player && ['玩家','{{user}}','我','user'].includes(name) ? player : name;
}

// Only trust native scores when the enclosing actor is explicitly the player.
export function nativeScores(ctx, player, end=ctx.chat.length) {
    const native = {};
    function read(vars) {
        for (const name of [player,'玩家','{{user}}']) {
            const actor = vars?.[name];
            if (!actor || typeof actor !== 'object') continue;
            for (const attr of attributes) {
                let value = actor.属性?.[attr] ?? actor.基础属性?.[attr] ?? actor[attr];
                if (Array.isArray(value) && value.length === 2 && typeof value[1] === 'string') value = value[0];
                if (typeof value === 'string' && /^\d{1,3}$/.test(value)) value = Number(value);
                if (Number.isInteger(value) && value >= 1 && value <= 100) native[attr] = value;
            }
        }
    }
    const {data}=snapshotFor(ctx,end,true);
    read(data);read(data?.角色);read(data?.人物);
    return native;
}

// A reroll must not consume the previous candidate's post-action scores.
export function knownScores(ctx, player, state) {
    const lastPlayer=ctx.chat.findLastIndex(m=>m?.is_user);
    const native=nativeScores(ctx,player,lastPlayer<0?ctx.chat.length:lastPlayer+1);
    for (const row of Object.values(state.entries)) {
        if (playerName(row.who,player) === player && row.field === '属性' && attributes.includes(row.name)) native[row.name] = row.value;
    }
    return native;
}

export function dossierPrompt(request, scope, known) {
    const skills = scope.allowsField('技能');
    return [
        '【本局一次性玩家建档】在同一条隐藏结算 JSON 中添加 dossier 对象。照常续写当前行动，正文里不展示建档，不回到第一幕。',
        '以下是玩家自己的资料。只给该玩家建档，依据人设、补充和已发生剧情，别把对手或同伴的人设当作玩家。已有确定数值优先。',
        JSON.stringify({玩家:request.player,酒馆用户人设:request.persona,玩家补充:request.note,已知玩家属性:known}),
        'dossier.attributes 必须是含以下十个中文键的对象：'+attributes.join('、')+'。每项为1到100的整数。普通人为10；按明确擅长、短板或本卡特殊能力调整，没有依据用10。',
        skills ? 'dossier.skills 可写成技能名到熟练加值的对象，最多8项，每项0/2/4/6/8。只写人设或剧情明确的技能，无依据可省略。' : '',
        '本楼先按建档后的数值判定。玩家相关的 who 一律用 '+JSON.stringify(request.player)+'。以已有账本值及卡内已知数值优先，建档初值不要重复写入 effects。'
    ].filter(Boolean).join('\n');
}

// A confirmed baseline lives outside swipe receipts. Later ledger changes take precedence.
export function withDossier(state, dossier) {
    if (dossier?.status !== 'ready') return state;
    const entries = {};
    function put(row) { entries[JSON.stringify([row.who,row.field,row.name])] = row; }
    for (const [field, values] of [['属性',dossier.attributes],['技能',dossier.skills]]) {
        for (const [name,value] of Object.entries(values ?? {})) {
            put({who:dossier.player,field,name,value,reason:'本局玩家建档'});
        }
    }
    for (const row of Object.values(state.entries)) {
        const who = playerName(row.who,dossier.player);
        put(who === row.who ? row : markChange({...row,who},changedAt(row)));
    }
    return {...state, player:dossier.player, entries};
}

export function confirmDossier(ctx, profile, request, data, scope, known = {}) {
    const stored = dossierFor(ctx,profile);
    if (stored?.status === 'ready') return stored;
    if (stored !== request || !request || request.status !== 'pending') throw Error('本局建档请求已变更');
    if (!data?.attributes || Array.isArray(data.attributes)) throw Error('缺少玩家建档属性');
    const scores = {};
    for (const name of attributes) {
        const value = gameNumber(known[name] ?? data.attributes[name]);
        if (!Number.isInteger(value) || value < 1 || value > 100) throw Error('建档属性无效：'+name);
        scores[name] = value;
    }
    const skills = [];
    if (scope.allowsField('技能') && data.skills != null) {
        if (typeof data.skills !== 'object' || Array.isArray(data.skills)) throw Error('建档技能格式无效');
        for (const [name,raw] of Object.entries(data.skills)) {
            const value=gameNumber(raw);
            if (!name.trim() || name.length > 64 || /[<>\u0000-\u001f]/.test(name) ||
                ![0,2,4,6,8].includes(value) || skills.length >= 8) throw Error('建档技能无效');
            skills.push([name.trim(),value]);
        }
    }
    return writeDossier(ctx,profile,{status:'ready',player:request.player,attributes:scores,skills:Object.fromEntries(skills)});
}
