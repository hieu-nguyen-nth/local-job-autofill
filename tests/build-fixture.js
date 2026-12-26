import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const files=["extension/profile.js","extension/plan.js","extension/workday.js","tests/fixture-test.js"];
const js=files.map(p=>fs.readFileSync(path.join(root,p),"utf8").replace(/^import .*;\s*$/gm,"").replace(/^export\s+/gm,"")).join("\n").replace(/<\/script/gi,"<\\/script");
const html=fs.readFileSync(path.join(root,"tests/fixture.html"),"utf8").replace('<script type="module" src="fixture-test.js"></script>',()=>'<script type="module">\n'+js+'\n</script>');
fs.mkdirSync(path.join(root,"tests/browser-test"),{recursive:true});
fs.writeFileSync(path.join(root,"tests/browser-test/fixture.html"),html);
