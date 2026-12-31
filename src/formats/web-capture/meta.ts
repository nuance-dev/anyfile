import type { Bytes, Meta } from '../../core/types.ts';
/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: Bytes, ...a: A) => string) => { let last: Bytes | null = null, said: Record<string, string> = {}; return (h: Bytes, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const whole = memo((h: Bytes) => { let s = ''; for (let i = 0; i < Math.min(h.length, 65536); i += 8192) s += String.fromCharCode(...h.subarray(i, Math.min(65536, i + 8192))); return s; });
const text = memo((h: Bytes, n = 4096) => { if (h[1] === 0 && h[0]) { let s = ''; for (let i = 0; i < Math.min(n * 2, h.length); i += 2) s += String.fromCharCode(h[i]); return s; } return whole(h).slice(h[0] === 0xef && h[1] === 0xbb ? 3 : 0, n); });
/** The first real element, past declarations and comments. */
const root = (h: Bytes) => { const s = text(h, 16384); let i = 0; for (let n = 0; n < 50; n++) { while (i < s.length && s.charCodeAt(i) < 33) i++; if (s.startsWith('<!--', i)) { const e = s.indexOf('-->', i); if (e < 0) return ''; i = e + 3; } else if (s.startsWith('<?', i) || s.startsWith('<!', i)) { const e = s.indexOf('>', i); if (e < 0) return ''; const b = s.indexOf('[', i); i = b > 0 && b < e ? s.indexOf(']>', b) + 2 || s.length : e + 1; } else break; } return s.slice(i, i + 2000); };
const el = (re: RegExp) => (h: Bytes) => h[0] !== 0x50 && re.test(root(h)), zip = (h: Bytes) => h[0] === 0x50 && h[1] === 0x4b && h[2] === 3, has = (h: Bytes, w: string) => text(h, 65536).includes(w), json = (h: Bytes) => /^\s*\{/.test(text(h, 64)), gz = (h: Bytes) => h[0] === 0x1f && h[1] === 0x8b;
const page = (h: Bytes) => { const s = text(h, 4096).replace(/^\s+/, ''); return s[0] === '<' && (/^<!doctype\s+html/i.test(s) || /^<(html|head|header|body|title|meta|frameset|isindex|nextid)[\s>]/i.test(root(h))); }, zipped = (h: Bytes) => has(h, 'SingleFile') && has(h, 'PK\x03\x04') && /^\s*</.test(text(h, 64)), marks = (h: Bytes) => /^\s*<!DOCTYPE NETSCAPE-Bookmark/i.test(text(h, 200)), strict = (h: Bytes) => /xmlns\s*=\s*["']http:\/\/www\.w3\.org\/1999\/xhtml/.test(text(h, 3000));
/** Templates start like pages and are not. */
const other = (n: string) => /\.(php\d?|phtml|aspx?|ascx|master|jspx?|jsf|cfm|erb|ejs|hbs|handlebars|mustache|liquid|njk|j2|jinja2?|twig|tpl|tmpl|ftl|vm|vue|svelte|astro|cshtml|vbhtml|razor|h?eex|leex|mjml|marko|pug|haml|slim|mdx?|gohtml|templ|rhtml|xsp|zul|riot|wxs|svg|js|ts|jsx|tsx|css|py|rb)$/i.test(n);
const xname = (n: string) => /\.xht(ml)?$/i.test(n);

export default [
  { id: 'html', name: 'Web page', ext: ['html', 'htm', 'shtml', 'shtm', 'hta'], group: 'web', sniff: (h, n) => page(h) && !other(n) && !marks(h) && !zipped(h) && !(xname(n) && strict(h)) },
  { id: 'xhtml', name: 'XHTML page', ext: ['xhtml', 'xht'], group: 'web', sniff: (h, n) => strict(h) && page(h) && xname(n) },
  { id: 'mhtml', name: 'Saved web page', ext: ['mhtml', 'mht'], group: 'web', sniff: (h, n) => { const s = text(h, 6000); return /^content-type:\s*(multipart\/related|text\/html)/im.test(s) && /^mime-version:/im.test(s) && (/^(snapshot-content-location:|from:\s*"?<?saved by )/im.test(s) || /\.mht(ml)?$/i.test(n)); } },
  { id: 'webarchive', name: 'Safari web archive', ext: ['webarchive'], group: 'web', sniff: h => /^(bplist00|<\?xml)/.test(text(h, 16)) && has(h, 'WebMainResource') },
  { id: 'warc', name: 'Web archive', ext: ['warc', 'warc.gz'], group: 'web', magic: [{ is: "'WARC/1." }, { is: "'WARC/0." }], sniff: (h, n) => gz(h) && /\.warc\.gz$/i.test(n) },
  { id: 'web-arc', name: 'Internet Archive capture', ext: ['arc', 'arc.gz'], group: 'web', magic: [{ is: "'filedesc://" }], sniff: (h, n) => gz(h) && /\.arc\.gz$/i.test(n) },
  { id: 'wacz', name: 'Web archive collection', ext: ['wacz'], group: 'web', sniff: (h, n) => zip(h) && /\.wacz$/i.test(n) },
  { id: 'cdx-index', name: 'Web archive index', ext: ['cdxj', 'cdx'], group: 'web', sniff: h => /^\W?CDX [A-Za-z] [A-Za-z] /.test(text(h, 16)) || /^(![^\n]*\n)*[^\s{]+[)][^\s]* \d{14} \{/.test(text(h, 4096)) },
  { id: 'maff', name: 'Mozilla web archive', ext: ['maff'], group: 'web', sniff: (h, n) => zip(h) && /\.maff$/i.test(n) },
  { id: 'htz', name: 'Zipped web page', ext: ['htz'], group: 'web', sniff: (h, n) => zip(h) && /\.htz$/i.test(n) },
  { id: 'singlefilez', name: 'Self-extracting web page', ext: ['u.zip.html', 'zip.html'], group: 'web', sniff: zipped },
  { id: 'har', name: 'Network log', ext: ['har'], group: 'web', sniff: (h, n) => json(h) && (/\.har$/i.test(n) || (/"log"\s*:\s*\{/.test(text(h)) && has(h, '"startedDateTime"'))) },
  { id: 'zim', name: 'Offline wiki', ext: ['zim'], group: 'web', magic: [{ is: '5A 49 4D 04' }] },
  { id: 'rss', name: 'RSS feed', ext: ['rss', 'xml'], group: 'web', sniff: el(/^<rss[\s>]/i) },
  { id: 'rss1', name: 'RSS 1.0 feed', ext: ['rdf', 'xml', 'rss'], group: 'web', sniff: h => /^<rdf:RDF/.test(root(h)) && /purl\.org\/rss\/1\.0\/|my\.netscape\.com\/rdf\/simple/.test(root(h)) },
  { id: 'atom', name: 'Atom feed', ext: ['atom', 'xml'], group: 'web', sniff: h => /^<(\w+:)?feed[\s>]/.test(root(h)) && /www\.w3\.org\/2005\/Atom|purl\.org\/atom/.test(root(h)) },
  { id: 'json-feed', name: 'JSON feed', ext: ['json'], names: ['feed.json'], group: 'web', sniff: h => json(h) && /"version"\s*:\s*"https?:\\?\/\\?\/(www\.)?jsonfeed\.org/.test(text(h, 65536)) },
  { id: 'netscape-bookmarks', name: 'Bookmarks', ext: ['html', 'htm'], names: ['bookmarks.html'], group: 'web', sniff: marks },
  { id: 'chrome-bookmarks', name: 'Chrome bookmarks', ext: ['json'], names: ['Bookmarks', 'Bookmarks.bak'], group: 'web', sniff: h => json(h) && has(h, '"roots"') && has(h, '"bookmark_bar"') },
  { id: 'firefox-bookmarks', name: 'Firefox bookmarks', ext: ['json'], group: 'web', sniff: h => json(h) && has(h, '"text/x-moz-place') },
  { id: 'mozlz4', name: 'Firefox data', ext: ['jsonlz4', 'mozlz4', 'baklz4'], group: 'web', magic: [{ is: "'mozLz40" }] },
  { id: 'safari-bookmarks', name: 'Safari bookmarks', ext: ['plist'], names: ['Bookmarks.plist'], group: 'web', sniff: h => /^(bplist00|<\?xml)/.test(text(h, 16)) && has(h, 'WebBookmarkType') },
  { id: 'opera-bookmarks', name: 'Opera bookmarks', ext: ['adr'], group: 'web', magic: [{ is: "'Opera Hotlist version" }] },
  { id: 'xbel', name: 'Bookmarks', ext: ['xbel', 'xml'], group: 'web', sniff: el(/^<xbel[\s>]/) },
  { id: 'url-shortcut', name: 'Internet shortcut', ext: ['url'], group: 'web', sniff: (h, n) => /^\s*\[InternetShortcut\]|\n\[InternetShortcut\]/i.test(text(h)) && !/\.website$/i.test(n) },
  { id: 'pinned-site', name: 'Pinned site', ext: ['website'], group: 'web', sniff: (h, n) => /\[InternetShortcut\]/i.test(text(h)) && /\.website$/i.test(n) },
  { id: 'webloc', name: 'Web location', ext: ['webloc'], group: 'web' },
  { id: 'inetloc', name: 'Internet location', ext: ['inetloc', 'fileloc', 'ftploc', 'mailloc', 'afploc'], group: 'web' },
  { id: 'desktop-entry', name: 'Linux launcher', ext: ['desktop'], group: 'web', sniff: h => /^\s*(#[^\n]*\n\s*)*\[Desktop Entry\]/.test(text(h)) },
  { id: 'web-manifest', name: 'Web app', ext: ['webmanifest', 'json'], names: ['site.webmanifest'], group: 'web', sniff: h => json(h) && /"(start_url|display|short_name)"\s*:/.test(text(h)) && /"icons"\s*:\s*\[/.test(text(h, 16384)) && !/"manifest_version"/.test(text(h)) },
  { id: 'source-map', name: 'Source map', ext: ['map'], group: 'web', sniff: h => /^(\)\]\}'[^\n]*\n)?\s*\{/.test(text(h, 200)) && /"version"\s*:\s*3\b/.test(text(h, 65536)) && /"(mappings|sources|sections)"\s*:/.test(text(h, 65536)) },
  { id: 'sitemap', name: 'Sitemap', ext: ['xml', 'sitemap', 'xml.gz'], names: ['sitemap.xml', 'sitemap_index.xml', 'sitemap.xml.gz'], group: 'web', sniff: (h, n) => gz(h) ? /sitemap[^/]*\.xml\.gz$/i.test(n) : el(/^<(\w+:)?(urlset|sitemapindex)[\s>]/)(h) },
  { id: 'robots-txt', name: 'Rules for robots', ext: ['robots.txt'], names: ['robots.txt'], group: 'web' },
  { id: 'security-txt', name: 'Security contact', ext: ['security.txt'], names: ['security.txt'], group: 'web' },
  { id: 'humans-txt', name: 'Site credits', ext: ['humans.txt'], names: ['humans.txt'], group: 'web' },
  { id: 'ads-txt', name: 'Authorised ad sellers', ext: ['ads.txt', 'app-ads.txt'], names: ['ads.txt', 'app-ads.txt'], group: 'web' },
  { id: 'llms-txt', name: 'Site summary', ext: ['llms.txt', 'llms-full.txt'], names: ['llms.txt', 'llms-full.txt'], group: 'web' },
  { id: 'redirects', name: 'Redirects', ext: ['redirects'], names: ['_redirects'], group: 'web' },
  { id: 'headers-file', name: 'Page headers', ext: ['headers'], names: ['_headers'], group: 'web' },
  { id: 'htaccess', name: 'Apache settings', ext: ['htaccess'], names: ['.htaccess', 'httpd.conf', 'apache2.conf'], group: 'config' },
  { id: 'nginx-conf', name: 'nginx settings', ext: ['nginx', 'nginxconf'], names: ['nginx.conf'], group: 'config', sniff: (h, n) => /\.conf$/i.test(n) && /(^|\n)\s*(server|http|upstream \S+|location \S+)\s*\{/.test(text(h, 16384)) && /;\s*\n/.test(text(h)) },
  { id: 'caddyfile', name: 'Caddy settings', ext: ['caddyfile'], names: ['Caddyfile'], group: 'config' },
  { id: 'web-config', name: 'IIS settings', ext: ['web.config'], names: ['web.config', 'applicationHost.config'], group: 'config' },
  { id: 'vercel-json', name: 'Vercel settings', ext: ['vercel.json'], names: ['vercel.json', 'now.json'], group: 'config' },
  { id: 'netlify-toml', name: 'Netlify settings', ext: ['netlify.toml'], names: ['netlify.toml'], group: 'config' },
  { id: 'firebase-json', name: 'Firebase settings', ext: ['firebase.json'], names: ['firebase.json'], group: 'config' },
  { id: 'wrangler-config', name: 'Cloudflare settings', ext: ['wrangler.toml', 'wrangler.jsonc', 'wrangler.json'], names: ['wrangler.toml', 'wrangler.jsonc', 'wrangler.json'], group: 'config' },
  { id: 'apple-app-site', name: 'App link file', ext: ['apple-app-site-association'], names: ['apple-app-site-association'], group: 'config' },
  { id: 'assetlinks', name: 'Android app links', ext: ['assetlinks.json'], names: ['assetlinks.json'], group: 'config' },
  { id: 'crossdomain', name: 'Cross-domain policy', ext: ['xml'], names: ['crossdomain.xml', 'clientaccesspolicy.xml'], group: 'config', sniff: el(/^<cross-domain-policy[\s>]/) },
  { id: 'browserconfig', name: 'Windows tile settings', ext: ['xml'], names: ['browserconfig.xml'], group: 'config', sniff: el(/^<browserconfig[\s>]/) },
  { id: 'opensearch', name: 'Search engine', ext: ['osdx', 'xml'], names: ['opensearch.xml'], group: 'web', sniff: el(/^<(\w+:)?OpenSearchDescription[\s>]/) },
  { id: 'jnlp', name: 'Java web launcher', ext: ['jnlp'], group: 'web', sniff: el(/^<jnlp[\s>]/) },
  { id: 'metalink', name: 'Download list', ext: ['meta4', 'metalink'], group: 'web', sniff: el(/^<metalink[\s>]/) },
  { id: 'nzb', name: 'Usenet file list', ext: ['nzb'], group: 'web', sniff: el(/^<nzb[\s>]/) },
  { id: 'appcache', name: 'Offline cache list', ext: ['appcache', 'manifest'], group: 'web', magic: [{ is: "'CACHE MANIFEST" }] },
  { id: 'pac', name: 'Proxy rules', ext: ['pac'], names: ['wpad.dat', 'proxy.pac'], group: 'config', sniff: h => /function\s+FindProxyForURL\s*\(/.test(text(h, 65536)) && /^[\s/fvclw]/.test(text(h, 1)) },
  { id: 'filter-list', name: 'Ad blocker list', ext: ['adblock', 'ublock'], group: 'web', magic: [{ is: "'[Adblock" }], sniff: h => /^(?:[ \t]*![^\n]*\n)*?[ \t]*![ \t]*Title:/i.test(text(h, 1500)) },
  { id: 'userscript', name: 'User script', ext: ['user.js'], group: 'web', sniff: h => /(^|\n)\/\/ ==UserScript==/.test(text(h, 8192)) },
  { id: 'userstyle', name: 'User style', ext: ['user.css', 'user.styl', 'user.less'], group: 'web', sniff: h => /\/\* ==UserStyle==/.test(text(h, 8192)) },
] satisfies Meta[];
