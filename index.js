import { rollD100 } from './engine.js';
import { DEFAULT_DICE, MAX_DICE, floorDice } from './scene-check.js';
import { beginRun } from './run-log.js';
import {personalityRecord,storyQuote} from './personality.js';
import {visibleBody} from './negotiation.js';
import {reviewCare} from './rpg-care.js';
import {floorExpression,settleTrait} from './expression.js';
import {rpgExpression,withTraitRecord,settleRpgTrait,traitSources,traitAuditTerms} from './rpg-traits.js';
import {liveTables,watchTables} from './live-tables.js';
import {rememberCast} from './cast.js';
import {rememberRpgScene,rpgScene,rpgBoundaryPrompt,concession} from './rpg-scene.js';
import {reviewBargain} from './rpg-terms.js';
import {boundaryFor,boundaryPrompt,unverified,withNegotiation} from './world-boundary.js';
import {cardMeters,snapshotFor} from './scene-data.js';
import {timeRule,timeFields} from './story-clock.js';
import { inspectReply, inspectVerdict, readRecord, storyPool, storyPrompt, classicForecast, confirmClassic } from './story-turn.js';
import { budgetSlot, placeInChat, placeInText, presentIn, presetSlot, requestTag } from './delivery.js';
import { workflowCandidates } from './workflow-position.js';
import { judgeFloor, supportedProfiles } from './profile-judge.js';
import { customKey, normalizeAddress, JudgeConfigError } from './judge-api.js';
import { saveAudit, stringHash } from './reply-audit.js';
import { createFloatingEntry } from './floating-entry.js';
import {currentTables,selectedPages} from './rpg-sheets.js';
import { prepareCampaign, prepareInline, readInlinePlan, settleInline, narration, confirmCampaign } from './rpg-host.js';
import { describeTurn, attachReceipt, stateBefore, playerIndex } from './rpg-engine.js';
import { setupCampaignPanel } from './rpg-panel.js';
import { setupTerminal } from './rpg-terminal.js';
import {confirmDossier, dossierFor, withDossier} from './rpg-dossier.js';
import {classicStats,statHint} from './character-stats.js';
import {houseRules} from './house-rules.js';
import {applyDefaultScheme} from './rule-manager.js';
import {stageRules,restoreRules} from './rule-recovery.js';
import {campaignScope} from './rpg-scope.js';
import {classicCounts, poolSizes} from './dice-report.js';

const MODULE_KEY = 'larre_winmiu_v1';
const PROMPT_KEY = 'larre_winmiu_injection_v1';
const FLOOR_FIELD = 'larreDiceFloorV2';
const EVENT_DEPTH = 0;
const IN_CHAT = 1; // SillyTavern release extension_prompt_types.IN_CHAT
const SYSTEM_ROLE = 0;
const MAX_ROWS = 20;

const BUILT_INS = Object.freeze({
    balanced: {
        label: '公平中立 · 默认',
        events: [
            ['continue', '延续当前情境', '不强制添加新事件；让当前对话和事务自然继续。', 65],
            ['daily', '日常生活变化', '工作、娱乐、天气、生活细节出现自然变化。', 13],
            ['npc', 'NPC独立事务', '其他人物推进自己的生活、目标或关系，不围绕玩家。', 9],
            ['social', '社交摩擦', '产生合理误解、分歧或条件，允许无冲突解决。', 7],
            ['world', '外部世界动向', '外界势力、事业或公共事务自主变化。', 4],
            ['chance', '偶然机遇', '获得一个不保证有利于任何人的新机会。', 2],
        ],
        reactions: [
            ['observe', '维持立场／观望', 'NPC根据自己的目标判断，不急于配合。', 35],
            ['trade', '提出条件／协商', 'NPC可谈判、交换利益或要求可信的理由。', 30],
            ['decline', '合理拒绝', 'NPC可有礼或明确地拒绝，非故意刁难玩家。', 25],
            ['help', '有理由地帮助', '仅在立场、关系、代价合理时给予帮助。', 10],
        ],
    },
    slice: {
        label: '生活日常 · 低冲突',
        events: [
            ['continue', '延续当前情境', '优先完成当前事务，不频繁制造波折。', 70],
            ['daily', '日常生活变化', '日常工作、朋友聚会、散步、休闲和琐事。', 15],
            ['npc', 'NPC独立事务', '配角有自己的休息、兴趣和普通生活。', 8],
            ['social', '社交摩擦', '轻微分歧或不方便，不升级为狗血冲突。', 4],
            ['world', '外部世界动向', '新闻、工作和当地环境自然改变。', 2],
            ['chance', '偶然机遇', '偶然认识人或发现新活动。', 1],
        ],
        reactions: [
            ['observe', '维持立场／观望', '不因玩家身份改变自己的想法。', 42],
            ['trade', '提出条件／协商', '有礼而具体地沟通现实条件。', 28],
            ['decline', '合理拒绝', '可以拒绝，但不会为了戏剧性找茬。', 20],
            ['help', '有理由地帮助', '帮助必须符合NPC动机。', 10],
        ],
    },
    dynamic: {
        label: '变化较多 · 剧情向',
        events: [
            ['continue', '延续当前情境', '不打断重要的现有情节。', 40],
            ['daily', '日常生活变化', '生活与工作出现新线索。', 16],
            ['npc', 'NPC独立事务', '其他人物更积极推进个人目标。', 16],
            ['social', '社交摩擦', '可能出现社交矛盾、竞争或谈判。', 13],
            ['world', '外部世界动向', '外部事务带来变化，但不能违反既定时间线。', 10],
            ['chance', '偶然机遇', '出现合理的巧合或意外转机。', 5],
        ],
        reactions: [
            ['observe', '维持立场／观望', 'NPC有独立决定的权利。', 25],
            ['trade', '提出条件／协商', 'NPC按照自己的利益谈判。', 35],
            ['decline', '合理拒绝', 'NPC可以拒绝不合理请求。', 30],
            ['help', '有理由地帮助', '帮助需要有明确动机。', 10],
        ],
    },
});


let root = null;
let entry = null;
let renderCampaign = null;
let terminal = null;
let extensionActive = true;
let activationRegistered = false;
let normalizedReference = null;
let injectedChat = null;
let pendingVerdict = null;
let delivery = null;
let requestNumber = 0;
let preparingKey = '';
let backgroundRuns = 0;
let judgeJob = null;
const standardNotes = new Set(Object.values(BUILT_INS).flatMap(p => [...p.events, ...p.reactions].map(row => row[2])));
const generationNames = { normal:'正常生成', regenerate:'重新生成', swipe:'切换候选回复', continue:'继续生成' };
function modeLabel(cfg) {
    const profile = cfg.chatProfiles?.[chatKey()];
    if (profile?.rpgMode === 'plus') return profile.rpgJudge ? '跑团 · 前置裁判' : '跑团 · 随主楼结算';
    if (!cfg.judgeEnabled) return '正文同次判定';
    const name = {main:'跟随主 API', custom:'独立 API', profile:'酒馆连接'}[cfg.judgeRoute] || '未识别的连接';
    return '独立裁判 · ' + name;
}

function clone(x) { return JSON.parse(JSON.stringify(x)); }
function context() {
    try { return globalThis.SillyTavern?.getContext?.() ?? null; }
    catch { return null; }
}
function digits(v, fallback = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(200, Math.max(0, Math.round(n))) : fallback;
}
function diceLimit(value) {
    const n = Number.parseInt(value, 10);
    return Number.isFinite(n) ? Math.max(1, Math.min(MAX_DICE, n)) : DEFAULT_DICE;
}
function cleanText(v, max = 160) {
    return String(v ?? '').replace(/[\x00-\x1f\x7f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
function rowsFromPreset(tupleRows) {
    return tupleRows.map(([id, name, note, weight]) => ({ id, name, note, weight, enabled: true }));
}
function normalizeRows(rows, fallbackRows) {
    if (!Array.isArray(rows)) return clone(fallbackRows);
    return rows.slice(0, MAX_ROWS).map((r, i) => ({
        id: cleanText(r?.id, 60) || `custom_${i}`,
        name: cleanText(r?.name, 48) || `项目 ${i + 1}`,
        note: cleanText(r?.note, 160),
        weight: digits(r?.weight, 10),
        enabled: r?.enabled !== false,
    }));
}


function initSettings() {
    const ctx = context();
    if (!ctx?.extensionSettings) return null;
    let cfg = ctx.extensionSettings[MODULE_KEY];
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
        cfg = {};
        ctx.extensionSettings[MODULE_KEY] = cfg;
    }
    if (cfg === normalizedReference) return cfg;
    normalizedReference = cfg;
    cfg.diceLimit = diceLimit(cfg.diceLimit);
    if (typeof cfg.judgeEnabled !== 'boolean') cfg.judgeEnabled = Boolean(cfg.judgeProfileId);
    cfg.judgeRoute ??= cfg.judgeProfileId ? 'profile' : 'main';
    for (const name of ['enabledChats', 'chatProfiles', 'inputTurns']) {
        if (!cfg[name] || typeof cfg[name] !== 'object' || Array.isArray(cfg[name])) cfg[name] = {};
    }
    cfg.events = normalizeRows(cfg.events, rowsFromPreset(BUILT_INS.balanced.events));
    cfg.reactions = normalizeRows(cfg.reactions, rowsFromPreset(BUILT_INS.balanced.reactions));
    if(!cfg.ruleStorageId){
        cfg.ruleStorageId=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
        persist();
    }else if(restoreRules(cfg))persist();
    // These caches predate floor-bound dice. Keep the separate roll migration data.
    if (Object.hasOwn(cfg, 'assessments') || Object.hasOwn(cfg, 'queued')) {
        delete cfg.assessments;
        delete cfg.queued;
        persist();
    }
    for (const name of ['autoJudge','compactJudge','storyMode','refereeApi','refereeAddress','refereeModel']) {
        delete cfg[name];
    }
    if (cfg.inputVersion !== 1) {
        // Discard this account's discontinued, tab-local credential without reading it.
        try {
            const id = ctx.accountStorage?.getItem('larreDice.keyNamespace');
            if (id) globalThis.sessionStorage?.removeItem('larreDice.referee.' + id);
        } catch { /* Tab storage may be unavailable. */ }
        cfg.inputVersion = 1;
        persist();
    }
    return cfg;
}

/** Every chat owns its own weighted story profile. Legacy settings provide the migration baseline. */
function profileFor(cfg, key = chatKey()) {
    if (!key) return cfg;
    if (!cfg.chatProfiles || typeof cfg.chatProfiles !== 'object') cfg.chatProfiles = {};
    if (!cfg.chatProfiles[key]) {
        cfg.chatProfiles[key] = {
            rpgPages:['profile','storage','party'],
            activePreset: cfg.activePreset || 'balanced',
            events: clone(cfg.events || rowsFromPreset(BUILT_INS.balanced.events)),
            reactions: clone(cfg.reactions || rowsFromPreset(BUILT_INS.balanced.reactions)),
            customProfile: cfg.customProfile ? clone(cfg.customProfile) : null,
        };
        applyDefaultScheme(cfg,cfg.chatProfiles[key]);
    }
    return cfg.chatProfiles[key];
}
function persist() { try { context()?.saveSettingsDebounced?.(); } catch (e) { console.warn('[larre] save', e); } }
function persistRules(){
    const cfg=initSettings(),key=chatKey();
    if(cfg && key)stageRules(cfg,key);
    persist();
}
function chatKey() {
    const c = context();
    if (!c?.chatId) return '';
    if (c.groupId) return `group:${c.groupId}:${c.chatId}`;
    if (c.characterId === undefined || c.characterId === null) return '';
    const filename = c.characters?.[c.characterId]?.avatar || `index_${c.characterId}`;
    return `char:${filename}:${c.chatId}`;
}
function isEnabledHere() {
    const cfg = initSettings();
    const key = chatKey();
    return Boolean(extensionActive && cfg && key && cfg.enabledChats[key]);
}


function clearInjection() {
    preparingKey = '';
    delivery = null;
    const ctx = context();
    if (!ctx) return;
    if (injectedChat === null && !Object.hasOwn(ctx.extensionPrompts || {}, PROMPT_KEY)) return;
    injectedChat = null;
    ctx.setExtensionPrompt?.(PROMPT_KEY, '', IN_CHAT, EVENT_DEPTH, false, SYSTEM_ROLE);
    if (ctx.extensionPrompts) delete ctx.extensionPrompts[PROMPT_KEY];
    updateRerollButton();
}

function chatChanged() {
    judgeJob?.abort();
    finishPending();
    clearInjection();
    renderRows();
    updateScope();
}

function rand01() {
    if (globalThis.crypto?.getRandomValues) {
        const a = new Uint32Array(1);
        globalThis.crypto.getRandomValues(a);
        return a[0] / 4294967296;
    }
    return Math.random();
}
function activeRows(rows) {
    return (rows ?? []).filter(x => x.enabled && x.weight > 0 && cleanText(x.name).length > 0);
}

function roundKey() {
    const chat = context()?.chat;
    if (!Array.isArray(chat)) return 'empty';
    for (let i = chat.length - 1; i >= 0; i--) {
        const m = chat[i];
        if (m?.is_user) return `user:${i}:${stringHash(String(m.mes ?? ''))}`;
    }
    return `intro:${chat.length}`;
}


function migratedCandidates(ctx, cfg, key, profile) {
    const card = ctx.characters?.[ctx.characterId];
    const player = ctx.chat.findLastIndex(m => m?.is_user);
    const prior = ctx.chat.slice(0, player < 0 ? 0 : player).findLast(m => m && !m.is_user && !m.is_system);
    const round = roundKey();
    const signature = stringHash(JSON.stringify([round, prior?.mes, card?.avatar, card?.data?.description ?? card?.description,
        card?.data?.personality ?? card?.personality, card?.data?.scenario ?? card?.scenario, profile.events, profile.reactions]));
    const previous = cfg.inputTurns[key];
    if (previous?.signature === signature && validTurn(previous)) return previous;
    // Same-round existing d100s survive the upgrade; old assessment text never enters the input.
    const legacy = cfg.storyTurns?.[key];
    const roll = cfg.rolls?.[key];
    const legacyDie = (legacy?.round === round ? legacy?.checks?.die : null) ??
        (roll?.round === round ? roll?.bundle?.check?.roll : null);
    if (Number.isInteger(legacyDie) && legacyDie >= 1 && legacyDie <= 100) return drawTurn(profile, 1, legacyDie);
    return null;
}

function drawTurn(profile, count, first = rollD100(rand01)) {
    const dice = [first, ...Array.from({length:count - 1}, () => rollD100(rand01))];
    return {die:first, dice, events:storyPool(profile.events, 'E', rand01), reactions:storyPool(profile.reactions, 'N', rand01)};
}

function validTurn(turn) {
    return Number.isInteger(turn?.die) && turn.die >= 1 && turn.die <= 100 &&
        (turn.dice === undefined || (Array.isArray(turn.dice) && turn.dice[0] === turn.die && turn.dice.length <= MAX_DICE &&
            turn.dice.every(d => Number.isInteger(d) && d >= 1 && d <= 100))) &&
        [turn.events, turn.reactions].every(pool => Array.isArray(pool?.order) && Array.isArray(pool?.items));
}

// Bind the draw to the surviving player message, even when replies are deleted or regenerated.
function currentFloor(ctx, cfg, key, initialize = true) {
    const index = ctx.chat.findLastIndex(message => message?.is_user);
    if (index >= 0) {
        const player = ctx.chat[index];
        if (initialize) player.extra ??= {};
        return {owner:player.extra, label:'玩家消息 #' + (index + 1)};
    }
    if (ctx.chatMetadata) return {owner:ctx.chatMetadata, label:'开场'};
    if (!initialize) return {owner:cfg.openings?.[key], label:'开场'};
    cfg.openings ??= {};
    return {owner:cfg.openings[key] ??= {}, label:'开场'};
}

function floorTurn(ctx, cfg, key, reroll = false) {
    const {owner, label} = currentFloor(ctx, cfg, key);
    const previous = owner[FLOOR_FIELD];
    if (validTurn(previous) && !reroll) return {turn:previous, label, source:'沿用本楼'};
    const profile = profileFor(cfg, key);
    const migrated = !reroll && migratedCandidates(ctx, cfg, key, profile);
    const turn = migrated || drawTurn(profile, cfg.diceLimit);
    if (profile.houseRules) turn.houseRules = houseRules(profile.houseRules);
    turn.token = Array.from({length:2}, () => Math.floor(rand01() * 4294967296).toString(16).padStart(8, '0')).join('');
    turn.revision = (Number(previous?.revision) || 0) + 1;
    owner[FLOOR_FIELD] = turn;
    delete cfg.inputTurns[key];
    if (!reroll || typeof ctx.saveChat !== 'function') ctx.saveMetadataDebounced?.();
    return {turn, label, source:reroll ? '手动重掷' : migrated ? '沿用升级前的骰点' : '首次准备'};
}

function floorBusy() {
    return !!judgeJob || (!delivery?.endedEarly && (injectedChat !== null ||
        Boolean(pendingVerdict && !pendingVerdict.fixed && !pendingVerdict.late)));
}

function updateRerollButton() {
    const button = root?.querySelector('#lr-reroll');
    if (button) button.disabled = !isEnabledHere() || floorBusy();
}

async function rerollFloor() {
    if (!isEnabledHere() || floorBusy()) return;
    clearInjection();
    finishPending();
    const ctx = context(), cfg = initSettings(), key = chatKey();
    const log = beginRun(cfg, key, '手动重掷', () => { persist(); renderRunLog(); });
    try {
        const {turn, label} = floorTurn(ctx, cfg, key, true);
        if (ctx.saveChat) await ctx.saveChat();
        if(profileFor(cfg,key).rpgMode==='plus') log(label+' · 已解除本楼结算，下次生成重新裁定和掷骰。');
        else log(label + ' · 第 ' + turn.revision + ' 组 · d100=' + floorDice(turn).join(',') + '。下次生成按序取用。');
    } catch {
        log('未能保存本楼重掷，请检查当前聊天。', 'error');
    } finally {
        renderCampaign?.();
    }
}

function markTraitStage(pending,stage){
    const decision=pending?.turn?.rpgTrait;
    if(!decision || pending.report?.mode!=='plus' || decision.token!==pending.turn.token || pending.key!==chatKey())return;
    decision.stage=stage;
}

function finishPending() {
    if (pendingVerdict?.timer) clearTimeout(pendingVerdict.timer);
    pendingVerdict = null;
    updateRerollButton();
}

function generationEnded() {
    // The host's end notification has no type. A background job can finish first.
    if (delivery?.modern && !delivery.sent && pendingVerdict) {
        if (!delivery.endedEarly) delivery.log('收到生成结束通知，尚未核对到正文请求。保留本楼等待核对。', 'notice');
        delivery.endedEarly = true;
        updateRerollButton();
        return;
    }
    if (delivery?.interleaved && pendingVerdict) {
        if (delivery.sent) {
            pendingVerdict.late = true;
            clearInjection();
        }
        return;
    }
    clearInjection();
    const pending = pendingVerdict;
    // Streaming can announce the end just before delivery of the completed message.
    if (!pending || pending.timer || pending.late) return;
    pending.timer = setTimeout(() => {
        if (pendingVerdict !== pending) return;
        if (!pending.fixed) pending.log('未收到可确认的正文裁定。本楼保留原骰点。', 'notice');
        markTraitStage(pending,'missing');
        finishPending();
        renderCampaign?.();
    }, 3000);
}

function finishReconcile(receipt,key){
    if(!receipt?.reconciled)return;
    const profile=profileFor(initSettings(),key);
    if(profile.reconcile===receipt.reconciled){delete profile.reconcile;persist();}
}

// Only a continuation can extend an already verified choice. Capture this
// branch before streaming changes the text, then recheck it on receipt.
function continuationFor(ctx,report,hint) {
    const msg=ctx.chat.at(-1);
    if(!hint.intent || !msg?.mes || msg.is_user || msg.is_system)return;
    const id=msg.swipe_id??0;
    const multi=msg.swipes?.length>1 || msg.swipe_info?.length>1;
    const extra=msg.swipe_info?.[id]?.extra??(!multi && id===0?msg.extra:null);
    const prior=extra?.larreDiceReports?.plus,row=extra?.larrePersonality;
    if(prior?.token!==report.token || prior.text!==report.text || prior.body!==stringHash(msg.mes) ||
        !row?.rpgEvidence || row.who!==hint.who || row.intent!==hint.intent ||
        !storyQuote(visibleBody(msg.mes),row.quote))return;
    return {msg,id,body:msg.mes,who:row.who,intent:row.intent,quote:row.quote};
}

function saveDiceReport(msg, report, personality) {
    report.body=stringHash(msg.mes??'');
    report.settled=!!report.counts && !report.reason;
    const swipe=msg.swipe_info?.[msg.swipe_id??0];
    for(const target of [msg,swipe].filter(Boolean)) {
        target.extra??={};
        if(personality)target.extra.larrePersonality=personality;
        else delete target.extra.larrePersonality;
        (target.extra.larreDiceReports??={})[report.mode]={...report};
    }
}

function receiveInline(ctx, msg, id, pending) {
    const {turn, inline, log} = pending;
    const item = readRecord(msg.mes, turn.token);
    if (!item && !msg.mes.includes('<!--LR-' + turn.token) && /<!--LR-[a-f0-9]{16}\s/.test(msg.mes)) return;
    clearInjection();
    finishPending();
    const text = stringHash(String(ctx.chat[playerIndex(ctx)]?.mes ?? ''));
    if (inline.state.head !== stateBefore(ctx).head || inline.text !== text) {
        log('生成期间玩家输入或上文分支已更改，本次结算已跳过。','notice');
        return;
    }
    settleRpgTrait(ctx,pending,item);
    if (item) {
        pending.report.supply.confirmed=true;
        msg.mes = item.body;
        const i = msg.swipe_id ?? 0;
        const swipe = readRecord(msg.swipes?.[i], turn.token);
        if (swipe) msg.swipes[i] = swipe.body;
        const display = readRecord(msg.extra?.display_text, turn.token);
        if (display) msg.extra.display_text = display.body;
    }
    try {
        if (!item) throw Error(/<!--\s*LR/.test(msg.mes)?'结算标记格式不完整或楼层编号不符':'正文缺少本楼结算标记');
        if (!msg.mes.trim()) throw Error('结算记录存在，但正文为空');
        if (/<!--\s*LR(?:-|[a-f0-9]{16})/.test(msg.mes)) throw Error('本次回复含多条结算记录');
        const record = readInlinePlan(item.record,inline,msg.mes);
        if (inline.enrollment) {
            const profile = profileFor(initSettings(),pending.key);
            const dossier = confirmDossier(ctx,profile,inline.enrollment,record.dossier,inline.scope,inline.known);
            inline.state = inline.scope.state({...withDossier(inline.state,dossier),tracked:true});
            if (!ctx.chatMetadata) persist();
            log('玩家档案已保存到本聊天。');
        }
        const receipt = settleInline(turn, inline, record, true, msg.mes);
        attachReceipt(msg, receipt);
        finishReconcile(receipt,pending.key);
        turn.campaign = receipt;
        delete turn.campaignIssue;
        pending.report.counts=receipt.counts;
        if(receipt.rolls.some(r=>!r.skipped) && !receipt.notes.some(n=>/谈判漏判|与所报结果不符/.test(n)))log(record.use===1?'主楼确认沿用预判，本机已复算。':
            record.expected===undefined?'已按主楼提供的条件和本楼骰序计算。':'主楼所报成败与本机计算一致。');
        log(describeTurn(receipt),receipt.ledgerIssue?'notice':'info');
    } catch (error) {
        const reason = error instanceof SyntaxError ? '结算 JSON 不完整' : cleanText(error.message,120);
        if (inline.enrollment && dossierFor(ctx,profileFor(initSettings(),pending.key)) === inline.enrollment) {
            inline.enrollment.issue = '上次未完成建档：'+reason+'。下一次回复会重试。';
            if (!ctx.chatMetadata) persist();
        }
        turn.campaignIssue = {text, base:inline.state.head, body:stringHash(msg.mes), scope:inline.scope.key, reason};
        // Keep one bounded, floor-specific copy off the chat text for explicit
        // recovery. Do not preserve foreign, duplicated or incomplete records.
        if(item?.record && item.record.length<=12000 && msg.mes.trim() && !/<!--\s*LR/.test(msg.mes) && !inline.enrollment){
            turn.campaignIssue.receipt={token:turn.token,swipe:msg.swipe_id??0,record:item.record};
        }
        Object.assign(pending.report,{reason,partial:!!error.checked,counts:error.checked,rolls:error.checkedRolls});
        log('本楼未记账：'+reason+'。正文保留，'+(turn.campaignIssue.receipt?'原回执已存，可在「本楼结算」尝试补记。':'可手动重新生成。'),'notice');
    }
    saveDiceReport(msg,pending.report,pending.personality);
    if (item) ctx.updateMessageBlock?.(id, msg);
    Promise.resolve(ctx.saveChat ? ctx.saveChat() : ctx.saveMetadataDebounced?.()).catch(()=>log('本次存档未保存到磁盘。','error'));
    renderCampaign?.();
}

function receiveVerdict(id, type) {
    const pending = pendingVerdict, ctx = context();
    if (!pending || !isEnabledHere() || pending.key !== chatKey() || ['quiet','impersonate','first_message'].includes(type)) return;
    const msg = ctx.chat?.[id];
    if (!msg || msg.is_user || msg.is_system || Number(id) !== ctx.chat.length - 1) return;
    const {owner} = currentFloor(ctx, initSettings(), pending.key);
    if (owner[FLOOR_FIELD] !== pending.turn) return;
    const foreignRecord = /<!--LR-[a-f0-9]{16}\s/.test(msg.mes) && !msg.mes.includes('<!--LR-'+pending.turn.token) && !readRecord(msg.mes,pending.turn.token);
    if(!foreignRecord && pending.report.mode==='plus'){
        const i=msg.swipe_id??0,prior=pending.continuation;
        if(prior){
            if(prior.id!==i)return;
            const result=pending.turn.rpgTrait?.result;
            // A host may replace the reply object during streaming. Its own
            // receipt still counts, but never lend it the old quote.
            if(prior.msg===msg && msg.mes.startsWith(prior.body) && result?.who===prior.who && result.intent===prior.intent &&
                pending.report.text===stringHash(String(ctx.chat[playerIndex(ctx)]?.mes??'')))
                pending.continuedEvidence={quote:prior.quote};
        }
        // Some hosts emit MESSAGE_RECEIVED before creating the new swipe's
        // metadata. Attach both the receipt and its evidence to this slot only.
        if(Array.isArray(msg.swipes) && Number.isInteger(i) && i>=0 && i<msg.swipes.length){
            msg.swipe_info??=[];
            if(Array.isArray(msg.swipe_info))msg.swipe_info[i]??={};
        }
    }
    if(pending.report.mode==='plus'){
        if(foreignRecord || pending.report.text!==stringHash(String(ctx.chat[playerIndex(ctx)]?.mes??'')) ||
            pending.report.base!==stateBefore(ctx).head){
            pending.log('回复楼号、玩家输入或分支已改变，不将回执写入本楼。','notice');
            markTraitStage(pending,'missing');
            finishPending();clearInjection();renderCampaign?.();
            return;
        }
    }else if(!foreignRecord && settleTrait(msg,pending))ctx.updateMessageBlock?.(id,msg);
    if(!foreignRecord)for(const claim of unverified(pending.boundary,msg.mes))
        pending.log('正文待核 · '+claim.reason+'。保留原文，不据此授予权限或知识。','notice');
    if (pending.inline) { receiveInline(ctx,msg,id,pending); return; }
    clearInjection();
    if (pending.campaign) {
        finishPending();
        const token=pending.turn.token;
        const stamp=readRecord(msg.mes,token);
        pending.body=msg.mes;
        settleRpgTrait(ctx,pending,stamp);
        let fields={};
        if(stamp && stamp.body.trim()){
            try { fields=timeFields(JSON.parse(stamp.record)); }
            catch { pending.log('主楼时间格式不完整，沿用已有计时。','notice'); }
            msg.mes=stamp.body;
            const i=msg.swipe_id??0;
            const swipe=readRecord(msg.swipes?.[i],token);
            if(swipe)msg.swipes[i]=swipe.body;
            const display=readRecord(msg.extra?.display_text,token);
            if(display)msg.extra.display_text=display.body;
            ctx.updateMessageBlock?.(id,msg);
        }
        if(pending.campaign.conditional && !foreignRecord && msg.mes.trim()){
            pending.campaign=confirmCampaign(pending.campaign,pending.boundary,msg.mes);
            pending.turn.campaign=pending.campaign;
            pending.report.counts=pending.campaign.counts;
            pending.log(describeTurn(pending.campaign));
        }
        const warning=reviewBargain(pending.campaign.rolls,msg.mes);
        if(warning)pending.log('正文待核 · '+warning+'。','notice');
        const careWarning=reviewCare(pending.campaign,msg.mes);
        if(careWarning)pending.log('正文待核 · '+careWarning+'。','notice');
        if (attachReceipt(msg,{...pending.campaign,...fields})) {
            finishReconcile(pending.campaign,pending.key);
            saveDiceReport(msg,pending.report,pending.personality);
            Promise.resolve(ctx.saveChat?.()).catch(()=>pending.log('本次存档未保存到磁盘。','error'));
            pending.log(pending.campaign.ledgerIssue || '本楼结算已记入当前剧情分支。',pending.campaign.ledgerIssue?'notice':'info');
            renderCampaign?.();
        }
        return;
    }
    if (pending.fixed) {
        finishPending();
        if(pending.forecast && !foreignRecord && msg.mes.trim()){
            pending.turn.verdict=confirmClassic(pending.turn,pending.boundary,msg.mes,pending.forecast);
            pending.report.counts=classicCounts(pending.turn.verdict);
            pending.log(pending.turn.verdict.join('\n'));
        }
        saveAudit(msg,pending.turn,pending.turn.verdict);
        saveDiceReport(msg,pending.report,pending.personality);
        if(pending.personality && ctx.saveChat)Promise.resolve(ctx.saveChat()).catch(()=>pending.log('性格记录未保存到磁盘。','error'));
        else ctx.saveMetadataDebounced?.();
        renderCampaign?.();
        return;
    }
    const token = pending.turn.token;
    const item = readRecord(msg.mes, token);
    if (!item && !msg.mes.includes('<!--LR-'+token) && /<!--LR-[a-f0-9]{16}\s/.test(msg.mes)) {
        pending.log('收到其他楼层或骰组的记录，已忽略，继续等待本楼裁定。','notice');
        return;
    }
    const review = inspectReply(pending.turn,msg,item,pending.type,pending.boundary);
    finishPending();
    if (item) {
        msg.mes = item.body;
        if (Array.isArray(msg.swipes)) {
            for (let i = 0; i < msg.swipes.length; i++) {
                const swipe = readRecord(msg.swipes[i], token);
                if (!swipe) continue;
                msg.swipes[i] = swipe.body;
                const info = msg.swipe_info?.[i];
                if (info && i !== msg.swipe_id) {
                    info.extra ??= {};
                    const alternate = inspectVerdict(pending.turn,swipe.record,false,true,withNegotiation(pending.boundary,swipe.body));
                    saveAudit({mes:swipe.body,extra:info.extra},pending.turn,alternate.verdict,alternate.problem);
                }
            }
        }
        const display = readRecord(msg.extra?.display_text, token);
        if (display) msg.extra.display_text = display.body;
    }
    const {verdict,notes,problem} = review;
    if(item)pending.report.supply.confirmed=true;
    Object.assign(pending.report,{counts:classicCounts(verdict),reason:problem});
    saveDiceReport(msg,pending.report,pending.personality);
    saveAudit(msg,pending.turn,verdict,problem);
    for (const note of notes) pending.log(note);
    if (verdict) {
        pending.turn.verdict = verdict;
        pending.log('本楼裁定已核对并锁定，重生成和续写沿用。');
        logDiceUsage(pending.turn, pending.log);
    } else {
        for (const line of review.checked ?? []) pending.log('此项已核对，整楼尚未锁定：' + line);
        pending.log('本楼未锁定。' + problem + ' 正文和原骰序已保留。', 'notice');
    }
    if(pending.personality && ctx.saveChat)Promise.resolve(ctx.saveChat()).catch(()=>pending.log('性格记录未保存到磁盘。','error'));
    else ctx.saveMetadataDebounced?.();
    if (item) ctx.updateMessageBlock?.(id, msg);
    renderCampaign?.();
}

function logDiceUsage(turn, log) {
    const total = floorDice(turn).length;
    let used = 0;
    for (const line of turn.verdict) {
        log(/^(行动|交锋) · /.test(line) ? '#' + (++used) + ' ' + line : line);
    }
    log('本楼已用 ' + used + '/' + total + ' 颗，未用 ' + (total - used) + ' 颗。');
}

// A host can start a generation before it mounts the settings drawer.
// Resolve the same sources even when there is no visible terminal yet.
async function readBeforeMount(ctx,profile,key,log){
    const player=ctx.chat[playerIndex(ctx)],selected=selectedPages(profile);
    const current=()=>!terminal && key===chatKey() && player===context()?.chat?.[playerIndex(context())];
    try{
        const data=await currentTables(ctx,selected,true);
        if(!current())return;
        rememberCast(ctx,data.cast);
        rememberRpgScene(ctx,data.boundaries);
        const view=await liveTables(ctx,selected,data,context);
        if(current() && view.partial)log('部分关联资料读取失败，本楼使用已读取的资料。','notice');
    }catch{if(current())log('关联资料暂不可用，本楼只读卡内资料。','notice');}
}

// SillyTavern reads this one named prompt while assembling its own generation request.
globalThis.LarreDiceIndependentInterceptor = async function (requestChat, _contextSize, abort, type = 'normal') {
    if (!Object.hasOwn(generationNames, type)) {
        backgroundRuns++;
        if (delivery) delivery.interleaved = true;
        return;
    }
    if (!isEnabledHere()) { clearInjection(); return; }
    if (judgeJob) { abort(true); return; }
    finishPending();
    clearInjection();
    const ctx = context(), cfg = initSettings(), key = chatKey();
    const startingBackgroundRuns = backgroundRuns;
    const mode = modeLabel(cfg);
    const profile = profileFor(cfg,key);
    const plus = profile.rpgMode === 'plus';
    if (plus && !selectedPages(profile).length) return;
    const log = beginRun(cfg, key, generationNames[type] + ' · ' + mode, () => { persist(); renderRunLog(); });
    try {
        if (typeof ctx.setExtensionPrompt !== 'function') {
            log('未注入：当前酒馆没有提供提示词接口。', 'error');
            if (cfg.judgeEnabled || plus) abort(true);
            return;
        }
        if(plus)watchTables(()=>terminal?.invalidate(true));
        const loading=plus && (terminal?terminal.ready(true):readBeforeMount(ctx,profile,key,log));
        if(loading){
            const last=ctx.chat[playerIndex(ctx)];
            let timer;
            try{
                await Promise.race([loading,new Promise(resolve=>{
                    timer=setTimeout(()=>{log('关联资料仍在加载，本次只用已读取的资料。','notice');resolve();},1500);
                })]);
            }finally{clearTimeout(timer);}
            const live=context();
            if(!live || key!==chatKey() || !isEnabledHere() || last!==live.chat[playerIndex(live)] || profile.rpgMode!=='plus'){
                log('读取资料时聊天或玩法已变化，本次未注入。','notice');
                return;
            }
        }
        const {turn, label, source} = floorTurn(ctx, cfg, key);
        const boundary=plus?null:boundaryFor(ctx,playerIndex(ctx));
        if(!plus && !turn.verdict)turn.characterHint=classicStats(ctx,profile);
        let judged = false;
        let judgeCancelled = false;
        let campaign = null;
        let inline = null;
        const previousCampaign=turn.campaign;
        const enrolling = plus && dossierFor(ctx,profile)?.status === 'pending' && campaignScope(profile).allowsField('属性');
        if (plus && (!profile.rpgJudge || enrolling)) {
            const frame = prepareInline(ctx,turn,profile,rand01);
            campaign = frame.campaign ?? null;
            if (!campaign) inline = frame;
        } else if (plus) {
            const controller = new AbortController();
            judgeJob=controller;
            const timeout=setTimeout(()=>controller.abort('timeout'),60000);
            try {
                campaign=await prepareCampaign(ctx,cfg,turn,profile,type,_contextSize,controller.signal,rand01,log);
                if (controller.signal.aborted || key!==chatKey() || !isEnabledHere() ||
                    currentFloor(ctx,cfg,key).owner[FLOOR_FIELD]!==turn || profile.rpgMode!=='plus') {abort(true);return;}
                if(turn.campaign!==campaign){
                    turn.campaign=campaign;
                    if(ctx.saveChat) await ctx.saveChat(); else ctx.saveMetadataDebounced?.();
                }
                if(controller.signal.aborted || key!==chatKey() || !isEnabledHere()){abort(true);return;}
                log(describeTurn(campaign));
            } catch(error) {
                if(!controller.signal.aborted || controller.signal.reason==='timeout'){
                    const detail=controller.signal.aborted?'等待超过60秒':error instanceof SyntaxError?'裁判未返回完整 JSON':cleanText(error.message,160);
                    log('跑团裁定未完成：'+detail+'。再次生成可重试。','error');
                    globalThis.toastr?.warning?.(detail,'larre');
                }
                abort(true);return;
            } finally {clearTimeout(timeout);if(judgeJob===controller)judgeJob=null;}
        } else if (cfg.judgeEnabled && !turn.verdict) {
            const controller = new AbortController();
            judgeJob = controller;
            updateRerollButton();
            const timeout = setTimeout(() => controller.abort('timeout'), 60000);
            try {
                log(mode + '：准备本楼裁判请求，正文等待裁定。');
                const verdict = await judgeFloor(ctx, cfg, turn, standardNotes, controller.signal, log,boundary);
                if (controller.signal.aborted) throw new Error('裁判请求已取消');
                if (key !== chatKey() || !isEnabledHere() || currentFloor(ctx,cfg,key).owner[FLOOR_FIELD] !== turn) { abort(true); return; }
                turn.verdict = verdict;
                ctx.saveMetadataDebounced?.();
                judged = true;
                log('裁判已返回，本楼裁定已核对并锁定。');
            } catch (error) {
                if (controller.signal.reason === 'judge-off' && !cfg.judgeEnabled && key === chatKey() && isEnabledHere() && currentFloor(ctx,cfg,key).owner[FLOOR_FIELD] === turn) {
                    judgeCancelled = true;
                    log('已关闭独立裁判，本轮由正文同次判定。');
                } else {
                    if (controller.signal.aborted && controller.signal.reason !== 'timeout') { abort(true); return; }
                    const known = error instanceof JudgeConfigError || error?.message === '所选酒馆连接不可用' || error?.message?.startsWith('此自定义地址');
                    let detail = known ? error.message : '连接未完成，请检查所选接口和模型';
                    if (controller.signal.reason === 'timeout') detail = '等待超过 60 秒';
                    log(mode + '失败：' + detail + '。本次正文已停止，本楼骰点保留，可重新生成。', 'error');
                    abort(true);
                    globalThis.toastr?.warning?.(detail + '。详情见 larre 运行日志。', '独立裁判失败，本次正文已停止');
                    return;
                }
            } finally {
                clearTimeout(timeout);
                if (judgeJob === controller) judgeJob = null;
                updateRerollButton();
            }
        }
        const index=playerIndex(ctx);
        const facts=cardMeters(ctx,index);
        const bounds=inline?.boundary??boundary??(plus?rpgScene(ctx,index):boundaryFor(ctx,index));
        const hint=plus?rpgExpression(ctx,turn,facts,index,rand01):floorExpression(ctx,turn,facts,index);
        const sourceInfo=plus?(facts.source==='未找到 MVU 快照'?'无 MVU 快照':'MVU '+facts.source+' '+facts.actors.size+' 人')+' · '+traitSources(ctx,index):
            facts.source+' · 识别人物 '+facts.actors.size;
        const sources=(plus?'资料 · '+label+' · ':'资料 · ')+sourceInfo+(facts.limited?' · 读取已达上限':'');
        if(plus){
            log(sources);
            log('性格 · '+hint.reason);
        }else log(sources+' · 性格 · '+hint.reason);
        const playerScene=inline?.hints?.playerScene??campaign?.playerScene;
        if(plus && playerScene)log('本楼提示 · 玩家取舍依本人设和明示意愿'+(playerScene==='choice'?'':' · 施救条件和实际效果分开判'));
        const basePrompt=inline?.prompt ?? (campaign ? narration(campaign,ctx)+'\n'+timeRule+'正文末附<!--LR-'+turn.token+' {"date":"原历年月日","clock":"HH:mm"} -->' : storyPrompt(turn, standardNotes));
        const principle=campaign && bounds.principle?'【剧情约束】'+bounds.principle:'';
        const rule=plus?(campaign?principle:rpgBoundaryPrompt(bounds)):boundaryPrompt(bounds,true);
        if(rule)log(plus?'剧情约束（独立于性格检定） · '+rule.replace('【剧情约束】',''):rule);
        const forecast=judged?classicForecast(turn,bounds):null;
        const prompt=[!inline && !campaign && !turn.verdict && rule,principle,
            hint.line && '【本楼行为】'+hint.line,plus?withTraitRecord(basePrompt,turn.token,hint):basePrompt,forecast?.prompt].filter(Boolean).join('\n');
        const reportMode=plus?'plus':'classic';
        const reused=plus?!!campaign && previousCampaign===campaign:!!turn.verdict && !judged;
        const old=turn.diceReports?.[reportMode];
        const freshPool=plus?inline?.dice:{100:floorDice(turn)};
        const independent=plus?!!campaign:judged;
        const supply=reused ? (old?.settled ? old.supply : null) : independent ? {source:'judge',confirmed:true,pool:{}} :
            {source:'inline',confirmed:false,pool:poolSizes(freshPool)};
        const report={mode:reportMode,token:turn.token,text:stringHash(String(ctx.chat[playerIndex(ctx)]?.mes??'')),
            scope:plus?campaignScope(profile).key:null,base:plus?stateBefore(ctx).head:null,
            limit:floorDice(turn).length,supply,reused,counts:plus?campaign?.counts:classicCounts(turn.verdict)};
        (turn.diceReports??={})[reportMode]=report;
        finishPending();
        pendingVerdict = {turn, key, type, log, campaign, inline, report, forecast, boundary:bounds, facts,
            personality:plus?null:personalityRecord(ctx,facts,hint), fixed:Boolean(campaign || (!plus && turn.verdict))};
        markTraitStage(pendingVerdict,'prepared');
        if(plus && type==='continue')pendingVerdict.continuation=continuationFor(ctx,report,hint);
        injectedChat = key;
        const types = ctx.eventTypes ?? ctx.event_types ?? {};
        const modern = Boolean(types.GENERATE_AFTER_DATA);
        const tag = requestTag(++requestNumber);
        delivery = {prompt, tag, key, type, log, modern, audit:plus, workflows:workflowCandidates(ctx,type),
            terms:plus?traitAuditTerms(ctx,index,hint,facts):[],
            typed:!!types.CHAT_COMPLETION_SETTINGS_READY, interleaved:backgroundRuns !== startingBackgroundRuns};
        // Only tag the transient generation copy, never the saved player message or assistant prefill.
        const player = requestChat.findLastIndex(m => m?.is_user && typeof m.mes === 'string');
        if (modern && player >= 0) requestChat[player] = {...requestChat[player], mes:requestChat[player].mes + tag};
        else if (modern && ctx.mainApi !== 'openai') {
            // A text-completion opening may contain only an assistant prefill.
            requestChat.unshift({name:'', is_user:false, mes:tag, extra:{type:'narrator'}});
        }
        const slot = modern ? budgetSlot(prompt) : prompt;
        ctx.setExtensionPrompt(PROMPT_KEY, slot, IN_CHAT, EVENT_DEPTH, false, SYSTEM_ROLE,
            () => injectedChat === key && chatKey() === key && isEnabledHere());
        updateRerollButton();
        if(inline){
            renderCampaign?.();
            log(label+' · 随主楼生成，'+prompt.length+' 字符，额外模型请求 0 次。'+(inline.hints.cue?'已提示留意'+inline.hints.cue+'相关行动。':''));
            const stats=statHint(inline.state,inline.hints.text);
            if(stats)log('本楼判定已带入 · '+stats);
            if(inline.preview?.negotiation){
                const r=inline.preview;
                log('首项谈判预判 · '+r.who+' '+r.total+' 对 '+r.other+' '+r.dc+'，'+concession(r)+'。仅谈判实际发生且为首项时沿用，不含第三方执行。');
            }else if(inline.preview)log('已按一般难度预算「'+inline.preview.name+'」，待主楼结合情境确认条件，尚未结算。');
            return;
        }
        if(campaign){log(label+' · 已准备本楼结算。','info',prompt);return;}
        log(label + ' · ' + source + '第 ' + turn.revision + ' 组 · d100=' + floorDice(turn).join(',') + '。');
        const requests = judgeCancelled ? '之前启动的裁判已取消。' : (reused?'沿用本楼已确认裁定。':'') + 'larre 模型请求 ' + (judged ? 1 : 0) + ' 次。';
        log((turn.verdict ? '已准备本楼已确认裁定。' : '已准备同次裁定。') + prompt.length + ' 字符，' + requests, 'info', prompt);
        if (turn.verdict) logDiceUsage(turn, log);
    } catch {
        finishPending();
        clearInjection();
        if (cfg.judgeEnabled || plus) abort(true);
        log('准备或写入正文输入失败，请检查酒馆版本。', 'error');
    } finally {
        renderCampaign?.();
    }
};

function afterData(data, dryRun) {
    const d = !dryRun && delivery?.key === chatKey() && isEnabledHere() ? delivery : null;
    if (Array.isArray(data?.prompt)) {
        const owned = d && presentIn(data.prompt, d.tag);
        // A typed final hook can identify the story even if its history was trimmed.
        if (!owned && d?.typed) return;
        const story = owned || (d && !d.interleaved);
        const result = placeInChat(data.prompt, story ? d.prompt : '', story ? d.workflows : []);
        data.prompt = result.chat;
        if (story) {
            d.preset = result.preset;
            d.workflow = result.workflow;
            d.messages = result.chat;
            if (!d.typed) { d.sent = true; logPlacement(d,result.chat); }
        }
        return;
    }
    const field = typeof data?.prompt === 'string' ? 'prompt' : typeof data?.input === 'string' ? 'input' : null;
    if (!field) return;
    const owned = d && (data[field].includes(d.tag) || (!d.interleaved && !d.endedEarly && !d.sent));
    const result = placeInText(data[field], owned ? d.prompt : '', owned ? d.tag : '', owned ? d.workflows : []);
    data[field] = result.value;
    if (typeof data.negative_prompt === 'string') data.negative_prompt = placeInText(data.negative_prompt).value;
    if (owned) {
        d.sent = true;
        d.preset = result.preset;
        d.workflow = result.workflow;
        if (result.value.includes(d.prompt)) logPlacement(d,result.value);
        else d.log('已组装文本请求，未找到完整的 larre 提示。', 'notice');
    }
}

function logPlacement(d,outgoing) {
    if(d.audit && d.prompt.includes('【本楼行为】'))markTraitStage(pendingVerdict,'sent');
    const report=pendingVerdict?.report;
    if(report?.supply?.source==='inline' && !report.reused) {
        report.supply.confirmed=true;
        renderCampaign?.();
    }
    d.endedEarly = false;
    updateRerollButton();
    if(d.audit){
        const texts=typeof outgoing==='string'?[outgoing]:outgoing.flatMap(({content})=>
            typeof content==='string'?[content]:Array.isArray(content)?content.filter(p=>p?.type==='text' && typeof p.text==='string').map(p=>p.text):[]);
        const count=word=>texts.reduce((n,s)=>n+s.split(word).length-1,0);
        const copies=count(d.prompt),behavior=count('【本楼行为】');
        d.log('请求核对 · 本楼 larre 提示 '+copies+' 份 · 性格提示标记 '+behavior+' 处 · 提示共 '+d.prompt.length+' 字符。',
            copies!==1 || behavior!==Number(d.prompt.includes('【本楼行为】'))?'notice':'info');
        const terms=d.terms.map(word=>{
            const own=(d.prompt.split(word).length-1)*copies,all=count(word);
            return all?'「'+word+'」larre 内 '+own+' 处，其他部分 '+(all-own)+' 处':'';
        }).filter(Boolean);
        if(terms.length)d.log('性格词核对 · '+terms.join(' / ')+'。仅计字面出现，其他部分含卡、世界书、预设或聊天。');
        if(d.prompt.includes('【本楼行为】'))renderCampaign?.();
    }
    d.log(d.preset ? '已放入预设指定位置（{{larre}}）。' : d.workflow ?
        '已自动注入预设「' + d.workflow + '」的写作前判定步骤。' : 'larre 判定提示已自动注入本次主楼请求。');
}

function checkOutgoing(data) {
    if (!Array.isArray(data?.messages)) return;
    const d = delivery;
    // Some callers omit the generation type. Require this generation's tag or its assembled message objects.
    const ownedUntyped = d && !data.type && (presentIn(data.messages,d.tag) ||
        data.messages.some(m => d.messages?.includes(m) && presentIn([m],d.prompt)));
    if (!d || (data.type !== d.type && !ownedUntyped) || d.key !== chatKey() || !isEnabledHere()) {
        data.messages = placeInChat(data.messages).chat;
        return;
    }
    const result = placeInChat(data.messages, d.prompt, d.workflows);
    data.messages = result.chat;
    if (!result.existing) { d.preset = result.preset; d.workflow = result.workflow; }
    d.sent = true;
    logPlacement(d,data.messages);
    d.log('已在酒馆发往接口的正文请求中核对到 larre。');
}

function customize(cfg) {
    const profile = profileFor(cfg);
    profile.customProfile = { events: clone(profile.events), reactions: clone(profile.reactions) };
    profile.activePreset = 'custom';
    const sel = root?.querySelector('#lr-preset');
    if (sel) sel.value = 'custom';
    persistRules();
}
function applyPreset(value) {
    const cfg = initSettings();
    if (!cfg) return;
    const profile = profileFor(cfg);
    if(value===profile.activePreset)return;

    if (value === 'custom') {
        const saved = profile.customProfile;
        if (saved) {
            profile.events = normalizeRows(saved.events, []);
            profile.reactions = normalizeRows(saved.reactions, []);
        }
    } else if (BUILT_INS[value]) {
        if (profile.activePreset === 'custom') {
            profile.customProfile = { events: clone(profile.events), reactions: clone(profile.reactions) };
        }
        profile.events = rowsFromPreset(BUILT_INS[value].events);
        profile.reactions = rowsFromPreset(BUILT_INS[value].reactions);
    } else return;
    profile.activePreset = value;
    persistRules();
    renderRows();
}

function el(tag, className, textValue) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (textValue !== undefined) node.textContent = textValue;
    return node;
}
function makeButton(label, title, handler, className = '') {
    const button = el('button', `lr-btn ${className}`, label);
    button.type = 'button';
    if (title) button.title = title;
    button.addEventListener('click', handler);
    return button;
}
function rowDom(kind, row, cfg) {
    const node = el('div', 'lr-row');
    const checkbox = el('input', 'lr-check');
    checkbox.type = 'checkbox'; checkbox.checked = row.enabled;
    checkbox.title = '是否参加抽签';
    checkbox.setAttribute('aria-label', '启用此项');
    checkbox.addEventListener('change', () => { row.enabled = checkbox.checked; customize(cfg); updatePercentages(); });
    const textBox = el('div', 'lr-rowtext');
    const name = el('input', 'lr-itemname');
    name.type = 'text'; name.maxLength = 48; name.value = row.name;
    name.setAttribute('aria-label', '名称');
    name.addEventListener('input', () => { row.name = cleanText(name.value, 48); customize(cfg); updatePercentages(); });
    const note = el('input', 'lr-itemnote');
    note.type = 'text'; note.maxLength = 160; note.value = row.note;
    note.placeholder = '给AI的简短事件说明';
    note.setAttribute('aria-label', '情境说明');
    note.addEventListener('input', () => { row.note = cleanText(note.value, 160); customize(cfg); });
    textBox.append(name, note);
    const controls = el('div', 'lr-rowcontrols');
    const weight = el('input', 'lr-weight');
    weight.type = 'number'; weight.min = '0'; weight.max = '200'; weight.step = '1'; weight.value = row.weight;
    weight.setAttribute('aria-label', '权重值');
    weight.inputMode='numeric';
    weight.addEventListener('input', () => {
        if(weight.value==='')return;
        row.weight=digits(weight.value,0);customize(cfg);updatePercentages();
    });
    weight.addEventListener('change', () => { row.weight = digits(weight.value, 0); weight.value = row.weight; customize(cfg); updatePercentages(); });
    const pct = el('span', 'lr-percent', '0%');
    pct.dataset.rowId = row.id;
    const remove = makeButton('×', '删除这一条', () => {
        const profile = profileFor(cfg);
        profile[kind] = profile[kind].filter(r => r !== row);
        customize(cfg);
        renderRows();
    }, 'lr-remove');
    controls.append(weight, pct, remove);
    node.append(checkbox, textBox, controls);
    return node;
}
function renderRows() {
    const cfg = initSettings();
    if (!root || !cfg) return;
    const profile = profileFor(cfg);
    for (const kind of ['events', 'reactions']) {
        const target = root.querySelector(`#lr-${kind}-rows`);
        if (!target) continue;
        target.replaceChildren(...profile[kind].map(row => rowDom(kind, row, cfg)));
    }
    const sel = root.querySelector('#lr-preset');
    if (sel) sel.value = profile.activePreset;
    updatePercentages();
}

function updatePercentages() {
    const cfg = initSettings();
    if (!cfg || !root) return;
    const profile = profileFor(cfg);
    for (const kind of ['events', 'reactions']) {
        const rows = profile[kind];
        const total = activeRows(rows).reduce((a, r) => a + r.weight, 0);
        const parent = root.querySelector(`#lr-${kind}-rows`);
        if (!parent) continue;
        // DOM row ordering is the same as the configuration ordering.
        Array.from(parent.children).forEach((node, i) => {
            const item = rows[i];
            const p = node.querySelector('.lr-percent');
            if (!p || !item) return;
            p.textContent = item.enabled && cleanText(item.name) && total > 0 ? `${Math.round(item.weight / total * 1000) / 10}%` : '0%';
            p.title = '基础概率';
            node.classList.toggle('lr-muted', !item.enabled || item.weight === 0);
        });
    }
}

function renderRunLog() {
    const drawer = root?.querySelector('#lr-log');
    if (!drawer || drawer.hidden) return;
    const key = chatKey(), cfg = initSettings();
    const status = drawer.querySelector('.lr-log-status');
    const list = drawer.querySelector('.lr-log-list');
    list.replaceChildren();
    if (!key || !cfg) { status.textContent = '扩展已加载。打开角色聊天后可查看该聊天的记录。'; return; }
    const history = cfg.runLogs?.[key];
    const enabled = extensionActive && cfg.enabledChats[key];
    status.textContent = enabled ? '当前聊天已启用 · ' + modeLabel(cfg) : '当前聊天已关闭';
    if (!Array.isArray(history) || !history.length) {
        list.append(el('p', '', enabled ? '尚无运行记录，等待下一次酒馆生成。' : '尚无运行记录。启用当前聊天后开始记录自动判定。'));
        return;
    }
    for (const run of history) {
        if (!Array.isArray(run?.steps)) continue;
        const row = el('section', 'lr-log-run');
        const stamp = new Date(run.at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
        row.append(el('strong', '', stamp + ' · ' + run.title));
        for (const step of run.steps) {
            const prefix = step.level === 'error' ? '错误 · ' : step.level === 'notice' ? '提示 · ' : '';
            const seconds = Math.max(0, (step.at - run.at) / 1000).toFixed(1);
            row.append(el('div', step.level === 'error' ? 'lr-log-error' : '', '+' + seconds + 's　' + prefix + step.text));
        }
        const input = cfg.runInputs?.[key]?.[run.inputId];
        if (typeof input === 'string') {
            const details = el('details', 'lr-log-input');
            details.append(el('summary', '', '查看本楼准备的提示'), el('pre', '', input));
            row.append(details);
        }
        list.append(row);
    }
}


function syncTheme() {
    const dark=initSettings().theme==='night';
    const dialog=root.closest('#lr-settings-dialog');
    if(!dialog)return;
    const button=dialog.querySelector('#lr-theme');
    button.title=dark?'切换到日间模式':'切换到夜间模式';
    button.setAttribute('aria-label',button.title);
    button.textContent=dark?'☀':'☾';
    for(const panel of [dialog,document.getElementById('lr-stats')]){
        if(panel)panel.dataset.lrTheme=dark?'night':'day';
    }
}

function updateScope() {
    if (!root) return;
    syncTheme();
    const count = root.querySelector('#lr-dice-limit');
    if (document.activeElement !== count) count.value = initSettings().diceLimit;
    entry.menu.hidden = !extensionActive;
    entry.ballToggle.checked = initSettings().showFloatingBall !== false;
    entry.ball.hidden = !extensionActive || !entry.ballToggle.checked;
    const key = chatKey();
    const toggle = entry.toggle;
    toggle.disabled = !key;
    toggle.checked = isEnabledHere();
    updateRerollButton();
    renderCampaign?.();
    renderJudgeControls();
    showLimit();
    showMode();
}
function showLimit(){
    root.querySelector('#lr-check-settings summary small').textContent = '每楼 '+initSettings().diceLimit+' 项';
}
function showMode(){
    const key=chatKey();
    root.querySelector('#lr-scope').textContent = !key?'请先打开一个聊天。':isEnabledHere()?'随角色卡和当前剧情判定 · '+modeLabel(initSettings()):'本局未启用';
    renderRunLog();
}

function renderJudgeControls() {
    const cfg = initSettings();
    if (!root || !cfg) return;
    const plus=chatKey() && profileFor(cfg).rpgMode==='plus';
    const enabled=plus ? Boolean(profileFor(cfg).rpgJudge) : cfg.judgeEnabled;
    root.querySelector('#lr-connection summary small').textContent=enabled ?
        ({main:'跟随主 API',custom:'独立 API',profile:'酒馆连接'}[cfg.judgeRoute]||'已开启'):'随正文判定';
    root.querySelector('#lr-judge-on').checked=enabled;
    root.querySelector('#lr-judge-options').hidden = !enabled;
    const select = root.querySelector('#lr-judge-profile');
    const saved = cfg.judgeRoute === 'profile' ? 'profile:' + cfg.judgeProfileId : cfg.judgeRoute;
    const options = [new Option('跟随主 API','main'),new Option('独立 API','custom')];
    for (const p of supportedProfiles(context())) options.push(new Option('酒馆连接 · ' + p.name, 'profile:' + p.id));
    if (!options.some(o => o.value === saved)) options.push(new Option('已选连接不可用', saved));
    select.replaceChildren(...options);
    select.value = saved;
    const custom = enabled && cfg.judgeRoute === 'custom';
    root.querySelector('#lr-judge-fields').hidden = !custom;
    const address = root.querySelector('#lr-judge-address'), model = root.querySelector('#lr-judge-model'), key = root.querySelector('#lr-judge-key');
    if (document.activeElement !== address) address.value = cfg.judgeAddress || '';
    if (document.activeElement !== model) model.value = cfg.judgeModel || '';
    if (document.activeElement !== key) {
        key.value = '';
        if (custom) {
            try { key.value = customKey(context(),normalizeAddress(cfg.judgeAddress)); }
            catch { /* An address may still be incomplete. */ }
        }
    }
}

function addRow(kind) {
    const cfg = initSettings();
    if (!cfg) return;
    const profile = profileFor(cfg);
    if (profile[kind].length >= MAX_ROWS) {
        alert(`每组最多 ${MAX_ROWS} 条，请先删掉不需要的条目。`);
        return;
    }
    const suffix = Math.floor(rand01() * 1e9).toString(36);
    const prefix = kind === 'events' ? '新事件' : '新反应';
    profile[kind].push({ id: `item_${Date.now()}_${suffix}`, name: prefix, note: '', weight: 10, enabled: true });
    customize(cfg);
    renderRows();
    const newInput = root?.querySelector(`#lr-${kind}-rows .lr-row:last-child .lr-itemname`);
    newInput?.focus(); newInput?.select();
}

function buildUI() {
    if (document.getElementById('larre-root')) {
        root = document.getElementById('larre-root');
        return;
    }
    root = el('section', 'lr-root'); root.id = 'larre-root';
    root.innerHTML = `
      <details class="lr-shell">
        <summary class="lr-title"><span aria-hidden="true">🎲</span> larre骰子 <span class="lr-fold" aria-hidden="true">⌄</span></summary>
        <div class="lr-content">
          <div class="lr-tabs" role="tablist" aria-label="本局面板">
            <button type="button" role="tab" id="lr-tab-home" aria-selected="true" aria-controls="lr-home">本局主页</button>
            <button type="button" role="tab" id="lr-tab-turn" aria-selected="false" aria-controls="lr-turn" tabindex="-1">本楼结算</button>
            <button type="button" role="tab" id="lr-tab-dice" aria-selected="false" aria-controls="lr-dice" tabindex="-1">骰子统计</button>
            <button type="button" role="tab" id="lr-tab-ledger" aria-selected="false" aria-controls="lr-ledger" tabindex="-1">本局账本</button>
            <button type="button" role="tab" id="lr-tab-log" aria-selected="false" aria-controls="lr-log" tabindex="-1">运行日志</button>
          </div>
          <section class="lr-view" id="lr-home" role="tabpanel" aria-labelledby="lr-tab-home" tabindex="0">
            <button type="button" class="lr-btn lr-edit-stats" aria-haspopup="dialog" aria-controls="lr-stats">人物数值</button>
            <div id="lr-stats-saved" class="lr-help" role="status"></div>
            <details id="lr-dossier" class="lr-drawer" hidden><summary>开局建档</summary>
              <p id="lr-dossier-status" class="lr-help" role="status"></p>
              <label>人设补充（选填）<textarea id="lr-dossier-note" rows="2" maxlength="600" placeholder="例如：我是家里的账房，擅长辨认笔迹。"></textarea></label>
              <button type="button" id="lr-dossier-start" class="lr-btn">随下一楼建档</button>
            </details>
          </section>
          <section class="lr-view" id="lr-turn" role="tabpanel" aria-labelledby="lr-tab-turn" tabindex="0" hidden>
            <div id="lr-outcomes"></div><div id="lr-last"></div>
            <button type="button" class="lr-btn" id="lr-recover" hidden>按原记录补记本楼</button>
            <small id="lr-recover-status" role="status"></small>
          </section>
          <section class="lr-view" id="lr-dice" role="tabpanel" aria-labelledby="lr-tab-dice" tabindex="0" hidden>
            <div id="lr-dice-summary"></div>
            <details id="lr-dice-types" hidden><summary>按骰型查看</summary><div></div></details>
          </section>
          <section class="lr-view" id="lr-ledger" role="tabpanel" aria-labelledby="lr-tab-ledger" tabindex="0" hidden>
            <button type="button" class="lr-btn lr-edit-stats" aria-haspopup="dialog" aria-controls="lr-stats">人物数值</button>
            <small id="lr-elapsed"></small><div id="lr-sheet"></div>
          </section>
          <section class="lr-view" id="lr-log" role="tabpanel" aria-labelledby="lr-tab-log" tabindex="0" hidden>
            <div class="lr-log-status"></div><button id="lr-reroll" class="lr-btn" type="button">重新摇骰子</button><p class="lr-help">只重掷本楼。可先删除 AI 回复，保留玩家消息，再重掷并生成。</p><div class="lr-log-list"></div>
          </section>
          <div id="lr-scope" class="lr-sub"></div>

          <details class="lr-drawer lr-settings"><summary>玩法与设置</summary>
          <div class="lr-basic">
          <label class="lr-onbar">本局启用<span class="lr-switch"><input id="lr-enabled" type="checkbox"><span aria-hidden="true"></span></span></label>
          <label class="lr-onbar">显示悬浮球<span class="lr-switch"><input id="lr-show-ball" type="checkbox" checked><span aria-hidden="true"></span></span></label>
          </div>
          <div class="lr-presets"><label for="lr-mode">本局玩法</label><select id="lr-mode"><option value="classic">经典公平骰 · d100</option><option value="plus">larre 跑团 · d20</option></select></div>
          <details class="lr-drawer lr-group" name="larre-settings" id="lr-check-settings"><summary>检定上限<small>每楼检定次数</small></summary>
                <label class="lr-limit">每楼检定上限 <input id="lr-dice-limit" type="number" min="1" max="${MAX_DICE}" step="1" inputmode="numeric" aria-describedby="lr-limit-help"></label>
                <p class="lr-help" id="lr-limit-help">限制一楼可安排几项检定。优势或对抗一项可用多颗骰，实际用量见「骰子统计」。修改从新楼或手动重掷起生效。</p>
          </details>
          <details class="lr-drawer lr-group" name="larre-settings" id="lr-connection"><summary>独立裁判<small>随正文判定</small></summary>
            <div class="lr-onbar"><label for="lr-judge-on">启用独立裁判</label><label class="lr-switch"><input id="lr-judge-on" type="checkbox" aria-label="启用独立裁判"><span></span></label></div>
            <p class="lr-help">开启后每个新楼会额外请求一次裁判，同楼沿用结果。</p>
            <div id="lr-judge-options" hidden><div class="lr-presets"><label for="lr-judge-profile">裁判 API</label><select id="lr-judge-profile"></select></div>
              <div id="lr-judge-fields" hidden>
                <label>接口地址<input type="url" id="lr-judge-address" placeholder="https://example.com/v1" spellcheck="false"></label>
                <label>模型名<input type="text" id="lr-judge-model" spellcheck="false"></label>
                <label>API 密钥<input type="password" id="lr-judge-key" autocomplete="off" placeholder="仅保存在当前标签页"></label>
                <small id="lr-key-status" role="status"></small>
              </div>
            </div>
          </details>

          <details class="lr-drawer lr-group" name="larre-settings" id="lr-sections"><summary>跑团设置<small>栏目、模块</small></summary>
            <fieldset id="lr-columns"><legend>本局栏目</legend><small>勾选后切换到跑团，只生成选中的栏目。</small><div id="lr-page-options"></div></fieldset>
            <fieldset id="lr-campaign" hidden><legend>跑团模块</legend><div id="lr-rules"></div></fieldset>
          </details>
          <details class="lr-drawer lr-group" name="larre-settings" id="lr-house-rules"><summary>规则与方案<small>难度、成功率、约定</small></summary>
            <fieldset><legend>跨卡方案</legend>
              <label>选择方案（选中即套用）<select id="lr-schemes"></select></label>
              <div class="lr-rule-actions">
                <button type="button" class="lr-btn" id="lr-scheme-apply">重新套用</button>
                <button type="button" class="lr-btn" id="lr-scheme-default">设为新聊天默认</button>
              </div>
              <details class="lr-list" id="lr-library"><summary>保存与管理方案</summary>
                <label>方案名<input id="lr-scheme-name" type="text" maxlength="32" placeholder="例如 轻松日常"></label>
                <div class="lr-rule-actions">
                  <button type="button" class="lr-btn" id="lr-scheme-new">另存为方案</button>
                  <button type="button" class="lr-btn" id="lr-scheme-update">更新所选</button>
                  <button type="button" class="lr-btn" id="lr-scheme-delete">删除所选</button>
                </div>
                <small>一起保存 d100、d20、通用 RPG 规则、本局约定和事件、反应权重。修改只自动保存到本局，点「更新所选」才覆盖方案。</small>
              </details>
              <span role="status" id="lr-scheme-status"></span>
            </fieldset>
            <fieldset><legend>判定规则</legend>
              <details class="lr-list"><summary>经典 d100</summary>
              <label>很容易到极难的成功率（%）<input id="lr-odds" type="text" required></label>
              <small>五档从高到低，填 1 到 99，用空格隔开。客观不可能固定为 0。</small>
              <label>d100 临场修正幅度（百分点）<input id="lr-situational" type="number" min="0" max="35" step="1" required></label>
              <small>有利时加，不利时减。默认 15，可填 0 到 35。</small>
              </details>
              <details class="lr-list"><summary>跑团 d20</summary>
              <label>很容易到极难的基础难度<input id="lr-dc" type="text" required></label>
              <small>五档从低到高，填 1 到 80，用空格隔开。</small>
              <label>d20 普通行动难度修正<input id="lr-difficulty" type="number" min="-10" max="10" step="1" required></label>
              <small>负数更容易，正数更难。默认 0，可填 −10 到 10。</small>
              <label>d20 对抗平手<select id="lr-tie"><option value="defender">防守方胜</option><option value="actor">行动方胜</option></select></label>
              <label>自然骰面<select id="lr-natural"><option value="auto">20 必成，1 必败</option><option value="total">一律按总值</option></select></label>
              </details>
              <details class="lr-list"><summary>通用 RPG 规则</summary>
                <small>可直接改写内置规则。通用条目每楼生效，分类条目按启用范围和本楼内容选用。留空恢复该条默认值。</small>
                <label>选择条目<select id="lr-guidance-key"></select></label>
                <label>判定规则<textarea id="lr-guidance" rows="4" maxlength="240"></textarea></label>
                <button type="button" class="lr-btn" id="lr-guidance-reset">还原本条</button>
              </details>
              <label>本局约定（两种玩法通用）<textarea id="lr-rule-note" rows="2" maxlength="600" placeholder="熟人日常请求免检，涉及重大利益时再判。"></textarea></label>
              <small>数值由本机计算，文字指导模型。从下一楼或手动重掷起生效。</small>
              <div class="lr-rule-actions"><button type="button" class="lr-btn" id="lr-house-save">保存规则</button>
                <button type="button" class="lr-btn" id="lr-house-reset">还原本局规则</button></div>
              <span role="status" id="lr-rule-status"></span>
            </fieldset>
          </details>
          <details class="lr-drawer lr-group" name="larre-settings" id="lr-weights"><summary>事件与反应<small>预设、权重</small></summary>
            <div class="lr-presets"><label for="lr-preset">本聊天预设</label><select id="lr-preset"><option value="balanced">公平中立</option><option value="slice">生活日常</option><option value="dynamic">变化较多</option><option value="custom">自定义</option></select></div>
            <p class="lr-help">权重自动保存到本局。下一楼或手动重掷时生效。</p>
            <details class="lr-list"><summary>事件走向</summary><div id="lr-events-rows" class="lr-rows"></div><button id="lr-add-events" class="lr-btn" type="button">添加事件</button></details>
            <details class="lr-list"><summary>NPC 反应</summary><div id="lr-reactions-rows" class="lr-rows"></div><button id="lr-add-reactions" class="lr-btn" type="button">添加反应</button></details>
          </details>
          <footer class="lr-foot">
            <small>借鉴名单 · <a href="https://github.com/khangdh0202/SillyTavern-DiceWeaver" target="_blank" rel="noopener noreferrer">DiceWeaver</a>、<a href="https://github.com/brucestarkallen/SillyTavern-Arbiter-Fight-and-Battle" target="_blank" rel="noopener noreferrer">SillyTavern Arbiter</a></small>
            <small class="lr-signature">winmiu</small>
          </footer>
          </details>
        </div>
      </details>`;

    entry = createFloatingEntry(root, updateScope, floorBusy);
    root.closest('#lr-settings-dialog').querySelector('#lr-theme').addEventListener('click',()=>{
        const cfg=initSettings();
        cfg.theme=cfg.theme==='night'?'day':'night';
        syncTheme();
        persist();
    });
    entry.ballToggle.addEventListener('change',()=>{
        initSettings().showFloatingBall = entry.ballToggle.checked;
        persist(); updateScope();
    });
    terminal = setupTerminal(root, context, chatKey, ()=>selectedPages(chatKey() ? profileFor(initSettings()) : null),
        ()=>chatKey() ? profileFor(initSettings()) : null,()=>renderCampaign?.());
    watchTables(()=>terminal?.invalidate(true));
    renderCampaign=setupCampaignPanel(root,{ctx:context,profile:()=>chatKey()?profileFor(initSettings()):null,
        settings:initSettings,refreshWeights:renderRows,refreshRules:terminal.refresh,
        refreshTerminal:terminal.refresh,
        turn:()=>currentFloor(context(),initSettings(),chatKey(),false).owner?.[FLOOR_FIELD],
        save:persistRules,changed:()=>{judgeJob?.abort();finishPending();clearInjection();updateScope();},enabled:isEnabledHere,busy:floorBusy,showLog:renderRunLog});
    root.querySelector('#lr-dice-limit').addEventListener('change', e => {
        const cfg = initSettings();
        cfg.diceLimit = e.target.value === '' ? cfg.diceLimit : diceLimit(e.target.value);
        e.target.value = cfg.diceLimit;
        showLimit();
        persist();
    });
    root.querySelector('#lr-reroll').addEventListener('click', rerollFloor);
    const settings=root.querySelector('.lr-settings');
    const groups=[...settings.querySelectorAll('.lr-group')];
    for(const section of [settings,...groups])section.addEventListener('toggle',()=>{
        if(!section.open)return;
        if(section!==settings)for(const other of groups)if(other!==section)other.open=false;
        if(section.id==='lr-connection')renderJudgeControls();
        requestAnimationFrame(()=>{
            if(!section.open)return;
            // A quick focus change may already have positioned the field above the keyboard.
            if(section.contains(document.activeElement) && document.activeElement.matches('input,textarea,select'))return;
            const offset=section.getBoundingClientRect().top-root.getBoundingClientRect().top;
            if(offset<0 || offset+Math.min(section.offsetHeight,root.clientHeight)>root.clientHeight)
                root.scrollTop+=offset-4;
        });
    });
    function refreshConnection(){
        persist();
        renderJudgeControls();
        showMode();
        requestAnimationFrame(()=>{
            const select=root.querySelector('#lr-judge-profile');
            if(!select.offsetHeight)return;
            const bottom=select.getBoundingClientRect().bottom-root.getBoundingClientRect().bottom;
            if(bottom>0)root.scrollTop+=bottom+8;
        });
    }
    root.querySelector('#lr-judge-on').addEventListener('change', e => {
        const cfg = initSettings();
        if (chatKey() && profileFor(cfg).rpgMode === 'plus') profileFor(cfg).rpgJudge = e.target.checked;
        else cfg.judgeEnabled = e.target.checked;
        if (!e.target.checked) judgeJob?.abort('judge-off');
        refreshConnection();
    });
    root.querySelector('#lr-judge-profile').addEventListener('change', e => {
        judgeJob?.abort();
        const cfg = initSettings(), value = e.target.value;
        cfg.judgeRoute = value.startsWith('profile:') ? 'profile' : value;
        if (cfg.judgeRoute === 'profile') cfg.judgeProfileId = value.slice(8);
        refreshConnection();
    });
    for (const [id, field] of [['#lr-judge-address','judgeAddress'],['#lr-judge-model','judgeModel']]) {
        root.querySelector(id).addEventListener('change', e => {
            if (initSettings().judgeRoute === 'custom') judgeJob?.abort();
            initSettings()[field] = e.target.value.trim();
            if (field === 'judgeAddress') root.querySelector('#lr-judge-key').value = '';
            root.querySelector('#lr-key-status').textContent = '';
            persist(); renderJudgeControls();
        });
    }
    root.querySelector('#lr-judge-key').addEventListener('change', e => {
        const status = root.querySelector('#lr-key-status');
        try {
            if (initSettings().judgeRoute === 'custom') judgeJob?.abort();
            customKey(context(),normalizeAddress(initSettings().judgeAddress),e.target.value.trim());
            status.textContent = e.target.value.trim() ? '当前标签页已保存。' : '已清除。';
        } catch { status.textContent = '请先填写有效的接口地址，再输入密钥。'; e.target.value = ''; }
    });
    entry.toggle.addEventListener('change', e => {
        const cfg = initSettings(), key = chatKey();
        if (!cfg || !key) return;
        cfg.enabledChats[key] = e.target.checked;
        if (!e.target.checked) { judgeJob?.abort(); finishPending(); clearInjection(); }
        persist(); updateScope();
    });
    root.querySelector('#lr-preset').addEventListener('change', e => applyPreset(e.target.value));
    root.querySelector('#lr-add-events').addEventListener('click', () => addRow('events'));
    root.querySelector('#lr-add-reactions').addEventListener('click', () => addRow('reactions'));
    renderRows(); updateScope();
}

function init() {
    if (!extensionActive || !document.body || !initSettings()) return;
    if (!root) buildUI();
    updateScope();
}

export function onActivate() {
    const ctx = context();
    if (activationRegistered || !ctx?.eventSource?.on) return;
    activationRegistered = true;
    const types = ctx.eventTypes || ctx.event_types || {};
    const macro = () => types.GENERATE_AFTER_DATA && isEnabledHere() && (delivery || preparingKey === chatKey()) ? presetSlot : '';
    if (typeof ctx.registerMacro === 'function') ctx.registerMacro('larre', macro, '在此处放入本楼 larre 裁定。');
    else ctx.macros?.register?.('larre', {description:'在此处放入本楼 larre 裁定。', handler:macro});
    if (types.GENERATION_STARTED) ctx.eventSource.on(types.GENERATION_STARTED, (type, _options, dryRun) => {
        if (dryRun) return;
        if (Object.hasOwn(generationNames, type)) preparingKey = chatKey();
        else if (delivery) delivery.interleaved = true;
    });
    const openSettings = () => {
        if (extensionActive) { init(); entry?.open(); }
        return '';
    };
    if (ctx.SlashCommandParser?.addCommandObject && ctx.SlashCommand?.fromProps) {
        ctx.SlashCommandParser.addCommandObject(ctx.SlashCommand.fromProps({
            name:'larre', callback:openSettings, helpString:'打开 larre 面板，可恢复悬浮窗。',
        }));
    } else if (ctx.registerSlashCommand) {
        ctx.registerSlashCommand('larre', openSettings, [], '打开 larre 设置', true, true);
    }
    if (types.GENERATE_AFTER_DATA) ctx.eventSource.on(types.GENERATE_AFTER_DATA, afterData);
    if (types.CHAT_COMPLETION_SETTINGS_READY) ctx.eventSource.on(types.CHAT_COMPLETION_SETTINGS_READY, checkOutgoing);
    let syncId=0;
    function syncAfterWrite(){
        const ctx=context(),last=ctx?.chat?.at(-1),key=chatKey(),serial=++syncId;
        if(!key || !last || !isEnabledHere() || !root?.querySelector('.lr-shell')?.open)return;
        const swipe=last.swipe_id;
        let previous=snapshotFor(ctx);
        const signature=source=>{try{return JSON.stringify(source.data);}catch{return source.data;}};
        let fingerprint=signature(previous);
        for(const ms of [250,1200,4000,12000])setTimeout(()=>{
            if(serial!==syncId || !extensionActive || chatKey()!==key || !root?.querySelector('.lr-shell')?.open)return;
            const live=context();
            if(live?.chat?.at(-1)!==last || last.swipe_id!==swipe)return;
            const next=snapshotFor(live),hash=signature(next);
            if(hash===fingerprint && previous.index===next.index)return;
            previous=next;fingerprint=hash;
            renderCampaign?.();
        },ms);
    }
    for(const event of new Set(['mag_variable_update_ended','mag_before_message_update'])){
        ctx.eventSource.on(event,()=>{if(extensionActive && root?.querySelector('.lr-shell')?.open){renderCampaign?.();syncAfterWrite();}});
    }
    if (types.MESSAGE_RECEIVED) ctx.eventSource.on(types.MESSAGE_RECEIVED, (id,type)=>{
        receiveVerdict(id,type);
        if (extensionActive && !['quiet','impersonate'].includes(type)){terminal?.invalidate();syncAfterWrite();}
    });
    if (types.WORLDINFO_UPDATED) ctx.eventSource.on(types.WORLDINFO_UPDATED,()=>{
        if (extensionActive) terminal?.invalidate(true);
    });
    if (types.GENERATION_ENDED) ctx.eventSource.on(types.GENERATION_ENDED, generationEnded);
    if (types.GENERATION_STOPPED) ctx.eventSource.on(types.GENERATION_STOPPED, () => {
        judgeJob?.abort();
        pendingVerdict?.log('生成已停止，本楼保留当前骰点。'+(pendingVerdict?.report?.mode==='plus' && !pendingVerdict.turn.rpgTrait?.result?
            '未收到性格回执。':''), 'notice');
        const pending=pendingVerdict,live=context(),player=live?.chat?.at(-1);
        markTraitStage(pending,'stopped');
        if(pending?.report.mode==='plus' && pending.key===chatKey() && player?.is_user &&
            player.extra?.[FLOOR_FIELD]===pending.turn && pending.report.text===stringHash(String(player.mes??''))){
            Promise.resolve(live.saveChat?.()).catch(()=>pending.log('本楼进度未保存到磁盘。','error'));
        }
        finishPending(); clearInjection();
        renderCampaign?.();
    });
    if (types.CHAT_CHANGED) ctx.eventSource.on(types.CHAT_CHANGED,chatChanged);
    if (types.CHAT_CREATED) ctx.eventSource.on(types.CHAT_CREATED,chatChanged);
    for (const type of [types.MESSAGE_SWIPED,types.MESSAGE_DELETED,types.MESSAGE_EDITED,types.MESSAGE_SENT].filter(Boolean)) {
        ctx.eventSource.on(type,()=>renderCampaign?.());
    }
    // A normal save emits SETTINGS_UPDATED. Replacing live inputs here cancels mobile IME.
    if (types.SETTINGS_UPDATED) ctx.eventSource.on(types.SETTINGS_UPDATED,() => {
        if(context()?.extensionSettings?.[MODULE_KEY]===normalizedReference && root)return;
        init();renderRows();
    });
    if (types.APP_READY) ctx.eventSource.on(types.APP_READY,init);
    if (document.readyState !== 'loading') init();
    else document.addEventListener('DOMContentLoaded', init, {once:true});
}
export function onEnable() { extensionActive = true; onActivate(); init(); }
export function onDisable() {
    extensionActive = false;
    entry?.close();
    judgeJob?.abort(); finishPending(); clearInjection(); updateScope();
}

if (typeof document !== 'undefined') {
    const modulePath = import.meta.url.split(/[?#]/)[0];
    const installed = new URL(modulePath).pathname.match(/\/scripts\/extensions\/(third-party\/[^/]+)\/[^/]+$/);
    const scriptLoaded = Array.from(document.scripts).some(script => script.src.split(/[?#]/)[0] === modulePath);
    if (scriptLoaded || installed) {
        // A direct module import has no corresponding script element. Respect the host's disable list.
        const start = () => {
            if (!extensionActive || (installed && context()?.extensionSettings?.disabledExtensions?.includes(decodeURIComponent(installed[1])))) return;
            onActivate();
        };
        start();
        if (!activationRegistered && document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once:true});
        if (!activationRegistered && document.readyState !== 'complete') globalThis.addEventListener('load', start, {once:true});
    }
}
