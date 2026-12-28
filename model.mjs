// Relay • shared deterministic engine for browser worker and Node.
export const lags = [0, 1, 2, 6]
const warm = Math.max(...lags)
const sum = a => a.reduce((s,x) => s+x, 0)
const mean = a => sum(a)/a.length
const dot = (x,y) => {
  let s=0
  for (let j=0; j<x.length; j++) s+=x[j]*y[j]
  return s
}
const vector = (n,fn) => Array.from({length:n}, (_,i)=>fn(i))
const quantile = (xs,p) => xs.slice().sort((a,b)=>a-b)[Math.ceil(xs.length*p)-1]
const csvNumber = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/

export function parseCSV(raw, turbine=false) {
  if (raw.length>8*1024*1024) throw Error('Use a CSV under 8 MiB.')
  const lines=raw.trim().split(/\r?\n/)
  const [key,...names]=lines.shift().split(',').map(s=>s.trim())
  if (!['sample','time'].includes(key) || names.length<2 || names.length>16)
    throw Error('Start with sample or time, then 2–16 channels.')
  if (new Set([key,...names]).size!==names.length+1 ||
      names.some(n=>!/^[A-Za-z][A-Za-z0-9_. -]{0,27}$/.test(n)))
    throw Error('Use unique channel names up to 28 characters starting with a letter. Allowed punctuation is _ . -')
  const n=lines.length
  if(n<500||n>50000) throw Error('Supply 500–50,000 rows in chronological order.')
  const ids=[]
  let previous=-Infinity
  const rows=lines.map((line,i)=>{
    const [id,...fields]=line.split(',').map(s=>s.trim())
    const iso=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(id)
    const t=key==='sample' ? (/^\d{1,15}$/.test(id)?Number(id):NaN) : (iso?Date.parse(id):NaN)
    if (!Number.isFinite(t)||t<=previous || (key==='time'&&new Date(t).toISOString().replace('.000','')!==id))
      throw Error('Line '+(i+2)+' needs an increasing integer sample or UTC time (YYYY-MM-DDTHH:mm:ssZ).')
    previous=t
    ids.push(id)
    if(fields.length!==names.length || fields.some(x=>!csvNumber.test(x)||Math.abs(+x)>1e12))
      throw Error('Line '+(i+2)+' needs '+names.length+' finite readings within ±10¹². Check gaps and column count.')
    return fields.map(Number)
  })
  const starts=turbine?[0,7411,15039,22191,29349]:[0,Math.floor(.55*n),Math.floor(.75*n)]
  const fitEnd=turbine?15039:starts[1],testStart=turbine?22191:starts[2]
  if (turbine && (n!==36733 || starts.some((s,i)=>ids[s]!==String(20110001+10000*i))))
    throw Error('Bundled data did not match its year boundaries.')
  return {ids,names,rows,starts,fitEnd,testStart,turbine}
}

// Symmetric positive definite inverse by Cholesky and two triangular solves.
export function precision(c, ridge=.002) {
  const n=c.length,L=c.map(r=>r.map(()=>0))
  for(let i=0;i<n;i++) for(let j=0;j<=i;j++){
    let v=c[i][j]+(i===j?ridge:0)
    for(let k=0;k<j;k++) v-=L[i][k]*L[j][k]
    L[i][j]=i===j?Math.sqrt(v):v/L[j][j]
  }
  return vector(n,j=>{
    const x=vector(n,()=>0)
    for(let i=0;i<n;i++) x[i]=((i===j?1:0)-dot(L[i],x))/L[i][i]
    for(let i=n-1;i>=0;i--){
      for(let k=i+1;k<n;k++) x[i]-=L[k][i]*x[k]
      x[i]/=L[i][i]
    }
    return x
  })
}

function stack(z,i) {
  return lags.flatMap(h=>z[i-h])
}
function standardize(model,row) {
  return row.map((x,j)=>(x-model.center[j])/model.sd[j])
}
export function eligible(d,i) {
  return !d.starts.some(s=>i>=s && i<s+warm)
}

export function train(d) {
  const p=d.names.length, m=p*lags.length
  const columns=vector(p,j=>d.rows.slice(0,d.fitEnd).map(row=>row[j]))
  const center=columns.map(mean)
  const sd=columns.map((col,j)=>Math.sqrt(mean(col.map(x=>(x-center[j])**2))))
  for(let j=0;j<p;j++) if(sd[j]<=1e-10*Math.max(1,Math.abs(center[j])))
    throw Error(d.names[j]+' has too little training variation. Remove that channel or rescale it.')
  const med=columns.map(col=>quantile(col,.5))
  const mad=columns.map((col,j)=>Math.max(.01*sd[j],1.4826*quantile(col.map(x=>Math.abs(x-med[j])),.5)))
  const z=d.rows.slice(0,d.fitEnd).map(r=>standardize({center,sd},r))
  const cov=vector(m,()=>vector(m,()=>0))
  let count=0
  for(let i=0;i<z.length;i++) if(eligible(d,i)){
    const x=stack(z,i)
    for(let j=0;j<m;j++) for(let k=0;k<=j;k++) cov[j][k]+=x[j]*x[k]
    count++
  }
  for(let j=0;j<m;j++) for(let k=0;k<=j;k++) cov[k][j]=cov[j][k]/=count
  const dynamic=precision(cov).slice(0,p)
  const stat=precision(cov.slice(0,p).map(row=>row.slice(0,p)))
  const ar=vector(p,j=>{
    const ix=lags.map((_,h)=>h*p+j)
    return precision(ix.map(i=>ix.map(k=>cov[i][k])))[0]
  })
  const correlation=vector(p,j=>vector(p,k=>{
    let xy=0
    for(const r of z) xy+=r[j]*r[k]
    return xy/z.length
  }))
  return {center,sd,med,mad,dynamic,stat,ar,count,correlation}
}

export const methods=['Lagged peers','Single-channel AR','Median / MAD','Static peers','Mahalanobis']
const residuals=(P,x)=>P.map((row,j)=>dot(row,x)/Math.sqrt(row[j]))
export function score(d,model,rows=d.rows,begin=d.fitEnd) {
  const z=rows.map(r=>standardize(model,r)), p=d.names.length
  const output=methods.map(()=>Array(rows.length).fill(null))
  for(let i=begin;i<rows.length;i++) if(eligible(d,i)){
    const x=stack(z,i)
    const fixed=residuals(model.stat,z[i])
    const values=[
      residuals(model.dynamic,x),
      model.ar.map((row,j)=>dot(row,lags.map((_,k)=>x[k*p+j]))/Math.sqrt(row[0])),
      rows[i].map((v,j)=>(v-model.med[j])/model.mad[j]),
      fixed, fixed
    ]
    values.forEach((r,k)=>{
      const abs=r.map(Math.abs)
      const level=k===4?Math.sqrt(Math.max(0,sum(z[i].map((v,j)=>v*dot(model.stat[j],z[i]))))):Math.max(...abs)
      if (!Number.isFinite(level)) throw Error('Unstable score. Check training variation and scale.')
      output[k][i]={level,r}
    })
  }
  return output
}

export function explain(model,rows,i,j) {
  const p=model.sd.length,row=model.dynamic[j],scale=model.sd[j]
  const parts=lags.map((lag,h)=>{
    const z=standardize(model,rows[i-lag])
    const terms=z.map((v,k)=>h===0&&j===k?0:-scale*row[h*p+k]*v/row[j])
    return {lag,terms,delta:sum(terms)}
  })
  const expected=model.center[j]+sum(parts.map(a=>a.delta))
  const observed=rows[i][j],sigma=scale/Math.sqrt(row[j])
  return {observed,expected,sigma,residual:observed-expected,parts}
}

export function calibrate(d,scores) {
  return scores.map(s=>quantile(s.slice(d.fitEnd,d.testStart).filter(Boolean).map(x=>x.level),.99))
}
