// Build the same page with local downloads for the hosted static site.
const fs=require("node:fs");
const path=require("node:path");
const out=process.argv[2];
if(!out || [".","docs"].some(p=>path.resolve(out)===path.resolve(p))) throw Error("Use a separate output directory");
const list=require("../plugins.json");
const html=fs.readFileSync("docs/index.html","utf8");
const ref='href="\'+release+name+\'.js"';
if(!html.includes(ref))throw Error("Check the download target in docs/index.html");
fs.mkdirSync(out,{recursive:true});
for(const {name,version} of list.plugins) {
  if(!html.includes(JSON.stringify([name,version]).slice(0,-1))) throw Error("Refresh "+name+" in docs/index.html");
  fs.copyFileSync(name+".js",path.join(out,name+".js"));
}
fs.copyFileSync("plugins.json",path.join(out,"plugins.json"));
fs.writeFileSync(path.join(out,"index.html"),html.replace(ref,'href="\'+name+\'.js"'));
