"""Exercise the actual local app with a disposable project and no OCI transport."""
import json
import socket
import tempfile
import threading
import time
from datetime import datetime, timezone, timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

import uvicorn
from playwright.sync_api import sync_playwright

from oci_sandbox_playground.config import Config
from oci_sandbox_playground.main import app


def reply(data):
    return SimpleNamespace(status=200, headers={'opc-request-id': 'local'}, data=data)


def fixture():
    now = datetime.now(timezone.utc)
    props = dict(time_created=now.isoformat(), time_expires=(now+timedelta(minutes=30)).isoformat(),
                 shape='SMALL', runtime='python-3.11')
    rows = [dict(props,id='sbx-1234567890abcdef'+str(i),display_name=name,lifecycle_state=status)
            for i,(name,status) in enumerate([('demo-sandbox','RUNNING'),('python-lab','RUNNING'),
                ('报表生成与转换实验 / data-analysis-very-long-display-name','STOPPED')])]
    rows[0]['published_ports']=[dict(key='8080',value='https://example.invalid')]
    sdk=Mock()
    transitions = {}
    def list_boxes(**kw):
        for row in rows:
            if row['id'] in transitions:
                if transitions[row['id']] == 0:
                    row['lifecycle_state']='RUNNING'
                    del transitions[row['id']]
                else:
                    transitions[row['id']] -= 1
        return reply(dict(items=rows))
    sdk.list_sandboxes.side_effect=list_boxes
    sdk.get_sandbox.return_value=reply(rows[0])
    sdk.list_sandbox_snapshots.return_value=reply(dict(items=[dict(props,id='snap-0123456789ab',
        sandbox_id=rows[0]['id'],size_bytes=5242880,lifecycle_state='ACTIVE')]))

    def create(**kw):
        row=dict(props,id='sbx-created'+str(len(rows)),display_name=kw['create_sandbox_details'].display_name,
                 lifecycle_state='RUNNING')
        if kw['create_sandbox_details'].source:
            row['lifecycle_state']='CREATING'
            transitions[row['id']]=1
        rows.insert(0,row)
        return reply(row)

    sdk.create_sandbox.side_effect=create
    sdk.list_sandbox_command.return_value=reply(dict(items=[dict(id='cmd-1',command='pwd',
        exit_code=0,time_created=props['time_created'])]))
    sdk.run_sandbox_command.return_value=reply(dict(id='cmd-background'))
    sdk.get_sandbox_command_output.return_value=reply(dict(
        command_id='cmd-background', stdout='后台结果', stderr='', exit_code=0))
    cancelled = threading.Event()

    def command_events(sandbox_id, run_sandbox_command_details):
        details = run_sandbox_command_details
        yield b'{"event":"STARTED","commandId":"cmd-2"}\n'
        if details.command == 'sleep 30':
            yield b'{"event":"STDOUT","data":"running output"}\n'
            exit_code = 143 if cancelled.wait(10) else 0
        else:
            kind, output, exit_code = 'STDOUT', '中文输出', 0
            if details.command == "cd '/workspace/demo dir' && pwd -P":
                output = '/workspace/demo dir\n'
            elif details.command == 'pwd':
                output = details.cwd + '\n'
            elif details.command == 'ls /missing':
                kind, output, exit_code = 'STDERR', 'ls: /missing: No such file or directory\n', 2
            yield (json.dumps(dict(event=kind, data=output)) + '\n').encode()
        yield json.dumps(dict(event='FINISHED', exitCode=exit_code)).encode()

    sdk.run_sandbox_command_and_stream.side_effect=lambda **kw: reply(command_events(**kw))

    def cancel_command(**kw):
        cancelled.set()
        return reply(None)

    sdk.cancel_sandbox_command.side_effect=cancel_command
    sdk.run_sandbox_command_and_wait.return_value=reply(dict(exit_code=0,output=dict(stdout=json.dumps([
        dict(name='demo.py',size=42,mtime=time.time(),is_dir=False)]))))
    sdk.read_sandbox_file.return_value=reply(SimpleNamespace(content=b'print(123)'))
    return sdk


def check(pw, url, sdk):
    options={}
    if not Path(pw.chromium.executable_path).exists():
        candidates=list((Path.home()/'AppData/Local/ms-playwright').glob('chromium_headless_shell-*/**/chrome-headless-shell.exe'))
        if candidates: options['executable_path']=str(candidates[-1])
    browser=pw.chromium.launch(**options)
    page=browser.new_page(viewport={'width':1366,'height':768})
    page.set_default_timeout(4500)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' else None)
    def guard(route):
        if route.request.url.startswith(url):route.continue_()
        else:
            errors.append(route.request.url)
            route.abort()
    page.route('**/*',guard)
    def snap(name):
        page.wait_for_timeout(350)
        page.screenshot(path='.test/'+name+'.png',full_page=True)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),name
        assert not errors,errors
    def button(name):
        return page.get_by_role('button',name=name,exact=True).first
    def nav(key):
        page.locator('nav a[href="#'+key+'"]').click()
    try:
        page.goto(url)
        snap('start')
        assert not sdk.mock_calls
        button('配置环境').click()
        page.get_by_text('连接设置',exact=True).wait_for()
        snap('settings')
        button('保存并连接').click()
        page.locator('.resources .name').first.wait_for()
        snap('sandboxes')
        page.locator('.inspect-toggle').click()
        snap('debug')
        page.locator('.inspect-toggle').click()
        page.locator('.resources .name').first.click()
        page.get_by_text('沙箱详情',exact=True).wait_for()
        page.keyboard.press('Escape')
        button('创建沙箱').click()
        toggles=page.locator('.config-toggle')
        assert toggles.all_text_contents() == ['基础配置','web发布','从快照恢复']
        assert toggles.evaluate_all("buttons => buttons.every(button => button.getAttribute('aria-expanded') === 'true')")
        assert page.get_by_text('Notebook 示例',exact=True).count() == 0
        basic=page.locator('#sandbox-config-basic')
        web=page.locator('#sandbox-config-web')
        restore=page.locator('#sandbox-config-restore')
        assert page.get_by_text('名称 Display Name',exact=True).count() == 1
        assert web.get_by_text('环境变量',exact=False).count() == 0
        assert restore.get_by_text('发布端口',exact=False).count() == 0
        name=basic.get_by_role('textbox',name='名称 Display Name')
        name.fill('web-sandbox')
        button('48 小时').click()
        assert basic.get_by_role('spinbutton').input_value() == '2880'
        button('基础配置').click()
        assert not basic.is_visible()
        assert web.is_visible() and restore.is_visible()
        button('添加端口').click()
        button('基础配置').click()
        assert name.input_value() == 'web-sandbox'
        snap('create')
        page.locator('.el-drawer__footer .el-button--primary:visible').click()
        page.get_by_text('web-sandbox',exact=True).first.wait_for()
        details=sdk.create_sandbox.call_args.kwargs['create_sandbox_details']
        assert details.expiration_duration == 'PT48H'
        assert details.publish_ports == ['8080']
        assert details.source is None
        nav('commands')
        page.locator('aside .context .connection').get_by_text('已连接',exact=True).wait_for()
        page.locator('.cmd-item-meta code').get_by_text('cmd-1',exact=True).wait_for()
        divider = page.locator('.cmd-input-output .el-splitter-bar__dragger-vertical').first
        handle = divider.bounding_box()
        assert handle['height'] >= 18
        editor = page.locator('.cmd-section').first
        height = editor.bounding_box()['height']
        x,y = handle['x']+handle['width']/2,handle['y']+handle['height']/2
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x,y+30,steps=4)
        page.mouse.up()
        assert editor.bounding_box()['height'] >= height+20
        page.locator('.cmd-edit .ace_content').click()
        page.keyboard.press('Control+Enter')
        page.get_by_text('中文输出',exact=True).first.wait_for()
        assert page.locator('.cmd-workspace').get_by_text('SDK 代码',exact=True).count() == 0
        page.locator('.inspect-toggle').click()
        page.get_by_role('tab',name='流事件').click()
        page.locator('.inspector .ace_content').get_by_text('中文输出',exact=False).first.wait_for()
        page.locator('.inspect-toggle').click()
        snap('commands')
        page.get_by_text('后台执行',exact=True).click()
        button('提交命令').click()
        page.get_by_text('已提交',exact=True).wait_for()
        assert page.locator('.cmd-status .cmd-id').text_content().strip() == 'cmd-background'
        snap('commands-background')
        assert sdk.get_sandbox_command_output.call_count == 0
        button('获取输出').click()
        page.get_by_text('后台结果',exact=True).wait_for()
        sdk.get_sandbox_command_output.assert_called_once_with(
            sandbox_id='sbx-created3', command_id='cmd-background')
        page.get_by_text('终端',exact=True).click()
        terminal=page.get_by_role('textbox',name='终端命令')
        output=page.get_by_role('log',name='终端输出')

        def terminal_command(command):
            terminal.fill(command)
            terminal.press('Enter')

        terminal_command("cd '/workspace/demo dir'")
        page.locator('label.terminal-prompt').get_by_text('/workspace/demo dir $',exact=True).wait_for()
        terminal_command('pwd')
        output.locator('.stdout').get_by_text('/workspace/demo dir',exact=True).wait_for()
        terminal.press('ArrowUp')
        assert terminal.input_value() == 'pwd'
        terminal.press('ArrowDown')
        assert terminal.input_value() == ''
        terminal_command('ls /missing')
        output.locator('.stderr').get_by_text('ls: /missing: No such file or directory').wait_for()
        output.get_by_text('退出码 2',exact=True).wait_for()
        terminal_command('sleep 30')
        button('停止命令').wait_for()
        indicator=page.get_by_role('status',name='正在执行命令')
        indicator.wait_for()
        output.get_by_text('running output',exact=True).wait_for()
        assert terminal.count() == 0
        frames=indicator.locator('.terminal-spinner-frames')
        assert frames.locator('span').all_text_contents() == ['|','/','-',chr(92)]
        assert frames.evaluate("el => getComputedStyle(el).animationName") == 'terminal-spinner-frames'
        assert indicator.get_by_text('正在执行命令').count() == 0
        snap('terminal-running')
        page.keyboard.press('Control+c')
        output.get_by_text('退出码 143',exact=True).wait_for()
        terminal.wait_for()
        assert terminal.evaluate('el => el === document.activeElement')
        assert indicator.count() == 0
        assert sdk.cancel_sandbox_command.call_args.kwargs['command_id'] == 'cmd-2'
        snap('terminal')
        page.get_by_text('调试',exact=True).click()
        page.get_by_text('后台结果',exact=True).wait_for()
        page.get_by_text('终端',exact=True).click()
        output.get_by_text('退出码 2',exact=True).wait_for()
        terminal.press('Control+l')
        assert output.locator('.terminal-entry').count() == 0
        nav('files')
        button('加载目录').wait_for()
        sdk.run_sandbox_command_and_wait.assert_not_called()
        button('加载目录').click()
        page.locator('.files-page .el-table .file-link').first.click()
        button('运行脚本').wait_for()
        snap('files')
        button('运行脚本').click()
        page.wait_for_url('**/#commands')
        page.locator('.cmd-workspace').wait_for()
        nav('files')
        button('刷新目录').wait_for()
        nav('commands')
        assert sdk.run_sandbox_command_and_wait.call_count == 1
        nav('snapshots')
        button('恢复').wait_for()
        snap('snapshots')
        button('恢复').click()
        button('添加端口').click()
        page.locator('.el-drawer__footer .el-button--primary:visible').click()
        page.locator('.resources .pill.CREATING').wait_for()
        page.wait_for_url('**/#files',timeout=9000)
        button('加载目录').wait_for()
        assert sdk.run_sandbox_command_and_wait.call_count == 1
        details=sdk.create_sandbox.call_args.kwargs['create_sandbox_details']
        assert details.source.snapshot_id=='snap-0123456789ab'
        assert details.publish_ports == ['8080']
        for w,h in [(1920,1080),(1440,900),(1100,768)]:
            page.set_viewport_size(dict(width=w,height=h))
            for key in ['sandboxes','commands','files','snapshots']:
                nav(key)
                snap(key+str(w))
        print('Local browser checks passed')
    except Exception:
        print(errors)
        page.screenshot(path='.test/error.png')
        raise
    finally:
        browser.close()


if __name__=='__main__':
    Path('.test').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp, socket.socket() as sock, sync_playwright() as pw:
        sdk=fixture()
        path=Path(tmp)/'config.json'
        Config(project_id='ocid1.'+'a'*120,projects=[{'name':'Notebook','project_id':'ocid1.'+'a'*120}]).save(path)
        app.state.client_factory=lambda config:sdk
        app.state.config_path=path
        sock.bind(('127.0.0.1',0))
        url='http://127.0.0.1:'+str(sock.getsockname()[1])+'/'
        server=uvicorn.Server(uvicorn.Config(app,log_level='warning'))
        thread=threading.Thread(target=server.run,kwargs={'sockets':[sock]},daemon=True)
        thread.start()
        try:
            check(pw,url,sdk)
        finally:
            server.should_exit=True
            thread.join(3)
