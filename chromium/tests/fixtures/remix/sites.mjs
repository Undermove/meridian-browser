// Local stand-ins for the Remix acceptance test «Додо × YouTube», no network:
//  - a Dodo Pizza menu page shaped like dodopizza.ru/moscow (its real class names, so the CSS the
//    real Claude wrote for dodopizza.ru on 27.11 applies here too; React-like: one delegated click
//    listener on #react-app, the product dialog is position:fixed inside #react-app, the cart counts);
//  - a YouTube channel «Videos» page (masthead with search, the guide rail, chips, a grid of 16:9
//    thumbnails with title and meta under each), the shape of youtube.com/@YouTube/videos;
//  - YouTube's home page without a login (almost empty: «Try searching to get started»).
// Pictures are SVGs drawn here (pizzas, drinks, video stills).
import fs from 'node:fs';
import http from 'node:http';
import zlib from 'node:zlib';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export const MENU = [
  { id: 'pizzas', title: 'Пиццы', items: [
    ['Пепперони', 'Пикантная пепперони, увеличенная порция моцареллы, томаты, фирменный томатный соус', 589],
    ['Сырная', 'Моцарелла, сыры чеддер и пармезан, фирменный соус альфредо', 299],
    ['Ветчина и грибы', 'Ветчина, шампиньоны, увеличенная порция моцареллы, фирменный томатный соус', 529],
    ['Четыре сезона', 'Увеличенная порция моцареллы, ветчина, пикантная пепперони, кубики брынзы, томаты, шампиньоны', 589],
    ['Маргарита', 'Увеличенная порция моцареллы, томаты, итальянские травы, фирменный томатный соус', 529],
    ['Карбонара', 'Бекон, сыры чеддер и пармезан, моцарелла, томаты, красный лук, чеснок, соус альфредо', 649],
    ['Додо', 'Бекон, митболы из говядины, пикантная пепперони, моцарелла, томаты, шампиньоны, сладкий перец', 699],
    ['Чоризо фреш', 'Острые колбаски чоризо, сладкий перец, моцарелла, фирменный томатный соус', 299],
    ['Двойной цыпленок', 'Цыпленок, моцарелла, соус альфредо', 469],
    ['Ветчина и сыр', 'Ветчина, моцарелла, соус альфредо', 399],
    ['Мясная', 'Цыпленок, ветчина, пикантная пепперони, острые колбаски чоризо, моцарелла', 699],
    ['Песто', 'Цыпленок, соус песто, кубики брынзы, томаты, моцарелла, соус альфредо', 649],
  ] },
  { id: 'combo', title: 'Комбо', items: [
    ['Дзинки-пицца', 'Новинка: тесто с хрустящим бортиком, ветчина, сыр и ананасы', 549, 'special'],
    ['Чикен бомбони', 'Куриные кусочки в хрустящей панировке с соусом барбекю', 279, 'special2'],
    ['3 пиццы 25 см', 'Три любимые пиццы по выгодной цене', 1299],
    ['Комбо на двоих', 'Пицца 30 см, закуска и два напитка', 1149],
  ] },
  { id: 'snacks', title: 'Закуски', items: [
    ['Додстер', 'Легендарная горячая закуска с цыпленком, томатами, моцареллой', 229],
    ['Картофель из печи', 'Запеченная в печи картошечка с пряными специями', 189],
    ['Куриные крылья', 'Куриные крылышки со специями и ароматом копчения', 349],
    ['Салат Цезарь', 'Цыпленок, свежие листья салата, томаты черри, сыр пармезан', 309],
  ] },
  { id: 'drinks', title: 'Напитки', items: [
    ['Кофе Латте', 'Горячий напиток на основе эспрессо с увеличенной порцией молока', 169],
    ['Морс Вишня', '0,5 л', 139],
    ['Добрый Кола', '0,5 л', 129],
    ['Молочный коктейль', 'Нежный коктейль с мороженым', 229],
  ] },
  { id: 'desserts', title: 'Десерты', items: [
    ['Чизкейк Нью-Йорк', 'Классический сливочный чизкейк', 199],
    ['Маффин Три шоколада', 'Шоколадный маффин с начинкой', 109],
    ['Сырники', 'Из натурального творога, со сгущенкой', 239],
    ['Рулетики с корицей', 'Горячие рулетики с корицей и сахарной глазурью', 189],
  ] },
];
export const ITEM_COUNT = MENU.reduce((n, g) => n + g.items.length, 0) + 4;
export const PRICE_COUNT = ITEM_COUNT;

const slug = (s) => hash(s).toString(36);

function pizzaSvg(name) {
  const h = hash(name), kind = /Напитки|Кофе|Морс|Кола|коктейль/i.test(name) ? 'drink' : 'pizza';
  const tops = ['#b3261e', '#3b7d23', '#6b3e26', '#f2c14e', '#e76f51', '#2a9d8f'];
  if (kind === 'drink') {
    const c = tops[h % tops.length];
    return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300"><rect x="105" y="60" width="90" height="190" rx="22" fill="${c}"/><rect x="118" y="40" width="64" height="30" rx="8" fill="#ddd"/><rect x="105" y="120" width="90" height="60" fill="#fff" opacity=".85"/><text x="150" y="158" font-size="22" text-anchor="middle" font-family="Arial" fill="${c}">${esc(name.slice(0, 6))}</text></svg>`;
  }
  let dots = '';
  for (let i = 0; i < 14; i++) {
    const a = (h >> (i % 16)) % 360 * Math.PI / 180 + i, r = 30 + ((h >> i) % 70);
    dots += `<circle cx="${150 + Math.cos(a) * r}" cy="${150 + Math.sin(a) * r}" r="${10 + (i % 3) * 4}" fill="${tops[(h + i) % tops.length]}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300"><circle cx="150" cy="150" r="140" fill="#e3a554"/><circle cx="150" cy="150" r="122" fill="#d1432b"/><circle cx="150" cy="150" r="116" fill="#f6d58b"/>${dots}</svg>`;
}

const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#ff6900"/><circle cx="24" cy="26" r="6" fill="#fff"/><circle cx="40" cy="26" r="6" fill="#fff"/><path d="M20 42 Q32 50 44 42" stroke="#fff" stroke-width="4" fill="none"/></svg>';

function thumbSvg(n, title) {
  const h = hash(title), hue = h % 360, hue2 = (hue + 60) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,45%)"/><stop offset="1" stop-color="hsl(${hue2},70%,30%)"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/><circle cx="${120 + h % 400}" cy="180" r="90" fill="#fff" opacity=".18"/><text x="40" y="320" font-family="Arial" font-weight="bold" font-size="44" fill="#fff">${esc(title.split(' ').slice(0, 3).join(' '))}</text></svg>`;
}

export const OFTEN = [['Додстер', 229], ['Пепперони', 589], ['Картофель из печи', 189], ['Кофе Латте', 169]];

export function dodoPage() {
  const rub = (n) => n.toLocaleString('ru-RU').replace(/ /g, ' ') + ' ₽';
  const card = ([name, desc, price, special]) => `
        <article class="jwlleq${special ? ' special' : ''}" data-testid="menu__meta-product">
          ${special ? `<div class="special-bg${special === 'special2' ? ' blue' : ''}"></div>` : ''}
          <div class="row">
            <div class="product-image"><div class="dsyyJU"><div class="kCTQcp"><picture class="product-image__picture"><img class="img" src="/img/p/${slug(name)}.svg" alt="${esc(name)}" width="233" height="233" loading="lazy"></picture></div></div></div>
            <div class="info"><h3 class="product-title" data-testid="menu__meta-product_name"><a href="/moscow/${slug(name)}">${esc(name)}</a></h3><p class="description">${esc(desc)}</p></div>
          </div>
          <div class="product-control-button"><div class="hmKidb">от ${rub(price)}</div><button class="cruqZd" data-testid="product__button" data-name="${esc(name)}" data-price="${price}">Выбрать</button></div>
        </article>`;
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta property="og:site_name" content="Додо Пицца">
<title>Быстрая и удобная доставка пиццы в городе Москва</title>
<style>
  body{margin:0;font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#fff;color:#000}
  .intTNf{min-height:100vh}
  .gqwJYO{height:40px;display:flex;gap:24px;align-items:center;padding:0 40px;font-size:14px;color:#5c6370;background:#f6f6f6}
  .gqwJYO a{color:inherit;text-decoration:none}
  header.bdqgCz{background:#fff}
  .hHlOuq{display:flex;justify-content:space-between;align-items:center;height:100px;padding:0 40px}
  .left{display:flex;gap:40px;align-items:center}
  a.kiRjFH{display:flex;align-items:center;gap:12px;color:#000;text-decoration:none}
  a.kiRjFH img.image{width:56px;height:56px}
  .ivUqKe{font-size:26px;font-weight:800;letter-spacing:1px}
  .ikMdq{font-size:12px;color:#5c6370}
  .bhpQPy{display:flex;flex-direction:column;font-size:14px}
  .kSNpJd{font-weight:600}
  .knsuEL{color:#5c6370}
  button{font:inherit;cursor:pointer}
  .button{border:0;border-radius:999px;padding:10px 20px;font-weight:600}
  .button.clear{background:#f3f3f7}
  .button.primary{background:#ff6900;color:#fff}
  nav.eGulCV{position:sticky;top:0;z-index:10;background:rgba(255,255,255,.96);box-shadow:0 4px 12px rgba(0,0,0,.06)}
  .buQcBq{display:flex;justify-content:space-between;align-items:center;padding:12px 40px}
  nav.eGulCV ul.links{display:flex;gap:24px;list-style:none;margin:0;padding:0}
  nav.eGulCV a{color:#000;text-decoration:none;font-weight:500}
  main.kFjwPx{padding:0 40px 80px;max-width:1280px;margin:0 auto}
  .stories{display:flex;gap:16px;padding:24px 0}
  .stories img{width:140px;height:170px;border-radius:16px;object-fit:cover}
  section.jcUsfl{display:flex;gap:16px;padding:8px 0}
  section.jcUsfl h2{width:100%;margin:0}
  .often{display:flex;gap:16px}
  .product-button{display:flex;gap:12px;align-items:center;border:0;background:#fff;box-shadow:0 0 12px rgba(0,0,0,.08);border-radius:16px;padding:8px 16px 8px 8px}
  .product-button img{width:60px;height:60px}
  .product-button .info{display:flex;flex-direction:column;align-items:flex-start}
  section.bhLQBw h2.eDzrvB{font-size:36px;margin:40px 0 24px}
  .cHrWVI{display:grid;grid-template-columns:repeat(4,1fr);gap:40px 32px}
  article.jwlleq{position:relative;display:flex;flex-direction:column;gap:12px;border-radius:16px;isolation:isolate}
  article.jwlleq .product-image img{width:100%;height:auto;aspect-ratio:1}
  article.jwlleq h3{margin:0;font-size:20px;font-weight:600}
  article.jwlleq h3 a{color:inherit;text-decoration:none}
  article.jwlleq p{margin:6px 0 0;font-size:14px;color:#5c6370;line-height:20px}
  .product-control-button{display:flex;justify-content:space-between;align-items:center}
  .hmKidb{font-weight:600;font-size:16px}
  button.cruqZd{border:0;background:#ffeee2;color:#d23a01;border-radius:999px;padding:8px 20px;font-weight:600}
  article.special{padding:16px;color:#fff}
  .special-bg{position:absolute;inset:0;z-index:-1;border-radius:16px;background:#1d1838}
  .special-bg.blue{background:#173bd6}
  article.special h3{color:#fff}
  article.special p{color:#d8d6ef}
  article.special .hmKidb{color:#fff}
  footer.site{padding:40px;background:#f6f6f6;color:#5c6370;font-size:14px}
  .modal{position:fixed;inset:0;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;z-index:1000}
  .modal .box{background:#fff;border-radius:20px;padding:32px;min-width:420px}
  .modal .add{border:0;background:#ff6900;color:#fff;border-radius:999px;padding:12px 24px;font-weight:600}
</style></head>
<body><div id="react-app"><div class="intTNf">
  <div class="gqwJYO"><a href="#">Live</a><a href="#">Для бизнеса</a><a href="#">О Додо</a><a href="#">Акции</a><a href="#">Додокоины</a><a href="#">Язык</a></div>
  <header class="bdqgCz"><div class="hHlOuq">
    <div class="left">
      <a class="kiRjFH" href="/" aria-label="Додо Пицца"><img class="image" src="/img/logo.svg" alt="Додо Пицца"><div><div class="ivUqKe">ДОДО ПИЦЦА</div><div class="ikMdq">1539 пиццерий в 28 странах</div></div></a>
      <div class="bhpQPy"><div class="kSNpJd">Москва</div><span class="knsuEL">Укажите адрес, чтобы меню было актуальным</span></div>
    </div>
    <div class="right"><button class="button clear">Войти</button></div>
  </div></header>
  <nav class="eGulCV"><div class="buQcBq"><ul class="links">${MENU.map((g) => `<li><a href="#${g.id}">${g.title}</a></li>`).join('')}</ul>
    <button class="button primary" data-testid="cart-button">Корзина | <span class="count">0</span></button></div></nav>
  <main class="kFjwPx">
    <section class="stories">${['Новинки', 'Акции', 'Комбо', 'Детям', 'Додокоины', 'Кофе'].map((t, i) => `<a href="#" class="story"><img src="/img/story/${i}.svg" alt="${t}"></a>`).join('')}</section>
    <section class="jcUsfl"><h2>Часто заказывают</h2><div class="often">${OFTEN.map(([n, p]) => `<button class="product-button" data-testid="product__button" data-name="${esc(n)}" data-price="${p}"><div class="dsyyJU"><img class="img" src="/img/p/${slug(n)}.svg" alt="${esc(n)}"></div><div class="info"><h3 class="product-name">${esc(n)}</h3><div class="hmKidb">от ${rub(p)}</div></div></button>`).join('')}</div></section>
${MENU.map((g) => `    <section id="${g.id}" class="bhLQBw"><h2 class="eDzrvB">${g.title}</h2><div class="cHrWVI">${g.items.map(card).join('')}
    </div></section>`).join('\n')}
  </main>
  <footer class="site">© Додо Пицца · 12+ · Москва</footer>
  <div id="portal"></div>
</div></div>
<script>
  // React-like: one delegated listener on the app root; the dialog is rendered inside the app.
  let cart = 0;
  const app = document.getElementById('react-app');
  app.addEventListener('click', (e) => {
    const pick = e.target.closest('[data-testid="product__button"], article.jwlleq picture, article.jwlleq h3 a');
    if (pick) {
      e.preventDefault();
      const b = pick.matches('[data-testid="product__button"]') ? pick : pick.closest('article').querySelector('[data-testid="product__button"]');
      window.__opened = (window.__opened || 0) + 1;
      document.getElementById('portal').innerHTML = '<div class="modal" role="dialog" aria-modal="true"><div class="box"><h2>' + b.dataset.name +
        '</h2><button class="add">Добавить в корзину за ' + b.dataset.price + ' ₽</button> <button class="close">Закрыть</button></div></div>';
      return;
    }
    if (e.target.closest('.modal .add')) { cart++; document.querySelector('[data-testid="cart-button"] .count').textContent = cart; document.getElementById('portal').innerHTML = ''; }
    if (e.target.closest('.modal .close')) document.getElementById('portal').innerHTML = '';
    if (e.target.closest('[data-testid="cart-button"]')) window.__cartOpened = (window.__cartOpened || 0) + 1;
  });
</script>
</body></html>`;
}

export const VIDEOS = [
  'Как мы снимали YouTube Recap 2026', 'Самые популярные видео недели', 'Новое в YouTube Shorts: ремиксы',
  'Создатели, которые изменили 2026 год', '10 лучших клипов осени', 'Прямой эфир: YouTube Festival',
  'Как запустить свой канал с нуля', 'Тренды: что смотрят в ноябре', 'За кадром: студия YouTube в Лос-Анджелесе',
  'Подкасты на YouTube: как начать', 'Музыкальные премьеры недели', 'Как работает рекомендация',
  'Лучшие обучающие каналы', 'Игровые стримы: итоги месяца', 'Документалки, которые стоит посмотреть', 'Год в видео: 2026',
];

const ytIcon = (d) => `<svg viewBox="0 0 24 24" width="24" height="24"><path d="${d}" fill="currentColor"/></svg>`;
const HOME = 'M4 10v11h6v-7h4v7h6V10l-8-7z', SUBS = 'M10 18v-6l5 3-5 3zm7-15H7v1h10V3zm3 3H4v1h16V6zm2 3H2v12h20V9z';

function masthead() {
  return `<div id="masthead-container"><ytd-masthead id="masthead">
    <div id="start"><button id="guide-button" aria-label="Guide">${ytIcon('M21 6H3V5h18v1zm0 5H3v1h18v-1zm0 6H3v1h18v-1z')}</button>
      <a id="logo" href="/yt/" title="YouTube Home"><svg width="90" height="20" viewBox="0 0 90 20"><rect width="28" height="20" rx="5" fill="#f00"/><path d="M11 6l7 4-7 4z" fill="#fff"/><text x="31" y="16" font-family="Arial" font-weight="bold" font-size="17" fill="#0f0f0f">YouTube</text></svg></a></div>
    <div id="center"><form id="search-form" role="search" action="/results"><input id="search" name="search_query" placeholder="Введите запрос"><button id="search-icon-legacy" aria-label="Поиск">${ytIcon('M20.87 20.17l-5.59-5.59A7 7 0 1 0 14.57 15.3l5.59 5.59.71-.72zM10 16a6 6 0 1 1 0-12 6 6 0 0 1 0 12z')}</button></form></div>
    <div id="end"><button class="ic">${ytIcon('M14 13h-3v3H9v-3H6v-2h3V8h2v3h3v2z')}</button><button class="ic">${ytIcon('M10 20h4c0 1.1-.9 2-2 2s-2-.9-2-2zm10-2.65V19H4v-1.65l2-1.88v-5.15C6 7.4 7.56 5.1 10 4.34v-.38c0-1.42 1.49-2.5 2.99-1.76.65.32 1.01 1.03 1.01 1.76v.39c2.44.75 4 3.06 4 5.98v5.15l2 1.87z')}</button><span class="avatar">D</span></div>
  </ytd-masthead></div>`;
}

function guide() {
  const items = [['Главная', HOME], ['Shorts', 'M10 14.65v-5.3L15 12l-5 2.65z'], ['Подписки', SUBS], ['Вы', 'M4 20h14v1H3V6h1v14z'], ['История', 'M14.97 16.95L10 13.87V7h2v5.76l4.03 2.49-1.06 1.7z'], ['Плейлисты', 'M22 7H2v1h20V7zm-9 5H2v-1h11v1z'], ['Смотреть позже', 'M14.97 16.95L10 13.87V7h2'], ['Понравившиеся', 'M18.77 11h-4.23l1.52-4.94'], ['Музыка', 'M12 4v9.38C11.27 12.54 10.2 12 9 12'], ['Фильмы', 'M22 4v12H2V4h20z'], ['Игры', 'M10 12H8v2H6v-2H4v-2h2V8h2v2h2v2z'], ['Новости', 'M11 11v6H7v-6h4z']];
  return `<tp-yt-app-drawer id="guide"><div id="guide-inner-content">${items.map(([t, d], i) => `<a class="guide-entry${i === 0 ? ' active' : ''}" href="/yt/">${ytIcon(d)}<span>${t}</span></a>`).join('')}</div></tp-yt-app-drawer>`;
}

const YT_STYLE = `<style>
  body{margin:0;font-family:Roboto,Arial,sans-serif;background:#fff;color:#0f0f0f}
  ytd-masthead,tp-yt-app-drawer,ytd-rich-grid-renderer,ytd-rich-item-renderer,yt-chip-cloud-chip-renderer,ytd-c4-tabbed-header-renderer{display:block}
  #masthead-container{position:fixed;top:0;left:0;right:0;height:56px;background:#fff;z-index:100}
  #masthead{display:flex;justify-content:space-between;align-items:center;height:56px;padding:0 16px}
  #start{display:flex;align-items:center;gap:16px;width:200px}
  #start button,.ic{border:0;background:none;width:40px;height:40px;border-radius:50%;color:#0f0f0f}
  #center{flex:0 1 640px}
  #search-form{display:flex;height:40px}
  #search{flex:1;border:1px solid #ccc;border-right:0;border-radius:40px 0 0 40px;padding:0 16px;font-size:16px}
  #search-icon-legacy{width:64px;border:1px solid #d3d3d3;background:#f8f8f8;border-radius:0 40px 40px 0}
  #end{display:flex;align-items:center;gap:8px}
  .avatar{width:32px;height:32px;border-radius:50%;background:#7b1fa2;color:#fff;display:inline-flex;align-items:center;justify-content:center}
  #guide{position:fixed;top:56px;left:0;bottom:0;width:240px;overflow:auto;background:#fff;padding:12px}
  .guide-entry{display:flex;align-items:center;gap:24px;height:40px;padding:0 12px;border-radius:10px;color:#0f0f0f;text-decoration:none;font-size:14px}
  .guide-entry.active{background:#f2f2f2;font-weight:500}
  #page-manager{margin:56px 0 0 240px;padding:0 24px}
  .banner{height:170px;border-radius:12px;background:linear-gradient(90deg,#ff0033,#ff7a00);margin-top:8px}
  ytd-c4-tabbed-header-renderer .row{display:flex;gap:24px;align-items:center;padding:16px 0}
  .ch-avatar{width:160px;height:160px;border-radius:50%;background:#ff0033;color:#fff;font-size:64px;display:flex;align-items:center;justify-content:center}
  .ch-name{font-size:36px;font-weight:700}
  .ch-meta{color:#606060;font-size:14px}
  .subscribe{border:0;background:#0f0f0f;color:#fff;border-radius:18px;padding:0 16px;height:36px;font-weight:500}
  .tabs{display:flex;gap:24px;border-bottom:1px solid #e5e5e5;font-weight:500;font-size:16px}
  .tabs a{padding:12px 0;color:#606060;text-decoration:none}.tabs a.on{color:#0f0f0f;border-bottom:2px solid #0f0f0f}
  #chips{display:flex;gap:12px;padding:16px 0}
  yt-chip-cloud-chip-renderer{height:32px;line-height:32px;padding:0 12px;border-radius:8px;background:#f2f2f2;font-size:14px;font-weight:500}
  yt-chip-cloud-chip-renderer.selected{background:#0f0f0f;color:#fff}
  #contents{display:grid;grid-template-columns:repeat(4,1fr);gap:40px 16px}
  #thumbnail{position:relative;display:block;border-radius:12px;overflow:hidden;aspect-ratio:16/9}
  #thumbnail img{width:100%;height:100%;object-fit:cover;display:block}
  .duration{position:absolute;right:8px;bottom:8px;background:rgba(0,0,0,.8);color:#fff;font-size:12px;font-weight:500;padding:1px 4px;border-radius:4px}
  #details{padding-top:12px}
  #video-title{font-size:16px;line-height:22px;font-weight:500;color:#0f0f0f;text-decoration:none;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  #metadata-line{font-size:14px;line-height:20px;color:#606060}
</style>`;

export function youtubeChannelPage() {
  const item = (t, i) => `<ytd-rich-item-renderer><a id="thumbnail" href="/yt/watch?v=${i}"><img src="/img/v/${i}.svg" alt=""><span class="duration">${(i % 9) + 3}:${String(10 + i * 7 % 50).padStart(2, '0')}</span></a>
    <div id="details"><a id="video-title" href="/yt/watch?v=${i}">${esc(t)}</a><div id="metadata-line"><span>${(i * 37 % 900) + 12} тыс. просмотров</span> · <span>${i + 1} дн. назад</span></div></div></ytd-rich-item-renderer>`;
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>YouTube - YouTube</title>${YT_STYLE}</head><body>
${masthead()}${guide()}
<div id="page-manager">
  <ytd-c4-tabbed-header-renderer><div class="banner"></div><div class="row"><div class="ch-avatar">▶</div><div><div class="ch-name">YouTube</div><div class="ch-meta">@YouTube · 46,5 млн подписчиков · 11 тыс. видео</div><p class="ch-meta">The official YouTube channel</p><button class="subscribe">Подписаться</button></div></div>
  <div class="tabs"><a href="#">Главная</a><a class="on" href="#">Видео</a><a href="#">Shorts</a><a href="#">Трансляции</a><a href="#">Плейлисты</a><a href="#">Сообщество</a></div></ytd-c4-tabbed-header-renderer>
  <div id="chips">${['Новые', 'Популярные', 'Старые'].map((c, i) => `<yt-chip-cloud-chip-renderer class="${i ? '' : 'selected'}">${c}</yt-chip-cloud-chip-renderer>`).join('')}</div>
  <ytd-rich-grid-renderer><div id="contents">${VIDEOS.map(item).join('')}</div></ytd-rich-grid-renderer>
</div></body></html>`;
}

export function youtubeHomeEmpty() {
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>YouTube</title>${YT_STYLE}</head><body>
${masthead()}${guide()}
<div id="page-manager"><div style="text-align:center;padding:120px 0;color:#0f0f0f"><div style="font-size:24px;font-weight:500">Try searching to get started</div>
<div class="ch-meta">Start watching videos to help us build a feed of videos you'll love.</div></div></div></body></html>`;
}

// dodopizza.ru/moscow as it was on 28.11.2026 (rendered DOM, scripts removed, stylesheets inlined,
// pictures replaced by placeholders of their size): the page the real beta5 run failed on.
let live = null;
export function dodoLivePage() {
  live ??= zlib.gunzipSync(fs.readFileSync(new URL('./dodo-live.html.gz', import.meta.url))).toString('utf8');
  return live;
}
function snapPicture(i, w, h) {
  const hue = (i * 47) % 360, r = Math.min(w, h) * 0.42;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="hsl(${hue},60%,92%)"/><circle cx="${w / 2}" cy="${h / 2}" r="${r}" fill="hsl(${hue},65%,55%)"/></svg>`;
}

// Serves the three pages on two host names (127.0.0.1: Dodo; localhost: YouTube), like two sites.
export async function serveSites() {
  const handler = (req, res) => {
    const u = new URL(req.url, 'http://x');
    const send = (type, body) => { res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
    if (u.pathname === '/img/logo.svg') return send('image/svg+xml', LOGO);
    let m = u.pathname.match(/^\/img\/p\/(\w+)\.svg$/);
    if (m) {
      const all = MENU.flatMap((g) => g.items.map((i) => i[0]));
      return send('image/svg+xml', pizzaSvg(all.find((n) => slug(n) === m[1]) || m[1]));
    }
    m = u.pathname.match(/^\/img\/story\/(\d+)\.svg$/);
    if (m) return send('image/svg+xml', thumbSvg(+m[1], 'Story ' + m[1]).replace('width="640" height="360"', 'width="280" height="340"'));
    m = u.pathname.match(/^\/img\/v\/(\d+)\.svg$/);
    if (m) return send('image/svg+xml', thumbSvg(+m[1], VIDEOS[+m[1]] || 'Video'));
    m = u.pathname.match(/^\/snap-img\/(\d+)-(\d+)x(\d+)\.svg$/);
    if (m) return send('image/svg+xml', snapPicture(+m[1], +m[2], +m[3]));
    if (u.pathname.startsWith('/live')) return send('text/html; charset=utf-8', dodoLivePage());
    if (u.pathname.startsWith('/yt-home')) return send('text/html; charset=utf-8', youtubeHomeEmpty());
    if (u.pathname.startsWith('/yt')) return send('text/html; charset=utf-8', youtubeChannelPage());
    return send('text/html; charset=utf-8', dodoPage());
  };
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  return {
    dodo: `http://127.0.0.1:${port}/moscow`,
    youtube: `http://localhost:${port}/yt/@YouTube/videos`,
    youtubeHome: `http://localhost:${port}/yt-home/`,
    dodoLive: `http://127.0.0.1:${port}/live/moscow`,
    close: () => server.close(),
  };
}
