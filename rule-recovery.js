// Bridge the host's delayed settings write on a same-tab refresh. Only portable
// rule data is staged, never chat text, credentials, character sheets or dice.
const fields=['houseRules','events','reactions','activePreset','customProfile','ruleBackup'];
const storageKey=cfg=>'larre.rules.'+cfg.ruleStorageId;
function read(cfg){
    const value=JSON.parse(sessionStorage.getItem(storageKey(cfg))||'null');
    return value && value.revision>Number(cfg.ruleRevision||0) &&
        Math.abs(Date.now()-value.revision)<3600000 ? value:null;
}
export function stageRules(cfg,key){
    const profile=cfg.chatProfiles[key];
    if(!profile)return;
    try{
        const revision=Math.max(Date.now(),Number(cfg.ruleRevision||0)+1);
        const previous=JSON.parse(sessionStorage.getItem(storageKey(cfg))||'null');
        const profiles=previous && previous.revision===cfg.ruleRevision && revision-previous.revision<3600000 ?
            previous.profiles:{};
        profiles[key]=Object.fromEntries(fields.map(k=>[k,profile[k]]));
        sessionStorage.setItem(storageKey(cfg),JSON.stringify({
            profiles,revision,schemes:cfg.ruleSchemes||[],defaultName:cfg.defaultRuleScheme
        }));
        cfg.ruleRevision=revision;
    }catch{ /* Storage may be blocked. The regular settings save still runs. */ }
}
export function restoreRules(cfg){
    try{
        const item=read(cfg);
        if(!item){sessionStorage.removeItem(storageKey(cfg));return false;}
        for(const [key,values] of Object.entries(item.profiles)){
            if(!/^(char|group):/.test(key))continue;
            const p=cfg.chatProfiles[key]??={rpgPages:['profile','storage','party']};
            for(const k of fields){
                if(Object.hasOwn(values,k))p[k]=values[k];
                else delete p[k];
            }
        }
        cfg.ruleSchemes=item.schemes;
        cfg.defaultRuleScheme=item.defaultName;
        cfg.ruleRevision=item.revision;
        return true;
    }catch{return false;}
}
