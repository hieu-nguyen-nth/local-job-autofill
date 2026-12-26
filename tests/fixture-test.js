import {workdayPage} from "../extension/workday.js";
import {validateProfile} from "../extension/profile.js";
import {matchRows,planFields} from "../extension/plan.js";
const $=id=>document.getElementById(id);
let submitted=false;$("mock-form").addEventListener("submit",e=>{submitted=true;e.preventDefault();});
const addWork=()=>{
  const root=$("work-rows"),row=document.createElement("div");row.setAttribute("data-automation-id","workExperience-"+(root.children.length+1));
  row.innerHTML='<label>Job Title <input type="text"></label><label>Company <input type="text"></label><label>Location <input type="text"></label><label>From <input type="month" data-automation-id="startDate"></label><label>To <input type="month" data-automation-id="endDate"></label><label>I currently work here <input type="checkbox"></label><label>Role Description <textarea></textarea></label>';root.append(row);
};
const addEdu=()=>{
  const root=$("education-rows"),row=document.createElement("div");row.setAttribute("data-automation-id","education-"+(root.children.length+1));
  row.innerHTML='<label>School or University <input type="text"></label><label>Degree <select><option value="">Select One</option><option>MBA</option><option>BA</option></select></label><label>Field of Study <input type="text"></label><label>From <input type="month" data-automation-id="startDate"></label><label>To <input type="month" data-automation-id="endDate"></label>';root.append(row);
};
$("add-work").addEventListener("click",addWork);$("add-education").addEventListener("click",addEdu);addWork();addEdu();
$("add-website").addEventListener("click",()=>{const row=document.createElement("label");row.innerHTML='URL <input type="url" id="website-url">';$("website-rows").append(row);});
for(const [buttonId,listId] of [["timezone","time-options"],["existing-choice","existing-options"]]){
  const button=$(buttonId),list=$(listId);button.addEventListener("click",()=>{list.hidden=false;});
  for(const option of list.querySelectorAll("[role=option]")){option.addEventListener("click",()=>{button.textContent=option.textContent;list.hidden=true;});}
}
const result=$("result");
async function run(){
  const lines=[];function check(label,ok){lines.push((ok?"PASS":"FAIL")+" "+label);if(!ok)throw new Error(label);}
  const profile=validateProfile({version:1,personal:{first_name:"Alex",last_name:"Demo",email:"alex.demo@example.test",linkedin_url:"https://www.linkedin.com/in/fictional-demo-alex-placeholder-do-not-contact",website_url:"https://alex-demo.example.test"},experience:[
    {company:"Microsoft",title:"Product Analyst (Fictional)",location:"Redmond, WA",start_date:"2020-01",end_date:"2022-08",description:"Invented demo role at a hypothetical product team",current:false},
    {company:"NVIDIA",title:"Product Manager (Fictional)",location:"Santa Clara, CA",start_date:"2022-09",description:"Invented demo role at a hypothetical developer team",current:true}
  ],education:[{school:"University of Washington",degree:"MBA",field:"Business",start_date:"2024-08",end_date:"2026-05"},{school:"Arizona State University",degree:"BA",field:"Economics",start_date:"2016-08",end_date:"2020-05"}],screening:[
    {scope:"*",question:"Will you require sponsorship?",answer:"Yes"},
    {scope:"*",question:"Preferred region?",answer:"North America",answer_aliases:["North American region"],choice_only:true},
    {scope:"*",question:"Preferred time zone?",answer:"Pacific",answer_aliases:["Pacific time"],choice_only:true},
    {scope:"*",question:"Existing choice?",answer:"Different answer",choice_only:true},
    {scope:"*",question:"Choice only prompt?",answer:"Approved option",choice_only:true}
  ]});
  const cmd=(action,extra={})=>workdayPage(action,{testMode:true,...extra});
  let scan=await cmd("scan");
  for(const group of ["experience","education"]){
    while(matchRows(group,scan.groups[group],profile[group],"blank").add){
      const a=await cmd("add",{group});check("add one "+group+" entry",a.added);
      scan=await cmd("scan");
    }
  }
  if(scan.groups.links?.canAddWebsite){const a=await cmd("add",{group:"website"});check("add a single website entry",a.added);scan=await cmd("scan");}
  const plan=planFields(scan,profile,"blank");const applied=await cmd("fill",{commands:plan.commands});
  check("multiple work and education entries",$("work-rows").children.length===2&&$("education-rows").children.length===2);
  check("all planned fields applied",applied.skipped===0&&applied.filled===plan.commands.length);
  check("company and title",$("work-rows").children[0].querySelectorAll("input")[0].value==="Product Analyst (Fictional)"&&$("work-rows").children[1].querySelectorAll("input")[1].value==="NVIDIA");
  check("date and current employment",$("work-rows").children[0].querySelectorAll("input")[3].value==="2020-01"&&$("work-rows").children[1].querySelector("input[type=checkbox]").checked);
  check("education dropdown",$("education-rows").children[0].querySelector("select").value==="MBA");
  check("verified answer and unverified blank",document.querySelector("input[name=sponsor][value=Yes]").checked&&$("unknown").value===""&&plan.unknown===2);
  check("native dropdown uses the approved alternative label",$("region").value==="na");
  check("custom dropdown uses the approved alternative label",$("timezone").textContent==="Pacific time");
  check("existing custom dropdown choice is preserved",$("existing-choice").textContent==="Already selected"&&$("existing-options").hidden);
  check("choice-only answer cannot be inserted into a text box",$("choice-only-text").value==="");
  check("LinkedIn and website URL fields",$("linkedin").value===profile.personal.linkedin_url&&$("website-url").value===profile.personal.website_url);
  check("no submission",!submitted);
  scan=await cmd("scan");const second=planFields(scan,profile,"blank");check("second fill doesn't overwrite populated values",second.commands.length===0);
  result.textContent=lines.join("\n")+"\nALL TESTS PASSED";
}
const runButton=$("run-demo");
async function runDemo(){
  if(runButton)runButton.disabled=true;
  result.textContent="Filling the local demo form…";
  try{await run();}catch(e){result.textContent+="\nFAIL: "+e.message;}
}
if(runButton){
  runButton.addEventListener("click",runDemo);
  $("reset-demo").addEventListener("click",()=>window.location.reload());
  if(new URLSearchParams(location.search).has("autorun"))runDemo();
}else runDemo();
