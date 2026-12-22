import { state, api, copy, stream } from '../store.js'
import { examples } from '../examples.js'

const { ref, computed, reactive, watch, onBeforeUnmount } = Vue

function pythonCommand(source) {
  // A quoted delimiter keeps '$', quotes and backticks literal in Python code.
  let end = 'PLAYGROUND_PY'
  const lines = source.split('\n')
  while (lines.includes(end)) end += '_'
  return "python3 -u - <<'" + end + "'\n" + source + "\n" + end
}

function newResult() {
  return {
    id: '', exit: null, status: '', output: [], retrieved: false,
    error: '', started: null, seconds: null, historical: null,
  }
}

function append(result, kind, text) {
  if (!text) return
  const last = result.output.at(-1)
  if (last?.kind === kind) last.text += text
  else result.output.push({ kind, text })
}

function updateOutput(result, data) {
  result.output = []
  append(result, 'STDOUT', data.stdout)
  append(result, 'STDERR', data.stderr)
  result.exit = data.exit_code ?? result.exit
  if (result.exit != null) result.status = '已结束'
}

function receive(result, e) {
  result.id = e.commandId || e.command_id || result.id
  if (e.event === 'FINISHED') {
    result.exit = e.exitCode ?? e.exit_code
    result.status = '已结束'
  } else if (e.event === 'STDOUT' || e.event === 'STDERR') {
    append(result, e.event, e.data)
  }
}

const modes = [
  { label: '等待完成', value: 'wait' },
  { label: '流式执行', value: 'stream' },
  { label: '后台执行', value: 'background' },
]
const languages = [{ label: 'Shell', value: 'sh' }, { label: 'Python', value: 'python' }]

export default {
  props: { active: { type: Boolean, default: true } },
  setup(props) {
    const path = '/sandboxes/' + encodeURIComponent(state.current.id) + '/commands'
    const language = ref('sh')
    const drafts = reactive({ sh: examples[0].code, python: 'print("Hello, Sandbox!")' })
    const cwd = ref('/workspace')
    const timeout = ref(60)
    const mode = ref('stream')
    const expanded = ref('')
    const historyOpen = ref(true)
    const visible = computed(() => state.page === 'commands' && props.active)
    const pending = ref('')
    const result = ref(newResult())
    const follow = ref(true)
    const consoleEl = ref()
    const history = ref([])
    const nextPage = ref('')
    const loading = ref(false)
    const historyError = ref('')
    const cancelling = ref(false)
    const clock = ref(Date.now())
    let controller
    let disposed = false
    let clockTimer

    const code = computed({
      get: () => drafts[language.value],
      set: text => { drafts[language.value] = text },
    })
    const canRun = computed(() => !pending.value && code.value.trim() && cwd.value.startsWith('/') && timeout.value > 0)
    const canCancel = computed(() => result.value.id && result.value.exit == null &&
      ['执行中', '已提交', '接收已断开', '运行中'].includes(result.value.status))
    const elapsed = computed(() => {
      const r = result.value
      if (r.seconds != null) return r.seconds.toFixed(2) + ' s'
      if (!r.started) return ''
      return (Math.max(0, clock.value - r.started) / 1000).toFixed(1) + ' s'
    })
    const outputText = computed(() => result.value.output.map(item => item.text).join(''))
    const outputHint = computed(() => {
      if (pending.value === 'background') return '正在提交后台命令…'
      if (pending.value === 'output') return '正在获取输出…'
      if (pending.value) return '等待命令输出…'
      if (result.value.status === '已提交') return '命令已提交到后台。点击「获取输出」用 Command ID 单独查询结果。'
      return result.value.id ? '暂无输出' : '运行命令后，结果会显示在这里'
    })

    function choose(example) {
      language.value = example.language || 'sh'
      mode.value = example.mode || 'stream'
      timeout.value = example.timeout || 60
      cwd.value = '/workspace'
      code.value = example.code
    }

    watch([visible, () => state.script], ([active, script]) => {
      if (active && script) {
        choose({ code: script })
        state.script = ''
      }
    }, { immediate: true })

    function scroll() {
      if (follow.value && consoleEl.value) consoleEl.value.scrollTop = consoleEl.value.scrollHeight
    }
    watch([() => result.value.output, follow, visible], scroll, { deep: true, flush: 'post' })

    async function list(page = '', quiet = false) {
      if (loading.value || disposed || !visible.value) return
      loading.value = true
      historyError.value = ''
      try {
        const query = new URLSearchParams({ limit: 30 })
        if (page) query.set('page', page)
        const response = await api(path + '?' + query, { quiet })
        history.value = page ? history.value.concat(response.data) : response.data
        nextPage.value = response.next_page
      } catch (error) {
        historyError.value = error.message
      } finally {
        loading.value = false
      }
    }

    function startClock() {
      clearInterval(clockTimer)
      if (result.value.started && result.value.seconds == null && visible.value) {
        clock.value = Date.now()
        clockTimer = setInterval(() => { clock.value = Date.now() }, 200)
      }
    }

    function stopClock(r, finished = Date.now()) {
      if (r.started) r.seconds = Math.max(0, finished - r.started) / 1000
      clearInterval(clockTimer)
    }

    watch(visible, active => {
      clearInterval(clockTimer)
      expanded.value = ''
      if (active) {
        list('', true)
        startClock()
      }
    }, { immediate: true })

    onBeforeUnmount(() => {
      disposed = true
      controller?.abort()
      clearInterval(clockTimer)
    })

    async function run() {
      if (!canRun.value || !visible.value || disposed) return
      const body = {
        command: language.value === 'python' ? pythonCommand(code.value) : code.value,
        cwd: cwd.value, timeout: timeout.value, mode: mode.value,
      }
      result.value = newResult()
      const r = result.value
      r.status = '执行中'
      r.started = Date.now()
      startClock()
      pending.value = body.mode
      follow.value = true
      expanded.value = expanded.value === 'editor' ? '' : expanded.value
      try {
        if (body.mode === 'stream') {
          controller = new AbortController()
          await stream(path + '/stream', body, e => receive(r, e), controller.signal)
          if (r.status !== '已结束') r.status = '接收已断开'
        } else {
          const { data } = await api(path, { method: 'POST', body })
          r.id = data.id
          if (body.mode === 'wait') {
            r.exit = data.exit_code
            updateOutput(r, data.output || {})
            r.status = '已结束'
          } else {
            r.status = '已提交'
          }
        }
      } catch (error) {
        r.status = controller?.signal.aborted || (r.id && controller) ? '接收已断开' : '请求失败'
        if (!controller?.signal.aborted) r.error = error.message
      } finally {
        stopClock(r)
        controller = null
        pending.value = ''
        list('', true)
      }
    }

    function disconnect() {
      controller?.abort()
      ElementPlus.ElMessage.info('已停止接收，云端命令可能仍在运行。')
    }

    async function cancel() {
      const r = result.value
      if (!canCancel.value || cancelling.value) return
      cancelling.value = true
      try {
        await api(path + '/' + encodeURIComponent(r.id) + '/cancel', { method: 'POST' })
        if (r !== result.value || r.exit != null) return
        r.status = '取消中'
        ElementPlus.ElMessage.success('已提交取消请求')
      } catch (error) {
        r.error = error.message
      } finally {
        cancelling.value = false
      }
    }

    async function refreshOutput() {
      const r = result.value
      if (!r.id || pending.value || disposed) return
      pending.value = 'output'
      try {
        const { data } = await api(path + '/' + encodeURIComponent(r.id) + '/output')
        if (r !== result.value || disposed) return
        r.error = ''
        r.retrieved = true
        updateOutput(r, data)
        if (r.exit != null) {
          if (r.seconds == null) stopClock(r)
          list('', true)
        } else if (r.status !== '取消中' && r.status !== '已结束') {
          r.status = '运行中'
        }
      } catch (error) {
        r.error = error.message
      } finally {
        pending.value = ''
      }
    }

    async function openHistory(row) {
      if (pending.value) return
      clearInterval(clockTimer)
      pending.value = 'history'
      result.value = newResult()
      const r = result.value
      r.historical = row
      r.id = row.id
      try {
        const { data } = await api(path + '/' + encodeURIComponent(row.id))
        if (disposed) return
        r.historical = data
        r.exit = data.exit_code
        r.status = data.time_finished || r.exit != null ? '已结束' : '运行中'
        r.started = data.time_started && Date.parse(data.time_started)
        if (data.time_finished) stopClock(r, Date.parse(data.time_finished))
        else startClock()
        if (data.output) updateOutput(r, data.output)
      } catch (error) {
        r.error = error.message
        return
      } finally {
        pending.value = ''
      }
      await refreshOutput()
    }

    function reload() {
      const data = result.value.historical
      choose({ code: data.command })
      cwd.value = data.cwd || '/workspace'
      expanded.value = ''
    }

    return {
      examples, languages, modes, code, language, mode, cwd, timeout,
      expanded, historyOpen, loading, historyError, pending, result, follow, consoleEl,
      history, nextPage, cancelling, canRun, canCancel, elapsed, outputText, outputHint,
      copy, choose, list, run, disconnect, cancel, refreshOutput, openHistory, reload,
      stamp: date => date ? dayjs(date).format('MM-DD HH:mm:ss') : '—',
    }
  },
  template: `
  <div class="cmd-workspace panel" :class="{ 'cmd-expanded': expanded }" @keydown.esc="expanded = ''">
    <el-splitter>
      <el-splitter-panel :min="560">
        <el-splitter layout="vertical" class="cmd-input-output">
          <el-splitter-panel size="48%" min="165">
            <section class="cmd-section" :class="{ 'cmd-full': expanded === 'editor' }">
              <header class="row cmd-toolbar">
                <el-segmented v-model="language" :options="languages"/>
                <el-input class="cmd-dir" v-model="cwd" placeholder="工作目录" aria-label="工作目录">
                  <template #prefix><el-icon><i-FolderOpened/></el-icon></template>
                </el-input>
                <label class="row cmd-timeout">超时
                  <el-input-number v-model="timeout" :min="1" :precision="0" :controls="false" aria-label="超时秒数"/>秒
                </label>
                <el-dropdown trigger="click" @command="choose">
                  <el-button plain><el-icon><i-Collection/></el-icon>示例<el-icon><i-ArrowDown/></el-icon></el-button>
                  <template #dropdown><el-dropdown-menu>
                    <el-dropdown-item v-for="example in examples" :key="example.name" :command="example">{{ example.name }}</el-dropdown-item>
                  </el-dropdown-menu></template>
                </el-dropdown>
                <el-button text circle title="放大或还原编辑器" @click="expanded = expanded ? '' : 'editor'">
                  <el-icon><i-FullScreen/></el-icon>
                </el-button>
              </header>
              <div class="cmd-edit"><code-editor v-model="code" :mode="language" @run="run"/></div>
              <footer class="row cmd-run">
                <el-segmented v-model="mode" :options="modes"/>
                <span class="cmd-grow"></span>
                <span class="muted cmd-hint">Ctrl + Enter</span>
                <el-button type="primary" :disabled="!canRun" :loading="!!pending && pending !== 'history'" @click="run">
                  <el-icon v-if="!pending"><i-VideoPlay/></el-icon>{{mode==='background'?'提交命令':'运行'}}
                </el-button>
              </footer>
            </section>
          </el-splitter-panel>
          <el-splitter-panel min="155">
            <section class="cmd-section" :class="{ 'cmd-full': expanded === 'output' }">
              <header class="row cmd-output-header">
                <strong>命令输出</strong>
                <span class="cmd-grow"></span>
                <el-button v-if="result.id && (!pending || pending === 'output')" size="small" type="primary" plain
                  :loading="pending === 'output'" @click="refreshOutput()"><el-icon><i-Refresh/></el-icon>{{result.retrieved?'再次获取输出':'获取输出'}}</el-button>
                <el-checkbox v-model="follow">跟随</el-checkbox>
                <el-button text circle title="复制输出" :disabled="!outputText" @click="copy(outputText)"><el-icon><i-CopyDocument/></el-icon></el-button>
                <el-button text circle title="放大或还原输出" @click="expanded = expanded ? '' : 'output'"><el-icon><i-FullScreen/></el-icon></el-button>
              </header>
              <div v-if="result.historical" class="row cmd-past">
                <code :title="result.historical.command">{{ result.historical.command }}</code>
                <el-button link type="primary" @click="reload">载入编辑器</el-button>
              </div>
              <div class="cmd-console" ref="consoleEl" role="log">
                <div v-if="!result.output.length && !result.error" class="cmd-placeholder">
                  <span>❯</span> {{ outputHint }}
                </div>
                <pre><span v-for="(part,i) in result.output" :key="i" :class="part.kind">{{ part.text }}</span></pre>
                <pre v-if="result.error" class="STDERR">{{ result.error }}</pre>
              </div>
              <footer class="row cmd-status">
                <span :class="result.exit != null ? (result.exit === 0 ? 'cmd-ok' : 'cmd-bad') : ''">
                  {{ result.exit != null ? 'Exit ' + result.exit : result.status || '就绪' }}
                </span>
                <span v-if="elapsed">{{ elapsed }}</span>
                <el-button v-if="result.id" class="cmd-id" link :title="result.id + ' · 复制'" @click="copy(result.id)">{{ result.id }}</el-button>
                <span class="cmd-grow"></span>
                <el-button v-if="pending === 'stream'" link @click="disconnect">停止接收</el-button>
                <el-button v-if="canCancel" type="danger" link :loading="cancelling" @click="cancel">取消命令</el-button>
              </footer>
            </section>
          </el-splitter-panel>
        </el-splitter>
      </el-splitter-panel>
      <el-splitter-panel v-if="historyOpen" size="24%" :min="190" max="45%">
        <aside class="cmd-history">
          <header class="row">命令历史<span class="cmd-grow"></span>
            <el-button text circle title="刷新历史" :loading="loading" @click="list()"><el-icon><i-Refresh/></el-icon></el-button>
            <el-button text circle title="收起历史" @click="historyOpen = false"><el-icon><i-Fold/></el-icon></el-button>
          </header>
          <div class="cmd-list">
            <el-alert v-if="historyError" type="warning" :title="historyError" :closable="false"/>
            <button type="button" class="cmd-item" v-for="item in history" :key="item.id"
              :class="{ selected: result.id === item.id }" :disabled="!!pending" @click="openHistory(item)">
              <el-icon v-if="item.exit_code == null"><i-Clock/></el-icon>
              <el-icon v-else-if="item.exit_code === 0" class="cmd-ok"><i-CircleCheck/></el-icon>
              <el-icon v-else class="cmd-bad"><i-CircleClose/></el-icon>
              <code :title="item.command">{{ item.command.startsWith('# Playground: list directory') ? '辅助 · 读取目录' : item.command }}</code>
              <small class="cmd-item-meta">
                <time :datetime="item.time_created">{{ stamp(item.time_created) }}</time>
                <code :title="item.id">{{ item.id }}</code>
              </small>
            </button>
            <el-empty v-if="!history.length && !loading && !historyError" description="暂无命令历史" :image-size="62"/>
            <el-button v-if="nextPage" class="cmd-more" text :loading="loading" @click="list(nextPage)">加载更多</el-button>
          </div>
        </aside>
      </el-splitter-panel>
    </el-splitter>
    <el-button v-if="!historyOpen" class="cmd-reopen" text title="展开历史" @click="historyOpen = true"><el-icon><i-Expand/></el-icon>历史</el-button>
  </div>`,
}
