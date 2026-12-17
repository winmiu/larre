// Absolute times are display anchors only. Only settled durations advance recovery.
export function clockValue(raw) {
    if(Array.isArray(raw))raw=raw[0];
    if(typeof raw!=='string' || raw.length>80)return null;
    const m=/(?:^|[^\d])(?:凌晨|早上|上午|中午|下午|傍晚|晚上)?\s*(\d{1,2})(?::(\d{2})(?::(\d{2}))?|[点时](?:(半)|(\d{1,2})分?)?)(?![\d:])/.exec(raw.normalize('NFKC'));
    if(!m)return null;
    let h=Number(m[1]);
    const min=Number(m[2]??m[5]??(m[4]?30:0)),sec=Number(m[3]??0);
    if(h>23 || min>59 || sec>59)return null;
    if(/下午|晚上|傍晚|中午/.test(m[0]) && h<12)h+=12;
    if(/凌晨|上午/.test(m[0]) && h===12)h=0;
    return h*3600+min*60+sec;
}

export function worldDate(raw){
    if(Array.isArray(raw))raw=raw[0];
    if(typeof raw!=='string')return '';
    const s=raw.trim().replace(/[T\s]*(?:凌晨|早上|上午|中午|下午|傍晚|晚上)?\s*\d{1,2}[:：]\d{2}(?:[:：]\d{2})?$/u,'').trim();
    return s.length<=48 && !/[<>{}\r\n]|^(?:未知|null|未定|年月日|原历年月日|日期|--+)$/i.test(s)?s:'';
}

export function cardTime(data){
    let date='',clock=null;
    for(const group of [data?.世界,data?.世界状态,data?.环境,data?.场景,data?.全局,data]){
        if(!group || typeof group!=='object')continue;
        for(const key of ['剧情日期','当前日期','游戏日期','日期','年月日','date','日期时间'])date||=worldDate(group[key]);
        for(const key of ['剧情时间','当前时间','游戏时间','日期时间','时间','time']){
            const raw=group[key],n=clockValue(raw);
            if(n==null)continue;
            clock??=n;
            if(/[:：]\d\d/.test(String(raw)))date||=worldDate(raw);
            else if(typeof raw==='string')date||=worldDate(raw.replace(/(?:凌晨|早上|上午|中午|下午|傍晚|晚上)?\s*\d{1,2}[点时].*$/,''));
            break;
        }
        if(date && clock!=null)break;
    }
    return {date,clock};
}

const pad=n=>String(n).padStart(2,'0');
export function clockLabel(state,metadata){
    const card=cardTime(metadata);
    const now=state?.clock??card.clock;
    const date=state?.date??card.date;
    const time=now==null?'--:--':pad(Math.floor(now/3600))+':'+pad(Math.floor(now/60)%60);
    return date?date+' '+time:time;
}

export const timeRule='按世界书填楼末date原历年月日、clock(24h HH:mm)，未知省略。';
export function timeFields(plan){
    const date=worldDate(plan?.date),clock=plan?.clock;
    return {...(date?{date}:{}),...(typeof clock==='string' && clockValue(clock)!=null?{clock}:{})};
}
