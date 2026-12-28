import {createCsvstride} from './csvstride.mjs'
const el=id=>document.getElementById(id)
const input=el('input'),output=el('preview'),status=el('status')
const copy=el('copy')
const initial=input.value,extra=el('extra'),initialExtra=extra.value
const lib=await createCsvstride()
let sequence=0
async function render(){
 const id=++sequence
 copy.disabled=true
 output.replaceChildren()
 status.textContent='Working…'
 try{
  const delimiter=extra.value==='tab'?'\t':extra.value
  const value=lib.parse(input.value,{delimiter})
  const summary=value.length+' rows · '+(value[0]?.length??0)+' columns'
  if(sequence!==id)return
  output.textContent=typeof value==='string'?value:JSON.stringify(value,null,2)
  copy.disabled=false
  status.textContent=summary
 }catch(e){if(sequence===id)status.textContent=e.message}
}
copy.onclick=async()=>{
 const id=++sequence
 try{
  await navigator.clipboard.writeText(output.textContent)
  if(id===sequence)status.textContent='JSON copied.'
 }catch{
  if(id!==sequence)return
  output.focus()
  document.getSelection().selectAllChildren(output)
  status.textContent='JSON selected. Press Ctrl+C or Command+C to copy.'
 }
}
el('run').disabled=false
el('run').onclick=render
el('reset').onclick=()=>{
 sequence++
 input.value=initial
 extra.value=initialExtra
 output.replaceChildren()
 status.textContent='Ready'
 render()
}
render()
