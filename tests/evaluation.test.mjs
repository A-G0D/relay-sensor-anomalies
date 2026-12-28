import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseCSV,eligible} from '../model.mjs'
import {run,incidents} from '../evaluate.mjs'
test('short gaps merge, peak is preserved, ties at threshold stay quiet',()=>{
  const s=[1,2,1,1,3,1,1,1,4].map(level=>({level}))
  assert.deepEqual(incidents(s,1,0),[{start:1,end:5,peak:4,count:2},{start:8,end:9,peak:8,count:1}])
})
test('full replay is balanced, isolated and paired',()=>{
  const d=parseCSV(readFileSync('data/turbine.csv','utf8'),true)
  const {report,base,challenge,rows}=run(d)
  assert.equal(report.events.length,176)
  assert.deepEqual(rows.slice(0,d.testStart),d.rows.slice(0,d.testStart))
  let stop=d.testStart
  for(const {start,end,j} of report.events){
    assert.ok(start>=stop && eligible(d,start) && eligible(d,end-1))
    stop=end+6
    for(let i=start;i<end;i++) rows[i].forEach((v,k)=>{if(k!==j)assert.equal(v,d.rows[i][k])})
    if(eligible(d,stop))assert.deepEqual(base[stop],challenge[stop])
  }
  for(const r of report.results){
    assert.equal(r.points,14530)
    assert.ok(r.all.top1<=r.all.top3&&r.all.top3<=r.all.hits)
    assert.equal(r.byShape.reduce((n,b)=>n+b.hits,0),r.all.hits)
    assert.ok(r.byChannel.every(b=>b.total===16))
  }
})
test('committed benchmark preserves review budget and correlated slice',()=>{
  const r=JSON.parse(readFileSync('evidence/benchmark.json','utf8'))
  assert.deepEqual(r.correlated.map(j=>r.names[j]),['GTEP','TEY','CDP'])
  for(const x of r.results){
    assert.equal(x.budget.count,146)
    assert.ok(x.budget.top1<=x.budget.hits && x.budget.hits<=146)
    for(const key of ['hits','top1','top3','total'])
      assert.equal(x.highCorrelation[key],r.correlated.reduce((s,j)=>s+x.byChannel[j][key],0))
  }
})
