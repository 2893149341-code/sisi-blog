# Waline 评论服务端（本目录单独部署到 Vercel）

主站是静态站，这个是**另一个** Vercel 项目，只负责存评论。

## 部署（全在浏览器点）

1. https://vercel.com/new → 选 `2893149341-code/sisi-blog` → Import
2. **Root Directory 填 `waline`**（关键！不填会拿整个博客当服务端构建）
3. Framework Preset 选 **Other**，Build / Output 留空
4. 加 4 条 Environment Variables（环境选 Production + Preview）：

| Name | Value |
|---|---|
| `GITHUB_TOKEN` | github.com/settings/tokens 生成，勾 `repo` |
| `GITHUB_REPO` | `2893149341-code/sisi-blog` |
| `GITHUB_PATH` | `comment-data` |
| `JWT_TOKEN` | 随便一串长随机字符，例如 `sisi-2026-x7Kq9pLm3Rt`，用于登录态签名 |

5. 点 **Deploy**
6. 打开部署地址，看到 Waline 欢迎页 = 成功

## 排错：页面显示 "This page is unavailable / FUNCTION_INVOCATION_FAILED"

几乎都是**环境变量没生效**。服务端启动时会校验存储配置，缺了就直接抛错：

```
Error: No valid storage found. Please check your environment variables.
```

依次检查：

1. 项目 → **Settings → Environment Variables**，确认 4 条都在、名字全大写、值没有首尾空格、勾选的环境包含 **Production**
2. **改完必须 Redeploy**：Deployments → 最新那条右侧 `⋯` → **Redeploy**（只改变量不会自动重部署）
3. 项目 → Settings → **General → Root Directory** 是否为 `waline`
4. 还不行就看 Deployments → 点进去 → **Logs / Runtime Logs**，把报错原文发我

## 访客怎么用

- 不登录也能评论：填个昵称就行
- 想登录：评论区右上角「登录 / 注册」，邮箱 + 密码；邮箱填 QQ 邮箱自动显示 QQ 头像
- 站长后台：`https://你的地址/ui/register` 注册第一个账号即为管理员