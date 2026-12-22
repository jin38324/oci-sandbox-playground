import {state,copy,pretty,date} from '../store.js'
const {computed,ref,watch}=Vue
export default {
  setup(){
    const open=ref(false), tab=ref('code'), selected=ref(null),auto=ref(false)
    const item=computed(()=>selected.value||state.last)
    const tabs=computed(()=>({
      code:'Python SDK',request:'请求参数',response:'响应 JSON',
      ...(item.value?.events?.length ? {events:'流事件'} : {}),
      info:'执行信息',init:'初始化'
    }))
    const text=computed(()=>{
      if(!item.value) return ''
      const {request,response,code,init,events,...info}=item.value
      return ({code,init,info:pretty(info),request:pretty(request),response:pretty(response),events:pretty(events)})[tab.value]||'—'
    })
    watch(()=>state.last,()=>selected.value=null)
    watch(tabs, values=>{if(!Object.hasOwn(values,tab.value))tab.value='code'})
    return {state,open,tab,selected,auto,item,tabs,text,copy,date}
  },
  template:`
    <section v-if="item" class="panel inspector">
      <button class="row inspect-toggle" @click="open=!open" :aria-expanded="open">
        <el-icon><i-Arrow-Right v-if="!open"/><i-Arrow-Down v-else/></el-icon>
        <b>SDK 调试详情</b><code class="clip">{{item.method}}</code>
        <span class="spacer"></span><strong :class="item.status>=400?'bad':'good'">{{item.status}}</strong>
        <code>{{item.elapsed_ms}} ms</code>
      </button>
      <div v-if="open" class="inspect-body">
        <div class="row wrap">
          <el-select style="width:min(360px,100%)" placeholder="最近操作" :model-value="state.records.indexOf(item)" @change="i=>selected=state.records[i]">
            <template v-for="(d,i) in state.records" :key="i">
              <el-option v-if="!d.quiet||auto||d===item" :value="i" :label="date(d.timestamp).slice(-8)+'  '+(d.internal?'辅助 · ':'')+d.method+'  ·  '+d.status"/>
            </template>
          </el-select>
          <el-checkbox v-model="auto">包含自动刷新</el-checkbox><span class="spacer"></span>
          <el-button @click="copy(text)">复制</el-button>
        </div>
        <el-tabs v-model="tab"><el-tab-pane v-for="(label,k) in tabs" :key="k" :label="label" :name="k"/></el-tabs>
        <div class="codebox"><code-editor :model-value="text" readonly :mode="['code','init'].includes(tab)?'python':'json'"/></div>
      </div>
    </section>`
}
