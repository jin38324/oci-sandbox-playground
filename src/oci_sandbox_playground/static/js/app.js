import {state,api,load,changeSandbox,openCreate,short,remaining,ports,copy} from './store.js'
import CodeEditor from './components/CodeEditor.js'
import SdkInspector from './components/SdkInspector.js'
import SettingsDrawer from './components/SettingsDrawer.js'
import SandboxForm from './components/SandboxForm.js'
import Resources from './pages/Resources.js'
import Commands from './pages/Commands.js'
import Files from './pages/Files.js'
import SandboxTerminal from './components/SandboxTerminal.js'

const {createApp,computed,watch,ref,onMounted}=Vue
dayjs.extend(dayjs_plugin_relativeTime)
dayjs.locale('zh-cn')
ace.config.set('basePath','/vendor/ace-builds')
const pages={
  sandboxes:['沙箱','Box','管理临时 Linux 工作空间及其生命周期'],
  commands:['命令','Monitor','执行 Shell 命令和 Python 脚本，实时查看输出'],
  files:['文件','Folder','浏览工作目录，编辑脚本和下载运行结果'],
  snapshots:['快照','Camera','保存工作区文件，或从快照创建新沙箱']
}
const app=createApp({
  components:{Resources,Commands,Files,SdkInspector,SettingsDrawer,SandboxForm,SandboxTerminal},
  setup(){
    const help=ref(false),visited=ref(false),ready=ref(false)
    const commandMode=ref('editor')
    const commandModes=[{label:'调试',value:'editor'},{label:'终端',value:'terminal'}]
    watch(()=>state.script,script=>{if(script)commandMode.value='editor'},{flush:'sync'})
    const page=computed(()=>pages[state.page])
    const running=computed(()=>state.current?.lifecycle_state==='RUNNING')
    const project=computed(()=>state.config.projects.find(p=>p.project_id===state.config.project_id)?.name||short(state.config.project_id)||'选择项目')
    function route(){
      const key=location.hash.slice(1)
      state.page=Object.hasOwn(pages,key)?key:'sandboxes'
    }
    route()
    window.addEventListener('hashchange',route)
    watch(()=>[state.current?.id,state.page,running.value],([id,p,run],old)=>{
      if(id!==old?.[0]||!run)visited.value=false
      if(p==='files'&&run)visited.value=true
    },{immediate:true})
    onMounted(async()=>{
      try{state.config=(await api('/config')).data}
      catch(e){state.error=e.message}
      finally{ready.value=true}
      setInterval(()=>state.now=Date.now(),1000)
      setInterval(()=>{
        if(!state.connected||document.hidden||state.error)return
        for(const kind of ['sandboxes','snapshots']){
          if(state.busy[kind])continue
          if((kind==='sandboxes'&&state.pending)||state[kind].some(r=>['CREATING','STOPPING','DELETING','UPDATING'].includes(r.lifecycle_state))) load(kind,true)
        }
      },3500)
    })
    return {state,ready,pages,project,page,select:changeSandbox,load,openCreate,remaining,ports,copy,running,visited,help,commandMode,commandModes}
  },
  template:`
  <header class="top row">
    <span class="brand"><el-icon><i-Box/></el-icon></span><b>Sandbox Playground</b>
    <span class="product">OCI Generative AI</span>
  </header>
  <aside class="nav">
    <div class="overline">WORKSPACE</div>
    <nav><a v-for="(v,k) in pages" :href="'#'+k" :class="{active:state.page===k}" :aria-current="state.page===k?'page':null">
      <el-icon><component :is="'i-'+v[1]"/></el-icon>{{v[0]}}
    </a></nav>
    <span class="spacer"></span>
    <div v-if="state.current" class="selected">
      <small>当前沙箱</small><b class="clip">{{state.current.display_name||state.current.id}}</b>
      <status-pill :value="state.current.lifecycle_state"/>
      <small v-if="running">剩余 {{remaining(state.current.time_expires)}}</small>
    </div>
    <button class="row help" @click="help=true"><el-icon><i-Question-Filled/></el-icon>使用帮助</button>
    <button class="context panel" @click="state.settings=true" title="切换项目、区域或配置" aria-label="项目配置">
      <span class="row"><span class="connection grow" :class="{good:state.connected&&!state.error,bad:state.error}">{{state.error?'请求异常':state.connected?'已连接':'未连接'}}</span><el-icon><i-Setting/></el-icon></span>
      <span class="row"><el-icon><i-Folder-Opened/></el-icon><b class="clip">{{project}}</b></span>
      <span class="row"><el-icon><i-Location/></el-icon><span class="clip">{{state.config.region}}</span></span>
      <span class="row"><el-icon><i-User/></el-icon><span class="clip">{{state.config.profile}}</span></span>
    </button>
  </aside>
  <main>
    <div class="content">
      <div class="row heading wrap"><div class="grow"><h1>{{page[0]}}</h1><p>{{page[2]}}</p></div>
        <el-button type="primary" size="large" v-if="state.connected&&state.page==='sandboxes'" @click="openCreate()"><el-icon><i-Plus/></el-icon>创建沙箱</el-button>
        <el-select v-if="state.connected&&state.page!=='sandboxes'" style="width:min(300px,100%)" :model-value="state.current?.id" @change="select" filterable placeholder="选择沙箱">
          <el-option v-for="s in state.sandboxes" :value="s.id" :key="s.id" :label="(s.display_name||s.id)+' · '+s.lifecycle_state"/>
        </el-select>
      </div>
      <el-alert v-if="state.error" :title="state.error" type="error" show-icon :closable="false"><el-button link type="primary" @click="load(state.page==='snapshots'&&state.connected?'snapshots':'sandboxes')">重试</el-button></el-alert>
      <section v-if="!state.connected" class="panel welcome">
        <div class="intro">
          <div class="overline">OCI GENERATIVE AI</div>
          <h2>连接沙箱项目</h2>
          <p>在云端运行代码、处理文件，用快照保存实验结果。<br>连接后将读取项目中的沙箱列表。</p>
          <div class="row wrap">
            <el-button type="primary" size="large" :loading="!!state.busy.sandboxes" :disabled="!ready" @click="load()"><el-icon><i-Connection/></el-icon>连接项目</el-button>
            <el-button size="large" @click="state.settings=true">配置环境</el-button>
          </div>
        </div>
        <div class="snippet">
          <div class="row"><el-icon><i-Document/></el-icon> connect.py <span class="spacer"></span> Python SDK</div>
          <pre><span># 查询当前项目的沙箱</span>
response = client.<b>list_sandboxes</b>(
    project_id=project_id,
)

<em>for</em> box <em>in</em> response.data.items:
    <b>print</b>(box.display_name, box.lifecycle_state)</pre>
        </div>
      </section>
      <section v-if="!state.connected" class="panel guide">
        <div v-for="s in [['创建沙箱','create_sandbox','Box'],['流式执行','run_sandbox_command_and_stream','Monitor'],['保存快照','create_sandbox_snapshot','Camera']]">
          <span class="step-icon"><el-icon><component :is="'i-'+s[2]"/></el-icon></span><div class="grow"><b>{{s[0]}}</b><code>{{s[1]}}</code></div>
        </div>
      </section>
      <template v-else>
        <resources v-if="['sandboxes','snapshots'].includes(state.page)" :key="state.page+state.epoch" :kind="state.page"/>
        <div v-else-if="!running" class="panel"><el-empty description="请选择运行中的沙箱，或创建一个新沙箱"><el-button type="primary" @click="openCreate()">创建沙箱</el-button></el-empty></div>
        <div v-if="state.page==='commands'&&running&&ports(state.current).length" class="row links panel wrap">
          <template v-for="p in ports(state.current)"><a :href="p.value" target="_blank" rel="noreferrer">打开端口 {{p.key}} <el-icon><i-TopRight/></el-icon></a><el-button link @click="copy(p.value)">复制链接</el-button></template>
        </div>
        <div v-if="state.page==='commands'&&running" class="row">
          <el-segmented v-model="commandMode" :options="commandModes" aria-label="命令界面模式"/>
        </div>
        <commands v-if="running" :key="'cmd'+state.current.id" :active="commandMode==='editor'"
          v-show="state.page==='commands'&&commandMode==='editor'"/>
        <sandbox-terminal v-if="running" :key="'terminal'+state.current.id" :sandbox="state.current"
          :active="state.page==='commands'&&commandMode==='terminal'"
          v-show="state.page==='commands'&&commandMode==='terminal'"/>
        <files v-if="running&&visited" :key="'file'+state.current.id" v-show="state.page==='files'"/>
      </template>
      <sdk-inspector/>
    </div>
  </main>
  <settings-drawer/><sandbox-form/>
  <el-drawer v-model="help" title="使用帮助" size="min(440px,100%)">
    <div class="helptext"><h3>连接与创建</h3><p>选择已启用 Sandbox 的 OCI 项目，点击连接项目。创建 SMALL 沙箱，等待状态变为 RUNNING。</p>
    <h3>运行实验</h3><p>从命令页选择示例，按 Ctrl + Enter 执行。后台执行后可凭 Command ID 获取输出。进入文件页后点击「加载目录」，查看 /workspace 中的结果。</p>
    <h3>学习 SDK</h3><p>展开页面底部的 SDK 调试详情，先复制初始化，再复制操作代码。环境变量的值需要自行补全。</p>
    <h3>保存与清理</h3><p>停止前请下载结果或保存快照。关闭页面不会释放云端资源，演示结束后请检查沙箱和快照。</p>
    <a target="_blank" rel="noreferrer" href="https://docs.oracle.com/en-us/iaas/Content/generative-ai/sandboxes.htm">Oracle Sandbox 官方文档 <el-icon><i-TopRight/></el-icon></a></div>
  </el-drawer>`
})
app.use(ElementPlus,{locale:ElementPlusLocaleZhCn})
for(const [name,icon] of Object.entries(ElementPlusIconsVue)){
  app.component('i-'+name,icon)
  if(/[a-z][A-Z]/.test(name))app.component('i-'+name.replace(/([a-z])([A-Z])/g,'$1-$2'),icon)
}
app.component('code-editor',CodeEditor)
app.component('status-pill',{props:['value'],template:'<span class="pill" :class="value">{{value}}</span>'})
app.mount('#app')
