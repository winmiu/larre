import {collectCast} from './cast.js';
import {collectRpgEvidence} from './rpg-scene.js';
import {rpgSnapshot,canonical} from './scene-data.js';
// The keys and table names are the interchange format used by the reference card.
export const pages = [
    ['profile','个人档案','id-card'], ['skills','能力技能','bolt'], ['gear','武装装备','shield-halved'],
    ['storage','物资仓库','boxes-stacked'], ['vehicle','载具改装','car'], ['party','同伴关系','user-group'],
    ['intel','势力情报','flag'], ['base','基地农牧','seedling'], ['world','世界纪要','clock-rotate-left']
];
export const sheets = [
    ['profile','protagonist_status','主角状态表','档案 属性 经验 体能 决心'],
    ['profile','survival','生存状态表','饱食 水分 疲劳 卫生 压力 冷热 状态 伤势 疼痛 流血 家庭 妊娠 照护 日程'],
    ['skills','special_abilities','特殊能力表','能力 特性 植入 进化 位阶 生物点'],
    ['skills','skills','技能表','技能 技能经验'],
    ['gear','equipment','装备表','装备 护甲 耐久 防护'],
    ['gear','weapon','武器表','武装'],
    ['storage','inventory','个人携带表','物品 负重 容器'],
    ['storage','warehouse','仓库表','仓储'],
    ['vehicle','vehicle','载具信息表','载具 燃料 载具耐久 载重 动力'],
    ['vehicle','vehicle_modification','载具改装表','载具模块 改装'],
    ['party','companion','同伴状态表','同伴'],
    ['party','relationships','关系网络表','关系 信任 人情 承诺'],
    ['intel','npc_interact','NPC交互表','接触'],
    ['intel','npc_hostile','敌对NPC表','敌对'],
    ['intel','faction_reputation','派系信息表','派系 声望'],
    ['intel','faction_stronghold','派系据点表','据点'],
    ['base','base','基地信息表','基地 基地空间 安全 舒适 人手 士气 维护'],
    ['base','base_facility','基地设施与改装表','设施 建造'],
    ['base','agriculture_husbandry','农牧设施追踪表','农作 畜牧'],
    ['world','world_status','世界状态表','天气 风险 地点 区域 时间 搜索状态 驻留'],
    ['world','quests','任务与事件表','任务 事项 计时 遭遇 线索'],
    ['world','3NoMc1wI','纪要表','纪要 行动时刻']
];
const names = new Map(sheets.flatMap(([,id,name]) => [[name,id],['sheet_' + id,id]]));
names.set('派系声望表','faction_reputation');
for(const [name,id] of Object.entries({全局数据表:'world_status',主角信息表:'protagonist_status',主角技能表:'skills',
    背包物品表:'inventory',重要角色表:'companion'}))names.set(name,id);
const fields = new Map(sheets.flatMap(([,id,,list]) => list.split(' ').map(field => [field,id])));
export const fieldSheet = field => fields.get(field);
export function selectedPages(profile) {
    const chosen = Array.isArray(profile?.rpgPages) ? profile.rpgPages : ['profile'];
    return pages.map(([id])=>id).filter(id=>chosen.includes(id));
}
const sheetPages = new Map(sheets.map(([page,id])=>[id,page]));
export const fieldPage = field => sheetPages.get(fieldSheet(field) || meterTypes[field]);
export const sheetPage = id => sheetPages.get(id);
const meterTypes = {
    好感度:'relationships',恨意值:'relationships',信任度:'relationships',好感原因:'relationships',在场:'companion',
    姓名:'protagonist_status',身份备注:'protagonist_status',职业:'protagonist_status',地点:'world_status',
    天气:'world_status',时间:'world_status',事项:'quests',声望:'faction_reputation',
    体能:'protagonist_status',压力:'survival',卫生:'survival',耐久:'equipment',
    疲劳:'survival',水分:'survival',饱食:'survival',伤势:'survival',伤口:'survival',流血:'survival',疼痛:'survival',
    状态:'survival',关系:'relationships',信任:'relationships',物品:'inventory',背包:'inventory',物品栏:'inventory',仓储:'warehouse'
};
// Display current card data only. Nested records keep their owner and item
// path; descriptions, private notes and arbitrary object contents stay out.
const containers={物品:'inventory',背包:'inventory',物品栏:'inventory',仓储:'warehouse',伤口:'survival',伤势:'survival',
    状态:'survival',关系:'relationships',属性:'protagonist_status',基础属性:'protagonist_status',技能:'skills'};
const detailKeys=/^(?:名称|姓名|物品名称|数量|总数|件数|剩余|部位|伤型|程度|伤情|严重度|强度|等级|类型|类别|数值|当前值|值|关系|关系值|亲密度|关系类型|称谓|熟练度|剩余时间|持续时间|已处理|已包扎|已上药|是否止血|治疗状态|治疗情况|处理情况|装备状态|状态|好感度|信任度|信任|疼痛|流血|耐久|在场)$/;
export function nativeMeters(ctx,selected,source=rpgSnapshot(ctx)) {
    const {data}=source;
    const result = new Map();
    let budget=16000;
    function visit(object,path,container=null) {
        if (!object || typeof object !== 'object' || path.length>12) return;
        for (const [raw,child] of Object.entries(object)) {
            if(--budget<0)break;
            if(/^(?:_|秘密|隐藏|隐私|秘闻|剧透|后台|未公开|private|secret|hidden)/i.test(raw))continue;
            const k=canonical(raw),value=Array.isArray(child)&&child.length===2&&typeof child[1]==='string'?child[0]:child;
            if (value && typeof value==='object') {
                const next=container??(Object.hasOwn(containers,k)?{id:containers[k],depth:path.length+1}:null);
                visit(value,[...path,k],next);
                continue;
            }
            if(container && path.length>container.depth && !detailKeys.test(k))continue;
            const sheet = source.panel && /^(存款|欠款|余额|金币|现金)$/.test(k)?'protagonist_status':
                container?.id??(Object.hasOwn(meterTypes,k) && meterTypes[k]);
            if (!sheet || (selected && !selected.includes(sheetPage(sheet))) || value == null || value === '' || !['string','boolean','number'].includes(typeof value)) continue;
            const rows = result.get(sheet) ?? [];
            rows.push([path.join(' / '),k,typeof value==='boolean' ? (value?'是':'否') : value]);
            result.set(sheet,rows);
        }
    }
    visit(data,[]);
    return result;
}
function identify(name) {
    if (names.has(name)) return names.get(name);
    for (const [alias,id] of names) if (String(name).includes(alias)) return id;
    return null;
}
function add(output,id,headers,rows) {
    if (!id || !Array.isArray(headers) || !headers.length || !Array.isArray(rows)) return;
    headers = headers.map(v => String(v ?? ''));
    const blocks = output.get(id) ?? [];
    let block = blocks.find(b => JSON.stringify(b.headers) === JSON.stringify(headers));
    if (!block) { block = {headers,rows:[],seen:new Set()}; blocks.push(block); output.set(id,blocks); }
    for (const row of rows) {
        if (!Array.isArray(row)) continue;
        const cells = row.map(v => v == null ? '' : String(v));
        const key = JSON.stringify(cells);
        if (!cells.some(Boolean) || block.seen.has(key)) continue;
        block.rows.push(cells); block.seen.add(key);
    }
}
const rosterFields=[/^(姓名|名字|名称|角色名|人物名)$/, /^(在场状态|在场|是否在场)$/, /^(所在地点|地点|位置)$/, /^(人际关系|关系)$/];
const present=s=>/^(在场|是|true|1)$/i.test(s);
function include(output,selected,id,headers,rows,roster=false){
    if(!id || (selected && !selected.includes(sheetPage(id))) || !Array.isArray(headers))return;
    if(id==='companion' && (roster || headers.some(h=>/过往经历|交互选项|外貌特征|穿着打扮/.test(h)))){
        const keys=headers.map(v=>String(v??'').trim());
        const columns=rosterFields.map(re=>keys.findIndex(k=>re.test(k)));
        if(columns[0]<0)return;
        const keep=columns.filter(i=>i>=0);
        // A malformed or shifted row could move a hidden column into a visible one.
        const safe=rows.filter(r=>Array.isArray(r) && r.length===keys.length && String(r[columns[0]]??'').trim())
            .map(r=>keep.map(i=>r[i]));
        add(output,id,keep.map(i=>keys[i]),safe);
        if(columns[1]>=0)for(const block of output.get(id)??[]){
            const i=block.headers.findIndex(k=>rosterFields[1].test(k));
            if(i>=0)block.rows.sort((a,b)=>Number(present(b[i]))-Number(present(a[i])));
        }
    }else add(output,id,headers,rows);
}
function readDocument(doc,output,selected){
    for(const [key,tab] of Object.entries(doc?.chatSheets??doc??{})){
        if(!Array.isArray(tab?.content))continue;
        const roster=/重要角色表/.test(tab.name)||/重要角色表/.test(key);
        const id=roster?'companion':identify(tab.name)||identify(key);
        include(output,selected,id,tab.content[0],tab.content.slice(1),roster);
    }
}
function overlay(output,updates,source){
    for(const [id,blocks] of updates)output.set(id,blocks.map(block=>({...block,source})));
    return output;
}
// Overlay one selected branch only. Do not append old rows to a fresh snapshot.
export function collectAcuSnapshot(doc,output=new Map(),selected){
    const fresh=new Map();
    readDocument(doc,fresh,selected);
    return overlay(output,fresh,'ACU');
}
function markdownCells(line){
    line=line.replace(/^\s*#{1,6}\s*重要角色表\s*(?=\|)/,'');
    if(!/^\s*\|/.test(line))return null;
    const cells=line.trim().replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(s=>s.replace(/\\\|/g,'|').trim());
    return cells.every(c=>/^:?-{2,}:?$/.test(c))?null:cells;
}
const published=e=>e && e.enabled!==false && !e.disable && !e.disabled && !e.extensions?.disable &&
    !e.extensions?.disabled && !e.hidden && !e.private;
export function collectTables(entries, output = new Map(),selected) {
    if(selected && !selected.length)return output;
    // Split exports have one header and independently ordered row entries.
    // Never join rows to a header from a different book or card.
    const parts=new Map();
    for (const e of Object.values(entries ?? {})) {
        if (!published(e))continue;
        const name = String(e.name || e.comment || '');
        const content = String(e.content || '').trim();
        if (!content || name.includes('索引')) continue;
        const split=String(e.comment||e.name||'').trim().match(/^(.*ACU-CustomExport-重要角色表)-(表头|\d+)$/i);
        if(split){
            const group=parts.get(split[1])??new Map();
            group.set(split[2],content.split(/\r?\n/).map(markdownCells).filter(Boolean));
            parts.set(split[1],group);
            continue;
        }
        const brace = content.indexOf('{');
        if (brace >= 0 && /"chatSheets"|"sheet_/.test(content)) {
            try {
                const doc = JSON.parse(content.slice(brace,content.lastIndexOf('}') + 1));
                readDocument(doc,output,selected);
            } catch { /* A text entry may contain a JSON example and Markdown tables. */ }
        }
        if (!content.includes('|')) continue;
        let title=name,rows=[];
        const flush = () => {
            if(rows.length)include(output,selected,identify(title)||identify(name),rows[0],rows.slice(1),/重要角色表/.test(title+name));
            rows=[];
        };
        for (const line of content.split(/\r?\n/)) {
            const h = /^\s*#{1,6}\s+(.+)/.exec(line);
            if (h) { flush(); title=h[1]; continue; }
            if (!/^\s*\|/.test(line)) { flush(); continue; }
            const cells=markdownCells(line);
            if(cells)rows.push(cells);
        }
        flush();
    }
    for(const group of parts.values()){
        const [headers,...lead]=group.get('表头')??[];
        if(!headers)continue;
        group.delete('表头');
        const rows=[...lead,...[...group].sort(([a],[b])=>Number(a)-Number(b)).flatMap(([,r])=>r)];
        include(output,selected,'companion',headers,rows,true);
    }
    return output;
}

export async function currentTables(ctx,selected,force=false) {
    const output=new Map(),books=new Map();
    const cards = ctx.groupId
        ? (ctx.groups?.find(g=>String(g.id)===String(ctx.groupId))?.members ?? []).map(avatar=>ctx.characters?.find(c=>c.avatar===avatar)).filter(Boolean)
        : [ctx.characters?.[ctx.characterId]].filter(Boolean);
    const cast=new Map(),boundaries=new Map();
    function read(entries){
        const active=Object.values(entries??{}).filter(published);
        collectCast(active,cast);
        // The roster can signal presence, but its private columns are not
        // sources for the judge's biographical or authority hints.
        collectRpgEvidence(active.filter(e=>!/-ACU-(?:CustomExport-重要角色表-|ReadableDataTable)/i.test(e.comment||e.name)),boundaries);
        return collectTables(active,new Map(),selected);
    }
    function link(name,target){
        if(typeof name!=='string' || !name.trim())return;
        if(!books.has(name))books.set(name,new Set());
        books.get(name).add(target);
    }
    // Replacing a card's embedded table must not erase another group member.
    const owners=cards.map(card=>{
        const tables=overlay(new Map(),read(card.data?.character_book?.entries),'内嵌世界书');
        link(card.data?.extensions?.world,tables);
        return tables;
    });
    const helper = globalThis.TavernHelper;
    let partial = false;
    if (!ctx.groupId && owners.length && helper?.getCharWorldbookNames) {
        try {
            const linked = await helper.getCharWorldbookNames('current');
            for (const n of [linked?.primary,...(linked?.additional ?? [])])link(n,owners[0]);
        } catch { partial = true; }
    }
    const chatBook=new Map();
    link(ctx.chatMetadata?.world_info,chatBook);
    const fresh=force===true && typeof ctx.getRequestHeaders==='function' &&
        /^https?:$/.test(globalThis.window?.location?.protocol) && typeof globalThis.fetch==='function';
    for (const [name,targets] of books) {
        try {
            let book;
            // A manual refresh may bypass SillyTavern's in-memory book cache,
            // but never overwrite it or send credentials to a different origin.
            if(fresh){
                try{
                    const response=await fetch('/api/worldinfo/get',{method:'POST',headers:ctx.getRequestHeaders(),
                        body:JSON.stringify({name}),cache:'no-cache',mode:'same-origin',signal:globalThis.AbortSignal?.timeout?.(8000)});
                    if(response.ok){
                        const data=await response.json();
                        if(data?.entries && typeof data.entries==='object')book=data;
                    }
                }catch{ /* Fall back to the host's current copy. */ }
                if(!book)partial=true;
            }
            if (!book && typeof ctx.loadWorldInfo === 'function'){
                try{book=await ctx.loadWorldInfo(name);}catch{partial=true;}
            }
            if (!book && helper?.getWorldbook) book = await helper.getWorldbook(name);
            if (!book) { partial = true; continue; }
            const tables=read(Array.isArray(book)?book:book.entries??book);
            for(const target of targets)overlay(target,tables,target===chatBook?'聊天世界书':'关联世界书');
        } catch { partial = true; }
    }
    for(const owner of owners)for(const [id,blocks] of owner){
        output.set(id,[...output.get(id)??[],...blocks]);
    }
    for(const [id,blocks] of chatBook)output.set(id,blocks);
    return {tables:output,partial,cast,boundaries};
}
