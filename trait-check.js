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
// Keep narrative conditions together. Only a whole-field percentage is a default.
export function traitRates(ctx,who,person){
    const raw=[person.current,person.book,person.original].find(v=>typeof v==='string' && v.trim());
    if(!raw)return [];
    const name='主要性格',text=raw.trim();
    const match=!/[、，,；;。\n]/.test(text) && text.match(/(?:^(\d{1,3})\s*[%％]|(\d{1,3})\s*[%％][）)]?$)/);
    const written=match?Number(match[1]??match[2]):NaN;
    const custom=ctx.chatMetadata?.larreTraitRates?.[rateKey(who,name)];
    const edited=Number.isInteger(custom)&&custom>=0&&custom<=100;
    const rate=edited?custom:written<=100?written:70;
    return [{name,rate,source:edited?'本局':written<=100?'原设':'默认',text}];
}
export function checkTrait(ctx,who,person,token){
    if(!/^[a-f0-9]{16}$/i.test(token))return null;
    const row=traitRates(ctx,who,person)[0];
    if(!row)return null;
    const roll=1+parseInt(token.slice(-8),16)%100;
    return {who,name:row.name,rate:row.rate,roll,hit:roll<=row.rate};
}
export function checkText(c){
    return c.name+' · d100='+c.roll+(c.hit?' ≤ ':' > ')+c.rate+'% · '+(c.hit?'命中':'未命中');
}
