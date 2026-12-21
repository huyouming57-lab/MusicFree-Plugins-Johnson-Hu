const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const list=require("../../subscriptions/plugins-5.json");
const four=require("../../subscriptions/plugins-4.json");
const standard=require("../../subscriptions/plugins.json");
const original="Audiomack_0.1.1_12thNOV2026.js";
const base="https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/";
function site() {
  const html=fs.readFileSync(process.env.MUSICFREE_PAGE||path.join(__dirname,"../../docs/index.html"),"utf8");
  const values=[],rows=[],elements={};
  function el() {
    const children={};
    return {
      querySelector(k){return children[k]||=el();},
      setAttribute(k,v){this[k]=v;},removeAttribute(k){delete this[k];},
      addEventListener(k,v){this[k]=v;},appendChild(item){rows.push(item);}
    };
  }
  const doc={querySelector:k=>elements[k]||=el(),createElement:el};
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1],{
    URL,document:doc,navigator:{clipboard:{writeText:v=>values.push(v)}},setTimeout(){},clearTimeout(){}
  },{timeout:1000});
  return {elements,rows,values};
}
test("all three subscriptions, standalone downloads and copy links match the released versions",async()=>{
  const {elements,rows,values}=site();
  assert.equal(standard.plugins.length,3);
  assert.equal(four.plugins.length,4);
  assert.equal(list.plugins.length,5);
  assert.deepEqual(list.plugins.slice(0,4),four.plugins);
  assert.equal(list.plugins[4].name,"Doctor");
  assert.deepEqual(list.plugins.slice(0,3),standard.plugins);
  assert.equal(list.plugins[3].name,"Audiomack");
  assert.equal(list.plugins[3].version,"0.1.1");
  const originalBytes=fs.readFileSync(path.join(__dirname,"../../plugins",original));
  assert.equal(require("node:crypto").createHash("sha256").update(originalBytes).digest("hex"),
    "f18cf26d90d8a4c6a895a185a6d58dc8f820f16ad5915a6f828d4385a6a1a4df");
  if(process.env.MUSICFREE_PAGE)for(const feed of ["plugins.json","plugins-4.json","plugins-5.json"]){
    assert.deepEqual(fs.readFileSync(path.join(path.dirname(process.env.MUSICFREE_PAGE),feed)),
      fs.readFileSync(path.join(__dirname,"../../subscriptions",feed)));
  }
  assert.equal(rows.length,list.plugins.length);
  for(const key of ["#copy","#four","#stable"]) await elements[key].onclick();
  for(const [i,p] of list.plugins.entries()){
    const row=rows[i];
    const file=i===3?original:i===4?"MusicFreeDoctor.js":p.name+".js";
    assert.equal(p.url,base+"plugins/"+file);
    assert(row.innerHTML.includes(p.name+"<small>v"+p.version+"<"));
    const target=process.env.MUSICFREE_PAGE?file:p.url;
    assert(row.innerHTML.includes('download href="'+target+'"'));
    if(process.env.MUSICFREE_PAGE)assert(fs.readFileSync(path.join(path.dirname(process.env.MUSICFREE_PAGE),target))
      .equals(fs.readFileSync(path.join(__dirname,"../../plugins",target))));
    await row.querySelector("button").onclick();
  }
  assert.deepEqual(values,[base+"subscriptions/plugins-5.json",base+"subscriptions/plugins-4.json",base+"subscriptions/plugins.json",...list.plugins.map(p=>p.url)]);
});
test("official handoff drops tracking parameters and clears the previous link on invalid input",()=>{
  const {elements}=site(),field=elements["#video"],link=elements["#openVideo"];
  const id="aqz-KE-bpKQ",url="https://www.youtube.com/watch?v="+id;
  for(const raw of [id,url+"&t=300","https://youtu.be/"+id,"https://music.youtube.com/watch?v="+id]){
    field.value=raw;field.input();assert.equal(link.href,url);
  }
  for(const raw of ["",url+"&v=abcdefghijk","https://youtube.com.invalid/watch?v="+id,"javascript:alert(1)","https://a@youtube.com/watch?v="+id]){
    field.value=raw;field.input();assert.equal(link.href,undefined);
    assert.equal(link["aria-disabled"],"true");
  }
});
const {fullFile}=require("./full-file.cjs");
test("stock GET rejects error pages, missing bytes, wrong offsets and changed resources",async()=>{
  const src={url:"https://cdn.bilivideo.com/file",headers:{Range:"bytes=0-"},size:2048};
  for(const mode of ["html","short","offset","changed"]) {
    let calls=0;
    const http={get:async (u,c)=>{
      if(++calls===1){
        assert(!c.headers.Range);
        return {status:200,data:Buffer.alloc(mode==="short"?2047:2048),
          headers:{"content-type":mode==="html"?"text/html":"audio/mp4","content-length":2048}};
      }
      assert.equal(c.headers.Range,"bytes=1-");
      return {status:206,headers:{"content-range":mode==="offset"?"bytes 2-2047/2048":"bytes 1-2047/2048"},
        data:Buffer.alloc(2047,mode==="changed"?1:0)};
    }};
    await assert.rejects(fullFile(http,src),{code:"ERR_ASSERTION"});
    assert.equal(calls,["html","short"].includes(mode)?1:2);
  }
});
