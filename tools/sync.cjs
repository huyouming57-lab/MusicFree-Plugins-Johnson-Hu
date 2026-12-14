// Keep the installation files standalone. Edit the conversion data and LRC
// parser in LRCLIB, and ranking/automatic lookup in Youtube, then sync.
const fs = require("node:fs");
const read = name => fs.readFileSync(name+".js","utf8");
const check = process.argv.includes("--check");
function replace(text, start, end, source, sourceEnd=end) {
  function range(s, until) {
    const a=s.indexOf(start), b=s.indexOf(until,a);
    if (a<0 || b<0) throw Error("Missing boundary "+start);
    return [a,b];
  }
  const [a,b]=range(text,end);
  return text.slice(0,a)+source.slice(...range(source,sourceEnd))+text.slice(b);
}
function save(name,code) {
  if (read(name)===code) return;
  if (check) throw Error("Run node tools/sync.cjs for "+name);
  fs.writeFileSync(name+".js",code);
}
const lyrics=read("LRCLIB");
let yt=replace(read("Youtube"),"/* Unihan","function fold",lyrics,"function clean");
yt=replace(yt,"function parseLrc","async function autoLyric",lyrics,"function similarity");
save("Youtube",yt);
const b=read("bilibili");
const first=b.includes("/* Unihan") ? "/* Unihan" : "function fold";
save("bilibili",b.slice(0,b.indexOf(first))+yt.slice(yt.indexOf("/* Unihan"),yt.indexOf("module.exports ="))
  .replace("http.get(","axios.get(")+b.slice(b.indexOf("module.exports =")));
