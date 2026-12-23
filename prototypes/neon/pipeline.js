// The desktop reader, standalone viewer and project template share this schema.
const NaraPipeline=(()=>{
  const text={type:'string',pattern:'\\S'}, string={type:'string'}
  const list=(items,minItems=1)=>({type:'array',items,minItems})
  const record=(properties,required=Object.keys(properties))=>({type:'object',properties,required})
  const steps=list(text)
  const path=record({label:text,steps,role:{enum:['primary','fallback']},when:text},['label','steps'])
  const feature=record({id:text,name:text,paths:list(path)})
  const criterion=record({label:text,steps,requireVerification:{type:'boolean'},feature:text},['label','steps'])
  const coordinates=['file','anchor','start','end','digest']
  const node=record({
    id:text,name:text,note:string,status:{enum:['planned','in_progress','review','blocked','done','verified']},
    evidence:string,file:text,anchor:text,start:{type:'integer'},end:{type:'integer'},
    digest:{type:'string',pattern:'^[a-f0-9]{64}$'}
  },['id','name','note'])
  node.anyOf=[{required:['status']},{required:coordinates}]
  node.dependencies=Object.fromEntries(coordinates.map(k=>[k,coordinates]))
  const schema={
    $schema:'http://json-schema.org/draft-07/schema#',
    ...record({name:text,goal:string,criteria:list(criterion,0),
      nodes:{type:'object',additionalProperties:node},features:list(feature)},['nodes','features'])
  }
  // Evaluate only the keywords used above. Never execute or resolve a project's schema.
  function check(value,s,at){
    const fail=reason=>{throw Error(at+' · '+reason)}
    if(s.type==='integer'?!Number.isInteger(value):s.type==='array'?!Array.isArray(value):
      s.type==='object'?!value||typeof value!=='object'||Array.isArray(value):s.type&&typeof value!==s.type)fail(s.type+' 형식 필요')
    if(s.enum&&!s.enum.includes(value))fail('허용 값 '+s.enum.join(', '))
    if(s.pattern&&!new RegExp(s.pattern).test(value))fail('문자열 형식 확인')
    if(s.items){
      if(value.length<s.minItems)fail('항목을 추가하세요')
      value.forEach((item,i)=>check(item,s.items,at+'['+i+']'))
    }
    if(s.type!=='object')return
    const has=k=>Object.hasOwn(value,k)
    for(const k of s.required||[])if(!has(k))fail(k+' 누락')
    if(s.anyOf&&!s.anyOf.some(x=>x.required.every(has)))fail('status 또는 소스 위치 필요')
    for(const [key,item] of Object.entries(value)){
      const field=s.properties&&Object.hasOwn(s.properties,key)?s.properties[key]:s.additionalProperties
      if(field)check(item,field,at+'.'+key)
      if(s.dependencies&&Object.hasOwn(s.dependencies,key)){
        for(const k of s.dependencies[key])if(!has(k))fail('소스 위치 '+k+' 누락')
      }
    }
  }
  function validate(data){
    check(data,schema,'pipeline')
    for(const [key,node] of Object.entries(data.nodes)){
      if(key in Object.prototype||node.id!==key)throw Error('nodes.'+key+' · 블록 키와 id 확인 필요')
    }
    const references=(p,at)=>p.steps.forEach((k,i)=>{
      if(!Object.hasOwn(data.nodes,k))throw Error(at+'.steps['+i+'] · 없는 블록 '+k)
    })
    const seen=new Set()
    data.features.forEach((f,i)=>{
      if(seen.has(f.id))throw Error('features['+i+'].id · 중복 '+f.id)
      seen.add(f.id)
      f.paths.forEach((p,j)=>references(p,'features['+i+'].paths['+j+']'))
    })
    data.criteria?.forEach((c,i)=>{
      references(c,'criteria['+i+']')
      if(c.feature!==undefined&&!seen.has(c.feature))throw Error('criteria['+i+'].feature · 없는 기능 '+c.feature)
    })
    return data
  }
  return {schema,validate}
})()
if(typeof module!=='undefined')module.exports=NaraPipeline
