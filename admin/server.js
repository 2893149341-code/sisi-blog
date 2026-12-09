/*
 * 尸尸大王的小站 · 站长管理台
 * 纯 Node（零依赖），只在本机 127.0.0.1 提供服务
 * 功能：改站点信息 / 换头像 / 写文章 / 一键发布到 GitHub → Vercel 自动重建
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawnSync, spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const CFG = path.join(ROOT, '_config.yml');
const BCFG = path.join(ROOT, '_config.butterfly.yml');
const POSTS = path.join(ROOT, 'source', '_posts');
const IMGDIR = path.join(ROOT, 'source', 'img');
const PAT_FILE = path.join(ROOT, '.admin_pat');
const HOME = process.env.USERPROFILE || '';
const GIT = path.join(HOME, 'Tools', 'PortableGit', 'cmd', 'git.exe');
const PROXY = 'http://127.0.0.1:10808';
const PORT = 4771;

const ENV = Object.assign({}, process.env, {
  PATH: [
    path.join(HOME, 'Tools', 'nodejs'),
    path.join(HOME, 'Tools', 'PortableGit', 'cmd'),
    process.env.PATH || ''
  ].join(path.delimiter)
});

/* ---------------- 基础工具 ---------------- */
const read = p => fs.readFileSync(p, 'utf8');
const write = (p, s) => fs.writeFileSync(p, s, 'utf8');
const run = (cmd, args, opts = {}) =>
  spawnSync(cmd, args, Object.assign({ encoding: 'utf8', env: ENV, cwd: ROOT, timeout: 180000 }, opts));

function yamlLine(text, key) {
  const m = text.match(new RegExp('^' + key + ':[ \\t]*(.*)$', 'm'));
  return m ? m[1].trim() : '';
}
function setYamlLine(text, key, value) {
  const re = new RegExp('^' + key + ':[ \\t]*.*$', 'm');
  if (!re.test(text)) return text + '\n' + key + ': ' + value + '\n';
  return text.replace(re, key + ': ' + value);
}
const yamlEscape = v => String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').trim();

/* 副标题台词（butterfly 的 sub: 列表）——按行替换，保留所有注释 */
function getTyping(text) {
  const lines = text.split(/\r?\n/);
  const i = lines.findIndex(l => /^\s{0,4}sub:\s*$/.test(l));
  if (i < 0) return [];
  const out = [];
  for (let j = i + 1; j < lines.length; j++) {
    const l = lines[j];
    if (/^\s{4}-\s+/.test(l)) out.push(l.replace(/^\s{4}-\s+/, ''));
    else if (l.trim() === '') continue;
    else break;
  }
  return out;
}
function setTyping(text, items) {
  const lines = text.split(/\r?\n/);
  const i = lines.findIndex(l => /^\s{0,4}sub:\s*$/.test(l));
  if (i < 0) return text;
  let end = i + 1;
  for (; end < lines.length; end++) {
    const l = lines[end];
    if (/^\s{4}-\s+/.test(l) || l.trim() === '') continue;
    break;
  }
  const block = items.filter(s => String(s).trim() !== '').map(s => '    - ' + String(s).trim());
  lines.splice(i + 1, end - (i + 1), ...block, '');
  return lines.join('\n');
}

/* ---------------- 文章 ---------------- */
function parseFront(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { fm: {}, body: raw };
  const fm = {};
  let curKey = null;
  m[1].split(/\r?\n/).forEach(line => {
    const kv = line.match(/^([A-Za-z_]+):\s*(.*)$/);
    if (kv) {
      curKey = kv[1];
      fm[curKey] = kv[2] === '' ? [] : kv[2].replace(/^["']|["']$/g, '');
    } else if (curKey && /^\s+-\s+/.test(line)) {
      if (!Array.isArray(fm[curKey])) fm[curKey] = [];
      fm[curKey].push(line.replace(/^\s+-\s+/, ''));
    }
  });
  return { fm, body: m[2] };
}

function listPosts() {
  if (!fs.existsSync(POSTS)) return [];
  return fs.readdirSync(POSTS)
    .filter(f => f.endsWith('.md'))
    .map(f => {
      const raw = read(path.join(POSTS, f));
      const { fm, body } = parseFront(raw);
      return {
        file: f,
        title: fm.title || f.replace(/\.md$/, ''),
        date: fm.date || '',
        tags: Array.isArray(fm.tags) ? fm.tags : (fm.tags ? [fm.tags] : []),
        categories: Array.isArray(fm.categories) ? fm.categories : (fm.categories ? [fm.categories] : []),
        cover: fm.cover || '',
        body,
        size: raw.length
      };
    })
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

function savePost(p) {
  const slug = String(p.slug || '').trim().replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-|-$/g, '');
  if (!slug) throw new Error('文件名（slug）不能为空');
  const file = p.file && /^[\w\u4e00-\u9fa5.\-]+\.md$/.test(p.file) ? p.file : slug + '.md';
  const date = (p.date || '').trim() || new Date().toISOString().slice(0, 19).replace('T', ' ');
  const tags = (Array.isArray(p.tags) ? p.tags : String(p.tags || '').split(/[,，]/)).map(s => s.trim()).filter(Boolean);
  const cats = (Array.isArray(p.categories) ? p.categories : String(p.categories || '').split(/[,，]/)).map(s => s.trim()).filter(Boolean);
  const lines = ['---', 'title: ' + yamlEscape(p.title || slug), 'date: ' + date];
  if (tags.length) { lines.push('tags:'); tags.forEach(t => lines.push('  - ' + t)); }
  if (cats.length) { lines.push('categories:'); cats.forEach(t => lines.push('  - ' + t)); }
  if (p.cover) lines.push('cover: ' + p.cover);
  lines.push('top_img: false');
  if (p.description) lines.push('description: ' + yamlEscape(p.description));
  lines.push('---', '');
  write(path.join(POSTS, file), lines.join('\n') + (p.body || ''));
  return file;
}

/* ---------------- 站点头像 ---------------- */
function saveImage(dataUrl, kind) {
  const m = String(dataUrl).match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
  if (!m) throw new Error('只支持 png / jpg / webp 图片');
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 6 * 1024 * 1024) throw new Error('图片太大了（上限 6MB）');
  const name = kind === 'favicon' ? 'favicon' : 'avatar-pink';
  const target = path.join(IMGDIR, name + '.' + ext);
  ['png', 'jpg', 'webp'].forEach(e => {
    const f = path.join(IMGDIR, name + '.' + e);
    if (fs.existsSync(f) && f !== target) fs.unlinkSync(f);
  });
  fs.writeFileSync(target, buf);
  const url = '/img/' + name + '.' + ext;
  let t = read(BCFG);
  if (kind === 'favicon') {
    t = t.replace(/^favicon:.*$/m, 'favicon: ' + url);
  } else {
    t = t.replace(/^(\s{2}img:\s*).*$/m, '$1' + url);
  }
  write(BCFG, t);
  return url;
}

/* ---------------- git ---------------- */
function pat() {
  if (fs.existsSync(PAT_FILE)) {
    const t = read(PAT_FILE).trim();
    if (t) return t;
  }
  return '';
}
function gitArgs(extra, useProxy) {
  const token = pat();
  const args = ['-c', 'credential.helper='];
  if (token) {
    const b64 = Buffer.from('x-access-token:' + token).toString('base64');
    args.push('-c', 'http.extraHeader=Authorization: Basic ' + b64);
  }
  if (useProxy) args.push('-c', 'http.proxy=' + PROXY);
  return args.concat(extra);
}
function gitStatus() {
  const r = run(GIT, ['status', '--porcelain']);
  const changed = (r.stdout || '').split(/\r?\n/).filter(Boolean);
  const last = run(GIT, ['log', '-1', '--pretty=%s · %cr']);
  return { changed: changed.length, files: changed.slice(0, 12), last: (last.stdout || '').trim() };
}
function publish(message) {
  const out = [];
  const step = (label, args, useProxy) => {
    const r = run(GIT, gitArgs(args, useProxy));
    out.push('$ git ' + args.join(' ') + '\n' + (r.stdout || '') + (r.stderr || ''));
    return r.status === 0 ? r : null;
  };
  step('add', ['add', '-A']);
  step('commit', ['-c', 'user.name=sisi', '-c', 'user.email=sisi@users.noreply.github.com',
    'commit', '-m', message || 'update from admin panel']);
  let ok = step('push', ['push', 'origin', 'main'], false);
  if (!ok) ok = step('push via proxy', ['push', 'origin', 'main'], true);
  const tail = out.join('\n').split(/\r?\n/).slice(-14).join('\n');
  return { ok: !!ok, log: tail };
}

/* ---------------- 主题管理 ---------------- */
const THEMES = path.join(ROOT, 'themes');
const NODE_MODULES = path.join(ROOT, 'node_modules');
const HEXO = path.join(ROOT, 'node_modules', 'hexo', 'bin', 'hexo');

const safeName = n => String(n || '').trim().toLowerCase().replace(/^hexo-theme-/, '');

function themeMeta(dir, name, source) {
  let desc = '', version = '';
  try {
    const pkg = JSON.parse(read(path.join(dir, 'package.json')));
    desc = pkg.description || '';
    version = pkg.version || '';
  } catch (e) {}
  return { name, source, version, desc };
}

function listThemes() {
  const active = yamlLine(read(CFG), 'theme');
  const list = [];
  if (fs.existsSync(THEMES)) {
    fs.readdirSync(THEMES, { withFileTypes: true })
      .filter(d => d.isDirectory() && !d.name.startsWith('.'))
      .forEach(d => list.push(themeMeta(path.join(THEMES, d.name), d.name, 'git')));
  }
  if (fs.existsSync(NODE_MODULES)) {
    fs.readdirSync(NODE_MODULES)
      .filter(n => n.startsWith('hexo-theme-'))
      .forEach(n => list.push(themeMeta(path.join(NODE_MODULES, n), n.replace(/^hexo-theme-/, ''), 'npm')));
  }
  list.forEach(t => { t.active = t.name === active; });
  return { active, list };
}

/* 主题自带的 _config.yml 复制成站点根目录的 _config.<主题>.yml（Hexo 5+ 会自动读它） */
function ensureThemeConfig(name, source) {
  const target = path.join(ROOT, '_config.' + name + '.yml');
  if (fs.existsSync(target)) return true;
  const src = source === 'git'
    ? path.join(THEMES, name, '_config.yml')
    : path.join(NODE_MODULES, 'hexo-theme-' + name, '_config.yml');
  if (fs.existsSync(src)) { fs.copyFileSync(src, target); return true; }
  return false;
}

function gitClone(url, name) {
  const dest = path.join(THEMES, name);
  fs.mkdirSync(THEMES, { recursive: true });
  if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
  const base = ['clone', '--depth', '1', url, dest];
  let r = run(GIT, base);
  let viaProxy = false;
  if (r.status !== 0) {
    r = run(GIT, ['-c', 'http.proxy=' + PROXY].concat(base));
    viaProxy = true;
  }
  return { ok: r.status === 0, viaProxy, log: ((r.stdout || '') + (r.stderr || '')).trim().split(/\r?\n/).slice(-6).join('\n') };
}

function installTheme(ref) {
  const input = String(ref || '').trim();
  if (!input) return { ok: false, error: '先粘贴一个 GitHub 链接，或者主题包名' };

  // 1) GitHub 链接 / owner/repo → clone 到 themes/
  const isUrl = /^https?:\/\//i.test(input);
  const isRepo = /^[\w.-]+\/[\w.-]+$/.test(input);
  if (isUrl || isRepo) {
    const url = isUrl ? input.replace(/\.git$/, '') : 'https://github.com/' + input;
    const name = safeName(url.split('/').filter(Boolean).pop());
    if (!/^[a-z0-9._-]+$/.test(name)) return { ok: false, error: '看不懂这个链接：' + input };
    const r = gitClone(url, name);
    if (!r.ok) return { ok: false, error: '下载失败（GitHub 可能要开代理）：\n' + r.log };
    const hasCfg = ensureThemeConfig(name, 'git');
    return { ok: true, name, source: 'git', viaProxy: r.viaProxy, hasCfg, log: r.log };
  }

  // 2) npm 包名 → npm install
  const pkg = /^hexo-theme-/.test(input) ? input : 'hexo-theme-' + safeName(input);
  if (!/^hexo-theme-[a-z0-9._-]+$/.test(pkg)) return { ok: false, error: '看不懂这个包名：' + input };
  let r = run('cmd', ['/c', 'npm', 'install', pkg, '--silent', '--no-audit', '--no-fund']);
  if (r.status !== 0) {
    r = run('cmd', ['/c', 'npm', 'install', pkg, '--silent', '--no-audit', '--no-fund',
      '--registry=https://registry.npmjs.org/']);
  }
  const name = pkg.replace(/^hexo-theme-/, '');
  if (r.status !== 0 || !fs.existsSync(path.join(NODE_MODULES, pkg))) {
    return { ok: false, error: '安装失败：\n' + ((r.stdout || '') + (r.stderr || '')).trim().split(/\r?\n/).slice(-6).join('\n') };
  }
  const hasCfg = ensureThemeConfig(name, 'npm');
  return { ok: true, name, source: 'npm', hasCfg };
}

function buildSite() {
  run(process.execPath, [HEXO, 'clean']);
  const r = run(process.execPath, [HEXO, 'generate']);
  const txt = ((r.stdout || '') + (r.stderr || ''));
  const errs = txt.split(/\r?\n/).filter(l => /ERROR|FATAL|Error:/.test(l)).slice(0, 4);
  return { ok: r.status === 0 && errs.length === 0, errs, tail: txt.split(/\r?\n/).slice(-4).join('\n') };
}

async function switchTheme(name) {
  const clean = safeName(name);
  if (!/^[a-z0-9._-]+$/.test(clean)) return { ok: false, error: '主题名不合法' };
  const meta = listThemes();
  const target = meta.list.find(t => t.name === clean);
  if (!target) return { ok: false, error: '本机没有装 ' + clean };

  ensureThemeConfig(clean, target.source);

  const old = yamlLine(read(CFG), 'theme');
  write(CFG, setYamlLine(read(CFG), 'theme', clean));
  const b = buildSite();
  if (!b.ok) {
    write(CFG, setYamlLine(read(CFG), 'theme', old));
    return { ok: false, error: '这个主题在本机编译失败，已经退回 ' + old + '：\n' + (b.errs.join('\n') || b.tail) };
  }
  const preview = await restartPreview();
  return { ok: true, active: clean, preview, note: target.source === 'git'
    ? '主题在 themes/ 里，发布时会一起提交，Vercel 也能构建。'
    : '主题走 npm 安装，package.json 已记录，Vercel 会自动装。' };
}
function removeTheme(name) {
  const clean = safeName(name);
  const meta = listThemes();
  if (meta.active === clean) return { ok: false, error: '正在用的主题不能删，先切到别的' };
  const target = meta.list.find(t => t.name === clean);
  if (!target) return { ok: false, error: '没找到 ' + clean };
  if (target.source === 'git') {
    const dir = path.resolve(THEMES, clean);
    if (!dir.startsWith(path.resolve(THEMES))) return { ok: false, error: '路径不对' };
    fs.rmSync(dir, { recursive: true, force: true });
  } else {
    run('cmd', ['/c', 'npm', 'uninstall', 'hexo-theme-' + clean, '--silent', '--no-audit', '--no-fund']);
  }
  const cfg = path.join(ROOT, '_config.' + clean + '.yml');
  if (fs.existsSync(cfg)) fs.unlinkSync(cfg);
  return { ok: true };
}

/* ---------------- 音乐模块（magzine 主题的悬浮播放器） ---------------- */
const MCFG = path.join(ROOT, '_config.magzine.yml');
const MUSICDIR = path.join(ROOT, 'source', 'music');

const unquote = s => String(s || '')
  .replace(/\s+#.*$/, '')          // 去掉行尾注释
  .trim()
  .replace(/^["']|["']$/g, '');

function blockRange(lines, header) {
  const start = lines.findIndex(l => new RegExp('^' + header.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$').test(l));
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\S/.test(lines[i]) && !/^\s*$/.test(lines[i])) { end = i; break; }
  }
  return { start, end };
}

function musicLines() {
  if (!fs.existsSync(MCFG)) return null;
  const lines = read(MCFG).split(/\r?\n/);
  const blk = blockRange(lines, 'music_player:');
  if (!blk) return null;
  return { lines, blk };
}

function readSongs() {
  const m = musicLines();
  if (!m) return [];
  const { lines, blk } = m;
  const sIdx = lines.findIndex((l, i) => i > blk.start && i < blk.end && /^\s{2}songs:\s*$/.test(l));
  if (sIdx < 0) return [];
  const songs = [];
  let cur = null;
  for (let i = sIdx + 1; i < blk.end; i++) {
    const l = lines[i];
    if (!l.trim()) continue;
    if (/^\s*#/.test(l)) continue;
    let mm = l.match(/^\s*-\s*([A-Za-z_]+)\s*:\s*(.*)$/);
    if (mm) { cur = {}; cur[mm[1]] = unquote(mm[2]); songs.push(cur); continue; }
    mm = l.match(/^\s+([A-Za-z_]+)\s*:\s*(.*)$/);
    if (mm && cur) cur[mm[1]] = unquote(mm[2]);
  }
  return songs.filter(s => s.src);
}

function readPlayer() {
  const m = musicLines();
  if (!m) return null;
  const { lines, blk } = m;
  const pick = key => {
    for (let i = blk.start + 1; i < blk.end; i++) {
      const mm = lines[i].match(new RegExp('^\\s{2}' + key + '\\s*:\\s*(.*)$'));
      if (mm) return unquote(mm[1]);
    }
    return '';
  };
  return {
    enable: pick('enable') !== 'false',
    style: pick('style') || 'pill',
    pc_position: pick('pc_position') || 'header',
    autoplay: pick('autoplay') === 'true'
  };
}

// ===== 评论区：Waline 地址写回配置，并自动切换评论类型 =====
function saveWaline(u) {
  if (!fs.existsSync(MCFG)) return false;
  let lines = fs.readFileSync(MCFG, 'utf8').split(/\r?\n/);
  const cIdx = lines.findIndex(l => /^comments:\s*$/.test(l));
  if (cIdx < 0) return false;
  const url = String(u || '').trim();
  // 1) type 行
  for (let i = cIdx + 1; i < lines.length && !/^\S/.test(lines[i]); i++) {
    if (/^\s{2}type\s*:/.test(lines[i])) {
      lines[i] = '  type: ' + (url ? 'waline' : 'giscus') + '  # disqus, gitalk, valine, twikoo, giscus, waline';
      break;
    }
  }
  // 2) waline.server_url 行
  let wIdx = lines.findIndex((l, i) => i > cIdx && /^\s{2}waline\s*:\s*$/.test(l));
  if (wIdx < 0) {
    const tIdx = lines.findIndex((l, i) => i > cIdx && /^\s{2}type\s*:/.test(l));
    if (tIdx > 0) { lines.splice(tIdx + 1, 0, '  waline:', '    server_url: ""'); wIdx = tIdx + 1; }
  }
  if (wIdx > 0) {
    let done = false;
    for (let i = wIdx + 1; i < lines.length; i++) {
      if (/^\s{2}\S/.test(lines[i])) break;
      if (/^\s{4}server_url\s*:/.test(lines[i])) {
        lines[i] = '    server_url: ' + JSON.stringify(url);
        done = true;
        break;
      }
    }
    if (!done) lines.splice(wIdx + 1, 0, '    server_url: ' + JSON.stringify(url));
  }
  fs.writeFileSync(MCFG, lines.join('\n'), 'utf8');
  return true;
}

function readWaline() {
  if (!fs.existsSync(MCFG)) return { url: '', type: '' };
  const c = fs.readFileSync(MCFG, 'utf8');
  const m = c.match(/^\s{2}waline:\s*$[\s\S]{0,400}?^\s{4}server_url\s*:\s*(.*)$/m);
  const t = c.match(/^\s{2}type\s*:\s*(\S+)/m);
  return {
    url: m ? m[1].trim().replace(/^["']|["']$/g, '') : '',
    type: t ? t[1] : ''
  };
}

function writeBlockKey(lines, blk, key, value) {  for (let i = blk.start + 1; i < blk.end; i++) {
    if (new RegExp('^\\s{2}' + key + '\\s*:').test(lines[i])) {
      lines[i] = '  ' + key + ': ' + value;
      return true;
    }
  }
  lines.splice(blk.start + 1, 0, '  ' + key + ': ' + value);
  return true;
}

function writeSongs(songs) {
  const m = musicLines();
  if (!m) throw new Error('没找到 magzine 主题配置（_config.magzine.yml）');
  const { lines, blk } = m;
  const sIdx = lines.findIndex((l, i) => i > blk.start && i < blk.end && /^\s{2}songs:\s*$/.test(l));
  if (sIdx < 0) throw new Error('配置里没有 music_player.songs 段');

  // 找出 songs 段结束位置（下一个缩进 ≤2 的行）
  let end = blk.end;
  for (let i = sIdx + 1; i < blk.end; i++) {
    if (/^\s{0,2}\S/.test(lines[i]) && !/^\s*#/.test(lines[i])) { end = i; break; }
  }

  const out = [];
  songs.forEach(s => {
    const t = String(s.title || '未命名').replace(/["\r\n]/g, ' ').trim();
    const a = String(s.artist || '').replace(/["\r\n]/g, ' ').trim();
    const src = String(s.src || '').trim();
    const cover = String(s.cover || '').trim();
    if (!src) return;
    out.push('    - title: "' + t + '"');
    out.push('      artist: "' + a + '"');
    out.push('      src: ' + src);
    if (cover) out.push('      cover: ' + cover);
  });

  const comments = lines.slice(sIdx + 1, end).filter(l => /^\s*#/.test(l));
  lines.splice(sIdx + 1, end - sIdx - 1, ...comments, ...out);
  write(MCFG, lines.join('\n'));
  return readSongs();
}

function saveMusic(payload) {
  if (!fs.existsSync(MCFG)) throw new Error('当前不是 magzine 主题，没有 _config.magzine.yml');
  if (payload.player) {
    const m = musicLines();
    const p = payload.player;
    if (typeof p.enable === 'boolean') writeBlockKey(m.lines, m.blk, 'enable', p.enable ? 'true' : 'false');
    if (p.style) writeBlockKey(m.lines, m.blk, 'style', '"' + String(p.style) + '"');
    if (p.pc_position) writeBlockKey(m.lines, m.blk, 'pc_position', '"' + String(p.pc_position) + '"');
    if (typeof p.autoplay === 'boolean') writeBlockKey(m.lines, m.blk, 'autoplay', p.autoplay ? 'true' : 'false');
    write(MCFG, m.lines.join('\n'));
  }
  if (Array.isArray(payload.songs)) {
    // 防御：没带 songs 的请求或前端状态没加载好时，别把整份歌单清空
    if (payload.songs.length === 0 && !payload.force) {
      const cur = readSongs();
      if (cur.length > 0) return cur;
    }
    return writeSongs(payload.songs);
  }
  return readSongs();
}

/* 读音频元数据：mp3 的 ID3v2 / flac 的 VORBIS_COMMENT。读不到就返回空 */
function syncsafe(b, o) { return (b[o] << 21) | (b[o + 1] << 14) | (b[o + 2] << 7) | b[o + 3]; }

function decodeText(buf, enc) {
  try {
    let s;
    if (enc === 1) s = buf[0] === 0xFF && buf[1] === 0xFE ? buf.slice(2).toString('utf16le')
          : buf[0] === 0xFE && buf[1] === 0xFF ? Buffer.from(buf.slice(2)).swap16().toString('utf16le')
          : buf.toString('utf16le');
    else if (enc === 2) s = Buffer.from(buf).swap16().toString('utf16le');
    else if (enc === 3) s = buf.toString('utf8');
    else s = buf.toString('latin1');
    return s.replace(/\0+$/g, '').replace(/\0/g, ' ').trim();
  } catch (e) { return ''; }
}

function parseId3(buf) {
  if (buf.length < 10 || buf.toString('latin1', 0, 3) !== 'ID3') return null;
  const ver = buf[3];
  const size = syncsafe(buf, 6);
  const end = Math.min(buf.length, 10 + size);
  let p = 10;
  const out = {};
  while (p + 10 <= end) {
    const id = buf.toString('latin1', p, p + 4);
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const fsize = ver >= 4 ? syncsafe(buf, p + 4) : buf.readUInt32BE(p + 4);
    if (fsize <= 0) break;
    const body = buf.slice(p + 10, Math.min(end, p + 10 + fsize));
    if (id === 'TIT2' || id === 'TPE1') {
      const v = decodeText(body.slice(1), body[0]);
      if (v) out[id === 'TIT2' ? 'title' : 'artist'] = v;
    }
    p += 10 + fsize;
  }
  return out;
}

function parseFlac(buf) {
  if (buf.toString('latin1', 0, 4) !== 'fLaC') return null;
  let p = 4;
  const out = {};
  while (p + 4 <= buf.length) {
    const type = buf[p] & 0x7f;
    const last = (buf[p] & 0x80) !== 0;
    const len = (buf[p + 1] << 16) | (buf[p + 2] << 8) | buf[p + 3];
    const body = buf.slice(p + 4, p + 4 + len);
    if (type === 4 && body.length > 8) {
      let q = body.readUInt32LE(0) + 4;
      const n = body.readUInt32LE(q); q += 4;
      for (let i = 0; i < n && q + 4 <= body.length; i++) {
        const l = body.readUInt32LE(q); q += 4;
        const line = body.toString('utf8', q, q + l); q += l;
        const mm = line.match(/^([A-Za-z]+)=(.*)$/);
        if (mm) {
          const k = mm[1].toUpperCase();
          if (k === 'TITLE') out.title = mm[2].trim();
          if (k === 'ARTIST') out.artist = mm[2].trim();
        }
      }
    }
    if (last) break;
    p += 4 + len;
  }
  return out;
}

function readAudioTags(buf) {
  try {
    return Object.assign({}, parseId3(buf) || {}, parseFlac(buf) || {});
  } catch (e) { return {}; }
}

function saveMusicFile(dataUrl, filename) {
  const m = String(dataUrl || '').match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (!m) throw new Error('音频数据不对');
  const buf = Buffer.from(m[3], m[2] ? 'base64' : 'utf8');
  if (!buf.length) throw new Error('文件是空的');
  const base = String(filename || 'song').replace(/[\\/:*?"<>|]/g, '_').replace(/\.[^.]+$/, '');
  const ext = (path.extname(String(filename || '')).toLowerCase() || '.mp3');
  const safe = (base.slice(0, 40) || 'song') + ext;
  fs.mkdirSync(MUSICDIR, { recursive: true });
  let final = safe, n = 1;
  while (fs.existsSync(path.join(MUSICDIR, final))) {
    final = base.slice(0, 36) + '-' + (++n) + ext;
  }
  fs.writeFileSync(path.join(MUSICDIR, final), buf);
  const tags = readAudioTags(buf);
  return { url: '/music/' + final, size: buf.length, name: final, title: tags.title || '', artist: tags.artist || '' };
}

/* ---------------- 本地预览 ---------------- */
function portOpen(port) {
  return new Promise(resolve => {
    const s = net.connect({ host: '127.0.0.1', port }, () => { s.end(); resolve(true); });
    s.on('error', () => resolve(false));
    s.setTimeout(800, () => { s.destroy(); resolve(false); });
  });
}
async function ensurePreview() {
  if (await portOpen(4000)) return '已经在跑了：http://localhost:4000';
  const hexo = path.join(ROOT, 'node_modules', 'hexo', 'bin', 'hexo');
  const child = spawn(process.execPath, [hexo, 'server', '--port', '4000', '--silent'], {
    cwd: ROOT, env: ENV, detached: true, stdio: 'ignore'
  });
  child.unref();
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 700));
    if (await portOpen(4000)) return '已启动：http://localhost:4000';
  }
  return '启动中，稍等几秒再点一次';
}

/* hexo server 启动时就把主题读进内存了，换主题必须重启预览，不然页面还是老主题 */
function killPort(port) {
  const r = run('cmd', ['/c', 'netstat -ano']);
  const pids = [];
  (r.stdout || '').split(/\r?\n/).forEach(line => {
    if (!new RegExp(':' + port + '\\s').test(line)) return;
    if (!/LISTENING/i.test(line)) return;
    const pid = line.trim().split(/\s+/).pop();
    if (/^\d+$/.test(pid) && pid !== '0') pids.push(pid);
  });
  [...new Set(pids)].forEach(pid => run('cmd', ['/c', 'taskkill /PID ' + pid + ' /F']));
  return [...new Set(pids)];
}

async function restartPreview() {
  const wasOpen = await portOpen(4000);
  if (!wasOpen) return '（本地预览本来就没开，去「发布上线」里点「开本地预览」）';
  killPort(4000);
  await new Promise(r => setTimeout(r, 1200));
  const msg = await ensurePreview();
  return msg.indexOf('已经在跑') === 0 ? '本地预览已按新主题重启：http://localhost:4000' : msg;
}

/* ---------------- HTTP ---------------- */
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const json = (code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj));
  };

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(read(path.join(__dirname, 'public', 'index.html')));
  }

  /* 静态文件：让管理台里的头像 / 图标预览能真的显示出来 */
  if (req.method === 'GET' && /^\/(img|css|js|music)\//.test(url.pathname)) {
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = path.resolve(ROOT, 'source', rel);
    if (file.startsWith(path.resolve(ROOT, 'source')) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      const mime = {
        '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
        '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
        '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
        '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.wav': 'audio/wav'
      }[path.extname(file).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' });
      return res.end(fs.readFileSync(file));
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('not found: ' + rel);
  }

  if (req.method === 'GET' && url.pathname === '/api/state') {
    const c = read(CFG), b = read(BCFG);
    return json(200, {
      site: {
        title: yamlLine(c, 'title'),
        subtitle: yamlLine(c, 'subtitle'),
        description: yamlLine(c, 'description'),
        keywords: yamlLine(c, 'keywords'),
        author: yamlLine(c, 'author'),
        url: yamlLine(c, 'url')
      },
      typing: getTyping(b),
      avatar: (b.match(/^\s{2}img:\s*(.*)$/m) || [, ''])[1].trim(),
      favicon: yamlLine(b, 'favicon'),
      music: {
        hasCfg: fs.existsSync(MCFG),
        theme: yamlLine(read(CFG), 'theme'),
        songs: readSongs(),
        player: readPlayer()
      },
      posts: listPosts(),
      themes: listThemes(),
      comments: readWaline(),
      git: gitStatus(),
      hasPat: !!pat(),
      proxy: PROXY
    });
  }

  let chunks = [];
  let size = 0;
  req.on('data', d => {
    size += d.length;
    if (size > 60 * 1024 * 1024) return req.destroy();
    chunks.push(d);
  });
  req.on('end', async () => {
    const body = Buffer.concat(chunks).toString('utf8');   // 必须先拼 Buffer 再解码，否则中文会被截断
    chunks = [];
    let data = {};
    try { data = body ? JSON.parse(body) : {}; } catch (e) { return json(400, { error: '请求格式不对' }); }

    try {
      if (req.method === 'POST' && url.pathname === '/api/site') {
        let c = read(CFG);
        ['title', 'subtitle', 'description', 'keywords', 'author'].forEach(k => {
          if (typeof data[k] === 'string') c = setYamlLine(c, k, yamlEscape(data[k]));
        });
        write(CFG, c);
        // 评论区：填了 Waline 地址就切到 waline（访客可注册登录），空着就退回 giscus
        if (typeof data.walineUrl === 'string') saveWaline(data.walineUrl.trim());
        if (Array.isArray(data.typing)) {
          let b = read(BCFG);
          b = setTyping(b, data.typing);
          write(BCFG, b);
        }
        return json(200, { ok: true, git: gitStatus() });
      }

      if (req.method === 'POST' && url.pathname === '/api/post') {
        const file = savePost(data);
        return json(200, { ok: true, file, posts: listPosts() });
      }

      if (req.method === 'POST' && url.pathname === '/api/post/delete') {
        const f = path.basename(String(data.file || ''));
        const p = path.join(POSTS, f);
        if (fs.existsSync(p)) fs.unlinkSync(p);
        return json(200, { ok: true, posts: listPosts() });
      }

      if (req.method === 'POST' && url.pathname === '/api/image') {
        const u = saveImage(data.dataUrl, data.kind === 'favicon' ? 'favicon' : 'avatar');
        return json(200, { ok: true, url: u });
      }

      if (req.method === 'POST' && url.pathname === '/api/pat') {
        write(PAT_FILE, String(data.token || '').trim());
        return json(200, { ok: true, hasPat: !!pat() });
      }

      if (req.method === 'POST' && url.pathname === '/api/music') {
        const songs = saveMusic(data);
        // hexo server 只在启动时读配置，改完歌单不重启就不会反映到 localhost:4000
        // 连续改（加/删/排序）时做 1.5s 去抖，避免反复重启
        clearTimeout(global.__musicReload);
        global.__musicReload = setTimeout(() => {
          restartPreview().then(m => console.log('[music] ' + m)).catch(() => {});
        }, 1500);
        return json(200, { ok: true, songs, player: readPlayer(), reloading: true });
      }

      if (req.method === 'POST' && url.pathname === '/api/music/upload') {
        const f = saveMusicFile(data.dataUrl, data.name);
        return json(200, Object.assign({ ok: true }, f));
      }

      if (req.method === 'POST' && url.pathname === '/api/music/import') {
        const exts = ['.mp3', '.flac', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.wav'];
        const songs = readSongs();
        const have = new Set(songs.map(s => String(s.src || '').split('/').pop().toLowerCase()));
        let added = 0;
        if (fs.existsSync(MUSICDIR)) {
          for (const name of fs.readdirSync(MUSICDIR)) {
            if (name.startsWith('.') || !exts.includes(path.extname(name).toLowerCase())) continue;
            if (have.has(name.toLowerCase())) continue;
            let tags = {};
            try {
              const fd = fs.openSync(path.join(MUSICDIR, name), 'r');
              const head = Buffer.alloc(256 * 1024);
              const n = fs.readSync(fd, head, 0, head.length, 0);
              fs.closeSync(fd);
              tags = readAudioTags(head.slice(0, n));
            } catch (e) { tags = {}; }
            let t = tags.title || '', a = tags.artist || '';
            const base = path.basename(name, path.extname(name));
            if (!t) {
              // 没标签就猜「歌手 - 歌名」
              const mm = base.match(/^(.+?)\s+-\s+(.+)$/);
              if (mm) { a = a || mm[1].trim(); t = mm[2].trim(); }
              else t = base;
            }
            songs.push({
              title: t,
              artist: a,
              src: '/music/' + name
            });
            added++;
          }
        }
        writeSongs(songs);
        return json(200, { ok: true, added, songs: readSongs(), player: readPlayer() });
      }

      if (req.method === 'POST' && url.pathname === '/api/theme/install') {
        const r = installTheme(data.ref);
        return json(r.ok ? 200 : 500, Object.assign({ themes: listThemes() }, r));
      }

      if (req.method === 'POST' && url.pathname === '/api/theme/switch') {
        const r = await switchTheme(data.name);
        return json(r.ok ? 200 : 500, Object.assign({ themes: listThemes(), git: gitStatus() }, r));
      }

      if (req.method === 'POST' && url.pathname === '/api/theme/remove') {
        const r = removeTheme(data.name);
        return json(r.ok ? 200 : 500, Object.assign({ themes: listThemes() }, r));
      }

      if (req.method === 'POST' && url.pathname === '/api/publish') {
        return json(200, publish(data.message));
      }

      if (req.method === 'POST' && url.pathname === '/api/preview') {
        return json(200, { ok: true, msg: await ensurePreview() });
      }

      json(404, { error: '没有这个接口' });
    } catch (e) {
      json(500, { error: e.message });
    }
  });
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    console.log('');
    console.log('  管理台已经在运行了，直接用浏览器打开 http://127.0.0.1:' + PORT + ' 就行。');
    console.log('  （窗口 3 秒后自动关闭）');
    setTimeout(() => process.exit(0), 3000);
  } else {
    console.error(err);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('站长管理台：http://127.0.0.1:' + PORT);
  console.log('目录：' + ROOT);
});
