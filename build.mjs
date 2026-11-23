// 법무법인 지석 사례 사이트 생성기
// 사용법:  node build.mjs            → cases/*.md 중 status가 "승인"인 글만 dist/ 에 사이트로 만든다
//          node build.mjs --drafts   → 초안도 포함 (내부 확인용)
//          node build.mjs --preview <파일>  → 한 파일짜리 미리보기 페이지도 함께 만든다
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const withDrafts = args.includes('--drafts');
const caseDir = args.includes('--examples') ? 'examples' : 'cases'; // --examples: 가상의 예시 글로 만들어 보기 (공개용 아님)
const previewOut = args.includes('--preview') ? args[args.indexOf('--preview') + 1] : null;

// ── 사이트 공통 정보 (확정되면 여기만 고치면 된다) ─────────────────────────
const SITE = {
  firm: '법무법인 지석',
  section: '업무사례',
  adLawyer: '김익현',
  address: '서울특별시 강남구 학동로 318, 701호 (논현동, 유경빌딩)',   // 주사무소 주소
  phone: '02-567-6165',     // 대표 전화
  email: 'info@kimminlaw.com',     // 상담 접수 이메일
  indexable: false, // 정식 공개 전에는 false: 검색엔진에 노출하지 않는다. 공개할 때 true 로 바꾼다
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

function parseFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
    if (val.startsWith('[') && val.endsWith(']')) {
      val = val.slice(1, -1).split(',').map((v) => v.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    }
    meta[key] = val;
  }
  return { meta, body: m[2] };
}

// 스킬이 만드는 본문만 다루는 최소 마크다운 변환: ## 제목, - 목록, 문단, *고지문*
function renderBody(md) {
  const out = [];
  let list = null, para = [];
  const flushPara = () => {
    if (!para.length) return;
    const t = para.join(' ').trim();
    const notice = t.match(/^\*(.+)\*$/);
    out.push(notice ? `<p class="notice">${inline(notice[1])}</p>` : `<p>${inline(t)}</p>`);
    para = [];
  };
  const flushList = () => { if (list) { out.push(`<ul>${list.map((li) => `<li>${inline(li)}</li>`).join('')}</ul>`); list = null; } };
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { flushPara(); flushList(); continue; }
    const h = line.match(/^##\s+(.*)$/);
    if (h) { flushPara(); flushList(); out.push(`<h2>${inline(h[1])}</h2>`); continue; }
    const li = line.match(/^[-*]\s+(.*)$/);
    if (li && !/^\*[^*].*\*$/.test(line)) { flushPara(); (list ??= []).push(li[1]); continue; }
    flushList(); para.push(line);
  }
  flushPara(); flushList();
  return out.join('\n');
}

function firstParagraph(md) {
  for (const block of md.split(/\r?\n\s*\r?\n/)) {
    const t = block.trim();
    if (t && !t.startsWith('#') && !t.startsWith('-') && !t.startsWith('*')) return t.replace(/\s+/g, ' ');
    const afterHeading = t.replace(/^##.*\r?\n/, '').trim();
    if (t.startsWith('##') && afterHeading && !afterHeading.startsWith('-')) return afterHeading.replace(/\s+/g, ' ');
  }
  return '';
}

function loadCases() {
  const dir = join(ROOT, caseDir);
  const items = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
    const { meta, body } = parseFrontmatter(readFileSync(join(dir, file), 'utf8'));
    if (!meta.title) { console.warn(`건너뜀 (title 없음): ${file}`); continue; }
    if (meta.status !== '승인' && !withDrafts) { console.log(`건너뜀 (승인 전): ${file}`); continue; }
    const guide = /해설/.test(String(meta.client_consent ?? '')) || /^##\s*어떤 상담이 들어오나/m.test(body);
    items.push({
      slug: file.replace(/\.md$/, ''),
      meta,
      kind: guide ? '법률 해설' : meta.type === '자문' ? '자문 사례' : '소송 사례',
      categories: [].concat(meta.category ?? []),
      keywords: [].concat(meta.keywords ?? []),
      excerpt: firstParagraph(body),
      html: renderBody(body),
      sample: String(meta.sample) === 'true',
      draft: meta.status !== '승인',
    });
  }
  return items.sort((a, b) => String(b.meta.year).localeCompare(String(a.meta.year)) || a.slug.localeCompare(b.slug));
}

const tags = (c) => [
  `<span class="tag">${esc(c.kind)}</span>`,
  ...c.categories.map((x) => `<span class="tag">${esc(x)}</span>`),
  c.sample ? '<span class="tag sample">예시</span>' : '',
  c.draft ? '<span class="tag sample">승인 전</span>' : '',
].join('');

function header(home) {
  return `<header class="site-head"><div class="wrap">
<a class="brand" href="${home}">${esc(SITE.firm)}<span>${esc(SITE.section)}</span></a>
<nav class="nav" aria-label="주요 메뉴"><a href="${home}">사례 목록</a></nav>
</div></header>`;
}

function footer() {
  const or = (v, label) => (v ? esc(v) : `<span class="todo">${label} 입력 예정</span>`);
  return `<footer class="site-foot"><div class="wrap">
<strong>${esc(SITE.firm)}</strong>
<span>${or(SITE.address, '주사무소 주소')} · ${or(SITE.phone, '전화번호')}</span>
<span>광고책임변호사 ${esc(SITE.adLawyer)}</span>
<span>이 사이트의 글은 일반적인 정보 제공을 위한 것이며, 개별 사건에 대한 법률 자문이 아닙니다.</span>
</div></footer>`;
}

function listView(cases, linkFor) {
  const cats = [...new Set(cases.flatMap((c) => c.categories))].sort();
  const kinds = [...new Set(cases.map((c) => c.kind))];
  const chip = (group, value, label, on) => `<button type="button" class="chip" data-group="${group}" data-value="${esc(value)}" aria-pressed="${on}">${esc(label)}</button>`;
  return `<main class="wrap">
<section class="intro">
<h1>비슷한 문제를 먼저 겪은 분들의 사례</h1>
<p>${esc(SITE.firm)} 변호사들이 수행한 소송과 자문을 분야별로 정리했습니다. 의뢰인을 알아볼 수 없도록 일부 사실은 바꾸거나 생략했습니다.</p>
</section>
<section class="filters" aria-label="사례 찾기">
<input class="search" id="q" type="search" placeholder="검색어를 입력하세요 (예: 권리금, 계약 해지)" aria-label="사례 검색">
<div class="chips" role="group" aria-label="글 종류">${chip('kind', '', '전체', true)}${kinds.map((k) => chip('kind', k, k, false)).join('')}</div>
<div class="chips" role="group" aria-label="분야">${chip('cat', '', '모든 분야', true)}${cats.map((k) => chip('cat', k, k, false)).join('')}</div>
</section>
<ul class="ledger" id="ledger">
${cases.map((c) => `<li class="entry" data-kind="${esc(c.kind)}" data-cats="${esc(c.categories.join('|'))}" data-text="${esc([c.meta.title, c.excerpt, ...c.keywords, ...c.categories].join(' ').toLowerCase())}">
<a href="${linkFor(c)}"><div class="when"><b>${esc(c.meta.year ?? '')}</b>${esc(c.meta.client_type ?? '')}</div>
<div><h2>${esc(c.meta.title)}</h2><p>${esc(c.excerpt)}</p><div class="tags">${tags(c)}</div></div></a></li>`).join('\n')}
</ul>
${cases.length ? '' : '<p class="empty">사례를 준비하고 있습니다. 곧 게시됩니다.</p>'}
<p class="empty" id="empty" hidden>조건에 맞는 사례가 없습니다. 검색어를 바꾸거나 분야를 다시 선택해 보세요.</p>
</main>`;
}

function caseView(c, home) {
  const row = (k, v) => (v ? `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>` : '');
  const guide = c.kind === '법률 해설';
  return `<main class="wrap">
<a class="back" href="${home}">← 사례 목록</a>
<article>
<header class="case-head">
<div class="tags">${tags(c)}</div>
<h1>${esc(c.meta.title)}</h1>
<dl class="docket">
${row('구분', c.kind)}${row('분야', c.categories.join(', '))}${row('의뢰인 유형', c.meta.client_type)}${guide ? '' : row('당사자 지위', c.meta.party_role)}${row(guide ? '작성 연도' : '종결 연도', c.meta.year)}
</dl>
</header>
<div class="brief">
${c.html}
${c.keywords.length ? `<p class="keywords">키워드: ${c.keywords.map(esc).join(', ')}</p>` : ''}
</div>
</article>
<aside class="ask"><h2>비슷한 문제로 상담이 필요하신가요</h2>
<p>${SITE.email ? `상담 문의: ${esc(SITE.email)}` : '<span class="todo">상담 접수 양식과 챗봇은 4단계에서 이 자리에 들어갑니다.</span>'}</p></aside>
</main>`;
}

const FILTER_JS = `(function(){
var q=document.getElementById('q'),rows=[].slice.call(document.querySelectorAll('#ledger .entry')),empty=document.getElementById('empty');
if(!q)return;var sel={kind:'',cat:''};
function apply(){var t=q.value.trim().toLowerCase(),n=0;rows.forEach(function(r){
var ok=(!sel.kind||r.dataset.kind===sel.kind)&&(!sel.cat||r.dataset.cats.split('|').indexOf(sel.cat)>=0)&&(!t||r.dataset.text.indexOf(t)>=0);
r.hidden=!ok;if(ok)n++;});empty.hidden=n>0;}
q.addEventListener('input',apply);
[].forEach.call(document.querySelectorAll('.chip'),function(b){b.addEventListener('click',function(){
sel[b.dataset.group]=b.dataset.value;
[].forEach.call(document.querySelectorAll('.chip[data-group="'+b.dataset.group+'"]'),function(o){o.setAttribute('aria-pressed',o===b?'true':'false');});
apply();});});
})();`;

const FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+KR:wght@400;500;600&family=Noto+Serif+KR:wght@600;700&display=swap">';
const css = readFileSync(join(ROOT, 'src/style.css'), 'utf8');

function page({ title, description, body, cssHref }) {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${SITE.indexable ? '' : '<meta name="robots" content="noindex, nofollow">\n'}${FONTS}
<link rel="stylesheet" href="${cssHref}">
</head>
<body>
${body}
<script>${FILTER_JS}</script>
</body>
</html>
`;
}

// ── 실제 사이트 (dist/) ───────────────────────────────────────────────
const cases = loadCases();
const dist = join(ROOT, 'dist');
rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, 'cases'), { recursive: true });
writeFileSync(join(dist, 'style.css'), css);
writeFileSync(join(dist, 'index.html'), page({
  title: `${SITE.firm} ${SITE.section}`,
  description: `${SITE.firm} 변호사들이 수행한 소송·자문 사례와 법률 해설`,
  cssHref: 'style.css',
  body: header('index.html') + listView(cases, (c) => `cases/${encodeURI(c.slug)}.html`) + footer(),
}));
for (const c of cases) {
  writeFileSync(join(dist, 'cases', `${c.slug}.html`), page({
    title: `${c.meta.title} | ${SITE.firm}`,
    description: c.excerpt.slice(0, 150),
    cssHref: '../style.css',
    body: header('../index.html') + caseView(c, '../index.html') + footer(),
  }));
}
console.log(`사이트 생성 완료: 글 ${cases.length}건 → dist/`);

// ── 한 파일짜리 미리보기 (Claude 아티팩트용) ─────────────────────────────
if (previewOut) {
  const views = cases.map((c, i) => `<section class="view" id="case-${i + 1}" hidden>${caseView(c, '#list')}</section>`).join('\n');
  const html = `<title>지석 업무사례 시안</title>
<meta name="claude:viewport-fit-sides" content="cover">
${FONTS}
<style>
${css}
</style>
${header('#list')}
<section class="view" id="list">${listView(cases, (c) => `#case-${cases.indexOf(c) + 1}`)}</section>
${views}
${footer()}
<script>${FILTER_JS}
(function(){var views=[].slice.call(document.querySelectorAll('.view'));
function show(){var id=(location.hash||'#list').slice(1);var hit=views.some(function(v){return v.id===id;});
views.forEach(function(v){v.hidden=v.id!==(hit?id:'list');});window.scrollTo(0,0);}
window.addEventListener('hashchange',show);show();})();
</script>
`;
  mkdirSync(dirname(previewOut), { recursive: true });
  writeFileSync(previewOut, html);
  console.log(`미리보기 생성: ${previewOut}`);
}
