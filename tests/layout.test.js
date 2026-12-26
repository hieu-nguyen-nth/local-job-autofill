import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {workdayPage} from '../extension/workday.js';
import {planFields} from '../extension/plan.js';
import {validateProfile} from '../extension/profile.js';

// Minimal synthetic DOM, independent of Chrome. It deliberately implements only the
// structural DOM APIs used by the scanner, not browser rendering or React behavior.
class Element {
  constructor(tag,attrs={},text=''){this.tagName=tag.toUpperCase();this.attrs={...attrs};this._text=text;this.children=[];this.parentElement=null;this.isConnected=true;this.disabled=false;this.readOnly=false;this.checked=false;this.labels=[];}
  get textContent(){return this._text+this.children.map(e=>e.textContent).join(' ');}
  get type(){return this.attrs.type??(this.tagName==='BUTTON'?'submit':this.tagName==='INPUT'?'text':'');}
  get id(){return this.attrs.id??'';}
  get value(){return this.attrs.value??'';}
  get name(){return this.attrs.name??'';}
  getAttribute(n){return this.attrs[n]??null;}
  setAttribute(n,v){this.attrs[n]=String(v);}
  removeAttribute(n){delete this.attrs[n];}
  append(...nodes){for(const node of nodes){node.parentElement=this;this.children.push(node);}return this;}
  remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(e=>e!==this);this.parentElement=null;}
  contains(el){return this===el||this.children.some(e=>e.contains(el));}
  matches(selector){return selector.split(',').some(part=>{
    let s=part.trim();const exclusions=[...s.matchAll(/:not\(([^)]+)\)/g)].map(x=>x[1]);
    s=s.replace(/:not\([^)]+\)/g,'');if(exclusions.some(x=>this.matches(x)))return false;
    const tag=s.match(/^[a-zA-Z][\w-]*/)?.[0];if(tag&&this.tagName!==tag.toUpperCase())return false;
    for(const m of s.matchAll(/\[([\w-]+)(?:([\^]?=)(?:'([^']*)'|"([^"]*)"|([^\]]+)))?\]/g)){const [,name,op,a,b,c]=m;const actual=this.getAttribute(name),want=a??b??c;if(actual===null)return false;if(op==='='&&actual!==want)return false;if(op==='^='&&!actual.startsWith(want))return false;}
    return true;
  });}
  querySelectorAll(selector){return this.children.flatMap(e=>[...(e.matches(selector)?[e]:[]),...e.querySelectorAll(selector)]);}
  querySelector(selector){return this.querySelectorAll(selector)[0]??null;}
  closest(selector){for(let e=this;e;e=e.parentElement)if(e.matches(selector))return e;return null;}
  getClientRects(){return [1];}
  cloneNode(deep){const e=new Element(this.tagName,this.attrs,this._text);if(deep)e.append(...this.children.map(x=>x.cloneNode(true)));return e;}
  dispatchEvent(){}
  click(){this.onClick?.();}
}
class Input extends Element {constructor(attrs={}){super('input',attrs);this._value='';}get value(){return this._value;}set value(v){this._value=String(v);}}
class Select extends Element {constructor(attrs={}){super('select',attrs);this._value='';this.multiple=false;}get value(){return this._value;}set value(v){this._value=String(v);}get options(){return this.children;}get selectedOptions(){return this.children.filter(e=>e.getAttribute('value')===this._value);}}
class TextArea extends Input {constructor(attrs={}){super(attrs);this.tagName='TEXTAREA';}get value(){return super.value;}set value(v){super.value=v;}}
const E=(tag,attrs={},text='')=>new Element(tag,attrs,text);
const field=(label,attrs={})=>new Input({'aria-label':label,...attrs});
const location=new URL('https://example.wd5.myworkdayjobs.com/job/Role/apply');
const payload={origin:location.origin,path:location.pathname};
function makeWorkRow(){return E('div').append(field('Job Title'),field('Company'),field('Location'),field('Role Description'));}
function makeEducationRow(){
  const school=field('School or University');const degree=new Select({'aria-label':'Degree'});degree.append(E('option',{value:''},'Select One'),E('option',{value:'mba'},'MBA'));
  const from=field('Year',{placeholder:'YYYY','data-automation-id':'dateSectionYear-input'});
  const to=field('Year',{placeholder:'YYYY','data-automation-id':'dateSectionYear-input'});
  const row=E('div').append(E('div',{},'Education 1'),school,degree,field('Field of Study'),field('Overall Result (GPA)'),E('div',{'data-automation-id':'formField-startDate'}).append(E('label',{},'From'),from),E('div',{'data-automation-id':'formField-endDate'}).append(E('label',{},'To (Actual or Expected)'),to));
  return {row,school,degree,from,to};
}
function fixture({submitAdd=false,website=false,unsafeAdd=false,dispatchSubmit=false}={}){
  const doc=E('html'),body=E('body'),form=E('form');doc.append(body);body.append(form);
  doc.getElementById=id=>doc.querySelectorAll('[id]').find(e=>e.id===id)??null;
  const listeners=new Map();doc.addEventListener=(name,fn)=>listeners.set(name,fn);doc.removeEventListener=(name,fn)=>{if(listeners.get(name)===fn)listeners.delete(name);};
  let prevented=false,stopped=false;const attemptSubmit=()=>{const listener=listeners.get('submit');assert.ok(listener,'submission guard was not installed');listener({preventDefault:()=>{prevented=true;},stopImmediatePropagation:()=>{stopped=true;}});};
  const attrs=submitAdd?{type:'submit','data-automation-id':unsafeAdd?'other-submit':'add-button'}:{type:'button'};
  const work=E('div'),add=E('button',attrs,'Add');let addCount=0;add.onClick=()=>{assert.equal(add.type,'button','native submit behavior must be disabled');addCount++;if(dispatchSubmit)attemptSubmit();work.append(makeWorkRow());};work.append(add);
  const education=makeEducationRow();const other=E('button',{...attrs},'Add');other.onClick=()=>{throw new Error('Unrelated Add was activated');};
  // Flat siblings, generic heading DIVs, no section IDs, exactly the missed layout class.
  form.append(E('div',{},'Work Experience'),work,E('div').append(E('span',{},'Education')),education.row);
  const eduAdd=E('button',{...attrs},'Add');if(submitAdd){eduAdd.onClick=()=>{assert.equal(eduAdd.type,'button');form.children.splice(form.children.indexOf(eduAdd),0,makeEducationRow().row);form.children[form.children.indexOf(eduAdd)-1].parentElement=form;};form.append(eduAdd);}
  form.append(E('div',{},'Skills'),other);
  const linked=field('',{type:'url'});let webField;
  if(website){
    const siteArea=E('div'),siteAdd=E('button',{...attrs},'Add');siteAdd.onClick=()=>{assert.equal(siteAdd.type,'button');webField=field('URL',{type:'url'});siteArea.append(webField);};siteArea.append(siteAdd);
    form.append(E('h4',{},'Websites'),siteArea,E('h4',{},'Social Network URLs'),E('div',{'data-automation-id':'formField-linkedInAccount'}).append(linked));
  }
  const run=runInNewContext(`(${workdayPage.toString()})`,{location,document:doc,HTMLElement:Element,HTMLInputElement:Input,HTMLTextAreaElement:TextArea,HTMLSelectElement:Select,getComputedStyle:()=>({visibility:'visible',display:'block'}),setTimeout,Event:class {}});
  return {doc,form,education,add,eduAdd,linked,getWebsite:()=>webField,submitGuard:()=>({prevented,stopped,active:listeners.has('submit')}),run:(action,extra={})=>run(action,{...payload,...extra}),addCount:()=>addCount};
}
function plain(obj){return JSON.parse(JSON.stringify(obj));}
test('scanner detects generic flat Work Experience and Education headings without requiring Add for education',async()=>{
  const f=fixture();const scan=plain(await f.run('scan'));
  assert.equal(scan.groups.experience.canAdd,true);assert.equal(scan.groups.experience.rows.length,0);
  assert.equal(scan.groups.education.rows.length,1);assert.equal(scan.groups.education.canAdd,false);
  assert.deepEqual(scan.groups.education.rows[0].fields.filter(x=>x.key.endsWith('_date')).map(x=>[x.key,x.part]),[['start_date','year'],['end_date','year']]);
});
test('only the correctly bounded work Add is clicked and the new rows are discovered',async()=>{
  const f=fixture();assert.equal((await f.run('add',{group:'experience'})).added,true);assert.equal((await f.run('add',{group:'experience'})).added,true);
  const scan=await f.run('scan');assert.equal(f.addCount(),2);assert.equal(scan.groups.experience.rows.length,2);assert.equal(scan.groups.education.rows.length,1);
});
test('existing education can be filled with a year-only start and graduation field',async()=>{
  const f=fixture();const profile=validateProfile({version:1,education:[{school:'Example University',degree:'MBA',field:'Business',start_date:'2025-08',end_date:'2027-05'}]});
  const scan=await f.run('scan');const plan=planFields(scan,profile,'blank');const result=await f.run('fill',{commands:plan.commands});
  assert.equal(f.education.school.value,'Example University');assert.equal(f.education.from.value,'2025');assert.equal(f.education.to.value,'2027');assert.equal(f.education.degree.value,'mba');assert.equal(result.skipped,0);
});
test('diagnostic provides structural counts but never includes input values, question text or application URL',async()=>{
  const f=fixture();f.education.school.value='PRIVATE_INPUT_SENTINEL';const report=await f.run('diagnose');const contents=JSON.stringify(report);
  assert.equal(report.detectedSections.education.rows,1);assert.ok(report.addButtons.length>0);assert.ok(report.headings.some(h=>h.section==='education'));
  assert.ok(!contents.includes('PRIVATE_INPUT_SENTINEL'));assert.ok(!contents.includes(location.href));assert.ok(!contents.includes('School or University'));
});
test('reported submit-type Workday Add controls are bounded, made non-submitting, and restored',async()=>{
  const f=fixture({submitAdd:true});let scan=await f.run('scan');assert.equal(scan.groups.experience.canAdd,true);assert.equal(scan.groups.education.canAdd,true);
  for(let i=0;i<5;i++)assert.equal((await f.run('add',{group:'experience'})).added,true);
  assert.equal((await f.run('add',{group:'education'})).added,true);
  scan=await f.run('scan');assert.equal(scan.groups.experience.rows.length,5);assert.equal(scan.groups.education.rows.length,2);
  assert.equal(f.add.type,'submit');assert.equal(f.eduAdd.type,'submit');assert.equal(f.submitGuard().active,false);
});
test('a submit-type button with an unrecognized automation identifier is never clicked',async()=>{
  const f=fixture({submitAdd:true,unsafeAdd:true});const result=await f.run('add',{group:'experience'});assert.equal(result.added,false);assert.equal(f.addCount(),0);
});
test('unexpected form submission is intercepted and halts the row operation',async()=>{
  const f=fixture({submitAdd:true,dispatchSubmit:true});const result=await f.run('add',{group:'experience'});assert.equal(result.added,false);assert.equal(result.blockedSubmit,true);assert.deepEqual(f.submitGuard(),{prevented:true,stopped:true,active:false});assert.equal(f.add.type,'submit');
});
test('LinkedIn wrapper is recognized and one website row is added then filled from the profile',async()=>{
  const f=fixture({submitAdd:true,website:true});let scan=await f.run('scan');assert.equal(scan.groups.links.fields[0].key,'linkedin_url');assert.equal(scan.groups.links.canAddWebsite,true);
  assert.equal((await f.run('add',{group:'website'})).added,true);scan=await f.run('scan');assert.equal(scan.groups.links.canAddWebsite,false);
  const p=validateProfile({version:1,personal:{linkedin_url:'https://www.linkedin.com/in/test-profile',website_url:'https://example.test/portfolio'}});const plan=planFields(scan,p,'blank');
  const result=await f.run('fill',{commands:plan.commands});assert.equal(result.skipped,0);assert.equal(f.linked.value,p.personal.linkedin_url);assert.equal(f.getWebsite().value,p.personal.website_url);
  assert.equal((await f.run('add',{group:'website'})).added,false);
});
test('Workday multiselect search text is not treated as a saved field-of-study choice',async()=>{
  const f=fixture();const multi=E('div',{'data-automation-id':'multiSelectContainer'}).append(field('Field of Study'));
  const original=f.education.row.children.find(e=>e.getAttribute('aria-label')==='Field of Study');original.remove();f.education.row.append(multi);
  const scan=await f.run('scan');const p=validateProfile({version:1,education:[{school:'Example University',degree:'MBA',field:'Business'}]});
  const plan=planFields(scan,p,'blank');assert.ok(!plan.commands.some(c=>c.id.includes(':field:')));assert.ok(plan.warnings.some(w=>w.includes('manual entry')));
});
