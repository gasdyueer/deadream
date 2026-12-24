#!/usr/bin/env node
/**
 * 用本地 LM Studio 模型给日记打标签。
 *
 *   node scripts/tag-diary.mjs                      # 预演：只打印，不写盘
 *   node scripts/tag-diary.mjs --write               # 真正写回 frontmatter
 *   node scripts/tag-diary.mjs --write --only-missing # 只补还没打过标签的（默认就是）
 *   node scripts/tag-diary.mjs --force --write       # 全部重打
 *
 * 流程：洗正文（去掉模板的「习惯打卡」清单和引语）→ 模型输出「标签 + 依据」→
 * 用依据回到正文里核对（对不上就丢掉这个标签）→ 归一化到词表 → 只改 frontmatter 的 tags 行。
 *
 * 词表是「合法标签」的唯一来源：模型自造的词默认不写入，只记进报告里让人看。
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import matter from 'gray-matter'
import { DOCS_DIR, DIARY_DIRNAME } from '../docs/.vitepress/lib/posts.mjs'

const ENDPOINT = process.env.LMSTUDIO_URL ?? 'http://127.0.0.1:1234/v1/chat/completions'
const DEFAULT_MODEL = process.env.DIARY_TAG_MODEL ?? 'qwen3.5-4b@q4_k_s'

/**
 * 词表：只允许这些标签写进日记。想加词就加在这儿。
 * 活动类在前（模型被要求第 1 个标签必须是活动），情绪/状态类在后。
 */
export const VOCAB = [
  '学习', '复习', '考试', '作业', '上课', '阅读', '写作',
  'AI', '图像生成', '编程', '电脑硬件', '建模', '游戏', '游戏开发', '视频剪辑', 'MAD', '动画', '画画', '音乐',
  '效率', '拖延', '熬夜', '早起', '运动', '饮食', '花钱', '打工', '大学生活', '计划', '灵感',
  '情绪低落', '焦虑', '迷茫', '自我反思', '社交', '家人', '做梦',
]

/** 模型爱写的近义词 → 词表里的词。命中就折算，不命中且不在词表就丢弃。 */
const ALIASES = {
  代码: '编程', debug: '编程', 写代码: '编程', 改代码: '编程', 写程序: '编程',
  跑图: '图像生成', 出图: '图像生成', 画图: '图像生成', 生图: '图像生成', 炼模型: '图像生成', 跑模型: '图像生成',
  剪视频: '视频剪辑', 做视频: '视频剪辑', 做片: 'MAD', 剪辑: '视频剪辑',
  学习编程: '编程', 学编程: '编程', 学代码: '编程',
  锻炼: '运动', 健身: '运动', 走路: '运动', 散步: '运动',
  考试复习: '复习', 背单词: '复习', 背英语: '复习',
  心情不好: '情绪低落', 难过: '情绪低落', 烦躁: '焦虑', 烦: '焦虑', 压力: '焦虑',
  睡懒觉: '早起', 起床: '早起', 睡觉: '熬夜', 失眠: '熬夜',
  游戏开发: '游戏开发', 玩游戏: '游戏', 打游戏: '游戏',
  反思: '自我反思', 自省: '自我反思', 内耗: '自我反思',
  博客: '写作', 写日记: '写作', 文档: '写作',
  视频: '视频剪辑', 剪辑视频: '视频剪辑',
  翻译: '编程', 部署: '编程', 爬虫: '编程',
  梦想: '灵感', 想法: '灵感',
  摆烂: '拖延', 摸鱼: '拖延', 划水: '拖延', 懒散: '拖延',
  跑步: '运动', 体测: '运动', 打球: '运动',
  试唱: '上课', 视唱课: '上课', 视唱: '上课', 声乐: '音乐',
  面试: '打工', 兼职: '打工',
  单词: '复习', 背书: '复习',
  blender: '建模', Blender: '建模', 建个模: '建模',
  ppt: '作业', PPT: '作业', 做ppt: '作业',
  网站: '编程', 网页: '编程', 前端: '编程', 后端: '编程',
}

const argv = process.argv.slice(2).flatMap((arg) =>
  arg.startsWith('--') && arg.includes('=')
    ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)]
    : [arg]
)

const options = {
  model: DEFAULT_MODEL,
  write: false,
  force: false,
  limit: 0,
  from: '',
  to: '',
  concurrency: 1, // LM Studio 默认只服务一个请求，并发 ≥2 会直接 HTTP 500
  report: '',
  verbose: false,
  timeout: 60000,
}
for (let index = 0; index < argv.length; index++) {
  const value = () => argv[++index] ?? ''
  switch (argv[index]) {
    case '--model':
      options.model = value()
      break
    case '--write':
      options.write = true
      break
    case '--dry-run':
      options.write = false
      break
    case '--force':
      options.force = true
      break
    case '--limit':
      options.limit = Number(value()) || 0
      break
    case '--from':
      options.from = value()
      break
    case '--to':
      options.to = value()
      break
    case '--concurrency':
      options.concurrency = Math.min(4, Math.max(1, Number(value()) || 1))
      break
    case '--report':
      options.report = value()
      break
    case '--verbose':
      options.verbose = true
      break
    case '--timeout':
      options.timeout = Number(value()) || 60000
      break
    case '-h':
    case '--help':
      console.log(`用法：node scripts/tag-diary.mjs [--write] [--force] [--limit N] [--from 2025-01-01] [--to 2025-12-31]
       [--model qwen3.5-4b@q4_k_s] [--concurrency 2] [--report 报告路径.json] [--verbose]

  默认预演，只打印不写盘。
  --write        把标签写回 docs/diary/*.md 的 frontmatter
  --force        已有自定义标签的条目也重打（默认跳过）
  --report       把每条结果（含依据、被丢掉的标签）写成 JSON，方便人工复核
  环境变量：LMSTUDIO_URL、DIARY_TAG_MODEL`)
      process.exit(0)
      break
    default:
      break
  }
}

/* ---------------------------------- 正文清洗 --------------------------------- */

/**
 * 日记正文是模板：标题行 + 「What do you wanna record」+ 「What habits do u keep on」打卡清单 + 引语。
 * 打卡清单 500 多篇一字不差，不去掉会把模型带偏（它会给每条都打「早起/复习」）。
 */
export function cleanBody(raw) {
  let body = raw.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/<[^>]+>/g, ' ')
  const cut = body.search(/^##\s*What habits do u keep on/im)
  if (cut > 0) body = body.slice(0, cut)
  body = body.replace(/^##\s*Work (process today|to be done)[^\n]*$/gim, '\n')
  body = body.replace(/^\s*>\s?.*$/gm, ' ')
  body = body.replace(/^#{1,6}\s*/gm, '')
  body = body.replace(/^\s*[-*+]\s*(\[[ xX]\]\s*)?/gm, '')
  body = body.replace(/^\s*(What do you wanna record|What you wanna record|今天干了什么事儿？)\s*\??.*$/gim, ' ')
  body = body.replace(/^\s*(目录|正文)\s*$/gm, ' ')
  return body.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim()
}

/* ---------------------------------- 提示词 ---------------------------------- */

const RULES = `规则：
1. 输出 2-3 个标签，第 1 个必须是「具体做了什么」的活动标签（如 编程、图像生成、游戏、视频剪辑、上课、作业）
2. 最多 1 个情绪/状态标签（如 焦虑、迷茫、情绪低落、熬夜、拖延）
3. 「拖延」「效率」只在正文明确说了摸鱼/没做/赶工时用，否则别用
4. 每个标签都要能在正文找到依据，没提到的事不许贴
5. 只能从词表里选词，不许自造
6. 正文很短或没信息时输出 {"tags":[]}
7. 只输出一行 JSON，不要解释、不要代码块：
{"tags":[{"tag":"编程","why":"改一下午代码"}]}
其中 why 是 8-15 字的正文依据，尽量照抄原文片段。`

function buildPrompt(text) {
  return [
    '你是中文日记标签提取器。',
    RULES,
    `词表：${VOCAB.join('、')}`,
    '',
    `日记：\n${text.slice(0, 1200)}`,
  ].join('\n')
}

/* ---------------------------------- 模型调用 -------------------------------- */

async function callModel(text) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeout)
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: options.model,
        messages: [{ role: 'user', content: buildPrompt(text) }],
        temperature: 0.1,
        max_tokens: 400,
        stream: false,
      }),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    return data.choices?.[0]?.message?.content ?? ''
  } finally {
    clearTimeout(timer)
  }
}

/** 容错解析：模型偶尔裹代码块或加前缀，抓最外层花括号即可。 */
export function parseTags(raw) {
  const hit = raw.match(/\{[\s\S]*\}/)
  if (!hit) return null
  try {
    const obj = JSON.parse(hit[0])
    if (!Array.isArray(obj.tags)) return null
    return obj.tags
      .map((item) =>
        typeof item === 'string'
          ? { tag: item.trim(), why: '' }
          : { tag: String(item?.tag ?? '').trim(), why: String(item?.why ?? '').trim() }
      )
      .filter((item) => item.tag)
  } catch {
    // 撞到 max_tokens 被截断时 JSON 收不了尾，退一步只把标签名捞出来（依据留空，靠标签本身核对正文）
    const salvaged = [...raw.matchAll(/"tag"\s*:\s*"([^"]+)"/g)].map((match) => ({ tag: match[1], why: '' }))
    return salvaged.length ? salvaged : null
  }
}

/* ---------------------------------- 依据校验 -------------------------------- */

const PUNCT_RE = /[\s，。、！？：；“”‘’"'（）()\[\]【】…—\-·~`!?.,;:<>/\\|*_+=#@$%^&{}]/g
const norm = (text) => text.replace(PUNCT_RE, '').toLowerCase()

/** 字二元组重合率：模型 paraphrase 了原文时也能给个分。 */
function overlap(a, b) {
  const grams = (s) => {
    const set = new Set()
    for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2))
    return set
  }
  const ga = grams(norm(a))
  const gb = grams(norm(b))
  if (!ga.size) return 0
  let hit = 0
  for (const gram of ga) if (gb.has(gram)) hit++
  return hit / ga.size
}

/** 标签 → 词表标准词；自造且不在词表 → null。 */
function normalizeTag(tag) {
  const clean = tag.replace(/[#\s]/g, '')
  if (VOCAB.includes(clean)) return clean
  if (ALIASES[clean]) return ALIASES[clean]
  const lower = clean.toLowerCase()
  const alias = Object.keys(ALIASES).find((key) => key.toLowerCase() === lower)
  return alias ? ALIASES[alias] : null
}

/**
 * 校验并收敛：每个标签都要有正文依据，否则丢掉。
 * 依据能在正文找到 → 通过；找不到但二元组重合 ≥0.5 → 通过（算 paraphrase）；
 * 依据为空/太短时，标签词或它的近义词出现在正文里也算通过。
 * 三者都不成立 = 模型在编，丢掉。
 */
export function validateTags(items, body) {
  const kept = []
  const dropped = []
  const bodyNorm = norm(body)
  const synonymsOf = (tag) =>
    Object.entries(ALIASES)
      .filter(([, canonical]) => canonical === tag)
      .map(([alias]) => alias)
  for (const { tag, why } of items) {
    const canonical = normalizeTag(tag)
    const whyNorm = norm(why)
    let ok = false
    let how = ''
    if (whyNorm.length >= 2 && bodyNorm.includes(whyNorm)) {
      ok = true
      how = '原文命中'
    } else if (whyNorm.length >= 4 && overlap(why, body) >= 0.5) {
      ok = true
      how = '近似命中'
    } else if (
      canonical &&
      (bodyNorm.includes(norm(canonical)) || synonymsOf(canonical).some((alias) => bodyNorm.includes(norm(alias))))
    ) {
      // 依据被模型 paraphrase 到对不上时，退一步看标签词（或它的近义词）本身在不在正文里
      ok = true
      how = '标签命中'
    }
    if (!canonical) dropped.push({ tag, why, reason: '不在词表' })
    else if (!ok) dropped.push({ tag: canonical, why, reason: '正文找不到依据' })
    else if (!kept.some((item) => item.tag === canonical)) kept.push({ tag: canonical, why, how })
  }
  return { kept: kept.slice(0, 3), dropped }
}

/* ---------------------------------- 写回 ----------------------------------- */

/** 只替换 frontmatter 里的 tags 行，别的字节一个不动（保住 title/date 的原始写法）。 */
export function rewriteTags(raw, tags) {
  const line = `tags: [${tags.join(', ')}]`
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)
  if (!match) return null
  const head = match[1]
  const next = /^tags:.*$/m.test(head)
    ? head.replace(/^tags:.*$/m, line)
    : `${head}\n${line}`
  return `---\n${next}\n---${raw.slice(match[0].length)}`
}

/* ---------------------------------- 主流程 --------------------------------- */

const DIARY_DIR = path.join(DOCS_DIR, DIARY_DIRNAME)

function loadEntries() {
  return readdirSync(DIARY_DIR)
    .filter((file) => file.endsWith('.md') && file !== 'index.md')
    .sort()
    .map((file) => {
      const full = path.join(DIARY_DIR, file)
      const raw = readFileSync(full, 'utf8')
      const { data, content } = matter(raw)
      const tags = Array.isArray(data.tags) ? data.tags.map(String) : []
      // gray-matter 把未加引号的 `date: 2025-03-04` 解析成 Date 对象，直接 String() 得到
      // “Tue Mar 04 2025 …”，和 --from/--to 的 YYYY-MM-DD 比大小永远失真（等于过滤器失效），所以先归一化
      const rawDate = data.date
      const date = (rawDate instanceof Date && !Number.isNaN(rawDate.getTime()) ? rawDate.toISOString() : String(rawDate ?? file.slice(0, 10))).slice(0, 10)
      return { file, full, raw, date, tags, body: cleanBody(content) }
    })
}

async function mapPool(items, size, worker) {
  const results = new Array(items.length)
  let cursor = 0
  const run = async () => {
    while (cursor < items.length) {
      const index = cursor++
      results[index] = await worker(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, run))
  return results
}

async function main() {
  const entries = loadEntries().filter((entry) => {
    if (options.from && entry.date < options.from) return false
    if (options.to && entry.date > options.to) return false
    const custom = entry.tags.filter((tag) => tag !== '日记')
    if (custom.length && !options.force) return false
    return true
  })
  const picked = options.limit ? entries.slice(0, options.limit) : entries

  if (!picked.length) {
    console.log('没有需要打标签的日记（已有的跳过；要重打加 --force）。')
    return
  }

  const startedAt = Date.now()
  const rows = []
  let failed = 0
  let done = 0

  await mapPool(picked, options.concurrency, async (entry) => {
    // 空壳条目（只勾了习惯清单）不值得问模型，问了也是瞎编
    if (entry.body.length < 12) {
      rows.push({ file: entry.file, date: entry.date, tags: [], dropped: [], note: '正文太短' })
      done++
      return
    }
    let items = null
    let raw = ''
    for (let attempt = 1; attempt <= 3 && !items; attempt++) {
      try {
        raw = await callModel(entry.body)
        items = parseTags(raw)
      } catch (error) {
        raw = `ERROR ${error.message}`
      }
    }
    done++
    if (!items) {
      failed++
      rows.push({ file: entry.file, date: entry.date, tags: [], dropped: [], error: raw.slice(0, 120) })
      if (options.verbose) console.log(`  ✗ ${entry.file} 解析失败 ${raw.slice(0, 80)}`)
      else process.stdout.write(`\r  处理中 ${done}/${picked.length}`)
      return
    }
    const { kept, dropped } = validateTags(items, entry.body)
    rows.push({
      file: entry.file,
      date: entry.date,
      tags: kept.map((item) => item.tag),
      detail: kept,
      dropped,
    })
    if (options.verbose) {
      console.log(
        `  ${entry.file}  ${kept.map((item) => `${item.tag}(${item.how})`).join(' / ') || '（无）'}` +
          (dropped.length ? `  丢弃:${dropped.map((d) => `${d.tag}·${d.reason}`).join(',')}` : '')
      )
    } else {
      process.stdout.write(`\r  处理中 ${done}/${picked.length}`)
    }
  })
  if (!options.verbose) process.stdout.write('\n')

  /* -------------------------------- 写盘 -------------------------------- */

  let written = 0
  if (options.write) {
    for (const row of rows) {
      if (row.error) continue
      const entry = picked.find((item) => item.file === row.file)
      const tags = ['日记', ...row.tags.filter((tag) => tag !== '日记')]
      const next = rewriteTags(entry.raw, tags)
      if (!next) {
        console.error(`  ! ${row.file} frontmatter 解析失败，跳过`)
        continue
      }
      if (next !== entry.raw) {
        writeFileSync(entry.full, next, 'utf8')
        written++
      }
    }
  }

  /* -------------------------------- 报告 -------------------------------- */

  const freq = new Map()
  for (const row of rows) for (const tag of row.tags) freq.set(tag, (freq.get(tag) ?? 0) + 1)
  const droppedFreq = new Map()
  for (const row of rows) for (const item of row.dropped ?? []) droppedFreq.set(item.tag, (droppedFreq.get(item.tag) ?? 0) + 1)
  const empty = rows.filter((row) => !row.error && !row.tags.length)
  const secs = ((Date.now() - startedAt) / 1000).toFixed(1)

  console.log(`
${options.write ? '已写入' : '预演（未写盘）'}
  模型      ${options.model}
  条目      ${rows.length}   耗时 ${secs}s（平均 ${((Date.now() - startedAt) / 1000 / rows.length).toFixed(2)}s/条）
  写盘      ${written}
  解析失败  ${failed}${failed ? `\n            ${rows.filter((r) => r.error).map((r) => r.file).join('\n            ')}` : ''}
  无标签    ${empty.length}${empty.length ? `\n            ${empty.map((r) => r.file).slice(0, 20).join('\n            ')}` : ''}
  标签分布  ${[...freq.entries()].sort((a, b) => b[1] - a[1]).map(([tag, n]) => `${tag}:${n}`).join('  ')}
  丢弃标签  ${[...droppedFreq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([tag, n]) => `${tag}:${n}`).join('  ') || '无'}
`)

  if (options.report) {
    writeFileSync(options.report, JSON.stringify({ model: options.model, generatedAt: new Date().toISOString(), rows }, null, 2), 'utf8')
    console.log(`  报告      ${options.report}`)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main()
