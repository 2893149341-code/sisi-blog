# Waline 评论服务端（本目录单独部署到 Vercel）

主站是静态站，这个是**另一个** Vercel 项目，只负责存评论。

## 一步步来（全在浏览器点）

1. 打开 https://vercel.com/new ，选 `2893149341-code/sisi-blog` 这个仓库 → Import
2. **Root Directory** 填 `waline`（关键！不填会把整个博客当服务端构建）
3. Framework Preset 选 **Other**，其余不用改
4. 展开 **Environment Variables**，加这三条：

| Name | Value |
|---|---|
| `GITHUB_TOKEN` | 在 https://github.com/settings/tokens 生成一个勾了 `repo` 的经典令牌 |
| `GITHUB_REPO` | `2893149341-code/sisi-blog` |
| `GITHUB_PATH` | `comment-data` |

5. 点 **Deploy**，等 1 分钟，得到形如 `https://sisi-waline-xxxx.vercel.app` 的地址
6. 打开那个地址，会看到 Waline 的欢迎页 —— 说明服务端活了
7. 回管理台「站点信息」把评论服务地址填进去（或者告诉 AI，我来填），再点「发布上线」

## 访客怎么评论

不用注册、不用登录 GitHub：填个昵称 + 邮箱 + 内容就能发。
邮箱填 QQ 邮箱（`123456@qq.com`）会自动显示 QQ 头像。
你（站长）第一次用同一个地址注册管理员账号，就能在后台删评论。

## 为什么不用 LeanCloud

LeanCloud 国际版注册卡在验证码/邮箱验证；本方案把评论以 CSV 存进你自己的 GitHub 仓库，
零额外注册、零数据库费用，代价是每次发评论会往仓库写一个 commit。