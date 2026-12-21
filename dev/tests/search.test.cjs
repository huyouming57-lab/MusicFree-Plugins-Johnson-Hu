// Fixed offline ranking corpus. Synthetic IDs only. No platform hit-rate claims.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const songs=[
  ["周杰倫","晴天|夜曲|稻香|七里香|青花瓷"],
  ["孫燕姿","遇見|天黑黑|綠光|開始懂了|我懷念的"],
  ["林俊傑","江南|曹操|修煉愛情|小酒窩|可惜沒如果"],
  ["陳奕迅","十年|浮誇|孤勇者|富士山下|好久不見"],
  ["王菲","紅豆|傳奇|流年|匆匆那年|旋木"],
  ["Adele","Hello|Skyfall|Easy On Me|Rolling in the Deep|Someone Like You"],
  ["Coldplay","Yellow|Fix You|Clocks|Paradise|Viva La Vida"],
  ["Taylor Swift","Love Story|Blank Space|Style|Cardigan|Anti-Hero"],
  ["Bruno Mars","Grenade|Treasure|Just the Way You Are|Locked Out of Heaven|Marry You"],
  ["Billie Eilish","Ocean Eyes|Bad Guy|Birds of a Feather|Lovely|Wildflower"],
  ["宇多田ヒカル","First Love|光|花束を君に|Automatic|One Last Kiss"],
  ["YOASOBI","夜に駆ける|アイドル|怪物|群青|勇者"],
  ["米津玄師","Lemon|馬と鹿|春雷|感電|ピースサイン"],
  ["あいみょん","マリーゴールド|裸の心|愛を伝えたいだとか|ハルノヒ|君はロックを聴かない"],
  ["Ado","新時代|踊|唱|うっせぇわ|逆光"],
  ["아이유","좋은 날|밤편지|팔레트|너랑 나|라일락"],
  ["방탄소년단","봄날|작은 것들을 위한 시|불타오르네|피 땀 눈물|하루만"],
  ["태연","사계|그대라는 시|불티|만약에|들리나요"],
  ["악뮤","낙하|시간과 낙엽|오랜 날 오랜 밤|얼음들|사람들이 움직이는 게"],
  ["블랙핑크","휘파람|불장난|마지막처럼|뚜두뚜두|붐바야"]
].flatMap(([artist,list])=>list.split("|").map(title=>({artist,title})));
function corpus({title,artist},i) {
  const versions=["","Live","Cover","Remix","DJ"];
  const wanted=i%versions.length;
  const query=artist+" "+title+(wanted?" "+versions[wanted]:"");
  const rows=["教程","DJ","Cover","Live","Remix","Official Audio","合集"].map((v,n)=>({
    id:"v"+String(i*10+n).padStart(10,"0"),artist,title:title+" ("+v+")"
  }));
  const target=rows[[5,3,2,4,1][wanted]].id;
  rows.push(rows[1],{id:"x"+String(i).padStart(10,"0"),artist:"Another",title});
  return {query,rows,target};
}
for(const name of ["bilibili","Youtube"])test(name+" ranking on 100 offline queries",async()=>{
  let rows;
  const http={get:async u=>{
    if(u.includes("/spi"))return {data:{code:0,data:{b_3:"one",b_4:"two"}}};
    if(u.includes("/search/type"))return {data:{code:0,data:{numPages:1,result:rows.map(r=>({
      bvid:r.id,title:r.title,author:r.artist,duration:"3:15"
    }))}}};
    return {data:"var ytInitialData = "+JSON.stringify({contents:rows.map(r=>({videoRenderer:{
      videoId:r.id,title:r.title,ownerText:r.artist,lengthText:"3:15"
    }}))})+";"};
  }};
  const mod={exports:{}};
  const source=fs.readFileSync(path.join(process.env.CORPUS_ROOT || path.join(__dirname,"../../plugins"),name+".js"),"utf8");
  Function("module","require",source)(mod,n=>n==="axios"?http:{decode:x=>x});
  let first=0,top3=0,dup=0,total=0;
  for(const sample of songs.map(corpus)){
    rows=sample.rows;
    const ids=(await mod.exports.search(sample.query,1,"music")).data.map(r=>r.id);
    first+=Number(ids[0]===sample.target);
    top3+=Number(ids.slice(0,3).includes(sample.target));
    dup+=ids.length-new Set(ids).size;
    total+=ids.length;
  }
  console.log(name,{first,top3,dup,total});
  assert.equal(songs.length,100);
  assert(first>=95 && top3>=99 && dup/total<=0.02);
  rows=[{id:"no000000000",artist:"翻唱",title:"遇见 Cover"},
        {id:"ok000000000",artist:"孫燕姿",title:"遇見"}];
  assert.equal((await mod.exports.search("孙燕姿 遇见",1,"music")).data[0].id,"ok000000000");
});
test("Bilibili pagination drops repeated videos but retains separate parts",async()=>{
  const mod={exports:{}};
  const get=async(u,c)=>{
    if(u.includes("/spi"))return {data:{code:0,data:{b_3:"one",b_4:"two"}}};
    const parts=c.params.page===1?[21,22]:[22,23];
    return {data:{code:0,data:{numPages:2,result:parts.map(cid=>({cid,bvid:"BV1234567890",title:"Song",author:"Artist",duration:192}))}}};
  };
  Function("module","require",fs.readFileSync(path.join(__dirname,"../../plugins/bilibili.js"),"utf8"))(mod,n=>n==="axios"?{get}:{decode:x=>x});
  const list=async p=>(await mod.exports.search("song",p,"music")).data.map(x=>x.id);
  assert.deepEqual(await list(1),[21,22]);
  assert.deepEqual(await list(2),[23]);
  assert.deepEqual(await list(2),[23]);
});
