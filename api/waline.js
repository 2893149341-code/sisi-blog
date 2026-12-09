/**
 * Waline 服务端（挂在 sisi-blog 这个 Vercel 项目里）
 *
 * 为什么这么写：博客和评论服务共用一个项目，评论走 /waline-api/* 前缀，
 * 由 vercel.json 的 rewrites 把 /waline-api/comment?x=1 转成 /api/waline?wp=comment&x=1，
 * 这里再把 req.url 还原成 Waline 自己认得的 /comment?x=1。
 */
const Application = require('@waline/vercel');

let app;
let initError = null;
try {
  app = Application({ plugins: [] });
} catch (err) {
  initError = err;
  console.error('[waline] 初始化失败：', err && err.stack ? err.stack : err);
  app = null;
}

module.exports = (req, res) => {
  if (!app) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify(
        {
          errno: 500,
          errmsg: 'Waline 初始化失败',
          detail: initError ? String(initError.message || initError) : 'unknown',
          stack: initError && initError.stack ? String(initError.stack).split('\n').slice(0, 4) : null,
          env: {
            GITHUB_TOKEN: !!process.env.GITHUB_TOKEN,
            DEBUG_TEST: process.env.DEBUG_TEST || null,
            keys: Object.keys(process.env).filter((k) => /GITHUB|JWT|WALINE|DEBUG|VERCEL_ENV/.test(k)),
            GITHUB_REPO: process.env.GITHUB_REPO || null,
            GITHUB_PATH: process.env.GITHUB_PATH || null,
            JWT_TOKEN: !!process.env.JWT_TOKEN,
            NODE: process.version,
          },
        },
        null,
        2
      )
    );
    return;
  }

  // vercel.json 里把子路径塞进了 wp 查询参数
  const q = req.query || {};
  const wp = q.wp === undefined ? '' : String(q.wp);
  const rest = new URLSearchParams(q);
  rest.delete('wp');
  const qs = rest.toString();

  req.url = '/' + wp.replace(/^\/+/, '') + (qs ? '?' + qs : '');
  return app(req, res);
};
