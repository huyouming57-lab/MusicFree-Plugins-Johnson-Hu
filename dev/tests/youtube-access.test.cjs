"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const source=fs.readFileSync(process.env.YOUTUBE_TEST_FILE || path.join(__dirname,"../../plugins/Youtube.js"),"utf8");
const id="aqz-KE-bpKQ";
const watch="https://www.youtube.com/watch?v="+id;
function fixture(html){
  const calls=[];
  const mod={exports:{}};
  const get=async url=>{
    calls.push(url);
    return {data:html};
  };
  Function("require","module","env",source)(()=>({get}),mod,{getUserVariables:()=>({})});
  return {calls,plugin:mod.exports};
}
const denied="var ytInitialPlayerResponse = "+JSON.stringify({
  playabilityStatus:{status:"LOGIN_REQUIRED",reason:"do-not-echo-server-message"}
})+";";
test("import, direct search and playback share access decisions for the same recording",async()=>{
  const {plugin,calls}=fixture(denied);
  await assert.rejects(plugin.importMusicItem(id));
  await assert.rejects(plugin.search(watch,1,"music"));
  for(const q of ["low","standard","super"])await assert.rejects(plugin.getMediaSource({id},q));
  assert.deepEqual(calls,[watch]);
});
test("login refusal exposes only the exact official watch link, never a playable source",async()=>{
  for(const body of [denied,'<a href="https://accounts.google.com/ServiceLogin">Sign in</a>']){
    const {plugin,calls}=fixture(body);
    await assert.rejects(plugin.getMediaSource({id}),e=>{
      assert.equal(e.code,body===denied?"LOGIN_REQUIRED":"SIGN_IN_PAGE");
      assert(!e.message.includes("do-not-echo"));
      assert.equal(e.watchUrl,watch);
      assert.equal(e.url,undefined);
      return true;
    });
    assert.deepEqual(calls,[watch]);
  }
});
