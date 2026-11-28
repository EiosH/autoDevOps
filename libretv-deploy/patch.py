import sys
from pathlib import Path

server = Path(sys.argv[1]) / ".next/server"
guard = "function f(a){return(0,e.W8)()"
guard_patch = 'function f(a){if(process.env.LIBRETV_NO_PASSWORD==="1")return null;return(0,e.W8)()'
changes = {
    "chunks/378.js": (guard, guard_patch),
    "app/api/publish/route.js": (guard, guard_patch),
    "app/api/status/route.js": (
        'let b=(0,v.W8)(),c=b&&(0,v.Ud)(a.headers.get("cookie"));',
        'let anonymous=process.env.LIBRETV_NO_PASSWORD==="1",b=!anonymous&&(0,v.W8)(),c=anonymous||b&&(0,v.Ud)(a.headers.get("cookie"));',
    ),
    "app/api/auth/route.js": (
        'let b=(0,v.Ud)(a.headers.get("cookie"));',
        'let b=process.env.LIBRETV_NO_PASSWORD==="1"||(0,v.Ud)(a.headers.get("cookie"));',
    ),
}
pending = {}
for name, (original, replacement) in changes.items():
    path = server / name
    content = path.read_text()
    if content.count(original) != 1:
        raise ValueError(f"Unexpected upstream bundle at {name}")
    pending[path] = content.replace(original, replacement)

search = server / "app/api/search/route.js"
content = search.read_text()
start = content.index("let f=(0,w.sA)(b);return e.sort(")
marker = ",{list:e"
end = content.index(marker + ",failures:", start)
rank = Path(__file__).with_name("rank.js").read_text()
pending[search] = (
    content[:start] + "\n" + rank
    + "\nreturn {list:sortByTitleRelevance(e,b,w.sA)"
    + content[end + len(marker):]
)

client = Path(sys.argv[1]) / ".next/static/chunks/354-fe055eb932927f43.js"
recovery = Path(__file__).with_name("recovery.js").read_text()
pending[client] = recovery + "\n" + client.read_text()

for path, content in pending.items():
    path.write_text(content)
