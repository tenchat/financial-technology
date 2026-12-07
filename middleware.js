import { next } from '@vercel/functions';

// ============ 站点自定义配置 ============
const SITE_TITLE = '金融科技 · 期末复习站';
const SITE_SUBTITLE = '两步验证（2FA）访问保护';
const BRAND_MARK = '金';
const COOKIE_NAME = 'fintech_2fa_session';
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 天
// 自动开放日期（留空 '' 表示永久需要 2FA；也可通过 Vercel 环境变量 AUTH_UNLOCK_AFTER 覆盖）
// 格式示例：'2026-12-20'（过了当天即北京时间次日 00:00 自动开放）或 '2026-12-20 18:00'
const UNLOCK_AFTER = '';
const SESSION_KEY_DERIVE_CONTEXT = 'vercel-static-2fa-session-key-v1';
const THEME_COLOR = '#0066cc';
const THEME_DARK = '#004999';
const THEME_MID = '#2986e5';

const TOTP_STEP_SECONDS = 30;
const TOTP_WINDOW = 1; // 允许 ±30 秒时钟偏差
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const BLOCKED_PATHS = new Set([
  '/middleware.js',
  '/package.json',
  '/package-lock.json',
  '/vercel.json',
  '/.gitignore',
  '/.env',
  '/.env.local',
]);

function isBlockedPath(pathname) {
  const lower = pathname.toLowerCase();
  return BLOCKED_PATHS.has(lower) || lower.startsWith('/.env') || lower.startsWith('/.git');
}

function parseUnlockTimestamp(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const ts = Date.parse(`${value}T23:59:59.999+08:00`);
    return Number.isFinite(ts) ? ts : null;
  }

  const normalized = value.replace(' ', 'T');
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized);
  const ts = Date.parse(hasTz ? normalized : `${normalized}+08:00`);
  return Number.isFinite(ts) ? ts : null;
}

function isUnlockedByDate(rawDate, nowMs = Date.now()) {
  const unlockTs = parseUnlockTimestamp(rawDate);
  return unlockTs !== null && nowMs > unlockTs;
}

// ============ 基础编码与加密工具（纯 Web Crypto API） ============

function base32ToBytes(input) {
  const clean = String(input || '')
    .toUpperCase()
    .replace(/[\s\-=]+/g, '');
  if (!clean) return new Uint8Array(0);

  let bits = 0;
  let value = 0;
  const out = [];

  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) {
      throw new Error('Invalid Base32 character in TOTP_SECRET');
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacSign(algorithm, keyBytes, dataBytes) {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: algorithm },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, dataBytes);
  return new Uint8Array(sig);
}

// ============ 标准 RFC 6238 TOTP ============

async function generateTotp(secretBytes, counter) {
  const counterBytes = new Uint8Array(8);
  let value = counter;
  for (let i = 7; i >= 0; i--) {
    counterBytes[i] = value & 0xff;
    value = Math.floor(value / 256);
  }

  const hash = await hmacSign('SHA-1', secretBytes, counterBytes);
  const offset = hash[hash.length - 1] & 0x0f;
  const binary =
    ((hash[offset] & 0x7f) << 24) |
    ((hash[offset + 1] & 0xff) << 16) |
    ((hash[offset + 2] & 0xff) << 8) |
    (hash[offset + 3] & 0xff);

  return String(binary % 1_000_000).padStart(6, '0');
}

async function verifyTotp(code, secretBase32, nowMs = Date.now()) {
  const normalized = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return false;

  const secretBytes = base32ToBytes(secretBase32);
  if (secretBytes.length === 0) return false;

  const currentCounter = Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
  for (let delta = -TOTP_WINDOW; delta <= TOTP_WINDOW; delta++) {
    const expected = await generateTotp(secretBytes, currentCounter + delta);
    if (timingSafeEqual(normalized, expected)) {
      return true;
    }
  }
  return false;
}

// ============ 会话 Cookie 签发与校验 ============

async function getSessionKeyBytes(totpSecret, explicitSessionSecret) {
  const enc = new TextEncoder();
  if (explicitSessionSecret) {
    return enc.encode(explicitSessionSecret);
  }
  return hmacSign('SHA-256', enc.encode(totpSecret), enc.encode(SESSION_KEY_DERIVE_CONTEXT));
}

async function createSessionToken(
  totpSecret,
  explicitSessionSecret,
  nowSec = Math.floor(Date.now() / 1000)
) {
  const expiresAt = nowSec + SESSION_TTL_SECONDS;
  const payload = String(expiresAt);
  const keyBytes = await getSessionKeyBytes(totpSecret, explicitSessionSecret);
  const sig = await hmacSign('SHA-256', keyBytes, new TextEncoder().encode(payload));
  return `${payload}.${bytesToBase64Url(sig)}`;
}

async function verifySessionToken(
  token,
  totpSecret,
  explicitSessionSecret,
  nowSec = Math.floor(Date.now() / 1000)
) {
  if (!token || typeof token !== 'string') return false;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return false;

  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!/^\d+$/.test(payload) || !sig) return false;

  const expiresAt = Number(payload);
  if (!Number.isFinite(expiresAt) || expiresAt <= nowSec) return false;

  const keyBytes = await getSessionKeyBytes(totpSecret, explicitSessionSecret);
  const expectedSig = bytesToBase64Url(
    await hmacSign('SHA-256', keyBytes, new TextEncoder().encode(payload))
  );
  return timingSafeEqual(sig, expectedSig);
}

function getCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  const parts = header.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const k = part.slice(0, eqIdx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(eqIdx + 1).trim());
    }
  }
  return '';
}

function sanitizeRedirect(raw) {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//')) {
    return '/';
  }
  if (raw.startsWith('/_auth')) {
    return '/';
  }
  return raw;
}

function buildCookieHeader(value, maxAge, isHttps) {
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (isHttps) attrs.push('Secure');
  return attrs.join('; ');
}

// ============ 内置 2FA 登录页面（Apple Frost 风格） ============

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderAuthPage({ redirect = '/', error = '', configError = '' } = {}) {
  const safeRedirect = escapeHtml(sanitizeRedirect(redirect));
  const safeError = escapeHtml(error);
  const safeConfigError = escapeHtml(configError);
  const safeTitle = escapeHtml(SITE_TITLE);
  const safeSubtitle = escapeHtml(SITE_SUBTITLE);
  const safeMark = escapeHtml(BRAND_MARK);
  const ttlDays = Math.round(SESSION_TTL_SECONDS / 86400);

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>安全验证 · ${safeTitle}</title>
  <style>
    :root {
      --theme: ${THEME_COLOR};
      --theme-dark: ${THEME_DARK};
      --theme-mid: ${THEME_MID};
      --paper: #f5f5f7;
      --surface: rgba(255, 255, 255, 0.86);
      --ink: #1d1d1f;
      --ink-muted: #515154;
      --border: rgba(0, 0, 0, 0.08);
      --red: #c9182b;
      --red-light: #fff1f2;
      --red-border: #fcc8ce;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      height: 100%;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      background:
        radial-gradient(60% 420px at 15% 0%, rgba(0, 102, 204, 0.08), transparent 65%),
        radial-gradient(50% 360px at 85% 6%, rgba(90, 200, 250, 0.09), transparent 65%),
        var(--paper);
      color: var(--ink);
      -webkit-font-smoothing: antialiased;
    }
    body {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .card {
      width: 100%;
      max-width: 408px;
      background: var(--surface);
      backdrop-filter: saturate(180%) blur(20px);
      -webkit-backdrop-filter: saturate(180%) blur(20px);
      border: 1px solid var(--border);
      border-radius: 22px;
      padding: 32px 28px 28px;
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.06), 0 0 1px rgba(0, 0, 0, 0.08);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 24px;
    }
    .brand-mark {
      width: 44px;
      height: 44px;
      border-radius: 12px;
      background: linear-gradient(135deg, var(--theme), var(--theme-mid));
      color: #fff;
      font-size: 20px;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      box-shadow: 0 4px 12px rgba(0, 102, 204, 0.25);
    }
    .brand h1 { font-size: 18px; font-weight: 700; color: var(--ink); letter-spacing: -0.02em; line-height: 1.3; }
    .brand p { font-size: 13px; color: var(--ink-muted); margin-top: 2px; }
    label { display: block; font-size: 13px; font-weight: 600; color: var(--ink); margin-bottom: 8px; }
    .code-input {
      width: 100%;
      height: 54px;
      border: 1.5px solid rgba(0, 0, 0, 0.12);
      border-radius: 14px;
      padding: 0 14px;
      font-size: 24px;
      font-weight: 600;
      letter-spacing: 8px;
      text-align: center;
      color: var(--theme-dark);
      background: rgba(245, 245, 247, 0.8);
      outline: none;
      transition: border-color .15s, box-shadow .15s, background .15s;
    }
    .code-input:focus {
      border-color: var(--theme);
      background: #fff;
      box-shadow: 0 0 0 3px rgba(0, 102, 204, 0.14);
    }
    .btn {
      margin-top: 16px;
      width: 100%;
      height: 46px;
      border: none;
      border-radius: 999px;
      background: var(--theme);
      color: #fff;
      font-size: 15px;
      font-weight: 600;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(0, 102, 204, 0.24);
      transition: background .15s, opacity .15s;
    }
    .btn:hover { background: var(--theme-dark); }
    .btn:disabled { opacity: 0.65; cursor: not-allowed; }
    .msg {
      margin-top: 14px;
      padding: 10px 12px;
      border-radius: 12px;
      font-size: 13px;
      line-height: 1.5;
      background: var(--red-light);
      border: 1px solid var(--red-border);
      color: var(--red);
      display: none;
    }
    .msg.show { display: block; }
    .hint {
      margin-top: 18px;
      font-size: 12px;
      color: var(--ink-muted);
      text-align: center;
      line-height: 1.6;
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="brand">
      <div class="brand-mark">${safeMark}</div>
      <div>
        <h1>${safeTitle}</h1>
        <p>${safeSubtitle}</p>
      </div>
    </div>

    ${
      safeConfigError
        ? `<div class="msg show">${safeConfigError}</div>`
        : `<form id="authForm" method="POST" action="/_auth/verify" autocomplete="off">
      <input type="hidden" name="redirect" value="${safeRedirect}">
      <label for="code">请输入验证器中的 6 位动态码</label>
      <input
        id="code"
        name="code"
        class="code-input"
        type="text"
        inputmode="numeric"
        pattern="[0-9]{6}"
        maxlength="6"
        placeholder="000000"
        autocomplete="one-time-code"
        autofocus
        required
      >
      <button id="submitBtn" class="btn" type="submit">验证并进入</button>
      <div id="errBox" class="msg${safeError ? ' show' : ''}">${safeError}</div>
      <p class="hint">验证通过后，本设备将保持登录状态 ${ttlDays} 天。</p>
    </form>`
    }
  </main>
  <script>
    (function () {
      var form = document.getElementById('authForm');
      if (!form) return;
      var input = document.getElementById('code');
      var btn = document.getElementById('submitBtn');
      var errBox = document.getElementById('errBox');
      var redirect = form.querySelector('input[name="redirect"]').value || '/';
      var verifying = false;

      function showErr(text) {
        errBox.textContent = text;
        errBox.classList.add('show');
      }

      async function doVerify() {
        if (verifying) return;
        var code = (input.value || '').replace(/\\D/g, '').slice(0, 6);
        input.value = code;
        if (code.length !== 6) {
          showErr('请输入完整的 6 位数字动态码');
          input.focus();
          return;
        }
        verifying = true;
        btn.disabled = true;
        btn.textContent = '验证中...';
        errBox.classList.remove('show');
        try {
          var res = await fetch('/_auth/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ code: code, redirect: redirect }),
            credentials: 'same-origin'
          });
          var data = await res.json().catch(function () { return {}; });
          if (res.ok && data.ok) {
            window.location.replace(data.redirect || '/');
            return;
          }
          showErr(data.error || '动态码错误或已过期，请重试');
          input.value = '';
          input.focus();
        } catch (e) {
          showErr('网络异常，请稍后重试');
        } finally {
          verifying = false;
          btn.disabled = false;
          btn.textContent = '验证并进入';
        }
      }

      input.addEventListener('input', function () {
        var cleaned = input.value.replace(/\\D/g, '').slice(0, 6);
        if (input.value !== cleaned) input.value = cleaned;
        if (cleaned.length === 6) doVerify();
      });

      form.addEventListener('submit', function (e) {
        e.preventDefault();
        doVerify();
      });
    })();
  </script>
</body>
</html>`;
}

// ============ Middleware 主入口 ============

export default async function middleware(request) {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const isHttps =
    url.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';

  if (isBlockedPath(pathname)) {
    return new Response('Not Found', { status: 404 });
  }

  // 超过自动开放日期后直接放行（无需 2FA）
  const unlockAfter = (process.env.AUTH_UNLOCK_AFTER || UNLOCK_AFTER || '').trim();
  if (isUnlockedByDate(unlockAfter)) {
    if (pathname === '/_auth' || pathname === '/_auth/logout') {
      return new Response(null, {
        status: 302,
        headers: { Location: '/', 'Cache-Control': 'no-store' },
      });
    }
    return next();
  }

  const totpSecret = (process.env.TOTP_SECRET || '').trim();
  const explicitSessionSecret = (process.env.SESSION_SECRET || '').trim();

  if (pathname === '/_auth/logout') {
    return new Response(null, {
      status: 302,
      headers: {
        Location: '/_auth',
        'Set-Cookie': buildCookieHeader('', 0, isHttps),
        'Cache-Control': 'no-store',
      },
    });
  }

  if (!totpSecret) {
    return new Response(
      renderAuthPage({
        configError:
          '服务端尚未配置 TOTP_SECRET 环境变量。请在 Vercel 项目 Settings → Environment Variables 中添加 TOTP_SECRET 并重新部署。',
      }),
      {
        status: 503,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex, nofollow',
        },
      }
    );
  }

  if (pathname === '/_auth/verify' && request.method === 'POST') {
    let code = '';
    let redirect = '/';
    const contentType = request.headers.get('content-type') || '';
    const wantsJson = (request.headers.get('accept') || '').includes('application/json');

    try {
      if (contentType.includes('application/json')) {
        const body = await request.json();
        code = body?.code || '';
        redirect = sanitizeRedirect(body?.redirect || '/');
      } else {
        const form = await request.formData();
        code = form.get('code') || '';
        redirect = sanitizeRedirect(form.get('redirect') || '/');
      }
    } catch {
      return new Response(JSON.stringify({ ok: false, error: '请求格式错误' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }

    let valid = false;
    try {
      valid = await verifyTotp(code, totpSecret);
    } catch {
      return new Response(
        JSON.stringify({ ok: false, error: '服务端 TOTP_SECRET 格式无效（需为 Base32 编码）' }),
        {
          status: 500,
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        }
      );
    }

    if (!valid) {
      if (wantsJson) {
        return new Response(JSON.stringify({ ok: false, error: '动态码错误或已过期，请重试' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        });
      }
      return new Response(renderAuthPage({ redirect, error: '动态码错误或已过期，请重试' }), {
        status: 401,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }

    const token = await createSessionToken(totpSecret, explicitSessionSecret);
    const cookieHeader = buildCookieHeader(token, SESSION_TTL_SECONDS, isHttps);

    if (wantsJson) {
      return new Response(JSON.stringify({ ok: true, redirect }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Set-Cookie': cookieHeader,
          'Cache-Control': 'no-store',
        },
      });
    }
    return new Response(null, {
      status: 302,
      headers: {
        Location: redirect,
        'Set-Cookie': cookieHeader,
        'Cache-Control': 'no-store',
      },
    });
  }

  const sessionToken = getCookie(request, COOKIE_NAME);
  if (sessionToken) {
    const ok = await verifySessionToken(sessionToken, totpSecret, explicitSessionSecret);
    if (ok) {
      if (pathname === '/_auth') {
        const target = sanitizeRedirect(url.searchParams.get('redirect') || '/');
        return new Response(null, {
          status: 302,
          headers: { Location: target, 'Cache-Control': 'no-store' },
        });
      }
      return next();
    }
  }

  const targetRedirect =
    pathname === '/_auth'
      ? sanitizeRedirect(url.searchParams.get('redirect') || '/')
      : sanitizeRedirect(pathname + url.search);

  return new Response(renderAuthPage({ redirect: targetRedirect }), {
    status: 401,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

export const config = {
  matcher: ['/', '/:path*'],
};
