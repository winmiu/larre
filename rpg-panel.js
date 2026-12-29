import {setChoice,setChoices} from './choice.js';
import {recoverable,recoverFloor} from './recover.js';
import {visibleState} from './scene-data.js';
import {bindHouseRules} from './rule-manager.js';
import { RULES } from './rpg-rules.js';
import { describeTurn, playerIndex, stateBefore } from './rpg-engine.js';
import { stringHash } from './reply-audit.js';
import { auditText, briefVerdict, floorDice } from './scene-check.js';
import {pages,selectedPages,fieldPage} from './rpg-sheets.js';
import {campaignScope} from './rpg-scope.js';
import {dossierFor, queueDossier} from './rpg-dossier.js';
import {characterState,terminalRows} from './character-stats.js';
import {bindStats} from './character-editor.js';
import {conditionText} from './condition.js';
import {classicCounts, reportText, reportPoolText, rollCounts} from './dice-report.js';

function bindTabs(root, showLog) {
    const tabs = [...root.querySelectorAll('[role="tab"]')];
    function select(next) {
        for (const tab of tabs) {
            const active = tab === next;
            tab.setAttribute('aria-selected', String(active));
            tab.tabIndex = active ? 0 : -1;
            root.querySelector('#' + tab.getAttribute('aria-controls')).hidden = !active;
        }
        showLog();
    }
    tabs.forEach((tab, i) => {
        tab.addEventListener('click', () => select(tab));
        tab.addEventListener('keydown', event => {
            const index = {ArrowLeft:(i + tabs.length - 1) % tabs.length, ArrowRight:(i + 1) % tabs.length, Home:0, End:tabs.length - 1}[event.key];
            if (index === undefined) return;
            event.preventDefault();
            select(tabs[index]);
            tabs[index].focus();
        });
    });
}

function rollCard(roll) {
    const card = document.createElement('article');
    card.className = 'lr-roll';
    const title = document.createElement('strong');
    title.textContent = [roll.who, roll.name].filter(Boolean).join(' · ');
    const result = document.createElement('div');
    result.className = 'lr-result';
    const number = document.createElement('b');
    number.textContent = roll.total;
    const verdict = document.createElement('strong');
    verdict.textContent = roll.detail || (roll.success ? '成功' : '失败');
    const formula = document.createElement('small');
    formula.textContent = ['d' + roll.faces + ' · ' + roll.dice.join('、'),
        roll.dc == null ? '' : '难度 ' + roll.dc].filter(Boolean).join('　/　');
    result.append(number, verdict);
    card.append(title, result, formula);
    if(roll.applied) {
        const applied=document.createElement('small');
        applied.textContent='已计入 · '+roll.applied;
        card.append(applied);
    }
    if(roll.basis) {
        const basis=document.createElement('small');
        basis.textContent=roll.basis;
        card.append(basis);
    }
    return card;
}

export function floorReport(context, floor, mode, scope, generating) {
    if (!floor) return null;
    const reply=context.chat.at(-1);
    const text=stringHash(String(context.chat[playerIndex(context)]?.mes??''));
    const body=reply && !reply.is_user ? stringHash(String(reply.mes??'')) : null;
    const base=mode==='plus'?stateBefore(context).head:null;
    const fits=r=>r?.token===floor.token && r.text===text &&
        (mode==='classic' || (scope.matches(r) && r.base===base));
    const run=floor.diceReports?.[mode];
    const active=fits(run);
    if (generating && active && !run.body) return run;
    const swipe=reply?.swipe_info?.[reply.swipe_id??0];
    const saved=swipe?.extra?.larreDiceReports?.[mode] ?? reply?.extra?.larreDiceReports?.[mode];
    if (body && fits(saved) && saved.body===body) return saved;
    if (active && (!body || !run.body || run.body===body)) return run;
    if (mode==='classic') {
        const audit=(swipe?.extra??reply?.extra)?.larreDiceAudit;
        if (body && audit?.body===body && floor.verdict && audit.text===auditText(floor.verdict)) return {counts:classicCounts(floor.verdict)};
        return null;
    }
    const issue=floor.campaignIssue;
    if (body && issue?.body===body && issue.text===text && issue.base===base && scope.matches(issue)) return {reason:issue.reason};
    const campaign=floor.campaign;
    const receipt=(swipe?.extra??reply?.extra)?.larreCampaignReceipt;
    if(campaign && campaign.text===text && campaign.base===base && scope.matches(campaign) &&
        (!body || (receipt?.body===body && receipt.id===campaign.id))) {
        return {counts:campaign.counts??{...rollCounts(campaign.rolls,{}),used:null}};
    }
    return null;
}

export function bindDossier(root, {ctx, profile, save, changed, enabled, busy}) {
    const dossierBox = root.querySelector('#lr-dossier');
    const dossierNote = root.querySelector('#lr-dossier-note');
    const dossierButton = root.querySelector('#lr-dossier-start');
    const dossierStatus = root.querySelector('#lr-dossier-status');
    let lastProfile;
    dossierButton.addEventListener('click', () => {
        const p = profile(), context = ctx();
        if (!p || !enabled() || busy() || dossierFor(context,p) || !campaignScope(p).allowsField('属性')) return;
        queueDossier(context,p,dossierNote.value);
        p.rpgMode = 'plus';
        save();
        if (context.chatMetadata) {
            if (context.saveMetadataDebounced) context.saveMetadataDebounced();
            else Promise.resolve(context.saveChat?.()).catch(()=>globalThis.toastr?.warning?.('建档请求尚未保存到磁盘。','larre'));
        }
        changed();
    });
    return function renderDossier(p, locked) {
        const context = ctx();
        const dossier = p && dossierFor(context,p);
        if (p !== lastProfile) {
            dossierNote.value = '';
            dossierBox.open = false;
            lastProfile = p;
        }
        dossierBox.hidden = !p || !enabled() || dossier?.status === 'ready' || !campaignScope(p).allowsField('属性');
        const queued = dossier?.status === 'pending';
        dossierBox.querySelector('summary').textContent = queued ? '开局建档 · 等待主楼回复' : '开局建档';
        dossierNote.parentElement.hidden = dossierButton.hidden = queued;
        dossierButton.disabled = locked;
        dossierStatus.textContent = queued
            ? (dossier.issue || '已准备好。继续当前剧情，下一次发言后会随主楼建档。')
            : '按'+(context?.name1 ? '「'+context.name1+'」的' : '当前')+'玩家人设生成十项属性。已有剧情会接着进行。';
    };
}

export function setupCampaignPanel(root, handlers) {
    const {ctx, profile, turn, save, changed, busy, showLog, refreshTerminal} = handlers;
    const renderDossier = bindDossier(root,handlers);
    const renderStats = bindStats(root,handlers);
    const renderHouseRules = bindHouseRules(root,handlers);
    const controls = root.querySelector('#lr-campaign');
    const mode = root.querySelector('#lr-mode');
    setChoices(mode,'本局玩法',[['classic','经典公平骰 · d100'],['plus','larre 跑团 · d20']]);
    const rules = root.querySelector('#lr-rules');
    const outcomes = root.querySelector('#lr-outcomes');
    const last = root.querySelector('#lr-last');
    const recover=root.querySelector('#lr-recover'),status=root.querySelector('#lr-recover-status');
    recover.addEventListener('click',async()=>{
        if(busy() || recover.disabled)return;
        const context=ctx(),reply=context.chat.at(-1);
        recover.disabled=true;
        try{
            if(!context.saveChat)throw Error('酒馆未提供保存接口，未补记。');
            const contest=recoverable(context,turn(),profile())?.item.contest??'';
            if(contest!==recover.dataset.contest)throw Error('本楼记录发生变化，请重新核对。');
            recoverFloor(context,turn(),profile());
            try{await context.saveChat();}
            catch{throw Error('已在页面补记，但酒馆保存失败，请检查连接。');}
            if(ctx().chat.at(-1)!==reply)return;
            render();
            context.updateMessageBlock?.(context.chat.length-1,reply);
            if(ctx().chat.at(-1)===reply)status.textContent=contest?'仅补判谈判，未重掷，未补时间和物品。':'已按原记录补记，未重掷。';
        }catch(e){if(ctx().chat.at(-1)===reply)status.textContent=e instanceof SyntaxError?'原记录 JSON 不完整，未补记。':e.message;}
        finally{recover.disabled=false;}
    });
    const sheet = root.querySelector('#lr-sheet');
    const elapsed = root.querySelector('#lr-elapsed');
    const dice = root.querySelector('#lr-dice-summary'), diceTypes=root.querySelector('#lr-dice-types');
    bindTabs(root,showLog);
    const options=root.querySelector('#lr-page-options');
    for(const [id,title] of pages){
        const label=document.createElement('label'), input=document.createElement('input');
        input.type='checkbox'; input.dataset.page=id;
        label.append(input,document.createTextNode(title)); options.append(label);
        input.addEventListener('change',()=>{
            const p=profile();
            if(!p || busy())return;
            p.rpgMode="plus";
            p.rpgPages=Array.from(options.querySelectorAll('input:checked'),box=>box.dataset.page);
            save(); changed();
        });
    }
    for (const rule of RULES) {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.dataset.rule = rule.id;
        label.append(input, document.createTextNode(rule.label));
        rules.append(label);
        input.addEventListener('change', () => {
            const p = profile();
            if (!p) return;
            p.rpgFlags ??= {};
            p.rpgFlags[rule.id] = input.checked;
            save();
            changed();
        });
    }
    mode.addEventListener('change', () => {
        const p = profile();
        if (!p) return;
        p.rpgMode = mode.value;
        save();
        changed();
    });
    function render() {
        const p = profile();
        const selected=selectedPages(p), locked=busy();
        root.querySelector('#lr-recover').hidden=true;
        root.querySelector('#lr-recover-status').textContent='';
        renderDossier(p,locked);
        renderStats(p,locked);
        renderHouseRules(p,locked);
        for(const input of options.querySelectorAll('input')){
            input.checked=selected.includes(input.dataset.page);
            input.disabled=!p || locked;
        }
        setChoice(mode,p?.rpgMode ?? 'classic');
        mode.disabled = !p || busy();
        controls.hidden = mode.value !== 'plus';
        outcomes.replaceChildren();
        elapsed.textContent = '';
        if (!p) {
            refreshTerminal();
            dice.textContent = sheet.textContent = last.textContent = '打开一个聊天后即可查看。';
            diceTypes.hidden=true;
            return;
        }
        const floor = turn();
        const report=floorReport(ctx(),floor,mode.value,campaignScope(p),locked);
        dice.textContent=reportText(report);
        const breakdown=reportPoolText(report);
        diceTypes.querySelector('div').textContent=breakdown;
        diceTypes.hidden=!breakdown;
        if (controls.hidden) {
            refreshTerminal();
            last.textContent = Array.isArray(floor?.verdict) && floor.verdict.length
                ? floor.verdict.map(briefVerdict).join('\n')
                : floor?.die ? '本楼备骰 · d100　' + floorDice(floor).join('、') : '本楼还没有掷骰。';
            sheet.textContent = '经典公平骰的记录可在「运行日志」查看。切换到 larre 玩法后，这里会记录剧情变化。';
            return;
        }
        for (const rule of RULES) {
            const input = rules.querySelector('[data-rule="' + rule.id + '"]');
            input.parentElement.hidden=!rule.fields.some(field=>selected.includes(fieldPage(field)));
            input.checked = p.rpgFlags?.[rule.id] ?? !rule.optional;
            input.disabled = busy();
        }
        const context = ctx();
        const state = visibleState(context,characterState(context,p));
        refreshTerminal(state);
        const scope=campaignScope(p);
        const entries = terminalRows(state).current.filter(e=>scope.allowsField(e.field));
        sheet.textContent=pages.map(([id,title])=>{
            const lines=entries.filter(e=>fieldPage(e.field)===id).map(e=>e.who+' · '+(e.name===e.field?'':e.field+' / ')+e.name+'　'+conditionText(e));
            return lines.length?'【'+title+'】\n'+lines.join('\n'):'';
        }).filter(Boolean).join('\n\n')||'这局还没有记录。';
        elapsed.textContent = selected.includes('world') ? '已过剧情时间 ' + state.seconds + ' 秒' : '';
        const campaign = floor?.campaign;
        const player = context.chat[playerIndex(context)];
        if(report?.reason) {
            const repair=!locked && recoverable(context,floor,p);
            recover.hidden=!repair;
            recover.dataset.contest=repair?.item?.contest??'';
            recover.textContent=repair?.item?.contest?'仅补判谈判':'按原记录补记本楼';
            outcomes.replaceChildren(...(report.rolls??[]).map(rollCard));
            last.textContent=repair?.item?.contest?'旧版回执已丢失。仅按首项复算，'+repair.item.contest+'。确认是本楼首项再补判，不补其他变化。':
                '本楼未记账 · '+report.reason+'。'+(recover.hidden?'用骰情况见「骰子统计」。':'已保留本楼回执，可按原骰序尝试补记。');
            return;
        }
        if (!campaign || !report || !scope.matches(campaign) || campaign.text !== stringHash(String(player?.mes ?? '')) || campaign.base !== stateBefore(context).head) {
            const issue = floor?.campaignIssue, reply = context.chat.at(-1);
            last.textContent = issue && scope.matches(issue) && !reply?.is_user && issue.body === stringHash(String(reply?.mes ?? '')) &&
                issue.text === stringHash(String(player?.mes ?? '')) && issue.base === stateBefore(context).head
                ? '本楼未记账 · ' + issue.reason + '。可手动重新生成。' : '本楼尚未结算。';
            return;
        }
        const checks = campaign.rolls.filter(roll => !roll.skipped);
        outcomes.replaceChildren(...checks.map(rollCard));
        const skipped = campaign.rolls.filter(roll => roll.skipped);
        last.textContent = !checks.length || skipped.length || campaign.changes.length || campaign.notes.length
            ? describeTurn({ ...campaign, rolls:skipped }) : '';
    };
    return render;
}
