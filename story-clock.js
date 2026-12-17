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

export function cardClock(data){
    for(const group of [data?.世界,data?.世界状态,data?.环境,data?.场景,data?.全局,data]){
        for(const key of ['剧情时间','当前时间','游戏时间','日期时间','时间','time']){
            const n=clockValue(group?.[key]);
            if(n!=null)return n;
        }
    }
    return null;
}

const pad=n=>String(n).padStart(2,'0');
export function clockLabel(state,metadata){
    const now=state?.clock??cardClock(metadata);
    const elapsed=Math.floor(state?.seconds||0);
    const seconds=Math.floor(now??elapsed);
    const hour=Math.floor(seconds/3600);
    const text=pad(hour)+':'+pad(Math.floor(seconds/60)%60)+(now==null?':'+pad(seconds%60):'');
    if(now==null && !elapsed)return '✧ 剧情待计时';
    if(now==null)return '✧ 已过 '+text;
    return (hour>=6 && hour<18?'☀':'☾')+' 剧情 '+text;
}
