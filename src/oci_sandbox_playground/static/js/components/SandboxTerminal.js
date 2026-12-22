import { api, stream } from '../store.js'

const { computed, nextTick, onBeforeUnmount, ref, watch } = Vue

// A standalone cd accepts one shell word. Let the sandbox shell expand it.
// Compound commands run normally and only change directory within that request.
const singleDirectory = /^(?:[^\s\\'";&|<>()#$*?\x60]+|\\[^\n]|'[^']*'|"[^"\n]*")+$/u
const shellQuote = value => "'" + value.replaceAll("'", "'\\''") + "'"

export default {
  props: { sandbox: { type: Object, required: true }, active: Boolean },
  setup(props) {
    const cwd = ref('/workspace')
    const input = ref('')
    const inputEl = ref(null)
    const runningEl = ref(null)
    const screen = ref(null)
    const transcript = ref([])
    const running = ref(false)
    const cancelling = ref(false)
    const commandId = ref('')
    const sandboxLabel = computed(() => props.sandbox.display_name || props.sandbox.id)
    const history = []
    let historyIndex = 0
    let draft = ''
    let previousCwd = ''
    let controller
    let sequence = 0
    const commandPath = () => '/sandboxes/' + encodeURIComponent(props.sandbox.id) + '/commands'

    function focusPrompt() {
      if (props.active) nextTick(() => {
        const target = running.value ? runningEl.value : inputEl.value
        target?.focus({ preventScroll: true })
      })
    }

    function scrollToPrompt(force = false) {
      const el = screen.value
      if (!el || !props.active) return
      if (!force && el.scrollHeight - el.scrollTop - el.clientHeight > 48) return
      nextTick(() => {
        el.scrollTop = el.scrollHeight
      })
    }

    function clear() {
      if (running.value) return
      transcript.value = []
      focusPrompt()
    }

    function recall(direction) {
      if (running.value || history.length === 0) return
      if (historyIndex === history.length) draft = input.value
      historyIndex = Math.max(0, Math.min(history.length, historyIndex + direction))
      input.value = history[historyIndex] ?? draft
      nextTick(() => inputEl.value?.setSelectionRange(input.value.length, input.value.length))
    }

    async function cancel() {
      if (!running.value || cancelling.value || !commandId.value) return
      const currentController = controller
      cancelling.value = true
      try {
        await api(commandPath() + '/' + encodeURIComponent(commandId.value) + '/cancel', { method: 'POST' })
      } catch {
        // The shared API displays cancellation errors.
        if (controller === currentController) cancelling.value = false
      } finally {
        focusPrompt()
      }
    }

    async function run() {
      const command = input.value.trim()
      if (!command || running.value) return
      if (history.at(-1) !== command) history.push(command)
      historyIndex = history.length
      draft = ''
      input.value = ''
      if (command === 'clear') {
        clear()
        return
      }

      transcript.value.push({ key: ++sequence, command, cwd: cwd.value, output: [], exitCode: null })
      const entry = transcript.value.at(-1)
      const directory = /^cd(?:[ \t]+([^\n]*))?$/.exec(command)
      const argument = directory?.[1]?.replace(/^--[ \t]+/, '')
      const changesDirectory = directory && (!argument || singleDirectory.test(argument))
      if (changesDirectory && argument === '-' && !previousCwd) {
        entry.output.push({ kind: 'stderr', text: 'cd: OLDPWD not set\n' })
        entry.exitCode = 1
        scrollToPrompt(true)
        return
      }

      const execution = changesDirectory
        ? (argument === '-' ? 'cd -- ' + shellQuote(previousCwd) : command) + ' && pwd -P'
        : command
      let resolvedPath = ''
      running.value = true
      cancelling.value = false
      commandId.value = ''
      controller = new AbortController()
      scrollToPrompt(true)
      focusPrompt()

      try {
        await stream(commandPath() + '/stream', {
          command: execution, cwd: cwd.value, timeout: 60, mode: 'stream'
        }, event => {
          commandId.value = event.commandId || event.command_id || commandId.value
          if (event.event === 'FINISHED') {
            entry.exitCode = event.exitCode ?? event.exit_code ?? null
          } else if (event.event === 'STDOUT' || event.event === 'STDERR') {
            if (changesDirectory && event.event === 'STDOUT') {
              resolvedPath += event.data
            } else {
              const kind = event.event.toLowerCase()
              const last = entry.output.at(-1)
              if (last?.kind === kind) last.text += event.data
              else entry.output.push({ kind, text: event.data })
              scrollToPrompt()
            }
          }
        }, controller.signal)
        if (changesDirectory && entry.exitCode === 0) {
          const path = resolvedPath.replace(/\r?\n$/, '')
          if (path.startsWith('/') && !path.includes('\n')) {
            previousCwd = cwd.value
            cwd.value = path
            if (argument === '-') entry.output.push({ kind: 'stdout', text: path + '\n' })
          } else {
            entry.output.push({ kind: 'stderr', text: '无法读取新的工作目录。\n' })
          }
        }
      } catch (error) {
        if (error.name !== 'AbortError') entry.output.push({ kind: 'stderr', text: error.message })
      } finally {
        running.value = false
        cancelling.value = false
        controller = null
        scrollToPrompt()
        focusPrompt()
      }
    }

    function onKeydown(event) {
      if (event.isComposing || event.keyCode === 229) return
      if (running.value) {
        if (event.ctrlKey && event.key.toLowerCase() === 'c' && !window.getSelection()?.toString()) {
          event.preventDefault()
          cancel()
        }
        return
      }
      if (event.target !== inputEl.value) return
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        run()
      } else if (event.ctrlKey && event.key.toLowerCase() === 'l') {
        event.preventDefault()
        clear()
      } else if (!input.value.includes('\n') && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        event.preventDefault()
        recall(event.key === 'ArrowUp' ? -1 : 1)
      }
    }

    watch(() => props.active, active => {
      if (active) {
        focusPrompt()
        scrollToPrompt(true)
      }
    }, { immediate: true })
    onBeforeUnmount(() => controller?.abort())

    return {
      cwd, input, inputEl, runningEl, screen, transcript, running, cancelling, commandId, sandboxLabel,
      run, cancel, clear, onKeydown
    }
  },
  template: `
    <section class="panel sandbox-terminal" aria-label="沙箱终端" @keydown="onKeydown">
      <header class="row terminal-toolbar">
        <el-icon><i-Monitor/></el-icon><strong class="clip">{{sandboxLabel}}</strong>
        <span class="spacer"></span>
        <el-button text :disabled="running" @click="clear"><el-icon><i-Delete/></el-icon>清屏</el-button>
      </header>
      <div ref="screen" class="terminal-screen">
        <div role="log" aria-label="终端输出">
          <div v-for="entry in transcript" :key="entry.key" class="terminal-entry">
            <div class="terminal-line"><span class="terminal-prompt">{{entry.cwd}} $</span><code>{{entry.command}}</code></div>
            <pre v-if="entry.output.length"><span v-for="(chunk,index) in entry.output" :key="index" :class="chunk.kind">{{chunk.text}}</span></pre>
            <small v-if="entry.exitCode!==null && entry.exitCode!==0" class="terminal-exit">退出码 {{entry.exitCode}}</small>
          </div>
        </div>
        <div v-if="running" ref="runningEl" class="terminal-running" role="status" tabindex="-1"
          :aria-label="cancelling?'正在停止命令':'正在执行命令'">
          <span class="terminal-spinner" aria-hidden="true">
            <span class="terminal-spinner-frames"><span>|</span><span>/</span><span>-</span><span>&#92;</span></span>
          </span>
        </div>
        <form v-else class="terminal-line" @submit.prevent="run">
          <label for="terminal-command" class="terminal-prompt">{{cwd}} $</label>
          <textarea id="terminal-command" ref="inputEl" aria-label="终端命令" v-model="input"
            :rows="Math.min(6,input.split('\\n').length)" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea>
        </form>
      </div>
      <footer class="row terminal-footer">
        <span>{{running?'Ctrl+C 停止命令':'Enter 执行 · ↑↓ 历史 · Ctrl+L 清屏'}}</span>
        <span class="spacer"></span>
        <el-button v-if="running && commandId" link type="danger" :loading="cancelling" @click="cancel">停止命令</el-button>
        <span v-else>单条命令超时 60 秒</span>
      </footer>
    </section>
  `
}
