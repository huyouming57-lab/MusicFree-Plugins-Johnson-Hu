/* PLUGIN_FACTORIES */

// Each run uses fresh, isolated copies of the release plugins. Search rows
// are text only. Never return response bodies, song metadata or media URLs.
const version="1.0.3";
const ax=require("axios"),client=ax.default||ax;
const example={B:"BV1Jy1UziEvn",Y:"aqz-KE-bpKQ"};
const names={B:"B站",Y:"YT",L:"歌词",M:"同曲"};
const qualities={low:"低",standard:"标准",high:"高",super:"超高"};
const inputQuality={"低":"low","标准":"standard","高":"high","超高":"super"};
const labels={
 HTTP401:"HTTP 401 · 需认证",HTTP403:"HTTP 403 · 访问被拒",HTTP412:"HTTP 412 · 请求被拒",HTTP429:"HTTP 429 · 限流",
 OK:"通过",AUDIO:"纯音频预检通过",MP4:"视频音轨预检通过",STREAM:"仅流媒体清单",PARTIAL:"仅分段可读",
 LOGIN_REQUIRED:"需要登录",VERIFICATION_REQUIRED:"需要真人验证",SIGN_IN_PAGE:"跳转登录",CONSENT_REQUIRED:"需确认同意",
 NO_MEDIA_URL:"缺少直链",NO_MATCHING_SOURCE:"未确认同曲",PROTECTED:"受保护或需签名",LIMIT:"限流，稍后再试",
 ACCESS:"访问受限",TIMEOUT:"超时",NETWORK:"网络异常",BAD_PAGE:"页面解析失败",BAD_PART:"分P错误",WRONG_ID:"样片ID不符",
 NO_HIT:"首页未命中",EMPTY:"无结果",NO_LRC:"未匹配",PLAIN:"仅纯文本",BAD_RANGE:"分段校验失败",
 NO_SOURCE:"没有可用音源",FAILED:"检查失败",SKIP:"未请求",COOLDOWN:"请稍后再查",UNPLAYABLE:"平台不可播放"
};
const cooldown=new Map();
let busy=null,sequence=0;
const result=data=>({data,isEnd:true});
function help(invalid){
 const lines=[
 [invalid?"命令有误 · 请参考":"Doctor 使用说明","只看结果，不要点播放"],
 ["check","三项自检 · 标准音质"],
 ["check yt / check bili","单查 YouTube 或 B 站"],
 ["check lrc / check speed","歌词时间轴 / 分段计时"],
 ["check match","模拟缺地址 → 实测 B 站"],
 ["check yt 视频ID high","也可填公开链接"],
 ["check bili BV号 p2 low","分P和音质可省略"],
 ["反馈方法","报告首行 ⋯ → 专辑"]
 ];
 return result(lines.map(([title,artist],i)=>({id:"help-"+i,title,artist})));
}
function parse(raw){
 const words=raw.trim().split(/\s+/);
 if(words.shift().toLowerCase()!=="check")return null;
 let quality="standard";
 const last=(words[words.length-1]||"").toLowerCase();
 if(Object.prototype.hasOwnProperty.call(qualities,last))quality=words.pop().toLowerCase();
 else if(Object.prototype.hasOwnProperty.call(inputQuality,last)){quality=inputQuality[last];words.pop();}
 const job=(words[0]||"").toLowerCase();
 if(!words.length)return {kinds:["B","Y","L"],quality};
 if(["help","speed","lrc","match"].includes(job)){
   if(words.length!==1)return {};
   return {kinds:job==="speed"?["B","Y"]:job==="match"?["M"]:job==="lrc"?["L"]:null,
     help:job==="help",quality,speed:job==="speed"};
 }
 const requested=job==="bili"?"B":job==="yt"?"Y":null;
 if(requested)words.shift();
 if(requested&&!words.length)return {kinds:[requested],quality};
 let token=words.shift()||"",part=null,kind;
 if(words.length){
   if(words.length>1||!/^p[1-9]\d{0,3}$/i.test(words[0]))return {};
   part=Number(words[0].slice(1));
 }
 if(/^https?:\/\//i.test(token)){
   const u=new URL(token);
   if(u.username||u.password||u.port)return {};
   const host=u.hostname.toLowerCase();
   if(/^(?:(?:www|m)\.)?bilibili\.com$/.test(host)){
     const match=/^\/video\/(BV[a-z0-9]{10}|av[1-9]\d{0,17})\/?$/i.exec(u.pathname);
     if(!match)return {};
     token=match[1];kind="B";
     if(u.searchParams.has("p")){
       const pages=u.searchParams.getAll("p");
       if(part||pages.length!==1||!/^[1-9]\d{0,3}$/.test(pages[0]))return {};
       part=Number(pages[0]);
     }
   }else if(/^(?:(?:(?:www|m|music)\.)?youtube\.com|youtu\.be)$/.test(host)){
     kind="Y";
     if(host!=="youtu.be"&&u.pathname==="/watch"){
       const ids=u.searchParams.getAll("v");
       if(ids.length!==1)return {};
       token=ids[0];
     }else{
       const match=(host==="youtu.be"?/^\/([\w-]{11})\/?$/:/^\/(?:shorts|embed|live)\/([\w-]{11})\/?$/).exec(u.pathname);
       if(!match||u.searchParams.has("v"))return {};
       token=match[1];
     }
   }else return {};
 }
 kind=kind||requested||(/^BV[a-z0-9]{10}$/i.test(token)||/^av[1-9]\d+$/i.test(token)?"B":"Y");
 if(requested&&kind!==requested)return {};
 if(kind==="Y"?(part||!/^[\w-]{11}$/.test(token)):!/^(?:BV[a-z0-9]{10}|av[1-9]\d{0,17})$/i.test(token))return {};
 return {kinds:[kind],quality,item:part?{id:token,p:part}:{id:token}};
}

function reason(error,trace){
 const msg=String(error&&error.message||"");
 if(!error)return trace.fault||"FAILED";
 if(["VERIFICATION_REQUIRED","LOGIN_REQUIRED","SIGN_IN_PAGE","CONSENT_REQUIRED","NO_MEDIA_URL","NO_MATCHING_SOURCE"].includes(error.code))return error.code;
 if(trace.block)return trace.block;
 if(/请求频繁|429/.test(msg))return "LIMIT";
 if(/验证|访问受限|受限|AGE_CHECK|CONTENT_CHECK/.test(msg))return "ACCESS";
 if(/UNPLAYABLE/.test(msg))return "UNPLAYABLE";
 if(/受保护|签名|授权/.test(msg))return "PROTECTED";
 if(/分 P|分P/.test(msg))return "BAD_PART";
 if(/没有直接音源|没有可用|没有单文件/.test(msg))return "NO_SOURCE";
 if(/没有匹配/.test(msg))return "NO_LRC";
 if(/分段|文件长度|音源探测失败|预检/.test(msg)&&!trace.fault)return "BAD_RANGE";
 if(trace.fault)return trace.fault;
 if(/timeout|超时/i.test(msg))return "TIMEOUT";
 if(/网络/.test(msg))return "NETWORK";
 if(/页面|读取到搜索|播放器信息|返回格式/.test(msg))return "BAD_PAGE";
 return "FAILED";
}
function blocked(code){
 return ["LOGIN_REQUIRED","VERIFICATION_REQUIRED","CONSENT_REQUIRED","SIGN_IN_PAGE","LIMIT","ACCESS","HTTP401","HTTP403","HTTP412","HTTP429","COOLDOWN"].includes(code);
}
function traceClient(kind,trace,deadline){
 const site=kind==="M"?"B":kind;
 async function send(method,url,body,options){
   if(kind==="M"&&url==="https://www.youtube.com/watch?v=testVid430a"){
     return {data:"var ytInitialPlayerResponse = "+JSON.stringify({
       playabilityStatus:{status:"OK"},videoDetails:{videoId:"testVid430a",author:"Joseph活水",
       title:"Big Buck Bunny 60fps 4K Official Blender Foundation Short Film",lengthSeconds:"635"},
       streamingData:{adaptiveFormats:[{mimeType:"audio/mp4"}]}
     })+";"};
   }
   const remaining=deadline-Date.now();
   if(remaining<=0||trace.closed)throw Error("timeout");
   if(trace.block||cooldown.get(site)>Date.now())throw Object.assign(Error("访问受限"),{cooldown:10000});
   const config=Object.assign({},options,{timeout:Math.min(remaining,options.timeout||5000),withCredentials:false});
   const path=new URL(url).pathname;
   const step=kind==="L"?"lrc":path.endsWith("/spi")?"visitor":path.includes("/search/")||path==="/results"?"search":
     path.endsWith("/pagelist")?"parts":path.endsWith("/playurl")?"source":path==="/watch"?"watch":
     path.endsWith("/player")?"player":method==="head"?"head":"media";
   const start=Date.now();
   let response;
   try{
     response=method==="post"?await client.post(url,body,config):await client[method](url,config);
     return response;
   }catch(error){
     response=error.response;
     if(!response&&error.code!=="ERR_CANCELED"){
       trace.fault=/timeout|ECONNABORTED|ETIMEDOUT/i.test(String(error.code)+" "+error.message)?"TIMEOUT":"NETWORK";
     }
     throw error;
   }finally{
     const status=Number(response&&response.status);
     const httpStatus=Number.isInteger(status)&&status>=100&&status<=599?String(status):"-";
     if(status>=400 && status!==567)trace.fault="HTTP"+httpStatus;
     if([401,403,412,429].includes(status)){
       const after=(response.headers||{})["retry-after"];
       const wait=Number(after)*1000||Date.parse(after)-Date.now();
       trace.block="HTTP"+httpStatus;
       cooldown.set(site,Math.max(cooldown.get(site)||0,Date.now()+(wait>0?wait:status===429?60000:10000)));
     }
     trace.hops.push(step+"."+httpStatus+"."+Math.max(0,Date.now()-start));
   }
 }
 return {
   get:(url,c)=>send("get",url,null,c||{}),head:(url,c)=>send("head",url,null,c||{}),
   post:(url,b,c)=>send("post",url,b,c||{}),CancelToken:client.CancelToken
 };
}
function load(kind,trace,deadline){
 const net=traceClient(kind,trace,deadline);
 const settings={biliFallback:kind==="M"?"true":"off"};
 return ({B:loadB,Y:loadY,L:loadL,M:loadY})[kind]({exports:{}},
   key=>key==="axios"?net:require(key),{getUserVariables:()=>settings});
}
async function inspect(kind,cmd){
 const started=Date.now(),deadline=started+14500;
 const trace={hops:[]},steps=[];
 const plugin=load(kind,trace,deadline);
 const site=kind==="M"?"B":kind;
 async function step(key,title,fn){
   const t=Date.now();
   const entry={key,title,code:"SKIP",ms:0};
   steps.push(entry);
   if(t>=deadline){trace.closed=true;return;}
   if((cooldown.get(site)||0)>t){entry.code=steps.length===1?"COOLDOWN":"SKIP";return;}
   trace.fault="";
   let timer;
   try{
     const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("timeout")),Math.max(0,deadline-t));});
     entry.code=await Promise.race([Promise.resolve().then(()=>fn(entry)),timeout]);
   }catch(e){
     entry.code=reason(e,trace);
     if(e&&e.cooldown>0&&blocked(entry.code)){
       cooldown.set(site,Math.max(cooldown.get(site)||0,Date.now()+Number(e.cooldown)));
     }
   }
   finally{clearTimeout(timer);entry.ms=Math.max(0,Date.now()-t);}
   if(blocked(entry.code))cooldown.set(site,Math.max(cooldown.get(site)||0,Date.now()+10000));
 }
 if(kind==="L"){
   let song;
   await step("find","搜索",async()=>{
     const r=await plugin.search("Adele - Hello | 4:55",1,"lyric");
     song=r.data.find(x=>x.title==="Hello"&&x.artist==="Adele"&&Math.abs(Number(x.duration)-295)<=3);
     return song?"OK":"NO_LRC";
   });
   if(song)await step("sync","时间轴",async()=>{
     const lrc=(await plugin.getLyric(song)).rawLrc;
     const count=(lrc.match(/^\[\d+:\d+\.\d+\]/gm)||[]).length;
     return count>10?"OK":"PLAIN";
   });
 }else{
   if(!cmd.item&&kind!=="M"){
     const query=kind==="B"?"Big Buck Bunny":"Big Buck Bunny 60fps 4K Blender";
     const search=async()=>{
       const data=(await plugin.search(query,1,"music")).data;
       return data.some(x=>x.id===example[kind])?"OK":data.length?"NO_HIT":"EMPTY";
     };
     await step("find","搜索",search);
     if(cmd.speed&&steps[0].code==="OK")await step("again","重复搜",search);
   }
   const item=cmd.item||{id:kind==="M"?"testVid430a":example[kind]};
   const play=async entry=>{
     const src=await plugin.getMediaSource(item,cmd.quality);
     if(!src||!src.url)return "NO_SOURCE";
     if(kind==="M"&&(src.sourcePlatform!=="bilibili"||src.sourceId!==example.B))return "WRONG_ID";
     if(src.streamOnly)return "STREAM";
     if(src.fullLengthChecked===false||src.headers&&src.headers.Range)return "PARTIAL";
     if(!Number.isSafeInteger(src.size)||src.size<=0)return "NO_SOURCE";
     entry.volume=src.size<100000?"<0.1MB":(src.size/1000000).toFixed(1)+"MB";
     const info=src.audioInfo||{};
     if(!info.includesVideo && ["MP3","M4A"].includes(info.format))entry.volume+=" "+info.format;
     if(Number.isFinite(info.bitrate) && info.bitrate>=1000 && info.bitrate<=2000000)
       entry.volume+=" "+Math.round(info.bitrate/1000)+"kbps";
     return info.includesVideo?"MP4":"AUDIO";
   };
   await step("probe",kind==="M"?"模拟匹配":"取源",play);
   if(cmd.speed&&["AUDIO","MP4"].includes(steps[steps.length-1].code))await step("replay","复查",play);
 }
 trace.closed=true;
 return {kind,steps,hops:trace.hops.slice(0,25),core:plugin.version};
}
function rows(cmd,groups){
 const stamp=Date.now(),prefix="doc-"+stamp+"-"+(++sequence);
 const items=[],lines=["MusicFree Doctor "+version+" · "+new Date(stamp).toISOString(),
   (cmd.item?"指定ID"+(cmd.item.p?" p"+cmd.item.p:""):cmd.kinds[0]==="M"?"模拟缺地址":cmd.kinds[0]==="L"?"歌词样本":cmd.speed?"速度样本":"公开样片")+" · "+cmd.quality+" · ms"];
 for(const g of groups){
   lines.push(g.kind+"@"+g.core+" "+g.steps.map(s=>s.key+"="+s.code+"/"+s.ms+(s.volume?" "+s.volume:"")).join(" "));
   if(g.hops.length)lines.push(g.hops.join(" "));
   for(const step of g.steps){
     const label=labels[step.code]||step.code;
     const type=step.code==="OK"?"✓":step.code==="SKIP"?"–":["MP4","AUDIO"].includes(step.code)?"✓":"!";
     items.push({title:type+" "+names[g.kind]+" "+step.title,artist:label+(step.volume?" · "+step.volume:"")+" · "+step.ms+" ms"});
   }
 }
 items.unshift({title:"复制诊断报告",artist:"点右侧 ⋯ → 专辑，勿点播放",album:lines.join("\n")});
 return result(items.map((x,i)=>Object.assign({id:prefix+"-"+i},x)));
}
async function search(raw,page,type){
 if((type&&type!=="music")||Number(page)>1)return result([]);
 let cmd;
 try{cmd=parse(String(raw||""));}catch(_){return help(true);}
 if(!cmd)return result([]);
 if(!cmd.kinds)return help(!cmd.help);
 if(busy)return result([{id:"pending",title:"正在检查，请稍候",artist:"完成后下拉刷新"}]);
 busy=Promise.all(cmd.kinds.map(async kind=>{
   try{return await inspect(kind,cmd);}
   catch(_){return {kind,core:"?",hops:[],steps:[{key:"run",title:"诊断",code:"FAILED",ms:0}]};}
 }));
 try{return rows(cmd,await busy);}
 finally{busy=null;}
}
module.exports={
 platform:"Doctor",version,author:"Johnson Hu",appVersion:">=1.0.0",
 description:"MusicFree Doctor · 单曲搜索 check 或 check help。只读报告，首行 ⋯ → 专辑复制。仅做媒体预检。",
 srcUrl:"https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/plugins/MusicFreeDoctor.js",
 cacheControl:"no-store",primaryKey:["id"],supportedSearchType:["music"],defaultSearchType:"music",search
};
