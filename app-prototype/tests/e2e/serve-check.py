"""Black-box checks of serve.py on a private port: byte ranges, cache header, reserved device names,
a log pipe that nobody reads, and a second start on a busy port.

    python tests/e2e/serve-check.py [port] [path/to/serve.py]

Starts its own server (default port 8847, must be free); never touches a preview that is already running.
"""
import http.client, hashlib, os, subprocess, sys, time

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8847
here = os.path.dirname(os.path.abspath(__file__))
serve = os.path.normpath(os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else os.path.join(here, '..', '..', 'serve.py'))
root = os.path.dirname(serve)
mp3 = os.path.join(root, 'assets', 'music', 'funkorama.mp3')
data = open(mp3, 'rb').read()
ok = True
def check(name, cond, detail=''):
    global ok
    ok = ok and bool(cond)
    print(('PASS ' if cond else 'FAIL ') + name + ('  — ' + str(detail) if detail else ''))

def start(stderr=subprocess.PIPE):
    p = subprocess.Popen([sys.executable, '-B', '-X', 'utf8', serve, '--port', str(port)], stdout=subprocess.PIPE, stderr=stderr)
    line = p.stdout.readline().decode('utf-8', 'replace')
    return p, line

def req(path, headers=None, method='GET', timeout=5):
    c = http.client.HTTPConnection('127.0.0.1', port, timeout=timeout)
    c.request(method, path, headers=headers or {})
    r = c.getresponse(); body = r.read(); c.close()
    return r.status, dict((k.lower(), v) for k, v in r.getheaders()), body

p, banner = start()
try:
    check('banner names the port', ('127.0.0.1:%d' % port) in banner, banner.strip())
    s, h, b = req('/assets/music/funkorama.mp3', {'Range': 'bytes=1000-1999'})
    check('single range -> 206 with the exact bytes', s == 206 and b == data[1000:2000] and h.get('content-range') == 'bytes 1000-1999/%d' % len(data), (s, h.get('content-range')))
    s, h, b = req('/assets/music/funkorama.mp3', {'Range': 'bytes=-500'})
    check('suffix range -> last 500 bytes', s == 206 and b == data[-500:], s)
    s, h, b = req('/assets/music/funkorama.mp3', {'Range': 'bytes=%d-' % len(data)})
    check('range past the end -> 416', s == 416 and h.get('content-range') == 'bytes */%d' % len(data), (s, h.get('content-range')))
    s, h, b = req('/assets/music/funkorama.mp3', {'Range': 'bytes=0-9,20-29'})
    check('several ranges -> whole file (200)', s == 200 and len(b) == len(data), (s, len(b)))
    s, h, b = req('/assets/music/funkorama.mp3')
    check('no range -> 200, Accept-Ranges, full body', s == 200 and h.get('accept-ranges') == 'bytes' and hashlib.sha256(b).hexdigest() == hashlib.sha256(data).hexdigest(), s)
    s, h, b = req('/assets/music/funkorama.mp3', method='HEAD')
    check('HEAD -> 200 with length and no body', s == 200 and h.get('content-length') == str(len(data)) and b == b'', (s, h.get('content-length')))
    s, h, b = req('/')
    check('index: 200 text/html, revalidated on every load', s == 200 and 'text/html' in h.get('content-type', '') and h.get('cache-control') == 'no-cache', (s, h.get('content-type'), h.get('cache-control')))
    s2, h2, b2 = req('/app.js?v=1', {'If-Modified-Since': h.get('last-modified', '')})
    s, h, b = req('/app.js?v=1')
    s3, h3, b3 = req('/app.js?v=1', {'If-Modified-Since': h['last-modified']})
    check('script: javascript type, no-cache, 304 when unchanged', s == 200 and 'javascript' in h.get('content-type', '') and h.get('cache-control') == 'no-cache' and s3 == 304, (s, h.get('content-type'), s3))
    for path in ('/nul', '/con', '/aux.mp3', '/assets/nul.txt', '/conout$', '/app.js.', '/../serve.py', '/%2e%2e/%2e%2e/windows/win.ini', '/assets/music/funkorama.mp3/'):
        t0 = time.time(); s, h, b = req(path, timeout=4)
        check('rejected quickly: ' + path, s in (403, 404) and time.time() - t0 < 2, (s, round(time.time() - t0, 2)))
    s, h, b = req('/serve.py')
    check('files inside the root are still served', s == 200, s)
    # logging must not stall requests: stderr is a pipe that nobody reads here
    t0 = time.time(); n = 0
    for i in range(400):
        s, h, b = req('/full-tracks-data.js?i=%d' % i, timeout=4); n += s == 200
    check('400 requests with an unread log pipe all answered', n == 400, '%d ok in %.1f s' % (n, time.time() - t0))
    # busy port: a second instance must fail with a readable message instead of silently starting
    q = subprocess.Popen([sys.executable, '-B', '-X', 'utf8', serve, '--port', str(port)], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    out, err = q.communicate(timeout=10)
    text = err.decode('utf-8', 'replace')
    check('second instance on the same port exits with a clear message', q.returncode == 1 and '127.0.0.1:%d' % port in text and 'Traceback' not in text, (q.returncode, text.strip().replace('\n', ' | ')[:160]))
    s, h, b = req('/')
    check('first instance keeps serving', s == 200, s)
finally:
    p.terminate()
    try: p.wait(timeout=5)
    except Exception: p.kill()
    err = p.stderr.read().decode('utf-8', 'replace')
    check('no traceback in the server log', 'Traceback' not in err, err[-300:] if 'Traceback' in err else '%d log bytes' % len(err))
print('ALL OK' if ok else 'SOME FAILED')
sys.exit(0 if ok else 1)
