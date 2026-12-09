"""Bundle all browser assets into one HTML file (offline, without CDN)."""
from pathlib import Path
import base64
root=Path(__file__).parent
src=root/'web-src'
html=(src/'template.html').read_text(encoding='utf-8')
logo_base64=base64.b64encode((root/'app/src/main/res/drawable-nodpi/parabyte_logo.webp').read_bytes()).decode('ascii')
files={'/* LOGO_PLACEHOLDER */':"window.PARABYTE_LOGO='data:image/webp;base64,"+logo_base64+"';",'/* CSS_PLACEHOLDER */':(src/'style.css').read_text(encoding='utf-8'),
       '/* MENU_PLACEHOLDER */':(root/'app/src/main/assets/menu.js').read_text(encoding='utf-8'),
       '/* CORE_PLACEHOLDER */':(root/'app/src/main/assets/core.js').read_text(encoding='utf-8'),
       '/* APP_PLACEHOLDER */':(src/'live-menus.js').read_text(encoding='utf-8')+'\n'+(src/'app.js').read_text(encoding='utf-8')}
for marker,content in files.items():
    html=html.replace(marker,content.replace('</script','<\\/script').replace('</style','<\\/style'))
p=root/'app/src/main/assets/index.html'
p.write_text(html,encoding='utf-8')
print('Built',p,'size:',p.stat().st_size)
