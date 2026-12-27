from playwright.sync_api import sync_playwright
from pathlib import Path
with sync_playwright() as client:
 b=client.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 p=b.new_page()
 for name in ['mark','board']:
  p.set_content('<style>body{margin:0}</style>'+Path(name+'.svg').read_text())
  p.locator('svg').screenshot(path=name+'.png',omit_background=True)
 b.close()
