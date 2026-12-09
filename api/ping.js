// 诊断用：返回函数里能看到的跟 waline 有关的环境变量（不泄露值）
module.exports = (req, res) => {
  const keys = Object.keys(process.env).sort();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(
    JSON.stringify({
      ok: true,
      node: process.version,
      vercelEnv: process.env.VERCEL_ENV || null,
      deploymentId: process.env.VERCEL_DEPLOYMENT_ID || null,
      hasGithubToken: !!process.env.GITHUB_TOKEN,
      githubRepo: process.env.GITHUB_REPO || null,
      githubPath: process.env.GITHUB_PATH || null,
      hasJwt: !!process.env.JWT_TOKEN,
      debugTest: process.env.DEBUG_TEST || null,
      matchedKeys: keys.filter((k) => /GITHUB|JWT|WALINE|DEBUG/.test(k)),
      totalKeys: keys.length,
    })
  );
};
