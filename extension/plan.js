import {normalize,verifiedScreening} from "./profile.js";

// Common degree abbreviations and the corresponding generic level are allowed only
// as alternative labels for a dropdown. Never equate different specific majors/degrees.
export function degreeAliases(raw){
  const n=normalize(raw),master=["Master's Degree","Masters Degree","Master Degree","Master's","Masters","Master"],bachelor=["Bachelor's Degree","Bachelors Degree","Bachelor Degree","Bachelor's","Bachelors","Bachelor"];
  let choices=[];
  if(["mba","m.b.a.","master of business administration","master of business administration (mba)"].includes(n))choices=["MBA","M.B.A.","Master of Business Administration","Master of Business Administration (MBA)",...master];
  else if(["bs","b.s.","bachelor of science","bachelor of science (bs)"].includes(n))choices=["BS","B.S.","Bachelor of Science","Bachelor of Science (BS)",...bachelor];
  else if(["ba","b.a.","bachelor of arts","bachelor of arts (ba)"].includes(n))choices=["BA","B.A.","Bachelor of Arts","Bachelor of Arts (BA)",...bachelor];
  else if(/^(master of|master's degree|masters degree)$/.test(n)||n.startsWith('master of '))choices=master;
  else if(n.startsWith('bachelor of '))choices=bachelor;
  return choices.filter(x=>normalize(x)!==n);
}

// Match existing rows conservatively. In fill-empty mode an unmatched populated
// row prevents adding new entries, avoiding duplicate or mixed employment records.
export function matchRows(group,section,entries,mode){
  const rows=section?.rows??[],keys=group==="experience"?["company","title"]:["school","degree"];
  const used=new Set(),mapped=new Map(),unmatched=[],empty=[];
  for(const row of rows){
    const anchors=keys.filter(k=>normalize(row.identity[k])&&!/^(select one|select|choose|please select)$/.test(normalize(row.identity[k])));
    if(!anchors.length){
      if(row.fields.some(f=>!f.blank)){unmatched.push(row);}
      else empty.push(row);
      continue;
    }
    const hits=entries.map((e,i)=>({e,i})).filter(({e,i})=>!used.has(i)&&anchors.every(k=>normalize(e[k])===normalize(row.identity[k])||(group==='education'&&k==='degree'&&degreeAliases(e[k]).some(x=>normalize(x)===normalize(row.identity[k])))));
    if(hits.length===1){mapped.set(row.index,hits[0].i);used.add(hits[0].i);}
    else unmatched.push(row);
  }
  const allocate=row=>{
    const i=entries.findIndex((_,i)=>!used.has(i));
    if(i>=0){mapped.set(row.index,i);used.add(i);}
  };
  if(mode==="overwrite")for(const row of unmatched)allocate(row);
  for(const row of empty)allocate(row);
  const missing=entries.length-used.size;
  return {mapped,missing,unmatched:mode==="blank"?unmatched.length:0,extra:Math.max(0,rows.length-entries.length),add:mode==="blank"&&unmatched.length?0:missing};
}
function resolveValue(f,record){
  const raw=record[f.key];
  if(raw===undefined||raw===null||raw==="")return undefined;
  if(f.key.endsWith("_date")){
    if(!/^\d{4}-\d{2}$/.test(raw))return undefined;
    const [year,month]=raw.split("-");
    if(f.part==="month")return f.kind==="select"?month:month;
    if(f.part==="year")return year;
    if(f.part==="full"&&f.kind==="month")return raw;
    // A month-only profile cannot invent a day or undocumented text format.
    return undefined;
  }
  return raw;
}
export function planFields(scan,profile,mode){
  const commands=[],warnings=[...(scan.warnings??[])],unknown=[];
  for(const group of ["experience","education"]){
    const section=scan.groups[group];if(!section)continue;
    const entries=profile[group];
    const mapping=matchRows(group,section,entries,mode);
    if(mapping.unmatched)warnings.push("Some existing "+group+" entries could not be matched. They were left untouched.");
    if(mapping.missing)warnings.push(mapping.missing+" "+group+" profile entries could not be mapped.");
    if(mapping.extra)warnings.push("Extra "+group+" entries were not removed.");
    // Current status first because changing it may reveal/hide end-date controls.
    for(const row of section.rows){
      const idx=mapping.mapped.get(row.index);if(idx===undefined)continue;
      const record=entries[idx];
      const fields=[...row.fields].sort((a,b)=>Number(b.key==="current")-Number(a.key==="current"));
      for(const f of fields){
        if(record.current===true&&f.key==="end_date")continue;
        const val=resolveValue(f,record);
        if(val===undefined){if(record[f.key]&&f.key.endsWith("_date"))warnings.push("An unsupported date format was left for manual completion.");continue;}
        if(f.kind==="unsupported"||f.kind==="date"){warnings.push("A field requires manual entry.");continue;}
        if(f.key==="current"&&mode==="blank"&&row.fields.some(x=>x.key==="end_date"&&!x.blank))continue;
        if(mode==="blank"&&!f.blank)continue;
        if(f.current===val)continue;
        const command={id:f.id,value:val,expected:f.current,overwrite:mode==="overwrite"};
        if(group==='education'&&f.key==='degree'&&['select','custom'].includes(f.kind)){const aliases=degreeAliases(val);if(aliases.length)command.alternatives=aliases;}
        commands.push(command);
      }
    }
  }
  for(const row of scan.groups.personal?.rows??[]){
    for(const f of row.fields){const val=profile.personal[f.key];if(!f.blank||!val||f.kind==="unsupported")continue;commands.push({id:f.id,value:val,expected:f.current,overwrite:false});}
  }
  for(const f of scan.groups.links?.fields??[]){
    const val=profile.personal[f.key];if(f.blank&&val&&f.kind==="text")commands.push({id:f.id,value:val,expected:f.current,overwrite:false});
  }
  for(const f of scan.groups.screening?.fields??[]){
    const entry=verifiedScreening(profile,scan.hostname,f.question);
    const choice=["radio","select","custom"].includes(f.kind);
    if(!entry||(entry.choice_only&&!choice)){if(f.blank)unknown.push(f.question);continue;}
    if(!f.blank)continue;
    const command={id:f.id,value:entry.answer,expected:f.current,overwrite:false};
    if(choice&&entry.answer_aliases?.length)command.alternatives=entry.answer_aliases;
    commands.push(command);
  }
  return {commands,warnings:[...new Set(warnings)],unknown:unknown.length};
}
