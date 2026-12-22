import {api,state,load,select} from '../store.js'
const {ref,watch,computed}=Vue
export default {
  setup(){
    const form=ref({}),saving=ref(false)
    const sections=[
      {id:'basic',label:'基础配置',icon:'Box'},
      {id:'web',label:'web发布',icon:'Connection'},
      {id:'restore',label:'从快照恢复',icon:'Camera'}
    ]
    const expanded=ref({})
    const active=computed(()=>state.snapshots.filter(x=>x.lifecycle_state==='ACTIVE'))
    function addPort(){
      let port=8080
      while(form.value.ports.includes(port)) port++
      form.value.ports.push(port)
    }
    watch(()=>state.create,open=>{
      if(!open)return
      expanded.value={basic:true,web:true,restore:true}
      form.value={
        display_name:state.restore?'restored-sandbox':'demo-sandbox',
        shape:'SMALL',minutes:30,ports:[],environment_variables:[],
        snapshot_id:state.restore?.id||null
      }
    })
    const valid=computed(()=>{
      const f=form.value,vars=f.environment_variables||[],ports=f.ports||[]
      return f.display_name?.trim() && f.minutes && ports.every(Boolean) &&
        new Set(ports).size===ports.length && vars.every(x=>x.name.trim()) &&
        new Set(vars.map(x=>x.name)).size===vars.length &&
        (!f.snapshot_id||active.value.some(x=>x.id===f.snapshot_id))
    })
    async function create(){
      if(!valid.value||saving.value)return
      if(state.canLeaveFiles&&!await state.canLeaveFiles())return
      saving.value=true
      const {minutes,ports,...body}=form.value
      const duration=minutes%60===0 ? 'PT'+minutes/60+'H' : 'PT'+minutes+'M'
      try{
        const {data}=await api('/sandboxes',{method:'POST',body:{...body,expiration_duration:duration,publish_ports:ports.map(String)}})
        state.create=false
        location.hash='sandboxes'
        state.sandboxes.unshift(data)
        select(data.id)
        if(body.snapshot_id) state.pending=data.id
        ElementPlus.ElMessage.success('创建请求已提交')
        await load('sandboxes',true)
      }catch{}finally{saving.value=false}
    }
    return {state,form,expanded,sections,addPort,create,active,valid,saving}
  },
  template:`
  <el-drawer v-model="state.create" size="min(560px,100%)" title="创建沙箱" destroy-on-close>
    <el-form label-position="top" @submit.prevent="create" :disabled="saving">
      <section v-for="section in sections" :key="section.id" class="config-section" :class="{active:expanded[section.id]}">
        <el-button class="config-toggle" text native-type="button" :aria-expanded="!!expanded[section.id]"
          :aria-controls="'sandbox-config-'+section.id" @click="expanded[section.id]=!expanded[section.id]">
          <el-icon><component :is="'i-'+section.icon"/></el-icon>
          <strong>{{section.label}}</strong><span class="spacer"></span>
          <el-icon><i-Arrow-Down v-if="expanded[section.id]"/><i-Arrow-Right v-else/></el-icon>
        </el-button>
        <div :id="'sandbox-config-'+section.id" v-show="expanded[section.id]" class="config-section-body">
          <template v-if="section.id==='basic'">
            <el-form-item label="名称 Display Name"><el-input v-model.trim="form.display_name"/></el-form-item>
            <div class="pair">
              <el-form-item label="运行时 Runtime"><el-input model-value="python-3.11" disabled/></el-form-item>
              <el-form-item label="规格 Shape"><el-select v-model="form.shape"><el-option v-for="s in ['SMALL','MEDIUM','LARGE']" :key="s" :value="s"/></el-select></el-form-item>
            </div>
            <el-form-item label="有效期（分钟）">
              <div class="duration-control">
                <el-input-number v-model="form.minutes" :min="1" :max="2880" :precision="0"/>
                <div class="row wrap">
                  <el-button v-for="n in [30,60,480,1440,2880]" :key="n" @click="form.minutes=n" size="small">{{n===30?'30 分钟':n/60+' 小时'}}</el-button>
                </div>
              </div>
            </el-form-item>
            <div class="row section-heading">环境变量 Environment Variables（可选）<span class="spacer"></span><el-button link type="primary" @click="form.environment_variables.push({name:'',value:''})"><el-icon><i-Plus/></el-icon>添加变量</el-button></div>
            <div class="row entry" v-for="(v,i) in form.environment_variables" :key="i"><el-input placeholder="变量名" v-model.trim="v.name"/><el-input placeholder="值" v-model="v.value"/><el-button text @click="form.environment_variables.splice(i,1)">移除</el-button></div>
          </template>
          <template v-else-if="section.id==='web'">
            <div class="row">发布端口 Publish Ports<span class="spacer"></span><el-button link type="primary" @click="addPort"><el-icon><i-Plus/></el-icon>添加端口</el-button></div>
            <template v-if="form.ports?.length">
              <el-alert title="链接可能公开可访问，请仅发布演示内容，勿分享敏感地址。" type="warning" :closable="false"/>
              <div class="row entry" v-for="(port,i) in form.ports" :key="i"><el-input-number :min="1" :max="65535" :precision="0" v-model="form.ports[i]"/><el-button text @click="form.ports.splice(i,1)">移除</el-button></div>
            </template>
          </template>
          <template v-else>
            <el-form-item label="来源快照">
              <el-select v-model="form.snapshot_id" clearable placeholder="选择 ACTIVE 快照（可选）"
                :loading="!!state.busy.snapshots" @visible-change="open=>open&&load('snapshots',true)">
                <el-option v-for="s in active" :key="s.id" :label="s.id+' · '+s.sandbox_id" :value="s.id"/>
              </el-select><small>快照用于恢复文件。新沙箱就绪后将打开文件页。</small>
            </el-form-item>
          </template>
        </div>
      </section>
      <small v-if="!valid">请补全必填项，确保端口和变量名各自唯一，并选择可用的快照。</small>
    </el-form>
    <template #footer><el-button @click="state.create=false">取消</el-button><el-button type="primary" :loading="saving" :disabled="!valid" @click="create">创建沙箱</el-button></template>
  </el-drawer>`
}
