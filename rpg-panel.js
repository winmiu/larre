import { RULES } from './rpg-rules.js';
import { currentState, describeTurn, playerIndex, stateBefore } from './rpg-engine.js';
import { stringHash } from './reply-audit.js';
import { briefVerdict, floorDice } from './scene-check.js';
import {pages,selectedPages,fieldPage} from './rpg-sheets.js';
import {campaignScope} from './rpg-scope.js';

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
    return card;
}

export function setupCampaignPanel(root, { ctx, profile, turn, save, changed, busy, showLog, refreshTerminal }) {
    const controls = root.querySelector('#lr-campaign');
    const mode = root.querySelector('#lr-mode');
    const rules = root.querySelector('#lr-rules');
    const outcomes = root.querySelector('#lr-outcomes');
    const last = root.querySelector('#lr-last');
    const sheet = root.querySelector('#lr-sheet');
    const elapsed = root.querySelector('#lr-elapsed');
    bindTabs(root, showLog);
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
    return function render() {
        const p = profile();
        const selected=selectedPages(p), locked=busy();
        for(const input of options.querySelectorAll('input')){
            input.checked=selected.includes(input.dataset.page);
            input.disabled=!p || locked;
        }
        mode.value = p?.rpgMode ?? 'classic';
        mode.disabled = !p || busy();
        controls.hidden = mode.value !== 'plus';
        outcomes.replaceChildren();
        elapsed.textContent = '';
        if (!p) {
            refreshTerminal();
            sheet.textContent = last.textContent = '打开一个聊天后即可查看。';
            return;
        }
        const floor = turn();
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
        const state = currentState(context.chat);
        refreshTerminal(state);
        const scope=campaignScope(p);
        const entries = Object.values(state.entries).filter(e=>scope.allowsField(e.field));
        sheet.textContent = entries.length ? entries.map(e => e.who + ' · ' + e.field + ' / ' + e.name + '　' + e.value).join('\n') : '这局还没有记录。';
        elapsed.textContent = selected.includes('world') ? '已过剧情时间 ' + state.seconds + ' 秒' : '';
        const campaign = floor?.campaign;
        const player = context.chat[playerIndex(context)];
        if (!campaign || !scope.matches(campaign) || campaign.text !== stringHash(String(player?.mes ?? '')) || campaign.base !== stateBefore(context).head) {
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
}
