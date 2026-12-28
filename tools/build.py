"""Create a self-contained, offline browser app without external build dependencies."""
from pathlib import Path
import base64, re
root=Path(__file__).resolve().parents[1]
def read(path):
    return (root/path).read_text()
def module(path):
    return re.sub(r'^import .*?\n|^export ', '', read(path), flags=re.M)
engine=module('model.mjs')+'\n'+module('evaluate.mjs')
worker=engine+'''
onmessage=e=>{
  try {
    const result=run(parseCSV(e.data.csv,e.data.turbine))
    postMessage({result})
  }catch(err){postMessage({error:err.message})}
}
'''
doc=read('index.html').replace('/*STYLE*/',read('style.css'))
doc=doc.replace('/*WORKER*/',base64.b64encode(worker.encode()).decode())
doc=doc.replace('/*DATA*/',read('data/turbine.csv')).replace('/*CODE*/',engine+'\n'+read('ui.js'))
(root/'dist').mkdir(exist_ok=True)
(root/'dist'/'Relay.html').write_text(doc)
