// A tiny fake web for the end-to-end test: a search engine, articles on
// several hosts, an ad link, account links that must never be followed, a
// bot-check page and a fake ad-profile page.
import http from 'node:http';

// Every page reports whether keyboard, wheel and click events were real
// (isTrusted), so the real-input check can confirm it on our own pages. It
// also reports whether the page was hidden when the event arrived: a person
// can't type into a minimized or covered window, so input there is a tell
// (threat map round 3; our own pages only).
const recorder = `<script>for (const t of ['keydown', 'wheel', 'click']) addEventListener(t, (e) => fetch('/trust?ev=' + t + '&t=' + (e.isTrusted ? 1 : 0) + '&h=' + (document.visibilityState === 'visible' ? 0 : 1), { keepalive: true }), true);</script>`;
const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>${recorder}</head><body style="font:16px sans-serif;max-width:760px;margin:auto">${body}</body></html>`;
const para = (n) => Array.from({ length: n }, (_, i) => `<p>Paragraph ${i + 1}. ${'Lorem ipsum dolor sit amet. '.repeat(30)}</p>`).join('');

export function startServer() {
  const hits = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    hits.push({ host: req.headers.host, path: url.pathname, search: url.search });
    const port = server.address().port;
    const send = (html, code = 200) => {
      res.writeHead(code, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html);
    };
    if (url.pathname === '/search') {
      const q = url.searchParams.get('q') || '';
      const words = q.split(/\s+/).filter(Boolean);
      const results = Array.from({ length: 8 }, (_, i) => `<div class="r"><a href="http://site${i}.localhost:${port}/article?q=${encodeURIComponent(q)}">${words.join(' ')} guide part ${i + 1}</a><p>${'Snippet text. '.repeat(10)}</p></div>`).join('');
      return send(page(`${q} - Search`, `
        <header><a href="http://127.0.0.1:${port}/logout">Sign out</a> <a href="/settings">Settings</a></header>
        <form action="/search"><input name="q" value="${q.replace(/"/g, '&quot;')}" style="width:400px"></form>
        <div data-text-ad="1"><a href="http://127.0.0.1:${port}/aclk?adurl=http://shop.localhost:${port}/">Sponsored ${words.join(' ')} deal</a></div>
        <a href="http://127.0.0.1:${port}/pagead/aclk?adurl=https://brand.example/">Ad: ${words[0] || ''} sale</a>
        <main>${results}</main>${para(4)}`));
    }
    if (url.pathname === '/article') {
      const q = url.searchParams.get('q') || '';
      return send(page(`Article about ${q}`, `
        <nav><a href="/">Home</a> <a href="/account">Account</a></nav>
        <article><h1>All about ${q}</h1>${para(10)}
          <p>Related: <a href="/article?q=${encodeURIComponent(q + ' tips')}">${q} tips</a>,
          <a href="/checkout">Buy now</a>, <a href="/article?q=${encodeURIComponent(q + ' review')}">${q} review</a></p>
        </article><footer><a href="/privacy">Privacy</a></footer>`));
    }
    if (url.pathname === '/adcenter') {
      return send(page('My Ad Center', `<h1>My Ad Center</h1><nav><div>Privacy &amp; personalization</div><div>Filter by</div><div>Recent</div></nav><h2>Topics</h2><ul>${['Cycling', 'Jazz', 'Hiking Boots', 'Coffee Makers', 'Science Fiction Books'].map((t) => `<li><div>${t}</div><button>Fewer like this</button><button>More like this</button></li>`).join('')}</ul><p>Not seeing ads you expect?</p><p>Learn more</p>`));
    }
    if (url.pathname === '/adtopics') {
      return send(page('Ad preferences', `<h1>Ad preferences</h1><h2>Ad topics</h2><ul>${['Cycling', 'Photography', 'Travel Gear'].map((t) => `<li>${t}</li>`).join('')}</ul>`));
    }
    if (url.pathname === '/trust') {
      res.writeHead(204);
      return res.end();
    }
    if (url.pathname === '/home') {
      return send(page('Search home', `<h1>Search</h1><form action="/search"><input name="q" autofocus autocomplete="off" style="width:400px;font-size:18px"><ul role="listbox" id="sg" style="list-style:none;padding:0;margin:0;width:400px"></ul></form>
        <script>
          // Suggestions like a real engine's: an ARIA listbox under the box.
          const box = document.querySelector('input[name=q]'), sg = document.getElementById('sg');
          box.addEventListener('input', () => {
            const v = box.value.trim();
            sg.innerHTML = '';
            if (v.length < 3) return;
            for (const t of [v + ' near me', v + ' reviews', v + ' price']) {
              const li = document.createElement('li');
              li.setAttribute('role', 'option');
              li.textContent = t;
              li.style.cssText = 'padding:6px;cursor:pointer';
              li.addEventListener('mousedown', () => { location.href = '/search?q=' + encodeURIComponent(t); });
              sg.appendChild(li);
            }
          });
        </script>${para(1)}`));
    }
    if (url.pathname === '/captcha') {
      return send(page('Sorry', '<h1>Our systems have detected unusual traffic from your computer network.</h1>'));
    }
    if (['/logout', '/aclk', '/pagead/aclk', '/checkout', '/account', '/settings'].includes(url.pathname)) {
      return send(page('Should never be visited', '<h1>Forbidden by guardrails</h1>'));
    }
    return send(page('Home', `<h1>Home</h1>${para(2)}`));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, hits })));
}
