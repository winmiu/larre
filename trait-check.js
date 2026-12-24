const rateKey=(who,name)=>JSON.stringify([who,name]);
export function setRate(ctx,who,name,value){
    if(!ctx.chatMetadata || name!=='主要性格')return false;
    if(value!==null && (!Number.isInteger(value)||value<0||value>100))return false;
    const rates=ctx.chatMetadata.larreTraitRates??={};
    if(value===null)delete rates[rateKey(who,name)];
    else rates[rateKey(who,name)]=value;
    ctx.saveMetadataDebounced?.();
    return true;
}
// A conditional or multi-trait percentage belongs to its context, not the whole actor.
export function traitRates(ctx,who,person){
    const raw=[person.book,person.current,person.original].find(v=>typeof v==='string' && v.trim());
    if(!raw)return [];
    const name='主要性格',text=raw.trim();
    const normalized=text.normalize('NFKC').replace(/[。.]$/,'').trim();
    const simple=!/[、,;。\n]|如果|只有|除非|当.+时|有时|遇到|面对|对.+时/.test(normalized) && normalized.split('%').length===2;
    const match=simple && normalized.match(/^(?:([0-9]{1,3})\s*%.*|[^\d%]*?([0-9]{1,3})\s*%\)?)$/);
    const explicit=normalized.match(/^性格阈值(\d{1,3})%[|｜]/);
    const written=explicit?Number(explicit[1]):match?Number(match[1]??match[2]):NaN;
    const custom=ctx.chatMetadata?.larreTraitRates?.[rateKey(who,name)];
    const edited=Number.isInteger(custom)&&custom>=0&&custom<=100;
    const rate=edited?custom:written<=100?written:null;
    return [{name,rate,source:edited?'手动':written<=100?(raw===person.book?'世界书':'原设'):'随剧情',text}];
}
export function checkTrait(ctx,who,person,token){
    if(!/^[a-f0-9]{16}$/i.test(token))return null;
    const row=traitRates(ctx,who,person)[0];
    if(!row)return null;
    const roll=1+parseInt(token.slice(-8),16)%100;
    return {who,name:row.name,rate:row.rate,roll,source:row.source,hit:row.rate===null?null:roll<=row.rate};
}
export function checkText(c){
    if(c.skip)return '当前场景无需性格判定';
    if(c.rate===null)return 'd100='+c.roll+' · '+(c.missing?'未收到有效阈值，无法核对':'等待正文判定阈值');
    return (c.source?c.source+' · ':'')+(c.trait?'检定「'+c.trait+'」':'行为选择')+' · d100='+c.roll+(c.hit?' ≤ ':' > ')+c.rate+'% · '+(c.trait?(c.hit?'骰点命中':'未命中'):'未指定性格');
}
