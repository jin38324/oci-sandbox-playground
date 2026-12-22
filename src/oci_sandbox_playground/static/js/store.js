const {reactive} = Vue
const {ElMessage} = ElementPlus
export const state = reactive({
  config:{profile:'DEFAULT',region:'us-chicago-1',projects:[],profiles:['DEFAULT']},
  page:'sandboxes', current:null, script:'', sandboxes:[], snapshots:[],
  connected:false, error:'', busy:{}, records:[], last:null, epoch:0,
  settings:false, create:false, restore:null, pending:'', canLeaveFiles:null, now:Date.now()
})
export async function copy(value) {
  try { await navigator.clipboard.writeText(String(value)); ElMessage.success('已复制') }
  catch { ElMessage.warning('无法访问剪贴板，请手动复制') }
}
export const pretty = obj=>JSON.stringify(obj,null,2) ?? ''
export const date = t=>t ? dayjs(t).format('YYYY-MM-DD HH:mm:ss') : '—'
export const short = s=>s?.length>20 ? s.slice(0,10)+'…'+s.slice(-6) : s
export const remaining = t=>{
  if (!t) return '—'
  const n=Math.ceil((dayjs(t).valueOf()-state.now)/1000)
  return n<=0 ? '已过期' : [Math.floor(n/3600), Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,'0')).join(':')
}
function record(debug, quiet){
  if (!debug) return
  const item={...debug,quiet}
  state.records.unshift(item)
  state.records.length=Math.min(40,state.records.length)
  if(!quiet || !state.last) state.last=item
}
function check(epoch) {
  if(epoch!==state.epoch) throw new DOMException('已切换项目','AbortError')
}
async function request(path,{method='GET',body,binary=false,quiet=false,signal,onEvent}={}){
  const epoch=state.epoch
  try {
    const form=body instanceof FormData
    const res=await fetch('/api'+path,{method,signal,headers:body&&!form?{'Content-Type':'application/json'}:{},
      body:form?body:JSON.stringify(body)})
    if(res.ok && onEvent){
      let buffer='', debug
      const events=[]
      const reader=res.body.pipeThrough(new TextDecoderStream()).getReader()
      try {
        while(true){
          const {value,done}=await reader.read()
          check(epoch)
          const lines=(buffer+(value||'')).split('\n')
          buffer=done?'':lines.pop()
          for(const line of lines){
            if(!line.trim()) continue
            const event=JSON.parse(line)
            if(event.event==='ERROR'){
              if(event.debug) record({...event.debug,events},false)
              throw Object.assign(new Error(event.error?.message||'命令流中断'),{debug:event.debug})
            }
            if(event.event==='DEBUG'){debug=event.debug; record({...debug,events},false)}
            else {
              events.push(event)
              onEvent(event)
            }
          }
          if(done) break
        }
      } finally { reader.releaseLock() }
      if(!debug) throw new Error('事件流意外结束，请查看命令历史')
      return debug
    }
    const result=binary && res.ok ? {data:await res.blob(),debug:JSON.parse(decodeURIComponent(res.headers.get('X-Debug')||'null'))} : await res.json()
    check(epoch)
    record(result.debug,quiet)
    if(!res.ok){
      const message=result.error?.message||result.detail||res.statusText
      throw Object.assign(new Error(typeof message==='string'?message:pretty(message)),{debug:result.debug})
    }
    return result
  } catch(e) {
    check(epoch)
    if(!quiet && e.name!=='AbortError') ElMessage.error({message:e.message,duration:5000,showClose:true})
    throw e
  }
}
export const api=request
export const stream=(path,body,onEvent,signal)=>request(path,{method:'POST',body,onEvent,signal})
export function reset(config) {
  Object.assign(state,{config,current:null,script:'',sandboxes:[],snapshots:[],connected:false,
    busy:{},records:[],last:null,epoch:state.epoch+1,error:'',pending:'',restore:null,create:false})
}
export function select(id){
  state.current=state.sandboxes.find(x=>x.id===id)||null
  state.pending=''
  state.script=''
}
export async function changeSandbox(id){
  if(state.current?.id!==id && state.canLeaveFiles && !await state.canLeaveFiles()) return false
  select(id)
  return true
}
export async function load(kind='sandboxes',quiet=false){
  if(!state.config.project_id){state.settings=true;return false}
  const busy=state.busy
  const token=busy[kind]=Symbol(kind)
  try{
    let page, items=[]
    do{
      const result=await api('/'+kind+(page?'?page='+encodeURIComponent(page):''),{quiet:quiet||!!page})
      if(token!==busy[kind]) return false
      items.push(...result.data)
      page=result.next_page
    }while(page)
    state[kind]=items
    state.error=''
    if(kind==='sandboxes'){
      state.connected=true
      state.current=items.find(x=>x.id===state.current?.id)||items.find(x=>x.lifecycle_state==='RUNNING')||items[0]||null
      const restored=items.find(x=>x.id===state.pending)
      if(restored?.lifecycle_state==='RUNNING'){select(restored.id);location.hash='files'}
      else if(restored?.lifecycle_state==='FAILED') state.pending=''
    }
    return true
  }catch(e){
    if(e.name!=='AbortError' && busy===state.busy && token===busy[kind]) state.error=e.message
    return false
  }finally{if(busy[kind]===token) busy[kind]=0}
}
export function openCreate(snapshot=null){
  state.restore=snapshot
  state.create=true
}
export function ports(row){
  return (row?.published_ports||[]).filter(p=>/^https?:\/\//i.test(p.value))
}
