import {createCsvstride} from '../csvstride.mjs'
async function load(url){
  const response=await fetch(url)
  if(!response.ok)throw Error('Cannot load the library')
  return response.arrayBuffer()
}

export async function execute(input,read=load){
  const bytes=await read(new URL('../csvstride.wasm',import.meta.url))
  const api=await createCsvstride(bytes)
  const [names,...all]=api.parse(input.doc,{delimiter:input.delimiter})
  if(!names||names.includes('')||new Set(names).size!==names.length)throw Error('Use unique, nonempty header names.')
  const columns=input.cols.trim()?input.cols.split(/\r?\n/).filter(Boolean):names
  const idx=columns.map(k=>names.indexOf(k))
  if(idx.includes(-1)||new Set(columns).size!==columns.length)throw Error('Check selected fields. Each must appear once.')
  const filter=names.indexOf(input.filter)
  if(input.filter&&filter<0)throw Error('Filter field missing from header.')
  const kept=all.filter(row=>filter<0||row[filter]===input.match).map(row=>idx.map(i=>row[i]))
  const records=kept.map(row=>Object.fromEntries(columns.map((name,i)=>[name,row[i]])))
  const output=api.write([columns,...kept],{delimiter:input.out})
  return {stats:{Read:all.length,Kept:kept.length,Columns:columns.length},rows:records,report:records,
    file:{ext:input.out==='\t'?'tsv':'csv',bytes:output,type:'text/plain;charset=utf-8'},
    message:'Cell text is preserved, including leading zeros and quoted commas.'}
}
