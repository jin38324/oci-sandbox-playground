import {state,api,load,reset,short} from '../store.js'
const {ref,watch,computed}=Vue
export default {
  setup(){
    const form=ref({}), alias=ref(''), busy=ref(''), message=ref(''), success=ref(false)
    watch(()=>state.settings,open=>{
      if(open){
        form.value=JSON.parse(JSON.stringify(state.config))
        alias.value=form.value.projects.find(p=>p.project_id===form.value.project_id)?.name||''
        message.value=''
      }
    })
    function choose(p){form.value.project_id=p.project_id;alias.value=p.name}
    async function submit(test){
      if(busy.value) return
      if(!test&&state.canLeaveFiles&&!await state.canLeaveFiles())return
      busy.value=test?'test':'save'
      message.value=''
      const {projects,profiles,...data}=form.value
      data.projects=projects.filter(p=>p.project_id!==data.project_id)
      if(alias.value.trim()) data.projects.unshift({name:alias.value.trim(),project_id:data.project_id})
      try {
        if(test){
          const {debug}=await api('/connection/test',{method:'POST',body:data})
          success.value=true
          message.value='连接成功 · '+debug.elapsed_ms+' ms'
        }else{
          const result=await api('/config',{method:'PUT',body:data})
          reset(result.data)
          state.settings=false
          await load()
        }
      } catch(e){success.value=false;message.value=e.message}
      finally{busy.value=''}
    }
    const valid=computed(()=>form.value.project_id?.trim()&&form.value.profile&&form.value.region)
    return {state,form,alias,busy,submit,message,success,valid,choose,short}
  },
  template:`
    <el-drawer v-model="state.settings" title="连接设置" size="min(490px,100%)" destroy-on-close>
      <el-form label-position="top" :disabled="!!busy" @submit.prevent>
        <div class="pair">
          <el-form-item label="配置 Profile">
            <el-select v-model="form.profile" filterable allow-create default-first-option>
              <el-option v-for="p in form.profiles" :key="p" :value="p"/>
            </el-select>
          </el-form-item>
          <el-form-item label="区域 Region"><el-input v-model.trim="form.region"/></el-form-item>
        </div>
        <el-form-item label="常用项目" v-if="form.projects.length">
          <div class="row wrap"><el-tag v-for="(p,i) in form.projects" :key="p.project_id" closable @close="form.projects.splice(i,1);if(p.project_id===form.project_id) alias=''">
            <button type="button" class="link" @click="choose(p)" :title="p.project_id">{{p.name}}</button>
          </el-tag></div>
        </el-form-item>
        <el-form-item label="项目 Project OCID">
          <el-input type="textarea" :rows="4" v-model.trim="form.project_id" placeholder="ocid1.generativeaiproject…" @input="alias=form.projects.find(p=>p.project_id===form.project_id)?.name||''"/>
        </el-form-item>
        <el-form-item label="项目别名"><el-input v-model="alias" placeholder="填写后加入常用项目"/></el-form-item>
        <el-form-item label="服务地址 Service Endpoint">
          <el-input v-model.trim="form.endpoint" clearable placeholder="留空时根据区域自动生成"/>
          <small class="muted">仅使用可信 OCI 地址。认证配置从本机 ~/.oci/config 读取。</small>
        </el-form-item>
      </el-form>
      <el-alert v-if="message" :type="success?'success':'error'" :title="message" :closable="false"/>
      <template #footer>
        <el-button :disabled="!valid||!!busy" :loading="busy==='test'" @click="submit(true)">测试连接</el-button>
        <el-button type="primary" :disabled="!valid||!!busy" :loading="busy==='save'" @click="submit(false)">保存并连接</el-button>
      </template>
    </el-drawer>`
}
