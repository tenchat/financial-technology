// 章节清单：id 必须唯一，file 为相对于 index.html 的路径。
const units = [
  {
    id: '0',
    badge: '考前总纲',
    title: '考情总览与备考攻略',
    file: 'unit/0-exam.html',
    icon: '🎯',
    stars: '★★★★★ 考前必读',
    core: true,
    desc: '闭卷100分题型分值（15+30+30+25）、高频辨析默写表、全书星级权重、Top 10避坑清单、答题模板与纪要原文。'
  },
  {
    id: '1',
    badge: '核心重点',
    title: '第1讲 金融科技导论',
    file: 'unit/1.html',
    icon: '01',
    stars: '★★★★★ 核心重点',
    core: true,
    desc: '金融科技内涵与核心价值、科技金融辨析、ABCD四大技术定位、1.0–4.0演进与六大理论基础。'
  },
  {
    id: '2',
    badge: '核心重点',
    title: '第2讲 核心技术：大数据',
    file: 'unit/2.html',
    icon: '02',
    stars: '★★★★★ 核心重点',
    core: true,
    desc: '大数据定义与5V特征（PB起）、三类数据、分布式系统CAP不可能三角、数据可视化与京东供应链案例。'
  },
  {
    id: '3',
    badge: '核心重点',
    title: '第3讲 核心技术：云计算',
    file: 'unit/3.html',
    icon: '03',
    stars: '★★★★★ 核心重点',
    core: true,
    desc: '云计算五大原理、IaaS/PaaS/SaaS与五大部署模式、金融云案例及“东数西算”非科技部定义辨析。'
  },
  {
    id: '4',
    badge: '核心重点',
    title: '第4讲 核心技术：人工智能',
    file: 'unit/4.html',
    icon: '04',
    stars: '★★★★★ 核心重点',
    core: true,
    desc: 'ANI/AGI/ASI三级分类、1950年代多峰多谷史、五大关键技术、机器学习分类、神经网络三层结构与前沿趋势。'
  },
  {
    id: '5',
    badge: '核心重点',
    title: '第5讲 核心技术：区块链',
    file: 'unit/5.html',
    icon: '05',
    stars: '★★★★★ 核心重点',
    core: true,
    desc: '去中心化数字账本、四大特性与四大核心技术、四类链对比、智能合约防跑路与比特币/数字资产。'
  },
  {
    id: '6',
    badge: '特色应用',
    title: '第6讲 金融科技的现实应用',
    file: 'unit/6.html',
    icon: '06',
    stars: '★★★★ 特色应用重点',
    core: false,
    desc: '数字货币与数字人民币（1.0/2.0、双层运营、可控匿名）、DeFi与三难困境、财富科技（智能投顾）。'
  },
  {
    id: '7',
    badge: '伦理监管',
    title: '第7讲 金融科技伦理与监管',
    file: 'unit/7.html',
    icon: '07',
    stars: '★★★ 伦理监管融合',
    core: false,
    desc: '技术双刃剑观、AI幻觉/算法黑箱/算法歧视/网络安全/隐私五大风险、监管沙盒与监管科技RegTech。'
  },
  {
    id: 'mindmap',
    badge: '全景导图',
    title: 'XMind 4 级全书知识思维导图',
    file: 'unit/mindmap.html',
    icon: '🗺️',
    stars: '★★★★★ 冲刺速记',
    core: true,
    desc: '全书7讲4级原子化交互思维导图，支持左右导图/逻辑图切换、单章专注、背诵遮罩与关键词检索。'
  },
  {
    id: 'materials',
    badge: '印刷套件',
    title: '模拟卷与打印资料中心',
    file: 'unit/materials.html',
    icon: '📄',
    stars: '★★★★★ 21份PDF直览',
    core: true,
    desc: '汇总14份LaTeX印刷级复习PDF（讲义/66题练习/5套仿真模拟卷与答案/速查卡/计划）及7讲官方原课件，支持页内预览与下载。'
  }
];

const STORAGE_KEY = 'fintech_review_progress_v1';
const sidebar = document.querySelector('#sidebar');
const nav = document.querySelector('#navList');
const welcome = document.querySelector('#welcome');
const wrap = document.querySelector('#frameWrap');
const frame = document.querySelector('#frame');
const mobile = document.querySelector('#mobileToggle');
const collapse = document.querySelector('#collapse');
const chapterGrid = document.querySelector('#chapterGrid');
const progressText = document.querySelector('#progressText');
const progressFill = document.querySelector('#progressFill');

function getReviewed() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

function setReviewedMap(map) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

function updateProgressUI() {
  const reviewed = getReviewed();
  const doneCount = units.filter(u => reviewed[u.id]).length;
  if (progressText) progressText.textContent = `${doneCount}/${units.length}`;
  if (progressFill) progressFill.style.width = `${units.length ? Math.round((doneCount / units.length) * 100) : 0}%`;

  nav.querySelectorAll('[data-id]').forEach(btn => {
    btn.classList.toggle('reviewed', !!reviewed[btn.dataset.id]);
  });
  chapterGrid.querySelectorAll('[data-card-id]').forEach(card => {
    const isDone = !!reviewed[card.dataset.cardId];
    card.classList.toggle('reviewed', isDone);
    const status = card.querySelector('.status-tag');
    if (status) status.textContent = isDone ? '✓ 已复习' : '进入学习 →';
  });
}

function buildNav() {
  nav.innerHTML = '';

  const homeBtn = document.createElement('button');
  homeBtn.type = 'button';
  homeBtn.className = 'nav-item';
  homeBtn.dataset.home = 'true';
  homeBtn.innerHTML = `
    <span class="nav-icon">🏠</span>
    <span class="nav-text-wrap">
      <span class="nav-text">总览主页</span>
    </span>
  `;
  homeBtn.addEventListener('click', () => selectUnit(null, true));
  nav.appendChild(homeBtn);

  units.forEach(u => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'nav-item';
    b.dataset.id = u.id;
    b.title = `${u.title}（${u.stars}）`;
    b.innerHTML = `
      <span class="nav-icon">${u.icon}</span>
      <span class="nav-text-wrap">
        <span class="nav-text">${u.title}</span>
        <span class="nav-stars ${u.core ? 'core' : ''}">${u.stars}</span>
      </span>
      <span class="nav-done-dot" title="已复习">✓</span>
    `;
    b.addEventListener('click', () => selectUnit(u.id, true));
    nav.appendChild(b);
  });
}

function buildWelcomeCards() {
  chapterGrid.innerHTML = '';
  units.forEach(u => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `chapter-card ${u.core ? 'is-core' : ''}`;
    card.dataset.cardId = u.id;
    card.innerHTML = `
      <div class="chapter-card-top">
        <span class="ch-badge">${u.badge}</span>
        <span class="ch-stars ${u.stars.startsWith('★★★★★') ? 'five' : ''}">${u.stars}</span>
      </div>
      <h4>${u.title}</h4>
      <p>${u.desc}</p>
      <div class="chapter-card-foot">
        <span class="status-tag">进入学习 →</span>
      </div>
    `;
    card.addEventListener('click', () => selectUnit(u.id, true));
    chapterGrid.appendChild(card);
  });
}

function selectUnit(id, push = false) {
  const unit = units.find(u => u.id === id);
  welcome.style.display = unit ? 'none' : 'block';
  wrap.classList.toggle('active', !!unit);

  nav.querySelectorAll('.nav-item').forEach(b => {
    if (b.dataset.home) {
      b.classList.toggle('active', !unit);
    } else {
      b.classList.toggle('active', !!unit && b.dataset.id === unit.id);
    }
  });

  if (unit) {
    if (frame.getAttribute('src') !== unit.file) {
      frame.src = unit.file;
    }
    frame.title = unit.title;
  }

  if (push) {
    try {
      const url = new URL(location.href);
      unit ? url.searchParams.set('unit', unit.id) : url.searchParams.delete('unit');
      history.pushState(null, '', url);
    } catch {}
  }

  sidebar.classList.remove('open');
  mobile.setAttribute('aria-expanded', 'false');
}

document.querySelectorAll('[data-jump]').forEach(btn => {
  btn.addEventListener('click', () => selectUnit(btn.dataset.jump, true));
});

mobile.addEventListener('click', () => {
  const open = sidebar.classList.toggle('open');
  mobile.setAttribute('aria-expanded', String(open));
});

collapse.addEventListener('click', () => {
  const closed = sidebar.classList.toggle('collapsed');
  collapse.setAttribute('aria-expanded', String(!closed));
  try {
    localStorage.setItem('studySidebarCollapsed', String(closed));
  } catch {}
});

try {
  if (localStorage.getItem('studySidebarCollapsed') === 'true') {
    sidebar.classList.add('collapsed');
  }
} catch {}
collapse.setAttribute('aria-expanded', String(!sidebar.classList.contains('collapsed')));

window.addEventListener('message', e => {
  if (e.data && e.data.type === 'strategy-review-toggle') {
    const map = getReviewed();
    map[e.data.unitId] = !!e.data.reviewed;
    setReviewedMap(map);
    updateProgressUI();
  } else if (e.data && e.data.type === 'strategy-jump') {
    selectUnit(e.data.unitId, true);
  }
});

window.addEventListener('storage', e => {
  if (e.key === STORAGE_KEY) updateProgressUI();
});

window.addEventListener('popstate', () => {
  selectUnit(new URLSearchParams(location.search).get('unit'), false);
});

buildNav();
buildWelcomeCards();
updateProgressUI();
selectUnit(new URLSearchParams(location.search).get('unit'), false);
