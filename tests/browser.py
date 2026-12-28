"""Exercise the actual standalone build through the same loopback handler as serve.py."""
import json, math, os, shutil, sys, threading
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from serve import Handler, ThreadingHTTPServer, root

def get_json(page, selector):
    with page.expect_download() as dl:
        page.locator(selector).click()
    return json.loads(dl.value.path().read_text())

def csv_file(data):
    return dict(name="plant.csv",mimeType="text/csv",buffer=data.encode())

def check_width(p):
    assert p.evaluate('document.documentElement.scrollWidth <= window.innerWidth')

with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server, sync_playwright() as pw:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    url='http://127.0.0.1:%d/'%server.server_port
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or shutil.which('chromium'))
    p=b.new_page(viewport={'width':1390,'height':960})
    errors=[]
    p.on('pageerror',lambda error:errors.append(str(error)))
    p.on('request',lambda req:errors.append(req.url) if not req.url.startswith((url,'blob:')) else None)
    p.set_default_timeout(12000)
    p.goto(url)
    el=p.locator
    expect(el('#total')).to_have_text('348')
    expect(el('#focus')).to_contain_text('Ambient pressure')
    check_width(p)
    el('#next').click()
    expect(el('#stats')).to_contain_text('20146442')
    el('#peak').click()
    el('#parts summary').nth(1).click()
    expect(el('#parts details[open] p')).to_have_count(11)
    el('.rank').nth(1).click()
    expect(el('#focus')).to_contain_text('CDP')
    el('#comparison button').first.click()
    expect(el('#focus')).not_to_contain_text('CDP')
    el('#status').select_option('Operating change')
    el('#candidate').select_option('3')
    el('#notes').fill('Check <tag> & peer logs')
    expect(el('#export')).to_be_disabled()
    el('#review button.primary').click()
    expect(el('#saved')).to_contain_text('Saved')
    p.reload()
    expect(el('#notes')).to_have_value('Check <tag> & peer logs')
    el('#filter').select_option('Reviewed')
    expect(el('.item')).to_have_count(1)
    inc=get_json(p,'#export')
    assert inc['review']['candidate']=='AFDP' and inc['review']['modelCandidate']=='AP'
    assert inc['inspected']['sample']=='20146441' and inc['evidence'][6]['contextOnly'] is False
    assert abs(inc['inspected']['residual']+27.31)<.01
    el('#undo').click()
    expect(el('#saved')).to_have_text('Review cleared')
    el('#replay').click()
    expect(el('#total')).to_have_text('176')
    el('#query').fill('Freeze')
    expect(el('.item')).to_have_count(44)
    replay=get_json(p,'#export')
    assert replay['incident']['kind']=='Freeze' and 'original' in replay['evidence'][0]
    p.set_viewport_size({'width':375,'height':800})
    check_width(p)
    el('#evaluate').click()
    check_width(p)
    result=get_json(p,'#report')
    expected=json.loads((root/'evidence/benchmark.json').read_text())
    for k in expected:
        assert result[k]==expected[k],k
    print('PASS bundled data, trace, lag, peer, review save/reload/reset, filtering, mobile width, exports and CLI parity')
    el('#openImport').click()
    el('#file').set_input_files(csv_file('sample,A,B\n0,0,1'))
    el('#load').click()
    expect(el('#problem')).to_contain_text('500')
    expect(el('#title')).to_have_text('Gas turbine')
    valid='sample,Flow,Head,Speed\n'+'\n'.join(f'{i},{math.sin(i)},{math.cos(i)},{math.sin(i)+(.01*i%1)+(40 if i==850 else 0)}' for i in range(1000))
    el('#file').set_input_files(csv_file(valid))
    el('#load').click()
    expect(el('#title')).to_have_text('plant.csv')
    check_width(p)
    p.reload()
    expect(el('#title')).to_have_text('plant.csv')
    expect(el('#stats')).to_contain_text('850')
    el('#evaluate').click()
    custom=get_json(p,'#report')
    assert custom['fit']==['0','549'] and custom['test']==['750','999']
    assert custom['sha256']!=expected['sha256']
    el('#openImport').click()
    el('#restore').click()
    expect(el('#title')).to_have_text('Gas turbine')
    assert not errors, errors
    print('PASS invalid file recovery, CSV fit/evaluate/persist/restore, no external requests or page errors · Chromium',b.version)
    b.close()
    server.shutdown()
