import {collectCast} from './cast.js';
import {collectBoundaryFacts} from './boundary-facts.js';
import {snapshotFor,canonical} from './scene-data.js';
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
export function nativeMeters(ctx,selected) {
    const {data}=snapshotFor(ctx);
    const result = new Map();
    function visit(object,path) {
        if (!object || typeof object !== 'object' || path.length>12) return;
        for (const [raw,child] of Object.entries(object)) {
            const k=canonical(raw),value=Array.isArray(child)&&child.length===2&&typeof child[1]==='string'?child[0]:child;
            if (value && typeof value==='object') { visit(value,[...path,k]); continue; }
            const parent=path.at(-1);
            const container=['物品','背包','物品栏','仓储','伤口','伤势','状态','关系'].includes(parent)?parent:null;
            const sheet = container?meterTypes[container]:Object.hasOwn(meterTypes,k) && meterTypes[k];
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
export function collectTables(entries, output = new Map(),selected) {
    function include(id,headers,rows) {
        if (!selected || selected.includes(sheetPage(id))) add(output,id,headers,rows);
    }
    for (const e of Object.values(entries ?? {})) {
        if (!e || e.enabled === false || e.disable || e.extensions?.disable) continue;
        const name = String(e.name || e.comment || '');
        const content = String(e.content || '').trim();
        if (!content || name.includes('索引')) continue;
        const brace = content.indexOf('{');
        if (brace >= 0 && /"chatSheets"|"sheet_/.test(content)) {
            try {
                const doc = JSON.parse(content.slice(brace,content.lastIndexOf('}') + 1));
                for (const [key,tab] of Object.entries(doc.chatSheets ?? doc)) {
                    if (Array.isArray(tab?.content)) include(identify(key) || identify(tab.name),tab.content[0],tab.content.slice(1));
                }
            } catch { /* A text entry may contain a JSON example and Markdown tables. */ }
        }
        if (!content.includes('|')) continue;
        let id = identify(name), rows = [];
        const flush = () => { if (rows.length > 1) include(id,rows[0],rows.slice(1)); rows = []; };
        for (const line of content.split(/\r?\n/)) {
            const h = /^\s*#{1,6}\s+(.+)/.exec(line);
            if (h) { flush(); id = identify(h[1]) || identify(name); continue; }
            if (!/^\s*\|/.test(line)) { flush(); continue; }
            const cells = line.trim().replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(s=>s.replace(/\\\|/g,'|').trim());
            if (!cells.every(c => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        }
        flush();
    }
    return output;
}

export async function currentTables(ctx,selected) {
    const output = new Map();
    if (selected && !selected.length) return {tables:output,partial:false};
    const cards = ctx.groupId
        ? (ctx.groups?.find(g=>String(g.id)===String(ctx.groupId))?.members ?? []).map(avatar=>ctx.characters?.find(c=>c.avatar===avatar)).filter(Boolean)
        : [ctx.characters?.[ctx.characterId]].filter(Boolean);
    const cast=new Map(),boundaries=new Map();
    for (const card of cards){
        collectCast(card.data?.character_book?.entries,cast);
        collectBoundaryFacts(card.data?.character_book?.entries,boundaries);
        collectTables(card.data?.character_book?.entries,output,selected);
    }
    const helper = globalThis.TavernHelper;
    const books = new Set([ctx.chatMetadata?.world_info,...cards.map(c=>c.data?.extensions?.world)].filter(Boolean));
    let partial = false;
    if (!ctx.groupId && helper?.getCharWorldbookNames) {
        try {
            const linked = await helper.getCharWorldbookNames('current');
            for (const n of [linked?.primary,...(linked?.additional ?? [])]) if (n) books.add(n);
        } catch { partial = true; }
    }
    for (const name of books) {
        try {
            let book;
            if (typeof ctx.loadWorldInfo === 'function') book = await ctx.loadWorldInfo(name);
            if (!book && helper?.getWorldbook) book = await helper.getWorldbook(name);
            if (!book) { partial = true; continue; }
            collectCast(book.entries && typeof book.entries !== 'function' ? book.entries : book,cast);
            collectBoundaryFacts(book.entries && typeof book.entries !== 'function' ? book.entries : book,boundaries);
            collectTables(book.entries && typeof book.entries !== 'function' ? book.entries : book,output,selected);
        } catch { partial = true; }
    }
    return {tables:output,partial,cast,boundaries};
}
