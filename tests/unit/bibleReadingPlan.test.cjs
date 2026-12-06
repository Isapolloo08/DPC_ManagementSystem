const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {transformSync} = require('../../client/node_modules/esbuild');
const source = transformSync(fs.readFileSync(path.join(__dirname,'../../client/src/utils/bibleReadingPlan.ts'),'utf8'), {loader:'ts',format:'cjs'}).code;

function loadPlan(stored = {}) {
  const values = new Map(Object.entries(stored));
  const localStorage = {getItem:key=>values.get(key) ?? null,setItem:(key,value)=>values.set(key,value)};
  const module = {exports:{}};
  vm.runInNewContext(source,{module,exports:module.exports,localStorage,window:{localStorage,dispatchEvent(){}},CustomEvent:class {}});
  return module.exports;
}

for(const year of [2026,2027,2028]) test(`Day 1 starts at Genesis and chapters follow Bible order (${year})`,()=>{
  const reading=loadPlan();
  const plan=reading.generateAnnualBiblePlan(year);
  assert.equal(plan[0].chapters[0].book,'Genesis');
  assert.equal(plan[0].chapters[0].chapter,1);
  assert.equal(plan.length,year===2028?366:365);
  const expected=reading.ALL_BIBLE_BOOKS.flatMap(book=>Array.from({length:book.chapters},(_,i)=>`${book.name}:${i+1}`));
  const actual=plan.flatMap(day=>{
    assert.equal(day.chapters.length,day.isSunday?5:3);
    return day.chapters.map(chapter=>`${chapter.book}:${chapter.chapter}`);
  });
  assert.deepEqual(Array.from(actual.slice(0,1189)),Array.from(expected));
});

test('previous built-in Ezekiel alignment no longer shifts Day 1 to Revelation',()=>{
  const reading=loadPlan({dpc_bible_anchor_book:'Ezekiel',dpc_bible_anchor_chapter:'29',dpc_bible_anchor_date:'2026-09-13',dpc_bible_anchor_mode:'ends_on'});
  assert.equal(reading.getCachedPlanForYear(2026)[0].passageDisplay,'Genesis 1–3');
});

test('reset restores Genesis and updates cached calendar and today readings',()=>{
  const reading=loadPlan();
  reading.setReadingPlanAnchor('Matthew',1,'2026-01-01','starts_on');
  assert.equal(reading.getCachedPlanForYear(2026)[0].chapters[0].book,'Matthew');
  reading.resetReadingPlanOffset();
  assert.equal(reading.getCachedPlanForYear(2026)[0].passageDisplay,'Genesis 1–3');
  assert.equal(reading.getTodaysReading(new Date(2026,0,1)).passageDisplay,'Genesis 1–3');
});
