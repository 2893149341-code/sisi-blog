/**
 * 极简评论服务（零依赖，挂在 sisi-blog 这个 Vercel 项目里）
 *
 * 存储：GitHub 仓库里一个 JSON 文件（默认 sisi-comments/comments.json），
 * 靠 GITHUB_TOKEN 提交，不需要任何数据库。
 *
 * 为什么不用 Waline：Waline 1.42+ 的依赖链里有 ESM-only 的 @mdit/*，
 * 而 Vercel 的函数用字节码启动器跑 CJS，require(ESM) 直接崩，改不动。
 * 这个实现只用 Node 内置模块，稳。
 */
const crypto = require('crypto');

const API = 'https://api.github.com';
const REPO = process.env.GITHUB_REPO || '2893149341-code/sisi-comments';
const FILE = process.env.GITHUB_PATH || 'comments.json';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const TOKEN = process.env.GITHUB_TOKEN || '';

const MAX_NICK = 20;
const MAX_TEXT = 600;
const MIN_GAP_MS = 8000; // 同一 IP 最快 8 秒一条
const MAX_PER_HOUR = 40;

// 内存缓存：冷启动读一次，写入后同步更新
let cache = { list: null, sha: null, ts: 0 };
const CACHE_MS = 30 * 1000;

// 简易限流
const lastPost = new Map();
const hourCount = new Map();

const md5 = (s) => crypto.createHash('md5').update(String(s)).digest('hex');

// 统一页面路径：前后斜杠都归一，避免 /a/b/ 和 a/b 被当成两篇文章
function normPath(p) {
  const s = String(p == null ? '' : p).split('?')[0].split('#')[0];
  const t = s.replace(/^\/+/, '').replace(/\/+$/, '');
  return '/' + t;
}

function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

function clean(s, max) {
  return String(s == null ? '' : s)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .trim()
    .slice(0, max);
}

async function gh(path, init) {
  const r = await fetch(API + path, {
    ...init,
    headers: {
      Authorization: 'Bearer ' + TOKEN,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'sisi-blog-comments',
      ...(init && init.headers ? init.headers : {}),
    },
  });
  const text = await r.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch (e) {
    body = { raw: text };
  }
  return { status: r.status, body };
}

async function load(force) {
  if (!force && cache.list && Date.now() - cache.ts < CACHE_MS) return cache;
  if (!TOKEN) {
    cache = { list: [], sha: null, ts: Date.now() };
    return cache;
  }
  const r = await gh(`/repos/${REPO}/contents/${FILE}?ref=${BRANCH}`);
  if (r.status === 200) {
    const content = Buffer.from(r.body.content || '', 'base64').toString('utf8');
    let list = [];
    try {
      list = JSON.parse(content);
    } catch (e) {
      list = [];
    }
    cache = { list: Array.isArray(list) ? list : [], sha: r.body.sha, ts: Date.now() };
  } else if (r.status === 404) {
    cache = { list: [], sha: null, ts: Date.now() };
  } else {
    throw new Error(`读取评论仓库失败 HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  }
  return cache;
}

async function save(list, sha) {
  const content = Buffer.from(JSON.stringify(list, null, 2), 'utf8').toString('base64');
  const body = {
    message: `comment: ${list.length} 条`,
    content,
    branch: BRANCH,
    ...(sha ? { sha } : {}),
  };
  const r = await gh(`/repos/${REPO}/contents/${FILE}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (r.status !== 200 && r.status !== 201) {
    throw new Error(`写入评论仓库失败 HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  }
  cache = { list, sha: r.body.content && r.body.content.sha, ts: Date.now() };
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }

  const url = new URL(req.url, 'http://localhost');
  const pagePath = normPath(clean(url.searchParams.get('path') || '/', 200));

  try {
    if (req.method === 'GET') {
      const c = await load(false);
      const list = c.list
        .filter((x) => normPath(x.path) === pagePath)
        .map((x) => ({
          id: x.id,
          nick: x.nick,
          text: x.text,
          at: x.at,
          avatar: x.mail ? `https://cravatar.cn/avatar/${md5(x.mail)}?d=mp&s=64` : '',
        }));
      return json(res, 200, { ok: true, total: list.length, list });
    }

    if (req.method === 'POST') {
      if (!TOKEN) return json(res, 500, { ok: false, msg: '服务端没配 GITHUB_TOKEN' });

      let raw = '';
      await new Promise((resolve, reject) => {
        req.on('data', (c) => {
          raw += c;
          if (raw.length > 20000) reject(new Error('内容太长'));
        });
        req.on('end', resolve);
        req.on('error', reject);
      });

      let body = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch (e) {
        return json(res, 400, { ok: false, msg: '请求格式不对' });
      }

      // 蜜罐：机器人会填
      if (body.honey) return json(res, 200, { ok: true, total: 0, list: [] });

      const nick = clean(body.nick, MAX_NICK);
      const mail = clean(body.mail, 60);
      const text = clean(body.text, MAX_TEXT);
      const postPath = normPath(clean(body.path || pagePath, 200));

      if (!nick) return json(res, 400, { ok: false, msg: '昵称不能为空' });
      if (!text) return json(res, 400, { ok: false, msg: '内容不能为空' });
      if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
        return json(res, 400, { ok: false, msg: '邮箱格式不对' });
      }

      const ip = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || 'unknown')
        .split(',')[0]
        .trim();
      const now = Date.now();
      const last = lastPost.get(ip) || 0;
      if (now - last < MIN_GAP_MS) {
        return json(res, 429, { ok: false, msg: '发得太快啦，喘口气再发～' });
      }
      const hc = (hourCount.get(ip) || 0) + 1;
      if (hc > MAX_PER_HOUR) return json(res, 429, { ok: false, msg: '一小时内发太多条了' });
      lastPost.set(ip, now);
      hourCount.set(ip, hc);

      const c = await load(false);
      const item = {
        id: crypto.randomBytes(6).toString('hex'),
        path: postPath,
        nick,
        mail,
        text,
        at: new Date().toISOString(),
      };
      const list = c.list.concat(item);
      await save(list, c.sha);

      return json(res, 200, {
        ok: true,
        total: list.filter((x) => normPath(x.path) === postPath).length,
        comment: {
          id: item.id,
          nick: item.nick,
          text: item.text,
          at: item.at,
          avatar: item.mail ? `https://cravatar.cn/avatar/${md5(item.mail)}?d=mp&s=64` : '',
        },
      });
    }

    return json(res, 405, { ok: false, msg: '不支持的方法' });
  } catch (err) {
    console.error('[comments]', err && err.stack ? err.stack : err);
    return json(res, 500, { ok: false, msg: String((err && err.message) || err).slice(0, 300) });
  }
};
