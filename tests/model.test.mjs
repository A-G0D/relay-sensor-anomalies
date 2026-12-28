import test from 'node:test'
import assert from 'node:assert/strict'
import {parseCSV,train,score,calibrate,explain,precision} from '../model.mjs'
export const csv='sample,A,B,C\n'+Array.from({length:1000},(_,i)=>[i,Math.sin(i),Math.cos(i),Math.sin(i)+.01*Math.cos(i/2)].join(',')).join('\n')
test('invalid inputs fail with context',()=>{
  for(const [a,b,pattern] of [['A,B','B,B',/unique/],['0,0,1','0,,1',/Line 2/],['0,0,1','0,NaN,1',/Line 2/],['\n2,','\n1,',/Line 4/],['sample','time',/UTC/]])
    assert.throws(()=>parseCSV(csv.replace(a,b)),pattern)
  assert.throws(()=>train(parseCSV(csv.replace(/^([0-9]+),[^,]+,/gm,'$1,1,'))),/variation/)
})
test('inverse agrees with known solution',()=>{
  const p=precision([[2,1],[1,2]],0)
  assert.ok(Math.abs(p[0][0]-2/3)<1e-12 && Math.abs(p[0][1]+1/3)<1e-12)
})
test('test edits cannot change fit, threshold or earlier scores',()=>{
  const d=parseCSV(csv), m=train(d), s=score(d,m)
  d.rows[810][0]+=4
  const after=score(d,m)
  assert.deepEqual(m,train(d))
  assert.deepEqual(calibrate(d,s),calibrate(d,after))
  assert.deepEqual(s[0].slice(0,810),after[0].slice(0,810))
  assert.equal(s[0][755],null)
  assert.ok(after[0][810].level>10)
  const e=explain(m,d.rows,810,0)
  assert.ok(Math.abs(e.residual/e.sigma-after[0][810].r[0])<1e-9)
  assert.equal(e.parts[0].terms[0],0)
})
test('current target cannot enter its own reconstruction',()=>{
  const d=parseCSV(csv),m=train(d)
  const before=explain(m,d.rows,850,2)
  d.rows[850][2]+=10
  const after=explain(m,d.rows,850,2)
  assert.equal(before.expected,after.expected)
  assert.ok(Math.abs(after.residual-before.residual-10)<1e-10)
  assert.ok(m.correlation[0][2]>.999)
})
test('perfectly collinear peers remain finite, calendar rollover is rejected',()=>{
  const d=parseCSV(csv)
  d.rows.forEach(r=>r[2]=r[0])
  assert.ok(score(d,train(d))[0].filter(Boolean).every(x=>Number.isFinite(x.level)))
  assert.throws(()=>parseCSV(csv.replace('sample','time').replace('\n0,','\n2021-02-29T00:00:00Z,')),/Line 2/)
})
