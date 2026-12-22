import {api,state,load,changeSandbox,openCreate,short,copy,pretty,date,remaining,ports} from '../store.js'
const {computed,ref,watch,onMounted}=Vue
const {ElMessageBox,ElMessage}=ElementPlus
export default {
  props:{kind:String},
  setup(props){
    const kind=props.kind, snap=kind==='snapshots', base='/'+kind
    const search=ref(''),filter=ref(''),source=ref(''),page=ref(1),sort=ref({})
    const detail=ref(null), processing=ref(false), capture=ref(false),from=ref(''),days=ref(1)
    const rows=computed(()=>state[kind])
    const running=computed(()=>state.sandboxes.filter(x=>x.lifecycle_state==='RUNNING'))
    const counts=computed(()=>[...new Set(['',...(snap?['ACTIVE','CREATING']:['RUNNING','STOPPED']),...rows.value.map(r=>r.lifecycle_state)])]
      .map(value=>({value,n:value?rows.value.filter(x=>x.lifecycle_state===value).length:rows.value.length})))
    const sources=computed(()=>[...new Set(rows.value.map(r=>r.sandbox_id))])
    const filtered=computed(()=>{
      const result=rows.value.filter(x=>(!source.value||source.value===x.sandbox_id)&&
        (!filter.value||x.lifecycle_state===filter.value)&&
        [x.id,x.display_name,x.sandbox_id].join(' ').toLowerCase().includes(search.value.trim().toLowerCase()))
      const {prop,order}=sort.value
      if(order)result.sort((a,b)=>String(a[prop]||'').localeCompare(String(b[prop]||''),undefined,{numeric:true})*(order==='ascending'?1:-1))
      return result
    })
    watch([filter,source,search],()=>page.value=1)
    watch(filtered,rows=>page.value=Math.min(page.value,Math.max(1,Math.ceil(rows.length/10))))
    onMounted(()=>{if(snap)load(kind,true)})
    async function show(row){
      if(!snap&&!await changeSandbox(row.id))return
      detail.value=row
      try{
        const {data}=await api(base+'/'+row.id)
        if(detail.value?.id===row.id)detail.value=data
      }catch{}
    }
    async function go(row,target){
      if(!await changeSandbox(row.id))return
      location.hash=target
    }
    function prepare(row){
      from.value=row?.id||running.value.find(x=>x.id===state.current?.id)?.id||running.value[0]?.id
      days.value=1
      capture.value=true
    }
    async function saveSnapshot(){
      processing.value=true
      try{
        await api('/snapshots',{method:'POST',body:{sandbox_id:from.value,expiration_duration:'P'+days.value+'D'}})
        capture.value=false
        ElMessage.success('已提交快照请求')
        if(!snap) location.hash='snapshots'
        else await load(kind,true)
      }catch{}finally{processing.value=false}
    }
    async function act(row,action){
      if(processing.value)return
      const id=row.id
      if(action==='files'||action==='commands')return go(row,action)
      if(action==='capture')return prepare(row)
      let method='POST',url=base+'/'+id,body={}
      try{
        if(action==='rename'){
          const {value}=await ElMessageBox.prompt('输入新名称','修改名称',{inputValue:row.display_name,inputPattern:/\S/,inputErrorMessage:'请填写名称'})
          method='PATCH';body.display_name=value.trim()
        }else if(action==='extend'){
          const {value}=await ElMessageBox.prompt('增加的运行时间（分钟）','延长时间',{inputValue:'30',inputPattern:/^[1-9]\d*$/,inputErrorMessage:'请输入正整数'})
          url+='/extend';body.minutes=Number(value)
        }else{
          const stop=action==='stop'
          const label=stop?'停止沙箱':snap?'删除快照':'删除沙箱'
          await ElMessageBox.confirm((row.display_name||'')+'  '+id+'\n'+(stop?'停止后无法继续运行，请先下载文件或创建快照。':'删除后无法撤销。'),label,
            {type:'warning',confirmButtonText:label,cancelButtonText:'取消',confirmButtonClass:'el-button--danger'})
          if(stop) url+='/stop'
          else {method='DELETE';body=undefined}
        }
        processing.value=true
        await api(url,{method,body})
        ElMessage.success('操作已提交')
        await load(kind,true)
      }catch{}finally{processing.value=false}
    }
    const names={'':'全部',RUNNING:'运行中',STOPPED:'已停止',ACTIVE:'可用',CREATING:'创建中',FAILED:'失败',STOPPING:'停止中',DELETING:'删除中',DELETED:'已删除'}
    return {snap,state,load,short,copy,pretty,date,remaining,ports,openCreate,rows,search,filter,source,sources,
      page,sort,counts,filtered,show,detail,go,act,processing,names,capture,prepare,saveSnapshot,from,days,running}
  },
  template:`
  <section class="panel resources" v-loading="!!state.busy[kind]||processing">
    <div class="row filters wrap">
      <div class="row filters-list">
        <button v-for="c in counts.slice(0,3)" :class="{active:filter===c.value}" @click="filter=c.value">{{names[c.value]}} <b>{{c.n}}</b></button>
      </div>
      <span class="spacer"></span>
      <el-button type="primary" v-if="snap" :disabled="!running.length" @click="prepare()"><el-icon><i-Plus/></el-icon>创建快照</el-button>
    </div>
    <div class="row toolbar wrap">
      <el-input style="max-width:340px" v-model="search" clearable :placeholder="snap?'搜索快照或来源 ID':'搜索名称或 Sandbox ID'"><template #prefix><el-icon><i-Search/></el-icon></template></el-input>
      <span class="spacer"></span>
      <el-select v-if="snap" v-model="source" placeholder="全部来源" clearable style="width:185px"><el-option v-for="s in sources" :key="s" :value="s"/></el-select>
      <el-select v-model="filter" style="width:146px" placeholder="全部状态"><el-option v-for="c in counts" :key="c.value" :value="c.value" :label="names[c.value]||c.value"/></el-select>
      <el-button @click="load(kind)" aria-label="刷新列表" title="刷新列表"><el-icon><i-Refresh/></el-icon></el-button>
    </div>
    <el-table :data="filtered.slice((page-1)*10,page*10)" row-key="id" @sort-change="v=>sort=v" :row-class-name="({row})=>!snap&&row.id===state.current?.id?'selected-row':''">
      <el-table-column :label="snap?'快照':'沙箱名称'" prop="display_name" sortable="custom" min-width="220">
        <template #default="{row}"><div class="row">
          <span class="tile"><el-icon><i-Camera v-if="snap"/><i-Box v-else/></el-icon></span>
          <div class="grow">
            <button class="link name clip" :title="row.display_name||row.id" @click="show(row)">{{row.display_name||row.id}}</button>
            <button class="id" title="复制 ID" @click="copy(row.id)">{{short(row.id)}} <el-icon><i-Copy-Document/></el-icon></button>
          </div>
        </div></template>
      </el-table-column>
      <el-table-column label="状态" min-width="119"><template #default="{row}"><status-pill :value="row.lifecycle_state"/></template></el-table-column>
      <el-table-column v-if="snap" label="来源沙箱" min-width="178"><template #default="{row}"><button class="id" @click="copy(row.sandbox_id)">{{short(row.sandbox_id)}}</button></template></el-table-column>
      <el-table-column v-if="snap" label="容量" prop="size_bytes" sortable="custom" min-width="110"><template #default="{row}">{{row.size_bytes==null?'—':(row.size_bytes/1048576).toFixed(2)+' MB'}}</template></el-table-column>
      <el-table-column v-else label="规格 / 运行时" min-width="111"><template #default="{row}">{{row.shape}}<small>{{row.runtime}}</small></template></el-table-column>
      <el-table-column v-if="!snap" label="端口" width="66"><template #default="{row}"><button v-if="row.published_ports?.length" class="link" @click="show(row)">{{row.published_ports.map(x=>x.key).join(', ')}}</button><span v-else>—</span></template></el-table-column>
      <el-table-column label="创建时间" prop="time_created" sortable="custom" min-width="114"><template #default="{row}">{{date(row.time_created).slice(0,10)}}<small>{{date(row.time_created).slice(11)}}</small></template></el-table-column>
      <el-table-column label="剩余时间" prop="time_expires" sortable="custom" min-width="134">
        <template #default="{row}"><template v-if="['ACTIVE','RUNNING'].includes(row.lifecycle_state)">
          <code :class="{warn:Date.parse(row.time_expires)-state.now<300000}">{{remaining(row.time_expires)}}</code>
          <small :title="date(row.time_expires)">{{date(row.time_expires).slice(5,16)}} 到期</small>
        </template><span v-else>—</span></template>
      </el-table-column>
      <el-table-column label="操作" :width="snap?122:128" fixed="right">
        <template #default="{row}">
          <div class="row" v-if="snap">
            <el-button link type="primary" :disabled="row.lifecycle_state!=='ACTIVE'" @click="openCreate(row)">恢复</el-button>
            <el-button link type="danger" :disabled="!['ACTIVE','FAILED'].includes(row.lifecycle_state)" @click="act(row,'delete')">删除</el-button>
          </div>
          <div v-else class="row actions">
            <el-button text :disabled="row.lifecycle_state!=='RUNNING'" title="命令" aria-label="命令" @click="go(row,'commands')"><el-icon><i-Monitor/></el-icon></el-button>
            <el-button text :disabled="row.lifecycle_state!=='RUNNING'" title="文件" aria-label="文件" @click="go(row,'files')"><el-icon><i-Folder/></el-icon></el-button>
            <el-dropdown trigger="click" @command="v=>act(row,v)">
              <el-button text title="更多操作" aria-label="更多操作"><el-icon><i-More-Filled/></el-icon></el-button>
              <template #dropdown><el-dropdown-menu>
                <el-dropdown-item command="rename">修改名称</el-dropdown-item>
                <el-dropdown-item :disabled="row.lifecycle_state!=='RUNNING'" command="extend">延长时间</el-dropdown-item>
                <el-dropdown-item :disabled="row.lifecycle_state!=='RUNNING'" command="capture">创建快照</el-dropdown-item>
                <el-dropdown-item divided :disabled="row.lifecycle_state!=='RUNNING'" command="stop">停止沙箱</el-dropdown-item>
                <el-dropdown-item :disabled="!['STOPPED','FAILED'].includes(row.lifecycle_state)" command="delete">删除沙箱</el-dropdown-item>
              </el-dropdown-menu></template>
            </el-dropdown>
          </div>
        </template>
      </el-table-column>
      <template #empty><el-empty :image-size="84" :description="rows.length?'没有匹配的资源':snap?'暂无快照，请从运行中的沙箱创建':'当前项目还没有沙箱'"><el-button v-if="!rows.length&&!snap" @click="openCreate()">创建第一个沙箱</el-button></el-empty></template>
    </el-table>
    <div class="row pager"><span>共 {{filtered.length}} 项</span><span class="spacer"></span><el-pagination small layout="prev, pager, next" v-model:current-page="page" :page-size="10" :total="filtered.length"/></div>
  </section>
  <el-drawer :model-value="!!detail" @close="detail=null" :title="snap?'快照详情':'沙箱详情'" size="min(600px,100%)">
    <template v-if="detail">
      <h3>{{detail.display_name||detail.id}}</h3>
      <div class="row wrap"><status-pill :value="detail.lifecycle_state"/><button class="id" @click="copy(detail.id)">{{detail.id}} <el-icon><i-CopyDocument/></el-icon></button></div>
      <p>创建于 {{date(detail.time_created)}}　到期于 {{date(detail.time_expires)}}</p>
      <div v-for="p in ports(detail)" class="row entry"><a :href="p.value" target="_blank" rel="noreferrer" class="clip">{{p.key}} · {{p.value}}</a><el-button @click="copy(p.value)">复制</el-button></div>
      <div class="row section-heading">资源 JSON<span class="spacer"></span><el-button @click="copy(pretty(detail))">复制</el-button></div>
      <div class="codebox"><code-editor readonly mode="json" :model-value="pretty(detail)"/></div>
    </template>
  </el-drawer>
  <el-dialog v-model="capture" title="创建快照" width="min(460px,94%)">
    <el-form label-position="top"><el-form-item label="来源沙箱"><el-select v-model="from"><el-option v-for="r in running" :value="r.id" :key="r.id" :label="r.display_name+' · '+short(r.id)"/></el-select></el-form-item>
    <el-form-item label="保留天数"><el-input-number v-model="days" :min="1" :precision="0"/></el-form-item></el-form>
    保存工作区文件，不保留进程和内存。恢复时会创建新的沙箱。
    <template #footer><el-button @click="capture=false">取消</el-button><el-button type="primary" :loading="processing" :disabled="!days||!from" @click="saveSnapshot">创建快照</el-button></template>
  </el-dialog>`
}
