"""Wire the admin API and the web pages into api/main.py.   python scripts/apply_admin_patch.py"""
import pathlib
import sys

path = pathlib.Path("api/main.py")
src = path.read_text(encoding="utf-8")
if "api.admin" in src:
    sys.exit("Already patched, nothing to do.")

BLOCK = '''

# ---------------------------------------------------------------- admin API + web pages
from api.admin import router as admin_router  # noqa: E402
app.include_router(admin_router)

_web = Path(__file__).resolve().parent.parent / "web"
if _web.is_dir():
    from fastapi.staticfiles import StaticFiles  # noqa: E402
    app.mount("/web", StaticFiles(directory=_web, html=True), name="web")   # /web/index.html, /web/admin.html
'''
path.with_suffix(".py.bak").write_text(src, encoding="utf-8")
path.write_text(src.rstrip("\n") + "\n" + BLOCK, encoding="utf-8")
print("Patched api/main.py (backup: api/main.py.bak)")