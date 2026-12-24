// Rewrites the photo credits in about.html: who made each Wikimedia Commons picture in the game, and its licence.
// Run it after adding or swapping a picture: node tools/photo-credits.js   (asks Commons, takes a few seconds)
// It stops if a picture is neither Twemoji nor a free Commons file, so nothing borrowed slips in.
const fs = require('fs'), path = require('path'), vm = require('vm');
const at = f => path.join(__dirname, '..', f), read = f => fs.readFileSync(at(f), 'utf8');

// credits that don't read as a name on Commons, or where the author asks for other words
const FIX = {
  'A Game Boy': 'Evan-Amos',
  'Christ the Redeemer': 'Arne Müseler / www.arne-mueseler.com',
  'Gollum': 'Schwede66',
  'Iceberg A-68': 'Cpl Phil Dye RAF/MOD',
  'Jake the Dog': 'Cartoon Network',
  'The Gateway Arch': 'Daniel Schwen; edited by fetchcomms',
  'The Leaning Tower of Pisa': 'Arne Müseler / www.arne-mueseler.com',
  'The Pleiades star cluster': 'NASA, ESA, AURA/Caltech, Palomar Observatory',
  'The Taj Mahal': '© Yann Forget / Wikimedia Commons; edited by Jim Carter',
  'The Three Gorges Dam': 'Le Grand Portage; edited by Rehman',
};

// the pictures, worked out from the game's own code: file name on Commons -> what it shows
const page = read('index.html'), code = page.slice(page.indexOf('const TW ='), page.indexOf('const SPACE_SRC'));
const { ITEMS, SPACE } = vm.runInNewContext(`${read('items.js')}\n${code}\n;({ ITEMS, SPACE })`);
const photos = new Map();
for (const [name, src] of [...ITEMS.map(i => [i.n, i.src]), ...Object.entries(SPACE).map(([k, src]) => [k[0].toUpperCase() + k.slice(1), src])]) {
  const file = src.match(/\/wikipedia\/commons\/(?:thumb\/)?.\/..\/([^/]+)/)?.[1];
  if (file) { const f = decodeURIComponent(file).replace(/_/g, ' '); if (!photos.has(f)) photos.set(f, name); }
  else if (!src.includes('/twemoji@')) throw new Error(`${name}: not a Twemoji or Commons picture: ${src}`);
}

const text = html => (html || '')
  .replace(/<(\w+)[^>]*display:\s*none[^>]*>.*?<\/\1>/gs, '')            // copies meant for machines
  .replace(/<(?:br|\/p|\/li|\/tr|\/td|\/div)[^>]*>/g, ' ').replace(/<[^>]+>/g, '')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/\s*\[[^\]]*\bmail\b[^\]]*\]/, '')                            // an email address in a credit
  .replace(/\b(?:User|en):|^Credit: /g, '').replace(/\s+/g, ' ').trim();
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

(async () => {
  const files = [...photos.keys()], rows = [];
  for (let i = 0; i < files.length; i += 50) {
    const q = new URLSearchParams({ action: 'query', format: 'json', formatversion: 2, redirects: 1, prop: 'imageinfo', iiprop: 'url|extmetadata',
      iiextmetadatafilter: 'Artist|Attribution|LicenseShortName|LicenseUrl', titles: files.slice(i, i + 50).map(f => 'File:' + f).join('|') });
    const { query } = await (await fetch('https://commons.wikimedia.org/w/api.php?' + q, { headers: { 'User-Agent': 'photo-credits/1.0' } })).json();
    const renamed = Object.fromEntries((query.redirects || []).map(r => [r.to, r.from]));
    for (const p of query.pages) {
      const name = photos.get((renamed[p.title] || p.title).slice(5)), info = p.imageinfo?.[0], m = info?.extmetadata || {};
      const licence = text(m.LicenseShortName?.value), asked = text(m.Attribution?.value);
      if (!/^(Public domain|CC0|CC BY|OGL|Attribution)/.test(licence)) throw new Error(`${name}: ${p.title} is ${licence || 'gone from Commons'}`);
      let author = FIX[name] || text(m.Artist?.value) || asked || 'Unknown author';
      if (!FIX[name] && asked && !author.includes(asked.split(/\W/)[0])) author += ` (${asked})`;
      if (author.length > 160) console.log(`long credit, add it to FIX? ${name}: ${author}`);
      const url = m.LicenseUrl?.value, label = esc(licence.replace(/^Attribution$/, 'free with credit').replace(/^Public/, 'public'));
      rows.push([name.replace(/^(The|An?) /, ''), `<li><a href="${esc(info.descriptionurl)}">${esc(name)}</a>: ${esc(author)}, ${url ? `<a href="${esc(url)}">${label}</a>` : label}</li>`]);
    }
  }
  if (rows.length !== files.length) throw new Error(`${files.length} pictures but ${rows.length} credits`);
  const list = rows.sort((a, b) => a[0].localeCompare(b[0], 'en')).map(r => r[1]).join('\n'), about = read('about.html');
  const next = about.replace(/(<!-- photos -->\n?)[^]*?(<!-- \/photos -->)/, (_, a, b) => a.trimEnd() + '\n' + list + '\n' + b);
  if (!next.includes(list)) throw new Error('about.html has no <!-- photos --> markers');
  fs.writeFileSync(at('about.html'), next);
  console.log(`about.html: ${rows.length} photo credits`);
})();
