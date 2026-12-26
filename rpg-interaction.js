// Keep narration, speech and the addressee separate. Looking at an object
// while speaking does not name the person expected to respond.
const quotes=/[“「『"]([^”」』"\n]+)[”」』"]/gu;
const saying=/(?:说道|问道|追问|轻声道|低声道|开口|问起|回答|质问|反问|回绝|质疑|反驳|提议|抗议|喊道|喊出|答道|说)[，,：:\s]*$/u;
const personTitle=/(?:医生|先生|小姐|老师|店员|警官|老板|大夫|队长|护士|掌柜|队友|侍者|管家|大人|长官|店长|服务员|路人|陌生人)$/;
const trivial=/^(?:我)?(?:早安|晚安|早上好|你好|谢谢你?|多谢|再见|吃完了|喝完了|好[的吧]?|嗯+|知道了|没事|放心|早|辛苦了)[呀啊啦哦了]?$|(?:是否|要不要|要|想不想)(?:喝茶|喝水|吃饭|吃早餐)$/;
const privateAct=/自言自语|在心里|心中默念|默默想着|写在日记|独自嘀咕|心想|暗想|自问自答|假如|假设|如果我|转场|换个话题/;
const question=/为什么|凭什么|怎么|为何|怎样|哪里|到底|何时|谁能|能否|是否|要不要|可不可以|愿不愿|可否|难道|[?？]|吗(?:$|[！!。，,…])|\b(?:why|how|what|where|when)\b/i;
export function exchangeFor(text){
    const words=[],outside=text.replace(quotes,' ').trim();
    for(const m of text.matchAll(quotes)){
        const before=text.slice(0,m.index).trimEnd();
        if(!before || saying.test(before) || /[，,：:。！!？?]$/.test(before))words.push(m[1]);
    }
    // Also accept a line spoken without typography or a question mark.
    const spoken=words.join(' ') || text.match(/(?:问道|说道|开口道|喊道|低声道|回答道|说[：:])\s*([^“「『"\n]+)$/)?.[1]?.trim() || '';
    const content=spoken || text;
    const ordinary=trivial.test(content.replace(/[“「『”」』"\s。！!，,?？…]+/g,''));
    const silent=privateAct.test(outside) || /^(?:[（(]|OOC\b)/i.test(text);
    // Interrogative words inside narration ("哪里都不去", "琢磨怎么做")
    // do not by themselves mean the player asked somebody a question.
    const openQuestion=/^(?:请问|那|所以|可是|但)?(?:你|您|为什么|凭什么|怎么|为何|怎样|到底|何时|谁能|能否|是否|要不要|可不可以|愿不愿|可否|难道|why\b|how\b|what\b)|^.{1,28}(?:[?？]|吗)[。！… ]*$/i;
    const ask=question.test(content) && (spoken || openQuestion.test(text) &&
        !/觉得|想知道|不知道|琢磨|好奇|不明白|想不通|思考|在想|不懂|猜测|不知为何/.test(text));
    const statement=/^(?:这次)?我自己(?:决定|选|做主)|^我(?:不同意|不接受|答应了|反对|不愿意去|抗议)/.test(text);
    let kind='';
    if(!ordinary && !silent){
        if(ask)kind='公开发问';
        else if(statement)kind='明确表态';
        else if(spoken && !/^(?:好|知道了|吃完了|没事|谢谢|嗯)[。！!…]*$/.test(spoken))kind='直接发言';
    }
    // Only a speech verb can supply an unknown name. A gaze has to
    // match an actual alias or a person title before it redirects speech.
    const to=outside.match(/(?:朝|对|向)(?!着)([\p{L}·]{1,14}?)(?:[轻低小高大]声)?(?:说道|问道|说|开口|喊道|请求|求助|请教|质问|道歉|发问|提问|询问)/u)?.[1];
    const gaze=outside.match(/(?:看着|望着|盯着|看向|望向|转向|面向|面对|问)([\p{L}·]{1,14}?)(?:[，,：:\s]|说道|问道|说|开口|$)/u)?.[1];
    const title=outside.match(/([\p{L}]{0,4}(?:医生|先生|小姐|老师|店员|警官|老板|大夫|队长))(?:来|到|在|[，,：:])/u)?.[1];
    const target=to || (personTitle.test(gaze)?gaze:title);
    return {spoken,kind,outside,ordinary,silent,target:target && !/^(?:他|她|你|您|对方|大家|众人|他们|她们|你们)$/.test(target)?target:''};
}

// Resolve the speaker next to the actual words, never the first name
// anywhere in a paragraph. Ignore quoted requests passed on by a third party.
export function lastAddress(body,names){
    const tail=body.slice(-1500).replace(quotes,(_,words)=>question.test(words) && /你|您/.test(words)?'「问句」':'「话」');
    const clauses=tail.split(/[。！？!?；;\n，,]/);
    for(let i=clauses.length-1;i>=0;i--){
        const line=clauses[i].trim();
        if(!line || /转述|听说|回忆|想起|自言自语|假如|并未|没有|假设/.test(line))continue;
        if(!/(?:问|递给|交给|伸向|等着|等待|请求|示意|追问|询问|喊住|叫住)(?:了|着)?[你您]|「问句」/.test(line))continue;
        const speakers=names.filter(n=>line.startsWith(n));
        if(!speakers.length)continue;
        return speakers.sort((a,b)=>b.length-a.length)[0];
    }
    return '';
}
