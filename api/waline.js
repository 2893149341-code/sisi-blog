/**
 * Waline 服务端（挂在 sisi-blog 这个 Vercel 项目里）
 *
 * 为什么这么写：博客和评论服务共用一个项目，评论走 /waline-api/* 前缀，
 * 由 vercel.json 的 rewrites 把 /waline-api/comment?x=1 转成 /api/waline?wp=comment&x=1，
 * 这里再把 req.url 还原成 Waline 自己认得的 /comment?x=1。
 */
const Application = require('@waline/vercel');

let app;
try {
  app = Application({ plugins: [] });
} catch (err) {
  console.error('[waline] 初始化失败：', err && err.message);
  app = null;
}

module.exports = (req, res) => {
  if (!app) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        errno: 500,
        errmsg:
          'Waline 初始化失败，多半是环境变量没设：GITHUB_TOKEN / GITHUB_REPO / GITHUB_PATH / JWT_TOKEN',
      })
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
