// Typed-array adapter for the same Blood exports used by native callers.
export async function createCsvstride(source = new URL('./csvstride.wasm', import.meta.url)) {
  if (source instanceof URL || typeof source === 'string') {
    const response = await fetch(source)
    if (!response.ok) throw Error('Failed to load Csvstride: ' + response.status)
    source = await response.arrayBuffer()
  }
  const wasm = await WebAssembly.instantiate(source)
  const e = (wasm.instance ?? wasm).exports
  e.__wasm_call_ctors?.()

  const encoder = new TextEncoder()
  const decoder = new TextDecoder('utf-8',{fatal:true})
  function bytes(text) {
    if (typeof text !== 'string' || !text.isWellFormed()) throw TypeError('Expected valid text')
    return encoder.encode(text)
  }
  function invoke(parts, capacity, evaluate) {
    const size = parts.reduce((n,p)=>n+p.length+1,capacity+1)
    if(size>32*1024*1024) throw RangeError('Input is too large')
    const base=e.blood_alloc(size,16)
    if(!base) throw RangeError('WebAssembly memory unavailable')
    try {
      const args=[]
      let cursor=base
      for(const p of parts) {
        new Uint8Array(e.memory.buffer,cursor,p.length).set(p)
        args.push(cursor,p.length)
        cursor+=p.length+1
      }
      const n=evaluate(args,cursor,capacity)
      if(n<0) throw RangeError('Invalid input or limit exceeded (code '+n+')')
      if(capacity===0) return n
      if(n>capacity) throw RangeError('Invalid output size')
      return decoder.decode(new Uint8Array(e.memory.buffer,cursor,n))
    } finally {e.blood_free(base,size)}
  }
  function parse(text,{delimiter=',',strict=true}={}) {
    if (![',','\t',';','|'].includes(delimiter)||typeof strict!=='boolean') throw TypeError('Invalid options')
    const b=bytes(text)
    if(b.length>4194304)throw RangeError('Input exceeds 4 MiB')
    const raw=invoke([b],b.length*5+4,(args,p,n)=>e.csv_rows(...args,delimiter.charCodeAt(0),Number(strict),p,n))
    return JSON.parse(raw)
  }
  function records(text,options={}) {
    const [keys,...rows]=parse(text,{...options,strict:true})
    if(!keys)return []
    if(keys.includes('')||new Set(keys).size!==keys.length)throw RangeError('Expected unique nonempty headers')
    return rows.map(row=>Object.fromEntries(keys.map((key,i)=>[key,row[i]])))
  }
  function write(rows,{delimiter=','}={}) {
    if(!Array.isArray(rows)||![',','\t',';','|'].includes(delimiter))throw TypeError('Expected rows and a supported delimiter')
    if(!rows.length)return ''
    const width=rows[0]?.length
    if(!width||width*rows.length>500000)throw RangeError('Invalid field count')
    const cells=[]
    let size=0
    for(const row of rows){
      if(!Array.isArray(row)||row.length!==width)throw RangeError('Expected rectangular rows')
      for(const cell of row){
        if(typeof cell!=='string'||cell.includes('\0'))throw TypeError('Expected NUL-free string cells')
        size+=cell.length+1
        if(size>4194304)throw RangeError('Input exceeds 4 MiB')
        cells.push(cell)
      }
    }
    const input=bytes(cells.join('\0')+'\0')
    const writeTo=(args,p,n)=>e.csv_write(...args,width,delimiter.charCodeAt(0),p,n)
    return invoke([input],invoke([input],0,writeTo),writeTo)
  }
  return {parse,records,write}
}
