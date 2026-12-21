// Package audited sources statically. Never download or eval code on a phone.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "../..");
const read = file => fs.readFileSync(path.join(root,file),"utf8");
const {plugins}=JSON.parse(read("subscriptions/plugins.json"));
const parts=plugins.map(({name})=>{
  const code=read("plugins/"+name+".js");
  const factory={bilibili:"B",Youtube:"Y",LRCLIB:"L"}[name];
  if(!factory)throw Error("Unmapped platform");
  return "function load"+factory+"(module,require,env){\n"+code+"\nreturn module.exports;\n}";
});
const bundle='// Generated with node tools/build-doctor.cjs. Edit tools/doctor-core.js.\n"use strict";\n'+
  read("dev/tools/doctor-core.js").replace("/* PLUGIN_FACTORIES */",()=>parts.join("\n"));
const target=path.join(root,"plugins/MusicFreeDoctor.js");
if(process.argv.includes("--check")){
  if(fs.readFileSync(target,"utf8")!==bundle)throw Error("Run node tools/build-doctor.cjs");
}else fs.writeFileSync(target,bundle);
