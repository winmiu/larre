import {effectBoundary} from './world-boundary.js';
import {visibleBody} from './negotiation.js';

// These are kinds of commitments, not prices for them. No unit, currency,
// faction or setting is assumed. Do not confuse opening demands with consent.
const terms=[
    /赔款|赔偿|补偿|违约金|赔付|罚款/,
    /分成|分红|抽成|利润|纯利|收益权|提成|长供|长期供/,
    /认责|认罪|认错|担责|全责|承担.{0,4}责任|免责|赔罪|道歉|不得.{0,8}追究.{0,8}责任/,
    /让价|降价|减免|折扣|打折|让利|减价|涨价|价格让步/,
    /质押|抵押|担保|人质|保证金/,
    /交出|割让|转让|让渡|移交|归还|交付|出让/,
    /停战|停火|撤军|撤兵|退兵|议和/,
    /放人|释放|赦免|撤诉|撤案/,
    /结盟|援助|增援|出兵|合作|联姻/,
    /签约权|授权|特许|通行权|开放.{0,5}权/,
    /延长|宽限|延期|展期/,
];
const blanket=/照单全收|全盘接受|全(?:都|部|数)(?:同意|答应|接受|照办|满足)|(?:接受|答应|同意|履行|满足)(?:了|其|对方|他|她|的|提出){0,5}(?:一切|全部|所有|每一)(?:要求|条件|条款|请求)|无条件(?:同意|接受|答应|签|让步|服从)|永(?:久|远)效忠|唯命是从/;
const signed=/签下|签了|签字|签约|签署|签订|落笔|盖章|成交|同意|答应|接受|应允|承诺|达成协议|谈妥|让步|妥协|已生效/;
const unconfirmed=/拒绝|驳回|否决|并未|没有|未能|不同意|未同意|不答应|不接受|不肯|不签|不再|撤销|作废|取消|尚未|暂缓|待定|未获|待批|拒签|未签|没签|不予|未成交|谈崩|谈不拢|签约失败|谈判失败/;
const proposed=/提出|要求|索要|打算|计划|准备|提议|声称|假如|如果|能否|是否|考虑|试探|开价|要价|清单|草案|提案|待商议/;
const weak=/全部|附加|无条件|永久|终身|全权|独占|垄断|无限期|一切损失|全部责任|全责/;
const bundled=t=>blanket.test(t)||terms.filter(re=>re.test(t)).length>1||
    /(?:签下|同意|答应|承诺|接受).{1,30}(?:并且|外加|另外|同时|还要|以及|再加|并另|还得).{1,30}/.test(t);
const delegation=/(?:代替|代表|替|保证|确保)[^，。]{0,14}(?:第三方|他人|议会|委员会|其他人|公会|盟友|上级)[^，。]{0,12}(?:授权|批准|签|同意|放行|服从|执行|出兵|答应)/;
const offerOnly=t=>unconfirmed.test(t) || proposed.test(t)&&!signed.test(t)&&!blanket.test(t);
const tooMany='一次谈判只落实一项让步，不合并附带条件';

export function guardTerms(scene,rolls){
    const pair=scene?.cases.find(p=>p.negotiation);
    const win=rolls.find(r=>r.negotiation && r.success);
    let used=false;
    return e=>{
        const denied=effectBoundary(scene,e,rolls);
        if(!pair || !e.value || e.op==='remove')return denied;
        const text=[e.name,e.value].filter(v=>typeof v==='string').join(' ');
        const owner=scene.players.has(e.who)?'玩家':e.who;
        const linked=[pair.actor,pair.other].some(n=>n===owner || text.includes(n));
        const related=linked || signed.test(text) || blanket.test(text) || /谈判|条款|合同|协议|交涉/.test(text+String(e.reason??''));
        if(!related)return denied;
        if(offerOnly(text) && !/[，,；;。](?:仍|另|但|却|同时|并)?.{0,8}(?:同意|签署|接受|承诺|答应)/.test(text))return denied;
        if(delegation.test(text))return '双方不能替第三方授权';
        if(bundled(text))return tooMany;
        if(!signed.test(text) && !terms.some(re=>re.test(text)))return denied;
        if(!win || pair.pending)return '谈判未成或尚未发生，不预记让步';
        if(weak.test(text))return '单次让步不足以确认无限责任或永久授权';
        if(denied && !(denied.startsWith('本次仅判能否争取谈判') && !/服从|臣服|效忠|听命|屈服|归顺|从属|隶属/.test(text)))return denied;
        if(used)return tooMany;
        used=true;
        return '';
    };
}

// The reader keeps their prose. A warning does not create facts, charge a die,
// or modify the signed result on a regenerated reply.
export function reviewBargain(rolls,body){
    const r=rolls?.find(r=>r.negotiation);
    if(!r || !body)return '';
    const text=visibleBody(body);
    let accepted=0;
    const obligations=new Set();
    for(const line of text.split(/[。！？；\n]/)){
        if(!line || /[“”「」"]/.test(line) || unconfirmed.test(line))continue;
        if(/(?:须|需|应当|必须|不得|约定|支付|承担|条款)/.test(line))
            for(const kind of terms)if(kind.test(line))obligations.add(kind);
        if(!signed.test(line) && !blanket.test(line))continue;
        if(![r.who,r.other].some(n=>line.includes(n)) && !/协议|条款|合同|签下|签署|签字|成交|谈判/.test(line))continue;
        if(delegation.test(line))return '正文疑似替第三方承诺，授权仍需核实';
        if(!r.success && /签下|签署|盖章|成交|谈妥|达成协议/.test(line))return '正文疑似已成交，本机谈判结果仍为失败';
        if(r.success && (bundled(line) || terms.some(re=>re.test(line)) && ++accepted>1 ||
            obligations.size>1 && /签下|签了|签署|盖章|成交|谈妥|达成协议/.test(line)))
            return '正文疑似一次接受多项条件，只确认一项有限让步';
    }
    return '';
}
