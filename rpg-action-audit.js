import {visibleBody} from './negotiation.js';

// A warning is not a settlement. Look only for a narrated, completed act,
// never grant the narrator a retroactive roll or change any branch data.
const outcomes=[
    [/保密令.{0,12}(?:压了?下去|压下|叫停|摆平)|(?:撤销|终止|叫停|压下|压住|驳回|取消|中止)了?(?:对.{1,16}的|这次|这项|全部|所有|相关)?(?:立案|追查|调查|审查|核查|审计|指控)|(?:调查|审查|追查|审计).{0,16}被.{0,12}(?:撤销|终止|叫停|压下|压了下去)/,
        /撤案|压下|压住|摆平|保密令|阻止.{0,6}(?:报案|报警|立案)|(?:叫停|阻止|撤销|取消|终止|干预|阻挠|中止|驳回).{0,20}(?:调查|立案|审查|追查|核查|指控|审计)/],
    [/(?:动用|利用|凭借|靠着|通过|托了).{0,16}(?:私人关系|门路|人脉|内线|关系网|后台|人情).{0,20}(?:铺平|打通|打点好|办妥|搞定|摆平|破例|放行|拿下|获批)|(?:已经|成功|暗中|私下|早就|便|就|终于)(?:买通|收买|打通)了?.{1,12}(?:守卫|门卫|守军|官员|内线|关节|门路|关系)/,
        /疏通|打通|买通|收买|打点|铺平|摆平|动用.{0,8}(?:人脉|关系)|争取.{0,8}(?:破例|协助|通融)/],
    [/(?:让|迫使|调动|指使|说服|逼得|授意|动用|命令).{1,16}(?:(?:封锁|查封|冻结|扣押|接管|断供|封停|解冻|撤军|撤诉|撤案|篡改)了|(?:交出|移交|销毁)了.{0,10}(?:证据|证物|密钥|权限|档案|控制权|指挥权))|(?:让|调动|派出|动用|指使).{1,16}(?:封锁|包围|接管)(?:全城|整个|全港|所有|全部)/,
        /封锁|查封|冻结|扣押|接管|断供|封停|解冻|放行|撤军|交出|移交|撤诉|撤案|销毁|篡改|包围/],
    [/(?:调取|调阅|拿到|窃取|盗取|套取|获取|取得|调出|截获|得到|拷走|取走|查到)了?.{0,16}(?:绝密档案|机密文件|密卷|密报|内部档案|通话记录|通讯记录|银行流水|出入境记录|监控录像|私密资料|病历|诊疗记录|术后简报)/,
        /调取|调阅|拿到|窃取|盗取|套取|获取|取得|调出|截获|得到|拷走|取走|查到|索取|获取访问权/]
];
const speculative=/假如|如果|倘若|要是|一旦|即使|万一|回忆|忆起|回想|上回|上次|当年|早年|往事|曾经|据说|听说|传闻|转述|复述|谎称|声称|吹嘘|梦见|想象|猜测/;
const uncertain=/没|未能|并未|尚未|从未|失败|未遂|落空|未曾|不曾|不再|无法|不能|不肯|不可能|无权|不准|不得|拒绝|阻止|阻拦|防止|以免|差点|险些|能否|是否|希望|企图|试图|尝试|准备|计划|打算|想要|本想|(?:想|将|要|拟|未|不)(?:让|撤销|调取|调阅|获取|拿到|派出|动用|调动|叫停|授意|终止)|可能|也许|应该|将要|即将|明天|假装|提议|建议|担心|害怕|怀疑/;
const observer=/察觉|侦察|感知|发现|识破|看穿|识别|洞悉|辨认|看出|察看|寻找|探查|调查.{0,12}(?:干预|介入)|打听|获悉|得知|听说|观察|核实|抵抗|抵御|阻止.{0,6}(?:他人|对方|别人|官员)/;
const targets=/调查|审计|审查|追查|核查|立案|保密令|关节|门路|关系|人脉|内线|守军|全城|封锁|查封|扣押|接管|断供|封停|放行|撤军|交出|移交|撤诉|撤案|销毁|篡改|包围|账户|档案|机密|密卷|密报|通话|通讯|流水|出入境|监控|病历|诊疗|术后简报/g;

function matches(r,line,action){
    const goal=r?.name;
    if(typeof goal!=='string' || observer.test(goal) || r.negotiation)return false;
    const sameParty=[r.who,r.other].some(n=>typeof n==='string' && n.length>=2 && line.includes(n));
    if(!action.test(goal))return sameParty && r.intervention && /干预|介入|施压|争取通融/.test(goal);
    const words=line.match(targets)??[];
    return !words.length || words.some(k=>goal.includes(k)) || (sameParty && r.intervention && !goal.match(targets));
}

export function actionWarnings(body,rolls=[]){
    if(typeof body!=='string' || !body)return [];
    if(!Array.isArray(rolls))rolls=[];
    const text=visibleBody(body)
        .replace(/<(plugin_\w+|pre|code)\b[^>]*>[\s\S]*?(?:<\/\1>|$)|\x60{3}[\s\S]*?(?:\x60{3}|$)/gi,'')
        .replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"/g,' ');
    for(const sentence of text.match(/[^。！？!?\n；;]+[。！？!?]?/g)??[]){
        if(/[？?“”「」『』"]|[吗么呢]。?$/.test(sentence) || speculative.test(sentence))continue;
        for(const line of sentence.split(/[，,]/)){
            if(uncertain.test(line) || /本人|自己(?:的)?(?:账户|病历|档案)|公开资料/.test(line))continue;
            for(const [claim,action] of outcomes){
                if(!claim.test(line))continue;
                const relevant=rolls.filter(r=>matches(r,line,action));
                if(relevant.some(r=>r.success===true && !r.skipped && !r.blocked))continue;
                return [relevant.length?'正文待核 · 干预检定未通过，正文疑似写成已办妥。':
                    '正文待核 · 疑似漏判幕后干预或受限资料的获取。'];
            }
        }
    }
    return [];
}
