import { state, api, copy } from '../store.js'

const { computed, onMounted, onBeforeUnmount, ref } = Vue
const { ElMessage, ElMessageBox } = ElementPlus
const modes = { py: 'python', sh: 'sh', json: 'json', md: 'markdown', html: 'html', htm: 'html' }
const images = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp', bmp: 'bmp' }
function formatFor(formats, name) {
  const suffix = name.includes('.') ? name.split('.').pop().toLowerCase() : ''
  return Object.hasOwn(formats, suffix) ? formats[suffix] : null
}
const formatSize = n => n < 1024 ? n + ' B' : n < 1048576 ? (n/1024).toFixed(1)+' KB' : (n/1048576).toFixed(1)+' MB'
const sizeLimit = 5 * 1024 * 1024
const validName = s => s && !/[\/\0]/.test(s) && !['.', '..'].includes(s)

export default {
  setup() {
    const root = '/sandboxes/' + encodeURIComponent(state.current.id) + '/files'
    const dir = ref('/workspace'), rows = ref([]), selected = ref(null)
    const loaded = ref(false)
    const loading = ref(false), reading = ref(false), saving = ref(false)
    const error = ref(''), preview = ref(''), imageUrl = ref('')
    const editing = ref(false), text = ref(''), original = ref('')
    const uploadOpen = ref(false), pending = ref(null), filename = ref('')
    const wide = ref(false)
    const parts = computed(() => dir.value.slice(1).split('/'))
    const path = name => dir.value + '/' + name
    const mode = computed(() => formatFor(modes, selected.value?.name || '') || 'text')
    const dirty = computed(() => editing.value && (selected.value?.fresh || text.value !== original.value))
    let revision = 0, closed = false, bom = false

    function clear() {
      revision++
      if (imageUrl.value) URL.revokeObjectURL(imageUrl.value)
      selected.value = null
      reading.value = editing.value = wide.value = bom = false
      imageUrl.value = preview.value = original.value = text.value = ''
    }

    function warn(e) {
      if (dirty.value) e.preventDefault()
    }
    onMounted(() => {
      state.canLeaveFiles = discard
      window.addEventListener('beforeunload', warn)
    })
    onBeforeUnmount(() => {
      closed = true
      clear()
      window.removeEventListener('beforeunload', warn)
      state.canLeaveFiles = null
    })

    async function discard() {
      if (!dirty.value) return true
      return ElMessageBox.confirm('文件有未保存的修改，确定放弃？', '放弃修改', {
        type: 'warning', confirmButtonText: '放弃', cancelButtonText: '继续编辑'
      }).then(() => true, () => false)
    }

    async function list(target = dir.value) {
      if (loading.value || (target !== dir.value && !await discard())) return
      loading.value = true
      error.value = ''
      try {
        const { data } = await api(root + '?path=' + encodeURIComponent(target))
        if (closed) return
        if (target !== dir.value) clear()
        dir.value = target
        rows.value = data.sort((a,b) => b.is_dir - a.is_dir || a.name.localeCompare(b.name, 'zh-CN'))
        loaded.value = true
        if (selected.value && !editing.value && !reading.value) {
          const item = rows.value.find(r => !r.is_dir && r.name === selected.value.name)
          if (!item) clear()
          else if (item.mtime !== selected.value.mtime || item.size !== selected.value.size) await open(item, true)
        }
      } catch (e) {
        error.value = e.message || '目录读取失败，请重试。'
      } finally { loading.value = false }
    }

    const read = (file, quiet) => api(root + '/content?path=' + encodeURIComponent(path(file.name)), { binary: true, quiet })
    async function open(file, quiet = false) {
      if (saving.value && !quiet) return
      if (file.is_dir) return list(path(file.name))
      if (!await discard()) return
      clear()
      selected.value = file
      const request = revision
      if (file.size > sizeLimit) {
        preview.value = '超过 5 MB，请下载后查看。'
        return
      }
      reading.value = true
      try {
        const { data } = await read(file, quiet)
        if (revision !== request) return
        const type = formatFor(images, file.name)
        if (type) {
          imageUrl.value = URL.createObjectURL(data.slice(0, data.size, 'image/' + type))
          return
        }
        const bytes = new Uint8Array(await data.arrayBuffer())
        if (revision !== request) return
        bom = bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191
        try {
          if (bytes.includes(0)) throw new TypeError()
          original.value = text.value = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
        } catch {
          preview.value = '无法作为 UTF-8 文本预览，请下载后查看。'
        }
      } catch {
        if (revision === request) preview.value = '读取失败，请重新选择文件。'
      } finally {
        if (revision === request) reading.value = false
      }
    }

    async function download(file) {
      try {
        const { data } = await read(file, false)
        if (closed) return
        const a = document.createElement('a')
        a.href = URL.createObjectURL(data)
        a.download = file.name
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 30000)
      } catch { /* API errors are displayed by store. */ }
    }

    async function create() {
      if (!await discard()) return
      const location = '保存到 ' + dir.value
      const result = await ElMessageBox.prompt(loaded.value ? location : location + '。请确认文件名，保存时可能覆盖同名文件。', '新建文本', {
        inputValue: 'demo.py', confirmButtonText: '新建', cancelButtonText: '取消',
        inputValidator: s => !validName(s) ? '请输入有效文件名' : rows.value.some(x => x.name === s) ? '名称已存在' : true
      }).catch(() => null)
      if (!result) return
      clear()
      selected.value = { name: result.value, fresh: true }
      editing.value = true
    }

    async function write(file, fromUpload = false) {
      const form = new FormData()
      form.append('path', path(file.name))
      form.append('file', file)
      saving.value = true
      try {
        await api(root, { method: 'POST', body: form })
        if (closed) return
        ElMessage.success('已保存 ' + file.name)
        if (fromUpload) {
          uploadOpen.value = false
          pending.value = null
          if (selected.value?.name === file.name) clear()
        }
        if (selected.value?.name === file.name) {
          original.value = text.value
          editing.value = false
          selected.value = { name: file.name, size: file.size }
        }
        if (loaded.value) {
          rows.value = rows.value.filter(row => row.name !== file.name)
          rows.value.push({ name: file.name, size: file.size, is_dir: false, mtime: null })
          rows.value.sort((a,b) => b.is_dir - a.is_dir || a.name.localeCompare(b.name, 'zh-CN'))
        }
      } catch { /* Keep the editor or upload dialog open for retry. */ }
      finally { saving.value = false }
    }

    async function upload() {
      const name = filename.value
      const existing = rows.value.find(x => x.name === name)
      if (existing?.is_dir) return ElMessage.warning('此名称已用于目录。')
      if (selected.value?.name === name && !await discard()) return
      if ((existing || !loaded.value) && !await ElMessageBox.confirm(
        existing ? '覆盖 ' + path(name) + '？' : '上传到 ' + path(name) + '？同名文件可能被覆盖。', '上传文件', {
        type: 'warning', confirmButtonText: existing ? '覆盖' : '上传', cancelButtonText: '取消'
      }).then(() => true, () => false)) return
      if (name !== pending.value.name) pending.value = new File([pending.value], name)
      await write(pending.value, true)
    }

    function run() {
      state.script = "python3 '" + path(selected.value.name).replaceAll("'", "'\\''") + "'"
      location.hash = 'commands'
    }

    return {
      dir, parts, rows, selected, editing, text, dirty, preview, imageUrl, mode, wide, loaded,
      loading, reading, saving, error, uploadOpen, pending, filename, validName,
      list, open, download, create, upload, run, formatSize, path, copy,
      modified: t => t==null ? '—' : dayjs.unix(t).format('MM-DD HH:mm'),
      save: () => write(new File([bom ? '\uFEFF' : '', text.value], selected.value.name)),
      cancel: async () => {
        if (!await discard()) return
        if (selected.value.fresh) clear()
        else { text.value = original.value; editing.value = false }
      },
      choose: file => { pending.value = file.raw; filename.value = file.name },
    }
  },
  template: `
    <section class="panel files-page">
      <div class="row files-tools">
        <el-breadcrumb separator="/">
          <el-breadcrumb-item v-for="(part,i) in parts" :key="i">
            <button type="button" class="file-link" :disabled="saving || loading || i === parts.length - 1"
              @click="list('/'+parts.slice(0,i+1).join('/'))">{{ i ? part : '/' + part }}</button>
          </el-breadcrumb-item>
        </el-breadcrumb>
        <div class="row">
          <el-button :loading="loading" :disabled="saving" @click="list()"><el-icon><i-Refresh/></el-icon>{{loaded?'刷新目录':'加载目录'}}</el-button>
          <el-button :disabled="saving || loading" @click="create"><el-icon><i-Plus/></el-icon>新建文本</el-button>
          <el-button type="primary" :disabled="saving || loading" @click="pending=null; filename=''; uploadOpen=true"><el-icon><i-Upload/></el-icon>上传文件</el-button>
        </div>
      </div>
      <el-alert v-if="error" :title="error" type="error" show-icon :closable="false"/>
      <el-splitter :key="wide">
        <el-splitter-panel v-if="!wide" size="44%" min="28%" max="72%">
          <el-table :data="rows" height="100%" v-loading="loading" @row-click="row=>open(row)"
            :row-class-name="({row})=>row.name === selected?.name ? 'file-active' : ''">
            <el-table-column label="名称" min-width="125" show-overflow-tooltip>
              <template #default="{row}">
                <button class="file-link" type="button" @click.stop="open(row)">
                  <el-icon v-if="row.is_dir" color="#d69725"><i-FolderOpened/></el-icon>
                  <el-icon v-else color="#64748b"><i-Document/></el-icon>
                  <span>{{ row.name }}</span>
                </button>
              </template>
            </el-table-column>
            <el-table-column label="大小" width="79" align="right">
              <template #default="{row}">{{ row.is_dir ? '—' : formatSize(row.size) }}</template>
            </el-table-column>
            <el-table-column label="修改时间" width="112" show-overflow-tooltip>
              <template #default="{row}">{{ modified(row.mtime) }}</template>
            </el-table-column>
            <el-table-column width="44" fixed="right">
              <template #default="{row}">
                <el-button v-if="!row.is_dir" link title="下载" :aria-label="'下载 '+row.name" @click.stop="download(row)"><el-icon><i-Download/></el-icon></el-button>
              </template>
            </el-table-column>
            <template #empty><el-empty v-if="!loading && !error" :image-size="74" :description="loaded?'目录为空':'点击「加载目录」查看文件'"/></template>
          </el-table>
        </el-splitter-panel>
        <el-splitter-panel>
          <div class="files-view" v-if="selected" v-loading="reading">
            <div class="files-tools row">
              <button type="button" class="file-link" :title="'复制路径 '+path(selected.name)" @click="copy(path(selected.name))">
                <span>{{ selected.name }}{{ dirty ? ' ●' : '' }}</span><el-icon><i-CopyDocument/></el-icon>
              </button>
              <div class="row">
                <el-button v-if="!selected.fresh" link @click="download(selected)" title="下载" aria-label="下载"><el-icon><i-Download/></el-icon></el-button>
                <el-button link @click="wide=!wide" :title="wide?'恢复布局':'展开预览'" aria-label="切换预览大小"><el-icon><i-FullScreen/></el-icon></el-button>
              </div>
            </div>
            <div class="files-content">
              <el-image v-if="imageUrl" :src="imageUrl" :preview-src-list="[imageUrl]" preview-teleported fit="contain"/>
              <el-empty v-else-if="preview" :description="preview" :image-size="80"/>
              <code-editor v-else-if="!reading" v-model="text" :mode="mode" :readonly="!editing || saving"/>
            </div>
            <div class="files-tools row" v-if="!reading && !preview && !imageUrl">
              <small class="muted">UTF-8 · {{ mode.toUpperCase() }}</small>
              <div v-if="editing" class="row">
                <el-button :disabled="saving" @click="cancel">取消</el-button>
                <el-button type="primary" :loading="saving" :disabled="!dirty || loading" @click="save">保存</el-button>
              </div>
              <div v-else class="row">
                <el-button :disabled="saving" @click="editing=true"><el-icon><i-Edit/></el-icon>编辑</el-button>
                <el-button v-if="mode==='python'" type="primary" @click="run"><el-icon><i-VideoPlay/></el-icon>运行脚本</el-button>
              </div>
            </div>
          </div>
          <div class="files-empty" v-else>
            <el-icon :size="30"><i-Document/></el-icon>
            <strong>文件预览</strong>
            <span class="muted">选择文件查看内容，或新建文本开始编辑</span>
          </div>
        </el-splitter-panel>
      </el-splitter>
      <el-dialog v-model="uploadOpen" title="上传文件" width="min(480px, 94vw)" destroy-on-close
        :close-on-click-modal="false" :show-close="!saving" :close-on-press-escape="!saving" append-to-body>
        <el-upload drag :show-file-list="false" :auto-upload="false" :on-change="choose" :disabled="saving">
          <el-icon :size="38" color="var(--primary)"><i-UploadFilled/></el-icon>
          <div>{{ pending ? pending.name+' · '+formatSize(pending.size) : '拖放文件到这里，或点击选择文件' }}</div>
        </el-upload>
        <p style="overflow-wrap:anywhere">目标目录　{{ dir }}</p>
        <el-input v-if="pending" v-model="filename" placeholder="目标文件名" :disabled="saving"/>
        <template #footer>
          <el-button :disabled="saving" @click="uploadOpen=false">取消</el-button>
          <el-button type="primary" :loading="saving" :disabled="!pending || !validName(filename)" @click="upload">上传</el-button>
        </template>
      </el-dialog>
    </section>
  `
}
