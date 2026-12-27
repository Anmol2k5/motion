import http.server,threading
from playwright.sync_api import sync_playwright
class Handler(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as client:
 b=client.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 p=b.new_page(viewport={'width':640,'height':680})
 p.set_default_timeout(3000)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.goto('http://127.0.0.1:%d'%server.server_port)
 print(errors,p.locator('.card').count())
 p.screenshot(path='/tmp/preview-keys.png')
 p.locator('.star').first.click()
 p.locator('.nav').nth(1).click()
 assert p.locator('.card').count()==1
 p.locator('.card').first.click()
 p.get_by_text('Manage',exact=True).click()
 p.get_by_text('Spring',exact=True).click()
 p.get_by_text('2 s',exact=True).click()
 p.get_by_text('Play',exact=True).click()
 p.wait_for_timeout(600)
 p.wait_for_timeout(1600)
 p.get_by_text("A",exact=True).click()
 p.screenshot(path='/tmp/preview-manage.png')
 p.get_by_text('Save as user preset').click()
 p.get_by_text('Presets',exact=True).click()
 p.locator('.nav').nth(2).click()
 assert p.locator('.card').count()==1
 p.locator('.nav').first.click()
 p.locator('#search').fill('gentle push')
 assert p.locator('.card').count()==1
 p.locator('#search').fill('')
 for w in [775,480,360,260]:
  p.set_viewport_size({'width':w,'height':520})
  p.wait_for_timeout(250)
  print(w,p.locator('#cards').evaluate('(n)=>[n.clientWidth,n.scrollWidth,n.scrollHeight]'))
  if w==260:p.screenshot(path='/tmp/preview-small.png')
 print(errors)
 assert not errors
 b.close()
server.shutdown()
