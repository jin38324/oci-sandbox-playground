// Examples only populate the editor. Each execution is initiated by the user.
export const examples = [
  {
    name: '环境信息',
    code: 'pwd\nuname -a\npython3 --version',
  },
  {
    name: '磁盘和目录容量',
    code: 'df -h /workspace\ndu -ah --max-depth=1 /workspace 2>/dev/null | sort -hr',
  },
  {
    name: '批量创建文件',
    code: `mkdir -p playground-files
for i in 1 2 3 4 5; do
  echo "Hello from Sandbox $i" > "playground-files/file$i.txt"
done
ls -lh playground-files`,
  },
  {
    name: '实时输出',
    code: `for i in 1 2 3 4 5; do
  echo "Processing $i / 5"
  sleep 1
done
echo "Complete"`,
  },
  {
    name: '生成 CSV 和 JSON',
    language: 'python',
    code: `import csv
import json
from pathlib import Path

rows = [{"month": n, "revenue": 320 + n * n * 12} for n in range(1, 13)]
with Path("revenue.csv").open("w", newline="") as file:
    writer = csv.DictWriter(file, fieldnames=["month", "revenue"])
    writer.writeheader()
    writer.writerows(rows)
Path("revenue.json").write_text(json.dumps(rows, indent=2))
print("Saved revenue.csv and revenue.json in", Path.cwd())
print("Annual revenue:", sum(r["revenue"] for r in rows))`,
  },
  {
    name: '标准错误和退出码',
    code: 'echo "Starting validation"\necho "Example error: input missing" >&2\nexit 2',
  },
  {
    name: '后台任务与取消',
    mode: 'background',
    code: `for i in $(seq 1 30); do
  echo "Background task: $i / 30"
  sleep 1
done`,
  },
  {
    name: 'Web 服务 · 端口 8080',
    mode: 'background',
    timeout: 600,
    code: `# 创建沙箱时发布 8080。使用其他端口时可通过 PORT 指定。
set -e
site=$(mktemp -d /workspace/playground-site-XXXXXX)
cat > "$site/index.html" <<'HTML'
<!doctype html>
<html lang="zh-CN">
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>OCI Sandbox · Hello</title>
<style>
body{display:grid;place-items:center;min-height:100vh;margin:0;
  background:#111827;color:#f8fafc;font:16px system-ui}
main{padding:32px} h1{font-size:clamp(38px,7vw,86px);margin:20px 0}
strong{color:#a5b4fc;letter-spacing:3px} p{color:#cbd5e1}
span{color:#6ee7b7;margin-right:8px}
</style>
<main><strong>OCI / SANDBOX</strong>
<h1>Hello, Playground.</h1>
<p><span>●</span>端口已发布，页面由沙箱中的 Python 提供。</p></main>
</html>
HTML
exec python3 -u -m http.server "\${PORT:-8080}" --bind 0.0.0.0 --directory "$site"`,
  },
]
