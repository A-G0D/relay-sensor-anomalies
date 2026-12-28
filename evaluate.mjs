import {train,score,calibrate,methods,lags} from './model.mjs'

export const shapes=['Step','Ramp','Spike','Freeze']
const maxLag=Math.max(...lags)
export function implant(d,m) {
  // Randomized balanced blocks. Layout depends on lengths, never on readings or scores.
  let state=731
  const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296)
  const slots=[]
  const starts=d.starts.filter(i=>i>=d.testStart).concat(d.rows.length)
  for(let k=1;k<starts.length;k++)
    for(let i=starts[k-1]+maxLag;i+18<=starts[k];i+=18) slots.push(i)
  const pool=[]
  for(let b=0;b<4;b++){
    const block=shapes.flatMap((kind,k)=>d.names.map((_,j)=>({kind,j,
      magnitude:[.35,.7,1.4,2.8][b]*((j+k+b)%2===0?1:-1)})))
    for(let i=block.length-1;i>0;i--){
      const k=Math.floor(random()*(i+1))
      ;[block[i],block[k]]=[block[k],block[i]]
    }
    pool.push(...block)
  }
  const rows=d.rows.map(r=>r.slice())
  const total=Math.min(slots.length,pool.length)
  const events=pool.slice(0,total).map(({kind,j,magnitude},a)=>{
    const start=slots[Math.floor((a+.5)*slots.length/total)]
    const end=start+(kind==='Spike'?1:12)
    for(let i=start;i<end;i++){
      if(kind==='Freeze') rows[i][j]=rows[start-1][j]
      else rows[i][j]+=magnitude*m.sd[j]*(kind==='Ramp'?(i-start+1)/12:1)
    }
    return {kind,j,start,end,shiftSD:kind==='Freeze'?null:magnitude}
  })
  return {rows,events}
}

export function rank(r) {
  return r.map((x,j)=>({j,value:Math.abs(x)})).sort((a,b)=>b.value-a.value)
}
export function incidents(scores,threshold,start) {
  const out=[]
  for(let i=start;i<scores.length;i++){
    const x=scores[i]
    if(!x||x.level<=threshold) continue
    const last=out.at(-1)
    if(!last || i>last.end+2) out.push({start:i,end:i+1,peak:i,count:1})
    else{
      last.end=i+1
      last.count++
      if(x.level>scores[last.peak].level) last.peak=i
    }
  }
  return out
}

function measure(events,base,challenge,t) {
  let hits=0,top1=0,top3=0,delay=0,newHits=0,quiet=0
  for(const {start,end,j} of events){
    let alarm=null,native=false
    for(let i=start;i<end;i++){
      native ||= base[i].level>t
      if(alarm===null && challenge[i].level>t) alarm=i
    }
    if(!native) quiet++
    if(alarm===null) continue
    hits++
    if(!native) newHits++
    const order=rank(challenge[alarm].r)
    top1+=Number(order[0].j===j)
    top3+=Number(order.slice(0,3).some(x=>x.j===j))
    delay+=alarm-start
  }
  return {total:events.length,hits,top1,top3,quiet,newHits,meanDelay:hits?delay/hits:null}
}

// Offline diagnostic only. Exactly the same number of reviewed samples per method.
// Full replay rankings never feed back into thresholds or the investigation queue.
function budget(events,scores,start) {
  const order=[]
  for(let i=start;i<scores.length;i++) if(scores[i]) order.push(i)
  order.sort((a,b)=>scores[b].level-scores[a].level || a-b)
  const count=Math.ceil(order.length*.01)
  const reviewed=new Set(order.slice(0,count))
  let hits=0,top1=0
  for(const {start,end,j} of events) for(let i=start;i<end;i++){
    if(!reviewed.has(i)) continue
    hits++
    if(rank(scores[i].r)[0].j===j) top1++
    break
  }
  return {count,hits,top1}
}

export function run(d) {
  const model=train(d)
  const native=score(d,model)
  const {rows,events}=implant(d,model)
  const altered=score(d,model,rows,d.testStart)
  // Equalize heavy-tailed channels before max pooling in a second AR baseline.
  const scales=d.names.map((_,j)=>{
    const a=native[1].slice(d.fitEnd,d.testStart).filter(Boolean).map(x=>Math.abs(x.r[j])).sort((a,b)=>a-b)
    return Math.max(.01,a[Math.ceil(a.length*.99)-1])
  })
  for(const table of [native,altered]) table.push(table[1].map(x=>{
    if(!x) return null
    const r=x.r.map((v,j)=>v/scales[j])
    return {r,level:Math.max(...r.map(Math.abs))}
  }))
  const limits=calibrate(d,native)
  // Descriptive slice defined entirely by training data.
  const correlated=model.correlation.flatMap((row,j)=>row.some((v,k)=>j!==k&&Math.abs(v)>=.95)?[j]:[])
  const subset=events.filter(e=>correlated.includes(e.j))
  const results=[...methods,'Tail-scaled AR'].map((name,k)=>{
    const base=native[k], challenge=altered[k],limit=limits[k]
    const observed=base.slice(d.testStart).filter(Boolean)
    const alerts=observed.filter(x=>x.level>limit).length
    const group=es=>measure(es,base,challenge,limit)
    return {name,limit,points:observed.length,alerts,
      incidents:incidents(base,limit,d.testStart).length,
      all:group(events),highCorrelation:group(subset),budget:budget(events,challenge,d.testStart),byShape:shapes.map(s=>group(events.filter(e=>e.kind===s))),
      byChannel:d.names.map((_,j)=>group(events.filter(e=>e.j===j)))}
  })
  const report={schema:'relay/1',names:d.names,correlated,lags,ridge:.002,quantile:.99,
    fit:[d.ids[0],d.ids[d.fitEnd-1]],calibration:[d.ids[d.fitEnd],d.ids[d.testStart-1]],
    test:[d.ids[d.testStart],d.ids.at(-1)],fitWindows:model.count,
    calibrationWindows:native[0].slice(d.fitEnd,d.testStart).filter(Boolean).length,
    shapes,events,results}
  return {d,model,report,rows,base:native[0],challenge:altered[0]}
}
