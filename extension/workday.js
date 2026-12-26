// Self-contained injection function. It runs in Chrome's isolated world.
// No profile is attached to the page. The popup sends only matched field values.
export async function workdayPage(action, payload={}) {
  const norm=v=>String(v??"").trim().replace(/\s+/g," ").replace(/\s*\*\s*$/,"").toLowerCase();
  const safeHost=/^[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com$/i;
  const live=location.protocol==="https:" && !location.port && !location.username && !location.password && safeHost.test(location.hostname) &&
    /\/apply(?:\/|$)/i.test(location.pathname) && location.origin===payload.origin && location.pathname===payload.path;
  // The test harness calls this directly, not through the extension.
  const test=payload.testMode===true && location.protocol==="file:" && /\/fixture\.html$/.test(location.pathname);
  if(!live&&!test) throw new Error("Not an approved Workday application page.");
  if(!["scan","add","fill","diagnose"].includes(action)) throw new Error("Unsupported action.");

  const pause=ms=>new Promise(r=>setTimeout(r,ms));
  const visible=el=>el instanceof HTMLElement && el.isConnected && !el.closest("[hidden],[aria-hidden='true']") &&
    el.getClientRects().length>0 && getComputedStyle(el).visibility!=="hidden" && getComputedStyle(el).display!=="none";
  const writable=el=>visible(el)&&!el.disabled&&!el.readOnly&&el.getAttribute("aria-disabled")!=="true";
  const textOf=el=>el?.textContent?.trim()??"";
  const labelText=el=>{if(!el)return "";const copy=el.cloneNode(true);copy.querySelectorAll?.("input,select,textarea,button,[hidden],[aria-hidden='true']").forEach(x=>x.remove());return textOf(copy);};
  const linkedLabel=el=>String(el.getAttribute("aria-labelledby")??"").split(/\s+/).filter(Boolean)
    .map(id=>labelText(document.getElementById(id))).filter(Boolean).join(" ");
  const baseLabel=el=>el.getAttribute("aria-label")||linkedLabel(el)||Array.from(el.labels??[]).map(labelText).join(" ")||
    labelText(el.closest("label"));
  const fieldWrapper=el=>el.closest("[data-automation-id^='formField'],[data-automation-id^='dateField'],fieldset,[data-field]");
  const wrapperLabel=el=>{
    const w=fieldWrapper(el);
    return labelText(w?.querySelector("legend,label,[data-automation-id='fieldLabel']"))||w?.getAttribute("aria-label")||linkedLabel(w??el);
  };
  const label=el=>baseLabel(el)||wrapperLabel(el);
  const auto=el=>[el.getAttribute("data-automation-id"),el.name,el.id,fieldWrapper(el)?.getAttribute("data-automation-id"),fieldWrapper(el)?.getAttribute("data-field")].filter(Boolean).join(" ");
  const searchable=el=>norm([label(el),wrapperLabel(el),auto(el)].join(" ")).replace(/[_-]/g," ");
  const compact=el=>searchable(el).replace(/[^a-z0-9]/g,"");
  const texts={experience:["work experience","employment history","work history"],education:["education"],website:["websites","personal websites","portfolio websites"],personal:["my information","personal information","contact information"],screening:["application questions","screening questions","voluntary disclosures","voluntary self identification","voluntary self-identification","self identify","self-identification","voluntary self-identification of disability","voluntary self-identification of veteran status","self-identification of disability"]};
  const sectionIds={experience:["workexperience","workexperiencesection","workexperiencecontainer","employmenthistory"],education:["education","educationsection","educationcontainer","educationexperience","educationexperiencesection"],website:["websites","websitesection","websitessection","websitecontainer"],personal:["myinformation","personalinformation","contactinformation"],screening:["applicationquestions","questionnaire","voluntarydisclosures","selfidentify","selfidentification","voluntaryselfidentification","disabilityselfidentification","veteranstatusidentification"]};
  const isAdd=(el,group)=>{
    if(!writable(el)||el.tagName!=="BUTTON")return false;
    const specific={experience:"work experience",education:"education",website:"website"}[group];if(!specific)return false;
    if(![norm(el.textContent),norm(el.getAttribute("aria-label"))].some(t=>["add","add "+specific,"add another"].includes(t)))return false;
    // Workday sometimes renders its React Add action with type=submit. Only its exact
    // structural identifier is accepted; ordinary submit controls remain prohibited.
    return el.type==="button"||(el.type==="submit"&&norm(el.getAttribute("data-automation-id"))==="add-button"&&["formaction","formmethod","formtarget","formenctype"].every(a=>el.getAttribute(a)===null));
  };
  const anchorKey={experience:"company",education:"school"};
  const controlSelector="input:not([type=hidden]):not([type=file]):not([type=password]):not([type=submit]):not([type=button]):not([type=reset]),textarea,select,button[aria-haspopup=listbox],button[role=combobox]";
  let controlCache=new WeakMap(),classificationCache=new WeakMap();
  const controls=root=>{if(!controlCache.has(root))controlCache.set(root,Array.from(root.querySelectorAll(controlSelector)).filter(writable));return controlCache.get(root);};
  const resetCaches=()=>{controlCache=new WeakMap();classificationCache=new WeakMap();};
  const headingNorm=v=>norm(v).replace(/:$/,"");
  const allHeadingNames=new Map();
  for(const [group,names] of Object.entries(texts))for(const name of names)allHeadingNames.set(name,group);
  for(const name of ["skills","languages","certifications","licenses and certifications","resume/cv","resume","attachments","social network urls","references","review","terms and conditions","additional information"])allHeadingNames.set(name,"boundary");
  // Some Workday tenants render section captions as ordinary DIV or SPAN elements.
  // Only exact, short, visible labels qualify, and nested copies of a label are deduplicated.
  function headings(){
    const found=[];
    for(const e of document.querySelectorAll("h1,h2,h3,h4,h5,h6,[role=heading],legend,div,span,p,[data-automation-id]")){
      if(["INPUT","TEXTAREA","SELECT","BUTTON","LABEL","OPTION"].includes(e.tagName))continue;
      const raw=e.textContent;if(!raw||raw.length>140)continue;
      const t=headingNorm(raw);if(!allHeadingNames.has(t)||!visible(e)||e.closest("label,button,[role=option],select"))continue;
      found.push({el:e,group:allHeadingNames.get(t),text:t});
    }
    return found.filter(a=>!found.some(b=>a.el!==b.el&&a.text===b.text&&a.el.contains(b.el)));
  }
  // A section can be a bounded run of siblings, not necessarily one enclosing DOM element.
  function siblingScope(nodes){
    return {contains:el=>nodes.some(n=>n===el||n.contains(el)),querySelectorAll:selector=>[...new Set(nodes.flatMap(n=>[...(n.matches(selector)?[n]:[]),...n.querySelectorAll(selector)]))]};
  }
  const repeating=group=>group==="experience"||group==="education";
  const addable=group=>repeating(group)||group==="website";
  function coreKeys(scope,group){return controls(scope).map(el=>classify(el,group)?.key).filter(Boolean);}
  function hasCore(scope,group){
    const keys=coreKeys(scope,group);
    return group==="experience"?keys.includes("company")&&keys.includes("title"):keys.includes("school")&&(keys.includes("degree")||keys.includes("field"));
  }
  const hasAdd=(scope,group)=>Array.from(scope.querySelectorAll("button")).filter(b=>isAdd(b,group)).length===1;
  function evidence(scope,group,knownHeading=false){
    if(repeating(group))return hasCore(scope,group)||(knownHeading&&hasAdd(scope,group));
    if(group==="website")return controls(scope).some(el=>linkKey(el,true)==="website_url")||(knownHeading&&hasAdd(scope,group));
    if(group==="personal")return coreKeys(scope,group).length>0;
    return controls(scope).length>0;
  }
  function findSection(group,hs=headings()) {
    const peers=hs.filter(h=>h.group!==group);
    const safeBoundary=scope=>!peers.some(h=>scope.contains(h.el))&&(!repeating(group)||!hasCore(scope,group==="experience"?"education":"experience"))&&(group!=="website"||(!hasCore(scope,"experience")&&!hasCore(scope,"education")));
    const candidates=[];
    const consider=scope=>{if(!safeBoundary(scope)||!evidence(scope,group,true))return;
      const keys=repeating(group)?coreKeys(scope,group):group==="website"?controls(scope).map(el=>linkKey(el,true)).filter(x=>x==="website_url"):[];
      candidates.push({scope,anchors:repeating(group)?keys.filter(k=>k===anchorKey[group]).length:keys.length,fields:keys.length,add:hasAdd(scope,group)?1:0,total:controls(scope).length});
    };
    // First, use an exact heading with its own enclosing section, even without an Add button.
    for(const h of hs.filter(h=>h.group===group)){
      for(let cur=h.el.parentElement,i=0;cur&&i<14&&!["BODY","HTML"].includes(cur.tagName);cur=cur.parentElement,i++){
        if(!safeBoundary(cur))break;
        if(evidence(cur,group,true)){if(!addable(group))return cur;consider(cur);}
      }
      // Flat layouts put the heading and row/add controls next to one another in the shared form.
      for(let branch=h.el,i=0;branch?.parentElement&&i<12;branch=branch.parentElement,i++){
        const parent=branch.parentElement;if(["BODY","HTML"].includes(parent.tagName)||peers.some(p=>branch.contains(p.el)))break;
        const siblings=Array.from(parent.children),start=siblings.indexOf(branch);
        if(start<0)continue;
        let end=start+1;
        while(end<siblings.length&&!peers.some(p=>siblings[end].contains(p.el)))end++;
        const scope=siblingScope(siblings.slice(start,end));
        if(safeBoundary(scope)&&evidence(scope,group,true)){if(!addable(group))return scope;consider(scope);}
      }
    }
    // Fallback to trusted structural IDs; do not confuse a row with its enclosing section.
    const idCandidates=Array.from(document.querySelectorAll("[data-automation-id]")).filter(e=>sectionIds[group].includes(norm(e.getAttribute("data-automation-id")).replace(/[^a-z0-9]/g,""))&&!['INPUT','BUTTON','SELECT','TEXTAREA'].includes(e.tagName));
    const sections=idCandidates.filter(e=>safeBoundary(e)&&evidence(e,group,true));
    if(sections.length===1){if(!addable(group))return sections[0];consider(sections[0]);}
    if(sections.length>1){const containing=sections.filter(e=>sections.every(other=>e===other||e.contains(other)));if(containing.length===1){if(!addable(group))return containing[0];consider(containing[0]);}}
    if(candidates.length)return candidates.sort((a,b)=>b.anchors-a.anchors||b.fields-a.fields||b.add-a.add||a.total-b.total)[0].scope;
    // A clearly identifiable existing row can still be filled even if its section wrapper is unknown.
    if(repeating(group)){
      const anchors=controls(document).filter(e=>classify(e,group)?.key===anchorKey[group]);
      const roots=[];
      for(const anchor of anchors){let match=null;for(let cur=anchor.parentElement,i=0;cur&&i<12&&!["BODY","HTML"].includes(cur.tagName);cur=cur.parentElement,i++){
        if(!safeBoundary(cur)||coreKeys(cur,group).filter(k=>k===anchorKey[group]).length>1)break;
        if(hasCore(cur,group))match=cur;
      }if(match)roots.push(match);}
      if(roots.length&&roots.length===anchors.length&&new Set(roots).size===roots.length)return {...siblingScope(roots),allowAdd:false};
    }
    return null;
  }
  function classify(el,group){
    let cached=classificationCache.get(el);if(!cached){cached={};classificationCache.set(el,cached);}
    if(!Object.prototype.hasOwnProperty.call(cached,group))cached[group]=classifyUncached(el,group);
    return cached[group];
  }
  function classifyUncached(el,group){
    const l=norm(label(el)),s=searchable(el),c=compact(el);
    const has=(...xs)=>xs.some(x=>s.includes(x)||c.includes(x.replace(/[^a-z0-9]/g,"")));
    if (el.type==="radio") return null;
    if(group==="experience"||group==="education"){
      // Date subcontrols carry month/year labels; the enclosing field identifies start/end.
      const dateContext=[];
      for(let cur=el,i=0;cur&&i<7;cur=cur.parentElement,i++){
        const aid=norm(cur.getAttribute("data-automation-id")||"");
        if(cur===el||/formfield|datefield|datesection|startdate|enddate|graduationdate/.test(aid))dateContext.push(aid,cur.getAttribute("aria-label")||"",labelText(cur.querySelector("label,legend,[data-automation-id='fieldLabel']")));
      }
      // Year-only and month-only date widgets may have a simple visible parent label.
      const ph=norm(el.getAttribute("placeholder"));
      if(["yyyy","mm"].includes(ph)||["date","month"].includes(el.type)){
        for(let cur=el.parentElement,i=0;cur&&i<3;cur=cur.parentElement,i++){
          const directional=Array.from(cur.querySelectorAll("label,legend")).map(x=>norm(labelText(x))).filter(t=>/^(from|to)(?:\s*\(|$)/.test(t));
          if(directional.length===1){dateContext.push(directional[0]);break;}
          if(directional.length>1)break;
        }
      }
      const dc=norm(dateContext.join(" ")),context=[l,norm(wrapperLabel(el)),...dateContext.map(norm)];
      const from=has("start date","from date","date from")||/startdate|start date|fromdate|from date/.test(dc)||context.some(t=>/^from(?:\s*\(|$)/.test(t));
      const to=has("end date","to date","date to","graduation date")||/enddate|end date|todate|to date|graduationdate/.test(dc)||context.some(t=>/^to(?:\s*\(|$)/.test(t));
      if(from!==to&&(from||to)){
        const k=from?"start_date":"end_date";
        const part=el.type==="month"?"full":el.type==="date"?"day":/month/i.test(l)||/datesectionmonth|monthinput/i.test(c)||ph==="mm"?"month":/year/i.test(l)||/datesectionyear|yearinput/i.test(c)||ph==="yyyy"?"year":"full";
        return {key:k,part};
      }
      if(group==="experience"){
        if(el.type==="checkbox"&&has("currently work","currentlywork","current job","current role","currentjob"))return {key:"current"};
        if(has("role description","job description","responsibilities","roledescription","jobdescription")||l==="description")return {key:"description"};
        if(has("job title","jobtitle","position title","positiontitle")||l==="title")return {key:"title"};
        if(has("company","employer","organization")&& !has("company address"))return {key:"company"};
        if(has("location"))return {key:"location"};
      } else {
        if(has("school or university","school","university","institution","college")&&!has("school location","university location"))return {key:"school"};
        if(has("field of study","fieldofstudy","major","area of study"))return {key:"field"};
        if(has("degree"))return {key:"degree"};
        if(has("gpa","overall result","grade point"))return {key:"gpa"};
        if(has("location"))return {key:"location"};
      }
      return null;
    }
    if(group==="personal"){
      const map={first_name:["first name","given name","firstname","givenname"],last_name:["last name","family name","surname","lastname"],email:["email address","emailaddress"],phone:["phone number","phonenumber"],address:["address line 1","addressline1","street address"],city:["city"],state:["state","province"],postal_code:["postal code","postalcode","zip code","zipcode"],country:["country"]};
      if(has("preferred name","alternate","phone type","country phone code","countryphonecode","country code","countrycode")) return null;
      for(const [key,aliases] of Object.entries(map))if(has(...aliases)||l===key)return {key};
    }
    return null;
  }
  function kind(el){
    if(el.type==="checkbox")return "checkbox";
    if(el.tagName==="SELECT")return el.multiple?"unsupported":"select";
    // A Workday token/multiselect search box is not a committed text answer.
    // Leave it for manual selection until the exact option picker is supported.
    if(el.tagName==='INPUT'&&el.closest("[data-automation-id='multiselectInputContainer'],[data-automation-id='multiSelectContainer']"))return 'unsupported';
    if(el.matches("button, [role=combobox]") && !el.matches("select"))return "custom";
    if(el.type==="month")return "month";
    if(el.type==="date")return "date";
    if(el.tagName==="TEXTAREA")return "text";
    if(["text","email","tel","number","search","url",""].includes(el.type??""))return "text";
    return "unsupported";
  }
  function linkKey(el,inWebsite=false){
    if(!['INPUT','TEXTAREA'].includes(el.tagName)||!['text','url',''].includes(el.type??''))return null;
    const id=[el.getAttribute('data-automation-id'),fieldWrapper(el)?.getAttribute('data-automation-id')].map(x=>norm(x).replace(/[^a-z0-9]/g,''));
    const names=[label(el),wrapperLabel(el)].map(x=>norm(x).replace(/:$/, ''));
    if(id.some(x=>['linkedinaccount','formfieldlinkedinaccount','linkedinurl','formfieldlinkedinurl','linkedinprofile','formfieldlinkedinprofile'].includes(x))||names.some(x=>['linkedin','linkedin account','linkedin profile','linkedin profile url','linkedin profile link','linkedin url','linkedin link','please provide your linkedin profile url'].includes(x)))return 'linkedin_url';
    if(id.some(x=>['website','formfieldwebsite','websiteurl','formfieldwebsiteurl','personalwebsite','formfieldpersonalwebsite','webaddress','formfieldwebaddress','portfoliourl','formfieldportfoliourl'].includes(x))||names.some(x=>['website','website url','website link','personal website','personal website url','portfolio website','portfolio url','portfolio link'].includes(x))||(inWebsite&&names.some(x=>['url','web address','address','link'].includes(x))))return 'website_url';
    return null;
  }
  const value=el=>kind(el)==="checkbox"?el.checked:kind(el)==="select"?textOf(el.selectedOptions[0])||"":kind(el)==="custom"&&el.tagName==="BUTTON"?textOf(el):String(el.value??"");
  const blank=el=>{
    const k=kind(el),shown=norm(value(el));
    if(k==="checkbox")return !el.checked;
    const placeholder=/^(select one|select|choose|please select|select an option|select a value|select\.\.\.|mm|yyyy|month|year|--|\u2014)$/.test(shown);
    // Custom dropdown buttons often have an empty DOM value even with a selected answer.
    if(k==="custom")return !shown||placeholder;
    return !norm(el.value??value(el))||placeholder;
  };
  function rowsFor(section,group){
    const rx=group==="experience"?/^workexperience(?:entry|item)?[-_]?\d+$/i:/^education(?:entry|item)?[-_]?\d+$/i;
    const anchors=controls(section).filter(e=>classify(e,group)?.key===anchorKey[group]);
    let rows=Array.from(section.querySelectorAll("[data-automation-id]")).filter(el=>rx.test(el.getAttribute("data-automation-id"))&&coreKeys(el,group).filter(x=>x===anchorKey[group]).length===1&&hasCore(el,group));
    rows=rows.filter(el=>!rows.some(other=>other!==el&&el.contains(other)));
    if(rows.length===anchors.length&&rows.length) return rows;
    // Infer repeating containers only when each contains a single recognizable anchor.
    if(!anchors.length)return [];
    const inferred=anchors.map(a=>{
      let cur=a.parentElement,last=null;
      while(cur&&section.contains(cur)){
        const k=controls(cur).map(e=>classify(e,group)?.key);
        if(k.filter(x=>x===anchorKey[group]).length!==1)break;
        if(hasCore(cur,group))last=cur;
        if(cur===section)break;
        cur=cur.parentElement;
      }
      return last;
    });
    if(inferred.every(r=>r)&&new Set(inferred).size===anchors.length)return inferred;
    // A single row may span direct sibling controls with no dedicated wrapper.
    if(anchors.length===1&&hasCore(section,group))return [section];
    return [];
  }
  function describe(){
    resetCaches();
    const map=new Map(),groups={},warnings=[];
    const hs=headings();
    const siteSection=findSection('website',hs);
    const linkCandidates=controls(document).map(el=>({el,key:linkKey(el,!!siteSection?.contains(el))})).filter(x=>x.key&&kind(x.el)==='text');
    const linkFields=[];
    for(const key of ['linkedin_url','website_url']){
      const matches=linkCandidates.filter(x=>x.key===key);
      if(matches.length>1){warnings.push('Multiple '+(key==='linkedin_url'?'LinkedIn':'website')+' fields found; left for manual review.');continue;}
      if(matches.length===1){const {el}=matches[0],id='links:'+key,d={id,key,kind:'text',current:value(el),blank:blank(el)};linkFields.push(d);map.set(id,{el,d});}
    }
    if(linkFields.length||siteSection)groups.links={fields:linkFields,canAddWebsite:!!siteSection&&hasAdd(siteSection,'website')&&!linkCandidates.some(c=>c.key==='website_url')};
    for(const group of ["experience","education","personal","screening"]){
      const section=findSection(group,hs); if(!section)continue;
      if(group==="screening"){
        const fields=[];
        const radioGroups=Array.from(section.querySelectorAll("fieldset,[role=radiogroup]")).filter(g=>visible(g)&&g.querySelector("input[type=radio]"));
        const radioFields=[];
        for(const g of radioGroups){
          const q=norm(labelText(g.querySelector("legend"))||g.getAttribute("aria-label")||linkedLabel(g));
          if(!q)continue;
          const options=Array.from(g.querySelectorAll("input[type=radio]")).filter(writable).map(el=>({el,text:baseLabel(el)})).filter(x=>x.text);
          if(!options.length)continue;
          radioFields.push({q,g,options});
        }
        const candidates=[];
        for(const item of radioFields)candidates.push({question:item.q,el:item.g,options:item.options,kind:"radio"});
        for(const el of controls(section)){
          if(["radio","checkbox"].includes(el.type)||linkKey(el,!!siteSection?.contains(el))) continue;
          const q=norm(label(el));
          if(!q||kind(el)==="unsupported")continue;
          candidates.push({question:q,el,kind:kind(el)});
        }
        const counts={};for(const c of candidates)counts[c.question]=(counts[c.question]??0)+1;
        for(const c of candidates){
          if(counts[c.question]!==1){warnings.push("An ambiguous screening question was skipped.");continue;}
          const id="screening:"+c.question;
          const current=c.kind==="radio"?c.options.find(x=>x.el.checked)?.text??"":value(c.el);
          const d={id,question:c.question,kind:c.kind,blank:c.kind==="radio"?!current:blank(c.el),current};
          fields.push(d);map.set(id,{...c,d});
        }
        groups[group]={fields};continue;
      }
      const roots=group==="personal"?[section]:rowsFor(section,group);
      const rows=roots.map((root,index)=>{
        const candidates=controls(root).filter(el=>!linkKey(el,!!siteSection?.contains(el))).map(el=>({el,match:classify(el,group)})).filter(x=>x.match);
        const counts={};
        for(const c of candidates){const id=c.match.key+":"+(c.match.part??"");counts[id]=(counts[id]??0)+1;}
        const fields=[];
        for(const {el,match} of candidates){
          if(counts[match.key+":"+(match.part??"")]!==1){warnings.push("An ambiguous "+group+" field was skipped.");continue;}
          const id=[group,index,match.key,match.part??""].join(":");
          const d={id,key:match.key,part:match.part??null,kind:kind(el),blank:blank(el),current:value(el)};
          fields.push(d);map.set(id,{el,d});
        }
        const identity=Object.fromEntries(fields.filter(x=>["company","title","school","degree"].includes(x.key)).map(x=>[x.key,String(x.current??"")]));
        return {index,identity,fields};
      });
      groups[group]={rows,canAdd:["experience","education"].includes(group)&&section.allowAdd!==false&&Array.from(section.querySelectorAll("button")).filter(b=>isAdd(b,group)).length===1};
      if(roots.length===0&&controls(section).some(el=>classify(el,group)?.key===anchorKey[group]))warnings.push("Unable to identify repeated "+group+" entries safely.");
    }
    return {map,groups,warnings};
  }
  if(action==="scan"){
    const {groups,warnings}=describe();
    return {hostname:location.hostname,groups,warnings};
  }
  if(action==="diagnose"){
    // Only structural information. Never return field values, profile data, URLs, text content, or question wording.
    const cleanId=el=>{const s=el?.getAttribute("data-automation-id")||"";return /^[a-zA-Z0-9_-]{1,64}$/.test(s)?s:undefined;};
    const shape=el=>({tag:el.tagName.toLowerCase(),automation:cleanId(el)});
    const hs=headings(),{groups,warnings}=describe();
    const visibleControls=controls(document);
    const recognized=visibleControls.slice(0,100).map(el=>{
      const chain=[];for(let cur=el.parentElement,i=0;cur&&i<5;cur=cur.parentElement,i++)chain.push(shape(cur));
      return {...shape(el),kind:kind(el),possibleFields:Object.fromEntries([...['experience','education','personal'].map(g=>[g,classify(el,g)?.key]),['links',linkKey(el)]].filter(([,v])=>v)),yearPlaceholder:norm(el.getAttribute("placeholder"))==="yyyy",ancestors:chain};
    });
    return {version:"0.4",visibleControlCount:visibleControls.length,iframeCount:document.querySelectorAll("iframe").length,headings:hs.map(h=>({section:h.group,...shape(h.el)})).slice(0,40),addButtons:Array.from(document.querySelectorAll("button")).filter(b=>visible(b)&&["add","add another","add work experience","add education","add website"].includes(norm(b.textContent||b.getAttribute("aria-label")))).map(b=>({...shape(b),type:b.type})).slice(0,20),detectedSections:Object.fromEntries(Object.entries(groups).map(([g,s])=>[g,{rows:s.rows?.length,fieldCount:s.rows?.reduce((n,r)=>n+r.fields.length,0)??s.fields?.length,canAdd:s.canAdd,canAddWebsite:s.canAddWebsite}])),controls:recognized,warnings};
  }
  if(action==="add"){
    if(!["experience","education","website"].includes(payload.group))throw new Error("Only work, education and website rows can be added.");
    const group=payload.group,section=findSection(group);if(!section||section.allowAdd===false)return {added:false};
    const addButtons=Array.from(section.querySelectorAll("button")).filter(b=>isAdd(b,group));
    if(addButtons.length!==1)return {added:false};
    const count=s=>group==='website'?controls(s).filter(el=>linkKey(el,true)==='website_url').length:rowsFor(s,group).length;
    const before=count(section);if(group==='website'&&before!==0)return {added:false};
    const button=addButtons[0],original=button.getAttribute('type');let blockedSubmit=false;
    const blockSubmit=e=>{blockedSubmit=true;e.preventDefault();e.stopImmediatePropagation();};
    // Prevent native submit activation even for the tenant's misleading type=submit Add.
    // The bounded Add click still invokes the component's ordinary click handler.
    document.addEventListener('submit',blockSubmit,true);
    try{
      if(button.type==='submit')button.setAttribute('type','button');
      if(button.type!=='button')return {added:false};
      try{button.click();}finally{if(button.getAttribute('type')==='button'&&original!=='button'){if(original===null)button.removeAttribute('type');else button.setAttribute('type',original);}}
      for(let i=0;i<16;i++){
        if(blockedSubmit)return {added:false,blockedSubmit:true};
        await pause(125);resetCaches();const s=findSection(group);
        if(blockedSubmit)return {added:false,blockedSubmit:true};
        if(s&&count(s)>before)return {added:true};
      }
      return {added:false};
    } finally {document.removeEventListener('submit',blockSubmit,true);}
  }

  const setNative=(el,val)=>{
    let proto=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;
    const prop=el.type==="checkbox"?"checked":"value";
    const setter=Object.getOwnPropertyDescriptor(proto,prop)?.set;
    if(!setter)return false;
    setter.call(el,val);
    el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));
    return true;
  };
  const commands=Array.isArray(payload.commands)?payload.commands:[];
  if(commands.length>250)throw new Error("Too many fields in one operation.");
  let filled=0,skipped=0;const warnings=[];
  for(const c of commands){
    // Re-identify the field after prior changes; dynamic forms may re-render.
    const {map}=describe();const target=map.get(c.id);
    if(!target||target.d.current!==c.expected || (!target.d.blank && !c.overwrite)){skipped++;continue;}
    const el=target.el;
    if(target.d.kind!=="radio"&&!writable(el)){skipped++;continue;}
    if(target.d.current===c.value){continue;}
    // Try explicitly verified labels in priority order. Never perform approximate matches.
    const choices=[c.value,...(Array.isArray(c.alternatives)?c.alternatives:[])].filter(v=>typeof v==="string"&&v.trim());
    const choose=(options,getLabel,getValue)=>{
      for(const answer of choices){
        const labels=options.filter(o=>norm(getLabel(o))===norm(answer));
        if(labels.length)return labels.length===1?labels[0]:null;
        // Only non-screening fields (e.g. numbered date controls) may use raw option values.
        if(getValue&&!String(c.id).startsWith("screening:")){const values=options.filter(o=>norm(getValue(o))===norm(answer));if(values.length)return values.length===1?values[0]:null;}
      }
      return null;
    };
    let ok=false;
    if(target.d.kind==="checkbox"){
      if(typeof c.value==="boolean"){el.click();ok=el.checked===c.value;}
    }else if(target.d.kind==="radio"){
      const selected=choose(target.options.filter(x=>writable(x.el)),x=>x.text);
      if(selected){selected.el.click();ok=selected.el.checked;}
    }else if(target.d.kind==="select"){
      const selected=choose(Array.from(el.options).filter(o=>!o.disabled),o=>o.textContent,o=>o.value);
      if(selected){ok=setNative(el,selected.value)&&el.value===selected.value;}
    }else if(["text","month"].includes(target.d.kind)){
      if(typeof c.value==="string"&&c.value.length<=10000){ok=setNative(el,c.value)&&el.value===c.value;}
    } else if(target.d.kind==="custom"&&el.tagName==="BUTTON"&&el.type!=="submit"){
      // Only operate within a single visible, explicitly linked listbox; no global clicking.
      const listId=el.getAttribute("aria-controls")||el.getAttribute("aria-owns");
      if(listId){
        el.click();await pause(180);
        const list=document.getElementById(listId);
        if(list&&list.getAttribute("role")==="listbox"&&list.getAttribute("aria-multiselectable")!=="true"&&visible(list)){
          const selected=choose(Array.from(list.querySelectorAll("[role=option]")).filter(e=>visible(e)&&e.getAttribute("aria-disabled")!=="true"),e=>e.textContent);
          if(selected){const wanted=norm(selected.textContent);selected.click();await pause(80);ok=norm(el.textContent)===wanted;}
        }
      }
    }
    await pause(40);
    if(ok)filled++;else{skipped++;warnings.push("A supported field could not be confirmed; check it manually.");}
  }
  return {filled,skipped,warnings:[...new Set(warnings)]};
}
