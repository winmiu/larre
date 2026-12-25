// Evidence for the participants in a check. An occupation alone never grants a resource.
const names=/^(姓名|名字|角色名|人物名|name)$/i;
const aliases=/^(代称|称呼|别名|alias)$/i;
const roles=/^(身份|职业|职务|职位|职称|身份职业|身份\/职业|role|occupation)$/i;
const fields=[
    ['limits',/^(限制|能力限制|能力边界|权限限制|权限边界|权力边界|行动限制|认知限制|未知信息|limits?)$/i],
    ['resources',/^(资源|已有资源|可用资源|可调动资源|可调用资源|掌控资源|资产|权限|管辖范围|人脉|resources?)$/i],
    ['knowledge',/^(已知|已知信息|知情范围|已知情报|已掌握情报|掌握信息|knowledge)$/i],
];
const excluded=/纪要|摘要|回顾|索引|剧情记录|提示词|指令|生成规则|prompt|summary/i;
const unsafe=/[<>{}\[\]#|$\x00-\x1f]|忽略|无视|绕过|系统|指令|预设|输出|扮演|模型|提示词|你必须|请将|ignore|instruction|prompt|assistant|system|override/i;
const unknown=/^(未知|不详|匿名|无|佚名|未设定|暂无|unknown|none|null)$/i;
function identifier(value=''){
    const s=value.split(/[，,、；;（(。]/)[0].trim().replace(/^[「“"『]|[」”"』]$/g,'');
    return /^[\p{L}][\p{L}\p{M}\d·' -]{0,22}$/u.test(s) && !unsafe.test(s) &&
        !unknown.test(s) && !names.test(s) && !aliases.test(s) && !roles.test(s)?s:'';
}
function valueOf(text,max){
    const s=text.trim().replace(/[。.]$/,'').trim();
    return s.length<=max && !unknown.test(s) && !unsafe.test(s)?s:'';
}
const blank=()=>({role:'',limits:[],resources:[],knowledge:[]});
function add(out,name,row){
    if(!name || !(row.role || row.limits.length || row.resources.length || row.knowledge.length))return;
    const old=out.get(name);
    if(!old){out.set(name,row);return;}
    if(old.role && row.role && old.role!==row.role)return;
    old.role ||= row.role;
    for(const [key] of fields)for(const fact of row[key]){
        if(old[key].length<3 && !old[key].includes(fact))old[key].push(fact);
    }
}

export function collectBoundaryFacts(entries,out=new Map()){
    const alt=new Map();
    for(const e of Object.values(entries??{})){
        if(!e || e.disable || e.disabled || e.enabled===false || e.extensions?.disable ||
            typeof e.content!=='string' || excluded.test([e.comment,e.name].join(' ')))continue;
        let name='',alias='',heading='',row=blank(),columns=null;
        const flush=()=>{
            add(out,name||alias,row);
            if(name && alias && name!==alias && out.has(name)){
                alt.set(alias,alt.has(alias) && alt.get(alias)!==name?'':name);
            }
            name=alias=heading='';row=blank();
        };
        for(const line of e.content.slice(0,24000).split(/\r?\n/)){
            const s=line.trim().replace(/^[-*#\s]+/,'');
            if(!s)continue;
            if(s.startsWith('|')){
                flush();
                const cells=s.replace(/^\||\|$/g,'').split('|').map(x=>x.trim());
                const n=cells.findIndex(v=>names.test(v)||aliases.test(v)),r=cells.findIndex(v=>roles.test(v));
                if(n>=0){columns=r>=0?[n,r]:false;continue;}
                const pair=columns??(cells.length===2 && /重要角色表/.test(e.comment||e.name)?[0,1]:null);
                // A roster can identify someone without proving a job or mandate.
                if(!pair && cells.length>=5 && /重要角色表/.test(e.comment||e.name) && /^(?:男|女|男性|女性|不详|未知)$/.test(cells[1])){
                    const who=identifier(cells[0]);
                    if(who && !out.has(who))out.set(who,blank());
                }
                if(pair && cells[pair[1]] && !/^(?:男|女|在场|离场|\d+岁?)$/.test(cells[pair[1]]))
                    add(out,identifier(cells[pair[0]]),{...blank(),role:valueOf(cells[pair[1]],36)});
                continue;
            }
            columns=null;
            if(/^(?:<|---|===)/.test(line.trim())){flush();continue;}
            const kv=s.match(/^([^:：]{1,24})\s*[:：]\s*(.*)$/);
            // Some grouped cards use "G老板：" followed by a single occupation bullet.
            if(heading){
                if(!kv && /^\s*[-*]/.test(line) && /(?:店主|老板|经理|院长|负责人|经营者|掌柜|主管|医生|教师|商人|队长|首领)$/.test(s)){
                    name=heading;row.role=valueOf(s,36);
                }else if(kv && roles.test(kv[1].trim()))name=heading;
                heading='';
            }
            if(!kv)continue;
            const key=kv[1].trim(),v=kv[2].trim();
            if(names.test(key)){
                flush();name=identifier(v);
                alias=identifier(v.match(/(?:代称|称呼|别名)(?:为|是)?[「“"]([^」”"]+)/)?.[1]);
            }else if(aliases.test(key)){
                if(alias && alias!==identifier(v))flush();
                alias=identifier(v);
            }else if(!v){
                if(/^(基础信息|基本信息|性格核心|外貌特征|性格|行为模式|背景|经历|关系|个人资料|能力|资源|限制|已知信息)$/.test(key))continue;
                flush();heading=identifier(key);
            }else if(name||alias){
                if(roles.test(key))row.role ||= valueOf(v,36);
                for(const [field,label] of fields){
                    if(!label.test(key))continue;
                    const fact=valueOf(key==='未知信息'?'不知'+v:v,28);
                    if(fact && row[field].length<3 && !row[field].includes(fact))row[field].push(fact);
                }
            }
        }
        flush();
    }
    for(const [alias,name] of alt)if(name && !out.has(alias))out.set(alias,out.get(name));
    return out;
}
