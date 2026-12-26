import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {validateProfile,encryptProfile,decryptProfile,allowedApplication,verifiedAnswer} from "../extension/profile.js";
import {matchRows,planFields} from "../extension/plan.js";
import {workdayPage} from "../extension/workday.js";
const profile=validateProfile({version:1,personal:{first_name:"Fictional"},experience:[
  {company:"Example Labs",title:"Product Manager",start_date:"2021-03",end_date:"2023-07",description:"Example",current:false},
  {company:"Example Bank",title:"Platform Lead",start_date:"2023-08",current:true}
],education:[{school:"Example University",degree:"MBA"}],screening:[
  {scope:"*",question:"Will you require sponsorship?",answer:"Yes"},
  {scope:"example.wd5.myworkdayjobs.com",question:"Will you require sponsorship?",answer:"No"}
]});
test("profile validation rejects invalid dates and duplicates",()=>{
  assert.throws(()=>validateProfile({version:1,experience:[{company:"X",title:"Y",start_date:"2023-01-01"}]}));
  assert.throws(()=>validateProfile({version:1,screening:[{scope:"*",question:"Q",answer:"Y"},{scope:"*",question:" q ",answer:"N"}]}));
});
test("strict URL allowlist excludes lookalikes, HTTP, listings, and non-Workday pages",()=>{
  assert.ok(allowedApplication("https://nvidia.wd5.myworkdayjobs.com/en-US/Careers/job/Position/apply"));
  for(const u of ["https://nvidia.wd5.myworkdayjobs.com.evil.com/apply","http://nvidia.wd5.myworkdayjobs.com/apply","https://nvidia.wd5.myworkdayjobs.com/job/Position","https://evil.com/apply","https://nvidia.wd5.myworkdayjobs.com:444/apply","https://notion.so/apply"])assert.equal(allowedApplication(u),false,u);
});
test("encrypted profile round trip, wrong password and tampering",async()=>{
  const password="fictional-test-passphrase";
  const encrypted=await encryptProfile(profile,password);
  assert.equal(JSON.stringify(encrypted).includes("Example Labs"),false);
  assert.deepEqual(await decryptProfile(encrypted,password),profile);
  await assert.rejects(()=>decryptProfile(encrypted,"incorrect-passphrase"));
  const tampered={...encrypted,data:(encrypted.data[0]==="A"?"B":"A")+encrypted.data.slice(1)};
  await assert.rejects(()=>decryptProfile(tampered,password));
});
test("screening requires exact text and prefers employer-specific scope",()=>{
  assert.equal(verifiedAnswer(profile,"example.wd5.myworkdayjobs.com","Will you require sponsorship?"),"No");
  assert.equal(verifiedAnswer(profile,"other.wd2.myworkdayjobs.com","Will you require sponsorship?"),"Yes");
  assert.equal(verifiedAnswer(profile,"example.wd5.myworkdayjobs.com","Will you require sponsorship now or in the future?"),undefined);
});
const row=(i,identity,fields=[])=>({index:i,identity,fields});
test("fill empty matches identities, does not mix unmatched existing records",()=>{
  const section={rows:[row(0,{company:"Unrelated",title:"Other"}),row(1,{})]};
  const m=matchRows("experience",section,profile.experience,"blank");
  assert.equal(m.mapped.has(0),false);assert.equal(m.add,0);assert.equal(m.unmatched,1);
});
test("overwrite can map unmatched existing row but never removes extras",()=>{
  const section={rows:[row(0,{company:"Unrelated",title:"Other"}),row(1,{company:"Example Bank",title:"Platform Lead"}),row(2,{company:"Extra"})]};
  const m=matchRows("experience",section,profile.experience,"overwrite");
  assert.equal(m.mapped.get(0),0);assert.equal(m.mapped.get(1),1);assert.equal(m.extra,1);assert.equal(m.mapped.has(2),false);
});
test("screening blanks only, unknown stays unanswered, date never invents a day",()=>{
  const scan={hostname:"example.wd5.myworkdayjobs.com",warnings:[],groups:{experience:{rows:[row(0,{},[
    {id:"d",key:"start_date",part:"day",kind:"date",current:"",blank:true},
    {id:"t",key:"title",kind:"text",current:"",blank:true}
  ])]},screening:{fields:[
    {id:"q1",question:"Will you require sponsorship?",kind:"text",current:"",blank:true},
    {id:"q2",question:"Will you now or later require sponsorship?",kind:"text",current:"",blank:true},
    {id:"q3",question:"Will you require sponsorship?",kind:"text",current:"Yes",blank:false}
  ]}}};
  const p=planFields(scan,profile,"overwrite");assert.deepEqual(p.commands.map(c=>c.id),["t","q1"]);assert.equal(p.commands[1].value,"No");assert.equal(p.unknown,1);
});

const field=(id,key,kind,current,part=null)=>({id,key,kind,current,part,blank:current===""||current===false});
test("blank mode fills a matched role without replacing an existing description",()=>{
  const scan={hostname:"example.wd5.myworkdayjobs.com",groups:{experience:{rows:[row(0,{company:"Example Labs",title:"Product Manager"},[
    field("company","company","text","Example Labs"),field("title","title","text","Product Manager"),
    field("description","description","text","My customized description"),field("start","start_date","month","","full")
  ])]}}};
  const result=planFields(scan,profile,"blank");
  assert.deepEqual(result.commands,[{id:"start",value:"2021-03",expected:"",overwrite:false}]);
});
test("overwrite replaces only supported experience fields, preserving personal and screening answers",()=>{
  const scan={hostname:"example.wd5.myworkdayjobs.com",groups:{
    experience:{rows:[row(0,{company:"Example Labs",title:"Product Manager"},[field("description","description","text","Old description")])]},
    personal:{rows:[row(0,{},[field("name","first_name","text","Existing name")])]},
    screening:{fields:[{id:"q",question:"Will you require sponsorship?",kind:"radio",current:"Yes",blank:false}]}
  }};
  assert.deepEqual(planFields(scan,profile,"overwrite").commands,[{id:"description",value:"Example",expected:"Old description",overwrite:true}]);
});
test("empty rows are allocated in profile order, then only missing rows are requested",()=>{
  const section={rows:[row(0,{},[])]};
  const first=matchRows("experience",section,profile.experience,"blank");
  assert.equal(first.mapped.get(0),0);assert.equal(first.add,1);
  const second=matchRows("experience",{rows:[...section.rows,row(1,{},[])]},profile.experience,"blank");
  assert.deepEqual([...second.mapped],[[0,0],[1,1]]);assert.equal(second.add,0);
});
test("ambiguous duplicate role identities and partially populated unanchored rows are left untouched",()=>{
  const entries=[{...profile.experience[0]},{...profile.experience[0],start_date:"2020-01"}];
  const section={rows:[row(0,{company:"Example Labs",title:"Product Manager"}),row(1,{},[field("desc","description","text","Existing details")])]};
  const result=matchRows("experience",section,entries,"blank");
  assert.equal(result.mapped.size,0);assert.equal(result.unmatched,2);assert.equal(result.add,0);
});
test("current employment never writes an end date and preserves a populated end date in blank mode",()=>{
  const scan={hostname:"example.wd5.myworkdayjobs.com",groups:{experience:{rows:[row(0,{company:"Example Bank",title:"Platform Lead"},[
    field("current","current","checkbox",false),field("end","end_date","month","2025-01","full"),field("start","start_date","month","","full")
  ])]}}};
  assert.deepEqual(planFields(scan,profile,"blank").commands.map(x=>x.id),["start"]);
  assert.deepEqual(planFields(scan,profile,"overwrite").commands.map(x=>x.id),["current","start"]);
});
test("separate month and year controls are filled without guessing a day",()=>{
  const scan={hostname:"example.wd5.myworkdayjobs.com",groups:{experience:{rows:[row(0,{company:"Example Labs",title:"Product Manager"},[
    field("month","start_date","select","","month"),field("year","start_date","text","","year"),field("date","end_date","date","","day")
  ])]}}};
  const result=planFields(scan,profile,"blank");
  assert.deepEqual(result.commands.map(x=>[x.id,x.value]),[["month","03"],["year","2021"]]);
  assert.ok(result.warnings.some(w=>w.includes("date format")));
});
test("screening questions stay scoped to employer or explicitly global answers",()=>{
  const local=validateProfile({version:1,screening:[{scope:"example.wd5.myworkdayjobs.com",question:"Question A",answer:"My answer"}]});
  const groups={screening:{fields:[{id:"q",question:"Question A",kind:"text",current:"",blank:true}]}};
  assert.equal(planFields({hostname:"another.wd5.myworkdayjobs.com",groups},local,"blank").commands.length,0);
  assert.equal(planFields({hostname:"example.wd5.myworkdayjobs.com",groups},local,"blank").commands[0].value,"My answer");
});
test("injected page handler rejects lookalikes, navigation changes and unsupported actions before DOM access",async()=>{
  const run=(url,action,payload)=>runInNewContext(`(${workdayPage.toString()})`,{location:new URL(url)})(action,payload);
  const legitimate="https://example.wd5.myworkdayjobs.com/job/Role/apply";
  const target=new URL(legitimate),payload={origin:target.origin,path:target.pathname};
  for(const url of ["https://example.wd5.myworkdayjobs.com.evil.test/job/Role/apply","http://example.wd5.myworkdayjobs.com/job/Role/apply",legitimate+"/changed","https://example.wd5.myworkdayjobs.com/job/Other/apply"]){
    await assert.rejects(()=>run(url,"scan",payload),/Not an approved Workday application page/);
  }
  await assert.rejects(()=>run(legitimate,"submit",payload),/Unsupported action/);
  await assert.rejects(()=>run(legitimate,"add",{...payload,group:"screening"}),/Only work, education and website rows can be added/);
});
test("extension has no broad host permissions or network capability in its popup",()=>{
  const manifest=JSON.parse(readFileSync(new URL("../extension/manifest.json",import.meta.url),"utf8"));
  assert.deepEqual(manifest.permissions,["activeTab","scripting","storage"]);
  assert.equal(manifest.host_permissions,undefined);assert.equal(manifest.content_scripts,undefined);
  assert.match(manifest.content_security_policy.extension_pages,/connect-src 'none'/);
});
test("approved alternative choice labels survive profile validation, but duplicates are rejected",()=>{
  const answer={scope:"*",question:"Which option?",answer:"Preferred option",answer_aliases:["Alternative option"],choice_only:true};
  assert.deepEqual(validateProfile({version:1,screening:[answer]}).screening,[answer]);
  assert.throws(()=>validateProfile({version:1,screening:[{...answer,answer_aliases:["preferred option"]}]}),/distinct/);
  assert.throws(()=>validateProfile({version:1,screening:[{...answer,choice_only:"true"}]}),/choice_only/);
});
test("verified choice alternatives only reach matching blank choice controls",()=>{
  const p=validateProfile({version:1,screening:[{scope:"*",question:"Which option?",answer:"Correct",answer_aliases:["Also correct"],choice_only:true}]});
  const scan=fields=>({hostname:"example.wd5.myworkdayjobs.com",groups:{screening:{fields}}});
  const q={id:"screening:which option?",question:"Which option?",current:"Select One",blank:true};
  for(const kind of ["select","radio","custom"]){const result=planFields(scan([{...q,kind}]),p,"overwrite");assert.deepEqual(result.commands,[{id:q.id,value:"Correct",expected:"Select One",overwrite:false,alternatives:["Also correct"]}]);}
  assert.equal(planFields(scan([{...q,kind:"text"}]),p,"blank").commands.length,0);
  assert.equal(planFields(scan([{...q,kind:"custom",blank:false,current:"Existing answer"}]),p,"overwrite").commands.length,0);
  assert.equal(planFields(scan([{...q,kind:"select",question:"Which other option?"}]),p,"blank").commands.length,0);
});
test('new optional professional links validate and preserve compatibility with older profiles',()=>{
  const old=validateProfile({version:1});assert.equal(old.personal.linkedin_url,'');assert.equal(old.personal.website_url,'');
  const p=validateProfile({version:1,personal:{linkedin_url:'https://www.linkedin.com/in/test-profile',website_url:'https://example.test/portfolio'}});assert.equal(p.personal.linkedin_url,'https://www.linkedin.com/in/test-profile');
  assert.throws(()=>validateProfile({version:1,personal:{linkedin_url:'https://other.example/test'}}),/LinkedIn/);assert.throws(()=>validateProfile({version:1,personal:{website_url:'javascript:alert(1)'}}),/website URL/);
});
test('professional links fill recognized blank text fields only and never overwrite',()=>{
  const p=validateProfile({version:1,personal:{linkedin_url:'https://linkedin.com/in/example',website_url:'https://example.test'}});
  const scan={hostname:'example.wd5.myworkdayjobs.com',groups:{links:{fields:[field('links:linkedin_url','linkedin_url','text',''),field('links:website_url','website_url','text','https://existing.test')]}}};
  assert.deepEqual(planFields(scan,p,'overwrite').commands,[{id:'links:linkedin_url',value:p.personal.linkedin_url,expected:'',overwrite:false}]);
});
test('generic Masters choice matches a unique MBA at the same school without duplicating it',()=>{
  const entries=[{school:'Example University',degree:'Master of Business Administration'},{school:'Example College',degree:'Bachelor of Science'}];
  const match=matchRows('education',{rows:[row(0,{school:'Example University',degree:"Master's Degree"})]},entries,'blank');assert.equal(match.mapped.get(0),0);assert.equal(match.add,1);
  const conflict=matchRows('education',{rows:[row(0,{school:'Example University',degree:'Master of Science'})]},entries,'blank');assert.equal(conflict.mapped.size,0);assert.equal(conflict.add,0);
});
