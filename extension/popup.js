import {allowedApplication,validateProfile,encryptProfile,decryptProfile} from "./profile.js";
import {matchRows,planFields} from "./plan.js";
import {workdayPage} from "./workday.js";
const $=id=>document.getElementById(id);
const msg=(text,error=false)=>{$("status").textContent=text;$("status").className="message"+(error?" error":"");$("status").hidden=false;};
let busy=false;
async function run(fn){
  if(busy)return;
  busy=true;for(const b of document.querySelectorAll("button"))b.disabled=true;
  try{await fn();}catch(e){msg(e?.message||"Operation failed; no action was submitted.",true);}
  finally{busy=false;for(const b of document.querySelectorAll("button"))b.disabled=false;$("password").value="";}
}
async function readFile(){
  const file=$("profile-file").files[0];if(!file)throw new Error("Select a profile file.");
  if(file.size>2000000)throw new Error("Profile file is too large.");
  try{return JSON.parse(await file.text());}catch{throw new Error("Invalid JSON profile.");}
}
async function setProfile(profile){
  await chrome.storage.session.setAccessLevel({accessLevel:"TRUSTED_CONTEXTS"});
  await chrome.storage.session.set({profile,defaultDescriptions:profile.experience.map(x=>x.description)});
  $("profile-file").value="";
  await render();
}
async function render(){
  const {profile}=await chrome.storage.session.get("profile");
  $("locked").hidden=!!profile;$("unlocked").hidden=!profile;
  $("status-pill").textContent=profile?"Unlocked":"Locked";$("status-pill").classList.toggle("open",!!profile);
  if(!profile)return;
  $("profile-summary").textContent=profile.experience.length+" work entries · "+profile.education.length+" education entries · "+profile.screening.length+" verified answers";
  const root=$("overrides");root.replaceChildren();
  profile.experience.forEach((e,i)=>{
    const label=document.createElement("label");label.textContent=e.company+" — "+e.title;label.htmlFor="override-"+i;
    const area=document.createElement("textarea");area.id=label.htmlFor;area.value=e.description;area.maxLength=10000;
    root.append(label,area);
  });
}
$("unlock").addEventListener("click",()=>run(async()=>{
  const raw=await readFile();
  const encrypted=raw?.format==="local-job-autofill-encrypted-v1";
  const profile=encrypted?await decryptProfile(raw,$("password").value):validateProfile(raw);
  await setProfile(profile);
  msg(encrypted?"Profile unlocked for this Chrome session.":"JSON imported into session memory. For real personal data, encrypt your profile file and remove unneeded plaintext copies.");
}));
$("encrypt").addEventListener("click",()=>run(async()=>{
  const profile=validateProfile(await readFile());
  const encrypted=await encryptProfile(profile,$("password").value);
  const url=URL.createObjectURL(new Blob([JSON.stringify(encrypted,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="candidate-profile.encrypted.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  msg("Encrypted profile download initiated. Keep the passphrase safe. The original JSON file is unchanged; remove plaintext copies yourself when no longer needed.");
}));
$("clear").addEventListener("click",()=>run(async()=>{
  await chrome.storage.session.clear();$("profile-file").value="";$("overrides").replaceChildren();await render();msg("Profile cleared from extension session memory.");
}));
$("save-overrides").addEventListener("click",()=>run(async()=>{
  const {profile}=await chrome.storage.session.get("profile");if(!profile)throw new Error("Unlock your profile first.");
  profile.experience.forEach((e,i)=>e.description=$("override-"+i).value);
  await chrome.storage.session.set({profile:validateProfile(profile)});msg("Descriptions updated for this session only.");
}));
$("reset-overrides").addEventListener("click",()=>run(async()=>{
  const {profile,defaultDescriptions}=await chrome.storage.session.get(["profile","defaultDescriptions"]);
  if(!profile)throw new Error("Unlock your profile first.");
  profile.experience.forEach((e,i)=>e.description=defaultDescriptions[i]??"");
  await chrome.storage.session.set({profile});await render();msg("Restored default descriptions.");
}));
$("fill").addEventListener("click",()=>run(async()=>{
  const {profile}=await chrome.storage.session.get("profile");
  if(!profile)throw new Error("Unlock your profile first.");
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  if(!tab?.id||!allowedApplication(tab.url))throw new Error("Open a recognized HTTPS Workday application page (myworkdayjobs.com /apply), sign in manually, then activate the extension.");
  const url=new URL(tab.url);
  const mode=$("mode").value;
  if(mode==="overwrite"&&!confirm("Replace recognized work and education fields with profile values? Extra rows will not be deleted. Personal and screening answers are still fill-empty only.")){msg("No changes made.");return;}
  const inject=async(action,extra={})=>{
    const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id,frameIds:[0]},world:"ISOLATED",func:workdayPage,args:[action,{origin:url.origin,path:url.pathname,...extra}]});
    if(!result?.result)throw new Error("The page changed or is not supported. Reopen the extension on that page.");
    return result.result;
  };
  msg("Inspecting the current application page…");
  let scan=await inject("scan");
  let added=0,failedAdds=0,blockedSubmit=false;
  for(const group of ["experience","education"]){
    // Only add rows in a recognized section, with a cap based on the profile.
    for(let n=0;n<profile[group].length;n++){
      const section=scan.groups[group];
      if(!section||!section.canAdd||!matchRows(group,section,profile[group],mode).add)break;
      const res=await inject("add",{group});if(!res.added){failedAdds++;blockedSubmit||=!!res.blockedSubmit;break;}
      added++;scan=await inject("scan");
    }
    if(blockedSubmit)break;
  }
  if(!blockedSubmit&&profile.personal.website_url&&scan.groups.links?.canAddWebsite){const res=await inject('add',{group:'website'});if(res.added){added++;scan=await inject('scan');}else{failedAdds++;blockedSubmit||=!!res.blockedSubmit;}}
  if(blockedSubmit){msg("Stopped: an unexpected form submission event was blocked while adding a row. Please review the form and send a layout diagnostic. No further autofill actions were taken.",true);return;}
  const plan=planFields(scan,profile,mode);
  // Individual matched values only; the complete candidate profile is never injected.
  const fill=plan.commands.length?await inject("fill",{commands:plan.commands}):{filled:0,skipped:0,warnings:[]};
  const warnings=[...new Set([...plan.warnings,...fill.warnings])];
  const status=[`${fill.filled} fields filled · ${added} rows added · ${fill.skipped} fields skipped`];
  if(failedAdds)status.push("Some rows could not be added automatically.");
  if(plan.unknown)status.push(plan.unknown+" unverified blank question(s) left unanswered.");
  if(!Object.keys(scan.groups).length)status.push("No supported sections detected on this page. Use Inspect page layout (read-only) and copy the diagnostic for troubleshooting.");
  else status.push("Detected: "+Object.entries(scan.groups).map(([g,s])=>g+(s.rows?` (${s.rows.length} rows)`:"" )).join(", ")+".");
  if(warnings.length)status.push(...warnings);
  status.push("Review and advance manually. Nothing was submitted.");
  msg(status.join("\n"));
}));
$("diagnose").addEventListener("click",()=>run(async()=>{
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  if(!tab?.id||!allowedApplication(tab.url))throw new Error("Open a recognized HTTPS Workday application page first.");
  const url=new URL(tab.url);
  const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id,frameIds:[0]},world:"ISOLATED",func:workdayPage,args:["diagnose",{origin:url.origin,path:url.pathname}]});
  if(!result?.result)throw new Error("Could not inspect this page.");
  $("diagnostic-text").value=JSON.stringify(result.result,null,2);
  $("diagnostic").hidden=false;
  msg("Layout report ready. No profile, answer values, or URL was copied. No form changes were made. Copy the report to share only if you choose.");
}));
render().catch(()=>msg("Could not initialize local session storage.",true));
