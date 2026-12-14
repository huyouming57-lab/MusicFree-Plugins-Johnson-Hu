// Run only in a staging checkout. Keep main's subscription untouched.
const fs=require("node:fs");
const path=require("node:path");
const out=process.argv[2];
if(!out || path.resolve(out)===process.cwd())throw Error("Supply a separate staging directory");
const list=require("../plugins.json");
const prefix="https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/";
fs.mkdirSync(out,{recursive:true});
for (const plugin of list.plugins) {
  const name=plugin.name+".js";
  const code=fs.readFileSync(name,"utf8");
  if(plugin.url!==prefix+"main/"+name || !code.includes(plugin.url))throw Error("Unexpected release URL");
  const ref=process.argv[3];
  if(!ref || !/^[a-zA-Z0-9_-]*[a-zA-Z0-9]$/.test(ref) || ref==="main")throw Error("Specify an existing preview branch as the second argument");
  const url=prefix+ref+"/"+name;
  fs.writeFileSync(path.join(out,name),code.replace(plugin.url,url));
  plugin.url=url;
}
list.name+=" · Preview";
fs.writeFileSync(path.join(out,"plugins.json"),JSON.stringify(list,null,2)+"\n");
