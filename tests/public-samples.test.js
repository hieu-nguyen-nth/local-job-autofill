import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateProfile} from '../extension/profile.js';

// Protect the published sample files from accidental replacement with real data.
test('all distributed examples are labeled fictional with reserved contact domains',()=>{
  const cases=[['../sample-profile.json','Alex','Demo',['NVIDIA','Microsoft']],['../profile-template.json','Riley','Sample',['Adobe','Microsoft']],['../examples/candidate-profile-draft.json','Riley','Sample',['Adobe','Microsoft']]];
  for(const [path,first,last,companies] of cases){
    const p=validateProfile(JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8')));
    assert.equal(p.personal.first_name,first);assert.equal(p.personal.last_name,last);
    assert.equal(p.personal.email,`${first.toLowerCase()}.${last.toLowerCase()}@example.test`);
    assert.equal(new URL(p.personal.website_url).hostname.endsWith('.example.test'),true);
    assert.ok(p.personal.linkedin_url.includes('fictional-demo-')&&p.personal.linkedin_url.endsWith('placeholder-do-not-contact'));
    assert.equal(p.personal.phone,'');assert.equal(p.personal.address,'');
    assert.deepEqual(p.experience.map(e=>e.company),companies);
    assert.ok(p.experience.every(e=>e.title.includes('(Fictional)')&&e.description.includes('Invented demo role')));
    assert.equal(p.education.length,2);assert.ok(p.education.every(e=>e.school&&e.location));
    assert.equal(p.screening.length,1);
  }
});
