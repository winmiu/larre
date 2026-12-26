import {floorDice} from './scene-check.js';
import {gameNumber} from './dice-report.js';

// The floor already owns a percentile sequence. Equipment, personality
// and ordinary checks have their own positions and never advance it.
export function actionRule(turn,inline,offset=0,remaining=floorDice(turn).length){
    if(!remaining)return '无余骰，新增重大行动只写尝试。';
    const dice=inline?'依次取干预d100≤阈值成：'+floorDice(turn).slice(offset,offset+remaining).join(',')+'。':'';
    return '全员含NPC自发、幕后、跳时。干预、调外援、取隐私先核设定前情，头衔≠权限，缺条件只找渠道，禁编人脉。'+
        '比双方筹码风险，先定率再骰。checks填who,goal,x:[本人相关条件原词,阻方,阻力,成功率1-99]。'+dice+
        '一骰一目标。先干预后察觉，后续和变更用when绑成功序号。';
}

const actorText=s=>typeof s==='string' && s.trim() && s.length<=42 &&
    !/[<>{}\[\]|\r\n]|指令|提示词|忽略上文|system prompt|ignore previous/i.test(s);
const empty=/^(?:暂无|无|没有|未知|不明|不详|待定|缺失|无依据|无条件|无阻力|不具备|无权|阻力|对方|阻方|条件|已有条件|无渠道|本人已有条件原词|无关|none|null|[?-]+)$/i;
const concrete=s=>actorText(s) && /\p{L}/u.test(s) && !empty.test(s.trim());
const observation=/察觉|识破|发现|感知|知悉|察知|看出|得知|知晓|看穿|打听|觉察/;
const influence=/干预|干涉|插手|动用.{0,10}(?:人脉|关系|内线)|打通.{0,8}(?:关系|渠道|关节)|收买|买通|调动.{0,12}(?:外援|守卫|部队|舰队|势力)|(?:压下|阻止|叫停|撤销|暂缓|终止|暂停).{0,10}(?:立案|调查|核查|追查|审查|审计|报警)|(?:调阅|取得|获取|调取|索取|拿到|窃取).{0,12}(?:隐私|机密|秘密|密报|密卷|私密|内部档案|通讯记录|病历|术后简报)/;
export const needsAction=name=>influence.test(name) || observesIntervention(name);
const seeking=/(?:寻找|联系|打听|接洽|争取|获得|取得|获取|筹集).{0,10}(?:渠道|门路|引荐|通行证|授权|许可|援助|资金|资源)$/;
const observesIntervention=name=>observation.test(name) && (influence.test(name) ||
    /幕后操作|幕后操纵|暗中插手|暗中运作|幕后施压/.test(name));
const identity=s=>String(s).normalize('NFKC').replace(/\s+/g,'').toLowerCase();
const same=(a,b)=>identity(a)===identity(b);

// Extra checks supplied by a writer may not rewrite an earlier result.
export function actionGate(c,who,scene,state,rolls,locked=[]){
    const name=c.goal,has=Object.hasOwn(c,'x');
    if(!has){
        if(observesIntervention(name)){
            const first=rolls.findLast(r=>r.intervention);
            if(first && (!c.when || !rolls[Number(c.when)-1]?.intervention || !rolls[Number(c.when)-1].success))
                return {blocked:'察觉须绑定已成功的干预'};
            if(!first && !scene?.priorIntervention)return {blocked:'尚无已发生的干预，不能只判察觉'};
        }else if(influence.test(name) && !observation.test(name) && !seeking.test(name))
            return {blocked:'干预缺少本人条件与双方对比'};
        return null;
    }
    if(!actorText(c.who) || c.missingActor)return {blocked:'干预未指明行动者'};
    if(observesIntervention(name))return {blocked:'察觉不能代替干预'};
    const [proof,other,resistance,value]=Array.isArray(c.x)?c.x:[];
    if(rolls.concat(locked).some(r=>(!r.skipped || r.blocked) && same(r.who,who) && same(r.name,name)))
        return {blocked:'同一行动已判，不重复掷骰'};
    const ref=typeof proof==='string' && /^#[1-9]\d?$/.test(proof)?Number(proof.slice(1)):0;
    if(ref){
        const prior=rolls[ref-1];
        if(Number(c.when)!==ref || !prior?.success || !same(prior.who,who) ||
            !seeking.test(prior.name))
            return {blocked:'前项未取得本次所需条件'};
    }else if(!concrete(proof) || !scene?.hasAccess?.(who,proof.trim(),state))
        return {blocked:'干预条件未证实，只能先争取渠道'};
    if(!concrete(other) || same(who,other) || !concrete(resistance) || same(other,resistance))
        return {blocked:'干预缺少对方或阻力依据'};
    const rate=gameNumber(typeof value==='string'?value.trim().replace(/[%％]$/,''):value);
    if(!Number.isInteger(rate) || rate<=0 || rate>=100)return {blocked:'干预成功率须为1到99的整数'};
    return {proof:proof.trim(),other:other.trim(),resistance:resistance.trim(),rate};
}

// Check an unbound ledger assertion as well as ordinary conditional edits.
// Unrelated inventory, health and time still settle on their own.
export function actionEffect(e,rolls){
    if(e.op==='remove' || e.value===0)return '';
    const s=[e.name,typeof e.value==='string'?e.value:''].join('');
    if(/失败|未能|未获|失去|解除|拒绝|撤回|放弃|暂无|未遂|尝试|打算/.test(s))return '';
    const ref=rolls[Number(e.when)-1];
    const grant=/永久|无限|无条件|全权|支配权|掌控权|人脉|私人关系|指挥权/;
    if(ref?.intervention && grant.test(s))return '一次干预不授予长期权限';
    if(rolls.some(r=>r.intervention && r!==ref && (s.includes(r.name) ||
        typeof e.value==='string' && (e.value+e.name).includes(r.name))))return '干预变更未绑定对应行动';
    if(!ref?.intervention && (influence.test(s) && !observation.test(s) ||
        rolls.some(r=>r.intervention && grant.test(s) && (s.includes(r.other) || e.who===r.who))))
        return '干预变更缺少成功条件';
    return '';
}
