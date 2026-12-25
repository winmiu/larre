import {severity,critical} from './condition.js';
// Index the selected branch in memory. Do not write timestamps into old receipts.
const floors=new WeakMap();
export function markChange(row,floor) {
    floors.set(row,floor);
    return row;
}
export const changedAt=row=>floors.get(row)??0;

// A ledger can contain old scene summaries under "状态". Keep them available in
// the ledger without repeating them as live directions to either model.
export function promptRow(row,state,text='') {
    if(row.until!=null || row.editId || critical(row))return true;
    const name=String(row.name??''),value=String(row.value??'');
    const mentioned=name.length>=2 && !/^(状态|现状|当前状态)$/.test(name) && text.includes(name);
    const floor=changedAt(row);
    const fresh=floor>0 && (floor===state.lastReceiptFloor || floor===state.previousReceiptFloor);
    if(row.field==='伤势'){
        if(/^(已)?(消退|解除|恢复|愈合|痊愈|消失|无伤)$/.test(value))return false;
        if(severity(row.value)!=null)return true;
    }else if(row.field==='物品' || row.field==='仓储'){
        return fresh || mentioned || /背包|仓库|物品|清点|库存|盘点|随身/.test(text);
    }else if(['同伴','关系','信任'].includes(row.field)){
        return mentioned || state.actors?.get(name)?.present===true;
    }else if(['承诺','约定','档案','线索','情报','纪要'].includes(row.field)){
        return mentioned || (fresh && name.length<=20 && value.length<=28);
    }else if(row.field!=='状态')return true;
    if(name.length>20 || value.length>28 || /[。！？\r\n]/.test(name+value))return false;
    return mentioned || fresh;
}
