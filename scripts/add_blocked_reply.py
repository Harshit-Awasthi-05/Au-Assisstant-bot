"""Add the missing "blocked" refusal text to api/rag/prompts.py.   python scripts/add_blocked_reply.py"""
import pathlib
import sys

path = pathlib.Path("api/rag/prompts.py")
src = path.read_text(encoding="utf-8")
if '"blocked"' in src:
    sys.exit("Already there, nothing to do.")

NEW = '''    "blocked": {
        "en": "I can't help with that request. I can answer questions about AU Bank's products, rates, fees and "
              "services using information from the AU Bank website.",
        "hi": "मैं इस अनुरोध में मदद नहीं कर सकता। मैं AU Bank वेबसाइट की जानकारी से उत्पादों, ब्याज दरों, शुल्क और "
              "सेवाओं के बारे में सवालों के जवाब दे सकता हूँ।",
        "hinglish": "Main is request mein help nahi kar sakta. Main AU Bank website ki information se products, rates, "
                    "charges aur services ke baare mein sawalon ke jawab de sakta hoon.",
    },
'''
ANCHOR = '    "out_of_scope": {\n'
if src.count(ANCHOR) != 1:
    sys.exit(f"Cannot patch: found {src.count(ANCHOR)} matches for the out_of_scope entry. Send me prompts.py.")
path.with_suffix(".py.bak").write_text(src, encoding="utf-8")
path.write_text(src.replace(ANCHOR, NEW + ANCHOR), encoding="utf-8")
print("Added 'blocked' reply to api/rag/prompts.py")