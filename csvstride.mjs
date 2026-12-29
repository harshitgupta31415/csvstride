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

  async function* stream(chunks,{delimiter=',',maxRecordBytes=4194304}={}){
    if(![',','\t',';','|'].includes(delimiter)||!Number.isInteger(maxRecordBytes)||
      maxRecordBytes<1||maxRecordBytes>4194304)throw RangeError('Invalid streaming options')
    const utf8=new TextDecoder('utf-8',{fatal:true}),part=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
    let state=0,row=[],field='',width=0,dirty=false,size=0,line=1
    function complete(){
      row.push(field)
      width||=row.length
      if(row.length!==width)throw SyntaxError('Width mismatch at record '+line)
      const result=row
      row=[];field='';dirty=false;size=0;line++
      return result
    }
    for await(const chunk of chunks){
      if(!(chunk instanceof Uint8Array))throw TypeError('Expected Uint8Array')
      for(let offset=0;offset<chunk.length;offset+=65536){
        const data=encoder.encode(utf8.decode(chunk.subarray(offset,offset+65536),{stream:true}))
        const len=data.length
        if(!len)continue
        const p=e.blood_alloc(2*len,16)
        if(!p)throw RangeError('Insufficient memory')
        let codes
        try{
          new Uint8Array(e.memory.buffer,p,len).set(data)
          state=e.csv_step(p,len,delimiter.charCodeAt(0),state,p+len,len)
          if(state<0)throw SyntaxError('Invalid CSV in chunk starting at record '+line)
          codes=new Uint8Array(e.memory.buffer,p+len,len).slice()
        }finally{e.blood_free(p,2*len)}
        let start=0
        for(let i=0;i<len;i++){
          const code=codes[i]
          if(code!==3&&++size>maxRecordBytes)throw RangeError('Record too large at '+line)
          if(code===1){dirty=true;continue}
          if(i>start)field+=part.decode(data.subarray(start,i))
          start=i+1
          if(code===3)yield complete()
          else if(code===2){
            if(row.length>=499999)throw RangeError('Too many fields')
            row.push(field);field='';dirty=true
          }else if(data[i]===34)dirty=true
          else size=0
        }
        if(start<len)field+=part.decode(data.subarray(start))
      }
    }
    utf8.decode()
    if(state===2)throw SyntaxError('Unterminated quote at record '+line)
    if(dirty)yield complete()
  }

  function inspect(text){
    if(bytes(text).length>4194304)throw RangeError('Use at most 4 MiB of complete records')
    const possible=[]
    for(const delimiter of [',','\t',';','|']){
      let rows
      try{rows=parse(text,{delimiter,strict:false})}catch(error){
        if(!(error instanceof RangeError))throw error
        continue
      }
      const columns=rows[0]?.length
      if(!columns||columns<2||rows.length<2)continue
      const mismatches=[]
      for(let i=1;i<rows.length;i++)if(rows[i].length!==columns)
        mismatches.push({record:i+1,actual:rows[i].length,expected:columns})
      const names=rows[0],seen=new Set(),invalidHeaders=[]
      for(const [i,name] of names.entries()){
        if(!name||seen.has(name))invalidHeaders.push({index:i,name})
        seen.add(name)
      }
      possible.push({delimiter,columns,records:rows.length-1,invalidHeaders,mismatches})
    }
    const clean=possible.filter(a=>a.mismatches.length===0)
    const chosen=clean.length===1?clean[0]:null
    return {status:chosen?(chosen.invalidHeaders.length?'invalid-header':'ready'):
      clean.length>1?'ambiguous':possible.length?'uneven':'unknown',
      delimiter:chosen?.delimiter??null,candidates:possible}
  }
  function autoRecords(text){
    const info=inspect(text)
    if(info.status!=='ready')throw Object.assign(new RangeError('Cannot infer delimiter: '+info.status),{info})
    return records(text,{delimiter:info.delimiter})
  }

  async function* writeStream(source,{delimiter=',',targetBytes=65536,maxRows=1024,signal}={}){
    if(![',',';','|','\t'].includes(delimiter)||!Number.isInteger(targetBytes)||targetBytes<1||
        targetBytes>4194304||!Number.isInteger(maxRows)||maxRows<1||maxRows>10000)
      throw RangeError('Invalid export budget')
    let width,batch=[],size=0,number=0
    signal?.throwIfAborted()
    for await(const row of source){
      signal?.throwIfAborted()
      number++
      if(!Array.isArray(row)||!row.length||row.length>500000||width!==undefined&&width!==row.length)
        throw RangeError('Invalid width at record '+number)
      width=row.length
      const current=row.slice()
      let cost=width-1
      for(const cell of current){
        if(typeof cell!=='string'||cell.length>4194304||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(cell))
          throw TypeError('Invalid cell at record '+number)
        cost+=bytes(cell).length+2
        for(let i=0;i<cell.length;i++)if(cell.charCodeAt(i)===34)cost++
        if(cost>4194304)throw RangeError('Oversized record '+number)
      }
      if(batch.length&&(batch.length>=maxRows||size+2+cost>targetBytes||(batch.length+1)*width>500000)){
        yield encoder.encode(write(batch,{delimiter})+'\r\n')
        signal?.throwIfAborted()
        batch=[];size=0
      }
      size+=cost+(batch.length?2:0)
      batch.push(current)
    }
    signal?.throwIfAborted()
    if(batch.length)yield encoder.encode(write(batch,{delimiter}))
  }
  function scaled(text,scale){
    if(typeof text!=='string'||text.length>32||!Number.isInteger(scale)||scale<0||scale>12)
      throw RangeError('Invalid decimal or scale')
    const token=bytes(text)
    if(token.length>32)throw RangeError('Invalid decimal')
    const p=e.blood_alloc(40,8)
    if(!p)throw RangeError('Cannot allocate decimal buffer')
    try{
      new Uint8Array(e.memory.buffer,p,token.length).set(token)
      if(e.csv_scaled(p,token.length,scale,p+32,1)!==1)throw RangeError('Invalid or out-of-range decimal')
      return Number(new BigInt64Array(e.memory.buffer,p+32,1)[0])
    }finally{e.blood_free(p,40)}
  }
  return {parse,records,write,stream,inspect,autoRecords,writeStream,scaled}
}
