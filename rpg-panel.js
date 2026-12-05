import {RULES} from './rpg-rules.js';
import {currentState,describeTurn,playerIndex} from './rpg-engine.js';

export function setupCampaignPanel(root, {ctx,profile,save,changed,busy}) {
 const controls=root.querySelector('#lr-campaign');
 const select=root.querySelector('#lr-mode');
 const rules=root.querySelector('#lr-rules');
 const sheet=root.querySelector('#lr-sheet');
 const last=root.querySelector('#lr-last');
 for (const module of RULES) {
  const label=document.createElement('label'), item=document.createElement('input');
  item.type='checkbox';item.dataset.rule=module.id;label.append(item,document.createTextNode(module.label));rules.append(label);
  item.addEventListener('change',()=>{
   const p=profile();if(!p)return;p.rpgFlags??={};p.rpgFlags[module.id]=item.checked;save();changed();
  });
 }
 select.addEventListener('change',()=>{const p=profile();if(!p)return;p.rpgMode=select.value;save();changed();});
 function render(){
  const p=profile(), context=ctx();select.value=p?.rpgMode??'classic';select.disabled=!p||busy();
  controls.hidden=select.value!=='plus';
  if(controls.hidden||!p)return;
  for(const mod of RULES){const item=rules.querySelector('[data-rule="'+mod.id+'"]');item.checked=p.rpgFlags?.[mod.id]??!mod.optional;item.disabled=busy();}
  const state=currentState(context.chat);
  const floor=context.chat[playerIndex(context)]?.extra?.larreDiceFloorV2?.campaign;
  last.textContent=floor?describeTurn(floor):'尚未结算。';
  const entries=Object.values(state.entries);
  sheet.textContent=entries.length?entries.map(e=>e.who+' · '+e.field+' / '+e.name+'　'+e.value).join('\n'):'这局还没有记录。';
  root.querySelector('#lr-elapsed').textContent='已过剧情时间 '+state.seconds+' 秒';
 }
 return render;
}
