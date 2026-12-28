import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {parseCSV} from '../model.mjs'
import {run} from '../evaluate.mjs'
const csv=readFileSync(process.argv[2]||new URL('../data/turbine.csv',import.meta.url),'utf8')
const hash=createHash('sha256').update(csv).digest('hex')
const turbine=hash==='81529b58248fbb52e97907e18adfdb8248981999643a371be1b8fa71cc79d03d'
const {report}=run(parseCSV(csv,turbine))
console.log(JSON.stringify({sha256:hash,...report},null,2))
