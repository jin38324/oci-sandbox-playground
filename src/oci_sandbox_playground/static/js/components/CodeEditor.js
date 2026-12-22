const {onMounted,onBeforeUnmount,ref,watch} = Vue
export default {
  props:{modelValue:{type:String,default:''},mode:{type:String,default:'text'},readonly:Boolean},
  emits:['update:modelValue','run'],
  setup(p,{emit}){
    const host=ref(null)
    let editor, observer
    const mode=()=>editor.session.setMode('ace/mode/'+(p.mode||'text'))
    onMounted(()=>{
      editor=ace.edit(host.value)
      editor.setOptions({theme:'ace/theme/tomorrow_night',useWorker:false,showPrintMargin:false,
        fontFamily:'Cascadia Code, Consolas, monospace',fontSize:14,wrap:true,tabSize:4,readOnly:p.readonly})
      editor.renderer.setPadding(14)
      editor.renderer.setScrollMargin(12,12)
      mode()
      editor.setValue(p.modelValue||'',-1)
      editor.on('change',()=>{if(!p.readonly) emit('update:modelValue',editor.getValue())})
      editor.commands.addCommand({name:'run',bindKey:{win:'Ctrl-Enter',mac:'Command-Enter'},exec:()=>emit('run')})
      observer=new ResizeObserver(()=>editor.resize())
      observer.observe(host.value)
    })
    watch(()=>p.mode,mode)
    watch(()=>p.readonly,v=>editor.setReadOnly(v))
    watch(()=>p.modelValue,v=>{if(editor.getValue()!==(v||'')) editor.setValue(v||'',-1)})
    onBeforeUnmount(()=>{observer?.disconnect();editor?.destroy()})
    return {host}
  },
  template:'<div ref="host" class="ace-host" style="height:100%;width:100%"></div>'
}
