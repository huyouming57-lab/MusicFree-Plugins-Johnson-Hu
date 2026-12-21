// Build the same page with local downloads for the hosted static site.
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"../..");
const out=process.argv[2];
if(!out || [".","docs","plugins","subscriptions","dev"].some(p=>path.resolve(out)===path.resolve(root,p))) throw Error("Use a separate output directory");
const list=require("../../subscriptions/plugins-5.json");
const html=fs.readFileSync(path.join(root,"docs/index.html"),"utf8");
const ref='href="\'+release+file+\'"';
if(!html.includes(ref))throw Error("Check the download target in docs/index.html");
fs.mkdirSync(out,{recursive:true});
for(const {name,version,url} of list.plugins) {
  if(!html.includes(JSON.stringify([name,version]).slice(0,-1))) throw Error("Refresh "+name+" in docs/index.html");
  const file=path.basename(new URL(url).pathname);
  fs.copyFileSync(path.join(root,"plugins",file),path.join(out,file));
}
for(const feed of ["plugins.json","plugins-4.json","plugins-5.json"])
  fs.copyFileSync(path.join(root,"subscriptions",feed),path.join(out,feed));
fs.writeFileSync(path.join(out,"index.html"),html.replace(ref,'href="\'+file+\'"'));
