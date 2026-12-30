// Build the PDF from the same report as the on-screen preview and print view.
const fontFile = 'BIZUDGothic-Regular.ttf';
const accent = '#9b4d21';
const muted = '#525b60';
let resources;

function fileDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('ファイルを読み込めませんでした。'));
    reader.readAsDataURL(blob);
  });
}

function loadResources() {
  if (resources) return resources;
  const library = window.pdfMake ? Promise.resolve() : new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('./pdfmake-0.2.20.min.js', import.meta.url);
    script.onload = resolve;
    script.onerror = () => { script.remove(); reject(new Error('PDF作成機能を読み込めませんでした。')); };
    document.head.appendChild(script);
  });
  const font = fetch(new URL(fontFile, import.meta.url)).then(async response => {
    if (!response.ok) throw new Error('日本語フォントを読み込めませんでした。');
    return (await fileDataUrl(await response.blob())).split(',')[1];
  });
  resources = Promise.all([library, font]).then(([, bytes]) => ({
    library: window.pdfMake,
    fonts: { Japanese: { normal: fontFile } },
    files: { [fontFile]: bytes }
  })).catch(error => { resources = undefined; throw error; });
  return resources;
}

const plain = el => (el?.textContent || '').trim();
const note = text => ({text, fontSize: 9, color: muted, margin: [0, 3, 0, 3]});
const columns = labels => labels.map(text => ({text, color: '#574a42', fillColor: '#f3eee9', fontSize: 9}));
const groupTitle = (text, count) => [
  {text, colSpan: count, fontSize: 13, color: accent, margin: [0, 4, 0, 3]},
  ...Array.from({length: count - 1}, () => ({}))
];
const tableLines = {
  vLineWidth: () => 0, hLineWidth: i => i ? 0.45 : 0, hLineColor: () => '#dedbd7',
  paddingLeft: () => 5, paddingRight: () => 5, paddingTop: () => 4, paddingBottom: () => 4
};

// pdfmake embeds JPEG/PNG directly. Convert WebP using the original image dimensions.
async function pdfImage(src) {
  if (!src.startsWith('data:image/webp;')) return src;
  const image = new Image();
  image.src = src;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext('2d').drawImage(image, 0, 0);
  return canvas.toDataURL('image/png');
}

async function makeDefinition(title, article) {
  const images = {};
  const imageNames = new Map();
  async function imageName(src) {
    if (!imageNames.has(src)) {
      const key = 'image' + imageNames.size;
      images[key] = await pdfImage(src);
      imageNames.set(src, key);
    }
    return imageNames.get(src);
  }

  async function products(table, heading) {
    const rows = [groupTitle(heading, 5), columns(['商品情報', '商品画像', '値段', '個数', '受取便別の個数'])];
    let photo;
    let maxSlots = 0;
    for (const row of table.querySelectorAll('tbody .product-row')) {
      const info = row.querySelector('.product-info');
      const name = [...info.childNodes].filter(node => node.nodeType === 3).map(plain).join('');
      const details = [ {text: name, fontSize: 12} ];
      const description = plain(info.querySelector('.description'));
      if (description) details.push(note(description));
      const cell = row.querySelector('.product-image');
      if (cell) {
        const src = cell.querySelector('img')?.getAttribute('src');
        photo = src ? {stack: [{image: await imageName(src), fit: [76, 46]}]} : note('画像未登録');
        if (src && Number(cell.getAttribute('rowspan')) > 1) photo.stack.push(note('店舗共通写真'));
      }
      const prices = [...row.querySelectorAll('.product-prices dl > div')].map(line =>
        ({stack: [{text: plain(line.querySelector('dt')), color: muted, fontSize: 8}, {text: plain(line.querySelector('dd'))}], margin: [0, 0, 0, 3]})
      );
      const slots = [...row.querySelectorAll('.product-qty details dl > div')].map(line =>
        plain(line.querySelector('dt')) + '　' + plain(line.querySelector('dd'))
      );
      maxSlots = Math.max(maxSlots, slots.length);
      const half = Math.ceil(slots.length / 2);
      const breakdown = slots.length ? {columns: [{stack: slots.slice(0, half)}, {stack: slots.slice(half)}], fontSize: 9, columnGap: 6} : {text: '—', color: muted};
      // pdfmake assigns layout metadata to each cell, so each row needs its own photo node.
      const picture = photo?.stack ? {stack: photo.stack.map(part => ({...part}))} : {...photo};
      rows.push([{stack: details}, picture, {stack: prices}, {text: plain(row.querySelector('.product-qty strong')) + '個', alignment: 'right'}, breakdown]);
    }
    return {table: {widths: [146, 80, 115, 45, '*'], headerRows: 2, keepWithHeaderRows: 1, dontBreakRows: maxSlots <= 32, body: rows}, layout: tableLines, margin: [0, 6, 0, 4]};
  }

  function finance(section) {
    const body = [];
    for (const el of section.children) {
      const text = plain(el);
      if (el.tagName === 'H2') body.push({text, fontSize: 16, color: accent, margin: [0, 8, 0, 3], headlineLevel: 1});
      else if (el.querySelector('.finance-table') || el.matches('.finance-table')) {
        const table = el.matches('table') ? el : el.querySelector('table');
        const rows = [...table.querySelectorAll('tr')].map(row => {
          const values = [...row.children].map(plain);
          if (row.parentElement.tagName === 'THEAD') return columns(values);
          return values.map((value, i) => ({text: value, alignment: i ? 'right' : 'left', fillColor: row.parentElement.tagName === 'TFOOT' ? '#f6eee7' : undefined}));
        });
        body.push({table: {widths: ['*', 90, 120, 135], headerRows: 1, dontBreakRows: true, body: rows}, layout: tableLines});
      } else if (el.matches('.totals')) {
        for (const pair of el.children) body.push({text: plain(pair.querySelector('dt')) + '　' + plain(pair.querySelector('dd')), margin: [0, 2]});
      } else if (el.matches('.notice-amount')) {
        const message = [...el.childNodes].map(n => n.nodeName === 'BR' ? '\n' : n.textContent).join('').trim();
        body.push({text: message, color: '#794018', margin: [0, 6, 0, 2]});
      } else if (el.matches('.result-line')) body.push({text, fontSize: 13, alignment: 'right', margin: [0, 7, 0, 3]});
      else if (text) body.push(note(text));
    }
    return {stack: body, unbreakable: section.querySelectorAll('tr').length <= 8};
  }

  const header = article.querySelector('header');
  const content = [{text: title, fontSize: 21, color: '#312b27', margin: [0, 0, 0, 3]}];
  for (const el of header.querySelectorAll('p')) {
    if (plain(el) && !title.includes(plain(el))) content.push(note(plain(el)));
  }
  async function sections(parent, trail) {
    for (const el of parent.children) {
      if (el === header || /^H[1-6]$/.test(el.tagName)) continue;
      if (el.matches('.finance')) content.push(finance(el));
      else if (el.tagName === 'SECTION') {
        const label = plain(el.querySelector(':scope > :is(h2,h3,h4)'));
        await sections(el, label ? [...trail, label] : trail);
      } else if (el.tagName === 'TABLE') content.push(await products(el, trail.join('　／　')));
      else if (el.tagName === 'P') content.push({text: trail.length && !el.className ? trail.join(' ／ ') + '　' + plain(el) : plain(el), alignment: el.className.endsWith('total') ? 'right' : 'left', margin: [0, 2]});
    }
  }
  await sections(article, []);
  return {info: {title}, pageSize: 'A4', pageOrientation: 'landscape', pageMargins: [30, 26, 30, 31],
    defaultStyle: {font: 'Japanese', fontSize: 10, color: '#252b2d', lineHeight: 1.13},
    footer: (page, total) => ({text: page + ' / ' + total, alignment: 'right', fontSize: 8, color: muted, margin: [0, 6, 30, 0]}),
    images, content};
}

export async function createProposalPdf(title, article) {
  const [{library, fonts, files}, definition] = await Promise.all([loadResources(), makeDefinition(title, article)]);
  const stream = library.createPdf(definition, undefined, fonts, files).getStream();
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', chunk => chunks.push(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(new Blob(chunks, {type: 'application/pdf'})));
    stream.end();
  });
}

export async function downloadProposalPdf(title, article) {
  const blob = await createProposalPdf(title, article);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_') + '.pdf';
  document.body.appendChild(link);
  try { link.click(); } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}

