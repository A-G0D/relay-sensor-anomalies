const $=id=>document.getElementById(id)
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const fmt=x=>Math.abs(x)>=100000 || (x!==0 && Math.abs(x)<.001)?x.toExponential(2):Number(x.toFixed(3)).toString()
const signed=x=>(x>0?'+':'')+fmt(x)
const pct=(x,n)=>n?(100*x/n).toFixed(1)+'%':'—'
const built=$('data').textContent
const credit='Gas Turbine CO and NOx Emission Data Set (2019) · UCI · doi:10.24432/C5WC95 · CC BY 4.0 · merged years, added sample keys; replay altered'
const labels=['Ambient temperature · °C','Ambient pressure · mbar','Ambient humidity · %','Air filter differential · mbar','Exhaust pressure · mbar','Turbine inlet · °C','Turbine outlet · °C','Energy yield · MWh','Compressor discharge · mbar','Carbon monoxide · mg/m³','Nitrogen oxides · mg/m³']
let d,model,report,rows,base,challenge,source,hash,db,mode='native',list,selected,index,ch,reviews={},plotRange
const replaying=()=>mode==='replay'
const scores=()=>replaying()?challenge:base
const dataRows=()=>replaying()?rows:d.rows
const threshold=()=>report.results[0].limit
const key=e=>mode+'-'+e.start
const channelName=j=>d.names[j]+(d.turbine?' · '+labels[j]:'')
const peakRank=e=>rank(scores()[e.peak].r)[0].j
const storeWarning='Storage unavailable. Changes may last only for this tab. Export your incident before closing.'
function warn(msg){$('notice').hidden=!msg;$('notice').textContent=msg}

function storage(){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('relay-v1',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('session')
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
}
function session(name,value){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('session',value===undefined?'readonly':'readwrite'),s=tx.objectStore('session')
    const req=value===undefined?s.get(name):s.put(value,name)
    tx.oncomplete=()=>resolve(req.result)
    tx.onabort=()=>reject(tx.error)
  })
}
function download(name,content,type='application/json'){
  const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a')
  a.href=url;a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(url),5000)
}
const json=(name,obj)=>download('relay-'+name+'.json',JSON.stringify(obj,null,2))
function analyze(csv,turbine){
  return new Promise((resolve,reject)=>{
    const js=new TextDecoder().decode(Uint8Array.from(atob($('worker').textContent),c=>c.charCodeAt(0)))
    const url=URL.createObjectURL(new Blob([js],{type:'text/javascript'}))
    const w=new Worker(url)
    URL.revokeObjectURL(url)
    w.onerror=()=>{w.terminate();reject(Error('Analysis worker failed. Try a smaller log in a current browser.'))}
    w.onmessage=({data})=>{w.terminate();data.error?reject(Error(data.error)):resolve(data.result)}
    w.postMessage({csv,turbine})
  })
}

async function loadLog(csv,name,persist=true){
  const turbine=csv===built
  $('busy').hidden=false
  document.querySelector('main').inert=true
  $('problem').textContent='Fitting models…'
  $('load').disabled=$('restore').disabled=$('openImport').disabled=true
  try{
    const next=await analyze(csv,turbine)
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(csv))
    const id=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
    let saved={}
    try{
      saved=await session(id)||{}
      if(persist) await session('current',turbine?null:{csv,name})
      warn('')
    }catch{warn(storeWarning)}
    ;({d,model,report,rows,base,challenge}=next)
    hash=id;source=turbine?'Gas turbine':name;reviews=saved
    $('title').textContent=source
    $('metadata').textContent=d.names.length+' channels  ·  '+d.rows.length.toLocaleString('en-US')+' samples  ·  '+(turbine?'2014–15 holdout  ·  YYYY + sample number':'Final 25% held out')
    $('credit').textContent=turbine?credit:'Local CSV · '+hash.slice(0,12)
    $('importer').close()
    $('file').value=''
    document.querySelector('main').hidden=false
    setMode('native')
    showTab(false)
    renderEvaluation()
  }catch(e){
    if($('importer').open) $('problem').textContent=e.message
    else warn(e.message)
    return false
  }finally{
    $('busy').hidden=true
    document.querySelector('main').inert=false
    $('load').disabled=$('restore').disabled=$('openImport').disabled=false
  }
  return true
}

function showTab(evaluation){
  $('investigation').hidden=evaluation
  $('evaluation').hidden=!evaluation
  document.querySelector('.seg').hidden=evaluation
  $('evaluate').classList.toggle('active',evaluation)
  $('investigate').classList.toggle('active',!evaluation)
  $('kicker').textContent=(d.turbine?'UCI 551':'Local import')+'   /   '+(evaluation?'Model evaluation':'Incident review')
  if(!evaluation && selected) draw()
}
function setMode(next){
  mode=next
  for(const id of ['native','replay']) $(id).classList.toggle('active',mode===id)
  list=replaying()?report.events.map(e=>{
    let peak=e.start,first=null
    for(let i=e.start;i<e.end;i++){
      if(challenge[i].level>challenge[peak].level)peak=i
      if(first===null && challenge[i].level>threshold())first=i
    }
    return {...e,peak,first}
  }):incidents(base,threshold(),d.testStart)
  $('queueTitle').textContent=replaying()?'Implanted faults':'Incidents'
  $('query').value='';$('filter').value=''
  $('sort').value='peak'
  selected=null
  renderList(true)
}
function pick(e){
  selected=e
  index=replaying()?(e.first??e.peak):e.peak
  ch=rank(scores()[index].r)[0].j
  renderList(false)
  renderDetail()
}
function renderList(reset){
  const search=$('query').value.trim().toLowerCase(),status=$('filter').value
  const items=list.filter(e=>{
    const reviewed=!!reviews[key(e)]
    const terms=[channelName(peakRank(e)),...d.ids.slice(e.start,e.end)]
    if(replaying()) terms.push(channelName(e.j),e.kind)
    return (!status || reviewed===(status==='Reviewed')) && terms.join(' ').toLowerCase().includes(search)
  })
  if($('sort').value==='peak') items.sort((a,b)=>scores()[b.peak].level-scores()[a.peak].level)
  $('total').textContent=items.length===list.length?items.length:items.length+' / '+list.length
  if(reset){
    $('queue').scrollTop=0
    if(items.length) return pick(items[0])
    selected=null
    $('detail').innerHTML='<div class="card empty">'+(list.length?'Adjust the search or review filter to see more incidents.':'No threshold crossings in the holdout. Explore Fault replay to inspect simulated faults.')+'</div>'
  }
  $('queue').innerHTML=items.map((e,i)=>{
    const title=replaying()?e.kind+' · '+d.names[e.j]:d.names[peakRank(e)]
    const mark=reviews[key(e)]?'<span class="reviewed" aria-label="Reviewed">✓ </span>':''
    return `<button class="item ${e===selected?'active':''}" data-item="${i}"><span class="row"><b>${mark}${esc(title)}</b><span class="level">${scores()[e.peak].level.toFixed(2)}</span></span>
    <span class="sub">${d.ids[e.start]} &nbsp;·&nbsp; ${replaying()?(e.first===null?'Missed':'Detected'):(e.end-e.start)+' samples'}</span></button>`
  }).join('') || '<p class="empty">No matches</p>'
  $('queue').onclick=event=>{
    const button=event.target.closest('button')
    if(button) pick(items[+button.dataset.item])
  }
}

function renderDetail(){
  const e=selected,r=reviews[key(e)]
  $('detail').innerHTML=`
    <section class="card panel">
      <div class="row"><div>
        <div class="chips"><span class="tag ${replaying()&&e.first===null?'':'hot'}">${replaying()?(e.first===null?'Missed':'Detected'):'Peak '+scores()[e.peak].level.toFixed(2)}</span>
        <small>${d.ids[e.start]} → ${d.ids[e.end-1]} &nbsp; / &nbsp; ${e.end-e.start} samples</small></div>
        <h2 class="focus" id="focus"></h2>
      </div><button class="primary" id="export">Export incident ↓</button></div>
      ${replaying()?`<div class="callout">Simulation · ${e.kind} on <b>${esc(d.names[e.j])}</b>${e.shiftSD===null?'':' ('+signed(e.shiftSD)+' training SD)'}. ${e.first===null?'No alarm inside this window.':'First alarm at '+d.ids[e.first]+' ranked '+esc(d.names[rank(challenge[e.first].r)[0].j])+' first.'}</div>`:''}
      <div class="row charthead"><div class="chips"><span class="legend">Observed</span><span class="legend alt">Expected</span>${replaying()?'<span class="legend orig">Original</span>':''}</div>
      <div class="actions"><button class="step" id="prev" aria-label="Previous sample">‹</button><button id="peak">Go to peak</button><button class="step" id="next" aria-label="Next sample">›</button></div></div>
      <canvas id="chart" class="chart" aria-label="Observed and expected readings by sample. Click to move the cursor or use sample buttons."></canvas>
      <div id="stats" class="stats"></div>
      <details><summary>How to read this trace</summary><p>The shaded area marks the incident or fault. Select any sample to update the ranking. Expected values use other channels at the same sample plus all channels 1, 2 and 6 samples back. They are reconstructions, not forecasts.</p>
      <p>The highest absolute standardized residual sets the sample score. The alert limit is ${fmt(threshold())}. Original incidents merge alerts separated by up to two quiet readings. The queue lists peak scores.</p></details>
    </section>
    <div class="split"><section class="card panel"><div class="row"><h2>Channel ranking</h2><span class="tag" id="score"></span></div>
      <p class="note">Select a channel to inspect its signed residual in model standard deviations. Association alone cannot establish a physical cause.</p><div id="ranks"></div></section>
    <section class="card panel"><h2>What shaped the estimate?</h2><p class="note" id="baseline"></p><div id="parts"></div>
    <p class="note">Expand a group to see each input’s signed contribution in the selected channel’s units. Correlated inputs can redistribute or cancel these effects.</p></section></div>
    <section class="card panel" id="comparison"></section>
    <section class="card panel"><div class="row"><h2>Analyst review</h2><span class="sub" id="saved" role="status"></span></div>
    <p class="note">Confirm or correct the candidate at this sample. Saving keeps the original model result and leaves evaluation unchanged. Export uses the last saved review.</p>
    <form id="review"><div class="review">
    <label class="label">Disposition<select id="status"><option>Investigating</option><option>Likely sensor issue</option><option>Operating change</option><option>Dismissed</option></select></label>
    <label class="label">Suspected channel<select id="candidate"><option value="">Undetermined</option>${d.names.map((n,j)=>`<option value="${j}">${esc(n)}</option>`).join('')}</select></label>
    <label class="label">Investigation notes<textarea maxlength="3000" id="notes" placeholder="Record corroborating checks or alternative explanations"></textarea></label></div>
    <div class="actions"><button type="button" id="undo">Clear review</button><button class="primary">Save review</button></div></form></section>`
  $('prev').onclick=()=>move(index-1)
  $('next').onclick=()=>move(index+1)
  $('peak').onclick=()=>move(e.peak)
  $('chart').onclick=ev=>move(Math.round(plotRange.a+(ev.offsetX-plotRange.left)/plotRange.width*(plotRange.b-plotRange.a)))
  $('export').onclick=exportIncident
  $('review').oninput=()=>{
    $('saved').textContent='Unsaved edits · save before leaving'
    $('export').disabled=true
    $('undo').disabled=false
  }
  $('review').onsubmit=ev=>{
    ev.preventDefault()
    saveReview({at:new Date().toISOString(),sample:d.ids[index],modelCandidate:d.names[rank(scores()[index].r)[0].j],
      candidate:d.names[$('candidate').value]??null,disposition:$('status').value,notes:$('notes').value})
  }
  $('undo').onclick=()=>saveReview(null)
  fillReview(r)
  updateTrace()
}
function fillReview(r){
  $('export').disabled=false
  $('status').value=r?.disposition||'Investigating'
  $('candidate').value=r?(r.candidate?String(d.names.indexOf(r.candidate)):''):String(ch)
  $('notes').value=r?.notes||''
  $('undo').disabled=!r
  $('saved').textContent=r?'Reviewed at sample '+r.sample+' · model pick '+r.modelCandidate:'Unreviewed'
}
async function saveReview(r){
  const e=selected
  if(r) reviews[key(e)]=r
  else delete reviews[key(e)]
  fillReview(r)
  renderList(false)
  try{await session(hash,reviews)
    if(e===selected)$('saved').textContent=r?'Saved · sample '+r.sample+' · model pick '+r.modelCandidate:'Review cleared'
  }catch{warn(storeWarning)}
}

function bounds(){
  const a=d.starts.filter(s=>s<=selected.start).at(-1)+maxLag
  const b=(d.starts.find(s=>s>selected.start)??d.rows.length)-1
  return [Math.max(a,selected.start-22),Math.min(b,selected.end+21)]
}
function move(i){
  const [a,b]=bounds()
  index=Math.max(a,Math.min(i,b))
  updateTrace()
}
function updateTrace(){
  const x=scores()[index],order=rank(x.r)
  if(!reviews[key(selected)] && !$('export').disabled) $('candidate').value=String(order[0].j)
  const [a,b]=bounds()
  $('prev').disabled=index===a
  $('next').disabled=index===b
  $('focus').textContent=channelName(ch)
  const v=explain(model,dataRows(),index,ch)
  $('stats').innerHTML=`<div><small>Sample</small><b class="sample">${d.ids[index]}</b></div>
    <div><small>Observed</small><b>${fmt(v.observed)}</b></div><div><small>Expected</small><b>${fmt(v.expected)}</b></div>
    <div><small>Residual</small><b>${signed(v.residual)}</b></div>`
  $('score').textContent='Score '+fmt(x.level)+' / '+fmt(threshold())
  $('score').className='tag '+(x.level>threshold()?'hot':'')
  $('ranks').innerHTML=order.map(({j,value})=>`<button class="rank ${j===ch?'active':''}" data-channel="${j}"><span>${esc(d.names[j])}</span><span class="bar"><i style="width:${100*value/(x.level||1)}%"></i></span><span class="num">${signed(x.r[j])}</span></button>`).join('')
  $('ranks').onclick=ev=>{
    const button=ev.target.closest('button')
    if(button){ch=+button.dataset.channel;updateTrace();$('ranks').querySelector('.active').focus({preventScroll:true})}
  }
  $('baseline').textContent='Start at the training mean of '+fmt(model.center[ch])+'. Add the four adjustments below to get '+fmt(v.expected)+'. Model SD is '+fmt(v.sigma)+'.'
  $('parts').innerHTML=v.parts.map(({lag,delta,terms})=>`<details><summary>${lag?'Lag '+lag+' · '+d.ids[index-lag]:'Current peers'} &nbsp; ${signed(delta)}</summary>
    ${rank(terms).filter(({j})=>lag||j!==ch).map(({j})=>`<p class="row"><span>${esc(d.names[j])}</span><span class="num">${signed(terms[j])}</span></p>`).join('')}</details>`).join('')
  const peers=rank(model.correlation[ch]).filter(p=>p.j!==ch).slice(0,3)
  $('comparison').innerHTML=`<h2>Closest training relationships</h2><p class="note">Pearson correlation with ${esc(d.names[ch])}, ranked by absolute value across the fit split. Compare current residuals to see whether close peers also look unusual. Select a peer to inspect its trace.</p>
  <div class="peergrid">${peers.map(({j})=>`<button data-peer="${j}">${esc(d.names[j])} &nbsp; r = ${signed(model.correlation[ch][j])}<small>Residual ${signed(x.r[j])} SD</small></button>`).join('')}</div>`
  $('comparison').onclick=ev=>{
    const button=ev.target.closest('button')
    if(button){ch=+button.dataset.peer;updateTrace();$('focus').scrollIntoView({block:'start'})}
  }
  draw()
}

function draw(){
  const el=$('chart')
  if(!el || !el.clientWidth) return
  const w=el.clientWidth,h=el.clientHeight,scale=window.devicePixelRatio||1
  el.width=w*scale;el.height=h*scale
  const ctx=el.getContext('2d')
  ctx.scale(scale,scale)
  const [a,b]=bounds(),left=62,width=w-left-12
  plotRange={a,b,left,width}
  const points=vector(b-a+1,k=>explain(model,dataRows(),a+k,ch))
  const values=points.flatMap((v,k)=>[v.observed,v.expected,d.rows[a+k][ch]])
  const lo=Math.min(...values),hi=Math.max(...values),pad=(hi-lo)*.1||1
  const x=i=>left+(i-a)/(b-a)*width
  const y=v=>14+(hi+pad-v)/(hi-lo+2*pad)*(h-47)
  ctx.font='11px monospace';ctx.textAlign='right'
  for(let k=0;k<=4;k++){
    const v=lo-pad+(hi-lo+2*pad)*k/4
    ctx.fillStyle='#e8eeeb';ctx.fillRect(left,y(v),width,1)
    ctx.fillStyle='#5d7473';ctx.fillText(fmt(v),left-6,y(v)+4,left-8)
  }
  ctx.fillStyle='#fff0e0'
  ctx.fillRect(x(selected.start-.45),14,width*(selected.end-selected.start-.1)/(b-a),h-47)
  function line(fn,color,dash){
    ctx.strokeStyle=color;ctx.lineWidth=2;ctx.setLineDash(dash)
    ctx.beginPath()
    points.forEach((v,k)=>ctx.lineTo(x(k+a),y(fn(v,k))))
    ctx.stroke()
  }
  if(replaying())line((v,k)=>d.rows[a+k][ch],'#bc7231',[2,3])
  line(v=>v.expected,'#697894',[5,4])
  line(v=>v.observed,'#07846c',[])
  ctx.fillStyle='#304c49';ctx.fillRect(x(index),12,1,h-43)
  ctx.beginPath();ctx.arc(x(index),y(points[index-a].observed),4.5,0,Math.PI*2)
  ctx.fillStyle='#087563';ctx.fill();ctx.strokeStyle='white';ctx.stroke()
  ctx.fillStyle='#5d7473'
  const segments=Math.max(1,Math.floor(width/(d.ids[a].length*7+25)))
  for(let k=0;k<=segments;k++){
    const i=Math.round(a+(b-a)*k/segments)
    ctx.textAlign=k===0?'left':k===segments?'right':'center'
    ctx.fillText(d.ids[i],x(i),h-10,width/segments)
  }
}
function provenance(){
  return {source,sha256:hash,credit:d.turbine?credit:undefined,interpretation:'Statistical association, no causal inference. Original faults unknown. Replay contains artificial changes.'}
}
function exportIncident(){
  const [a,b]=bounds(),r=scores()[index].r
  json(mode+'-'+d.ids[selected.start],{schema:'relay-incident/1',...provenance(),mode,
    fields:d.names,trainingCorrelations:model.correlation[ch],zeroBasedIndices:true,exclusiveEnd:true,incident:selected,
    start:d.ids[selected.start],last:d.ids[selected.end-1],peak:d.ids[selected.peak],
    model:{name:'Lagged peers',limit:threshold(),fit:report.fit,calibration:report.calibration,
      lags,ridge:report.ridge,center:model.center,sd:model.sd,precisionRows:model.dynamic},
    inspected:{channel:d.names[ch],sample:d.ids[index],ranking:rank(r).map(({j})=>({channel:d.names[j],signedZ:r[j]})),
      ...explain(model,dataRows(),index,ch)},review:reviews[key(selected)]??null,
    evidence:vector(b-a+1+maxLag,k=>{
      const i=a+k-maxLag
      return {sample:d.ids[i],values:dataRows()[i],original:replaying()?d.rows[i]:undefined,
        score:scores()[i]?.level??null,contextOnly:i<a}
    })})
}
function renderEvaluation(){
  const {results,events,shapes}=report
  const r=results[0]
  const fraction=(v,n)=>n?v+' / '+n:'—'
  const table=(heads,body)=>`<div class="scroll"><table><thead><tr>${heads.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>${body.map((cells,i)=>'<tr class="'+(i===0?'green':'')+'">'+cells.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`
  $('evaluation').innerHTML=`
  <section class="card panel">
    <div class="row"><h2>Chronological holdout</h2><button class="primary" id="report">Export evaluation ↓</button></div>
    <p class="note">Fit once on the earliest readings. Set each detector’s limit at its calibration 99th percentile. Skip the first six samples of every ${d.turbine?'year':'split'} so histories never cross boundaries.</p>
    <div class="stats">${['fit','calibration','test'].map((key,i)=>`<div><small>${['Fit','Calibration','Test'][i]} windows</small><b>${[report.fitWindows,report.calibrationWindows,r.points][i]}</b><small>${report[key].join(' → ')}</small></div>`).join('')}<div><small>Implants</small><b>${events.length}</b><small>Single-channel events</small></div></div>
    <div class="callout">${pct(r.alerts,r.points)} of original test samples triggered Lagged peers. Original data have no fault labels, so this measures review load. A high rate can indicate changed operating conditions.</div>
  </section>
  <section class="card panel"><h2>Detection and channel identification</h2>
    <p class="note">Original alerts count unchanged samples. Replay hit means any alert inside an implant. Top 1 and Top 3 count events where the first alert also ranked the implanted channel correctly. All events, including misses, stay in the denominator.</p>
    ${table(['Detector','Original alerts','Incidents','Replay hits','Top 1','Top 3','New hits / quiet'],results.map(x=>[x.name,pct(x.alerts,x.points),x.incidents,...['hits','top1','top3'].map(k=>fraction(x.all[k],events.length)),fraction(x.all.newHits,x.all.quiet)]))}
    <p class="note">New hits count detections in windows that were quiet before injection. Those denominators differ by detector. The original and modified traces share the same fitted model and threshold.</p>
    <details><summary>Detector definitions and replay design</summary>
    <p>Lagged peers conditions each channel on all other current readings and lags 1, 2 and 6 using a regularized inverse covariance. Static peers removes history. Single-channel AR uses only that channel’s lags. Tail-scaled AR divides each AR score by its calibration channel 99th percentile. Median / MAD uses robust marginal deviations. These five detectors use the maximum absolute score. Mahalanobis uses joint distance and ranks by static conditional residuals.</p>
    <p>Replays use seeded blocks of steps, ramps, spikes and freezes. A spike lasts one reading. Other faults last 12. Signed changes range from 0.35 to 2.8 training SD across full blocks. Freezes repeat the last reading. Short logs can omit combinations. These simulations cannot establish field accuracy or physical cause.</p></details>
  </section>
  <section class="card panel"><h2>Highly correlated channels</h2>
    <p class="note">This descriptive slice includes channels with absolute training correlation of at least 0.95 with a peer. ${report.correlated.map(j=>esc(d.names[j])).join(', ')||'No qualifying channels in this log.'}</p>
    ${r.highCorrelation.total?table(['Detector','Detected','Correct first pick','Correct in top 3'],results.map(x=>[x.name,...['hits','top1','top3'].map(k=>fraction(x.highCorrelation[k],x.highCorrelation.total))])):''}
    <p class="note">Strong correlation can make faults hard to distinguish. Each implant changes one channel. Real process shifts can move several at once.</p>
  </section>
  <section class="card panel"><h2>Equal review budget</h2>
    <p class="note">Retrospective diagnostic only. Review each method’s highest ${r.budget.count} replay scores (top 1%, rounded up). Count each implanted event once at its earliest reviewed sample. This uses the full replay ranking and does not set live thresholds.</p>
    ${table(['Detector','Events found','Correct first pick'],results.map(x=>[x.name,fraction(x.budget.hits,events.length),fraction(x.budget.top1,events.length)]))}
  </section>
  <section class="card panel"><h2>Lagged peers by fault type</h2>
    ${table(['Implant','Events','Detected','Correct first pick','Mean delay · samples'],r.byShape.map((g,i)=>[shapes[i],g.total,g.hits,g.top1,g.meanDelay===null?'—':g.meanDelay.toFixed(2)]))}
    <p class="note">Delay averages detected events only. Go to Fault replay to inspect individual misses and ambiguous rankings.</p>
  </section>`
  $('report').onclick=()=>json('evaluation',{...provenance(),...report})
}

$('openImport').onclick=()=>{$('problem').textContent='';$('importer').showModal()}
$('example').onclick=()=>download('relay-example.csv',built,'text/csv')
$('restore').onclick=()=>loadLog(built,'Gas turbine')
$('load').onclick=async()=>{
  const f=$('file').files[0]
  if(!f||f.size>8*1024*1024){$('problem').textContent='Choose a CSV file under 8 MiB.';return}
  try{await loadLog(await f.text(),f.name)}catch{$('problem').textContent='Could not read that file.'}
}
$('investigate').onclick=()=>showTab(false)
$('evaluate').onclick=()=>showTab(true)
$('native').onclick=()=>setMode('native')
$('replay').onclick=()=>setMode('replay')
for(const id of ['filter','sort','query']) $(id).oninput=()=>renderList(true)
window.addEventListener('resize',()=>{if(selected)draw()})
async function init(){
  let saved
  try{db=await storage();saved=await session('current')}catch{warn(storeWarning)}
  if(saved && await loadLog(saved.csv,saved.name,false))return
  await loadLog(built,'Gas turbine',false)
}
init()
