<script setup lang="ts">
import { computed } from 'vue'
import { withBase } from 'vitepress'
import { data as collections, type CollectionName, type Post } from '../collections.data'

const props = withDefaults(
  defineProps<{
    /** 分类：文章 / 日记 / 做片笔记 */
    collection?: CollectionName
    /** 最多显示几篇，0 表示全部 */
    limit?: number
    /** 只显示包含该标签的内容 */
    tag?: string
    /** 排序依据：发布日期或最后更新日期 */
    sort?: 'date' | 'updated'
    /** 按年份分组（归档视图） */
    groupByYear?: boolean
    /** 是否显示摘要与标签 */
    detailed?: boolean
    /** 隐藏日期列（日记标题里已含日期） */
    hideDate?: boolean
  }>(),
  { collection: 'post', limit: 0, tag: '', sort: 'date', groupByYear: false, detailed: true, hideDate: false }
)

const source = computed<Post[]>(() => collections.find((item) => item.name === props.collection)?.posts ?? [])

const visible = computed<Post[]>(() => {
  const key = props.sort === 'updated' ? 'updated' : 'date'
  const list = props.tag ? source.value.filter((post) => post.tags.includes(props.tag as string)) : [...source.value]
  list.sort((a, b) => (b[key] || b.date).localeCompare(a[key] || a.date) || a.title.localeCompare(b.title))
  return props.limit > 0 ? list.slice(0, props.limit) : list
})

/** 标签落在哪一页：文章 → /tags，日记 → /diary/tags */
function tagHref(post: Post, tag: string) {
  // 日记页是目录式页面（tags/index.md），带斜杠才是规范地址，否则每次点击都吃一次 301
  return withBase(`${post.collection === 'diary' ? '/diary/tags/' : '/tags'}#${encodeURIComponent(tag)}`)
}

/** 日记的占位标签「日记」不用显示，其它分类原样显示 */
function visibleTags(post: Post) {
  return post.tags.filter((tag) => !(post.collection === 'diary' && tag === '日记'))
}

const groups = computed(() => {
  const buckets = new Map<string, Post[]>()
  for (const post of visible.value) {
    const year = post.date.slice(0, 4) || '未标日期'
    const bucket = buckets.get(year)
    if (bucket) bucket.push(post)
    else buckets.set(year, [post])
  }
  return [...buckets.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([year, items]) => ({ year, items }))
})
</script>

<template>
  <p v-if="!visible.length" class="post-empty">暂无内容。</p>

  <template v-else-if="groupByYear">
    <section v-for="group in groups" :key="group.year" class="post-group">
      <h2 :id="`year-${group.year}`" class="post-group-title">
        {{ group.year }}
        <span class="post-group-count">{{ group.items.length }}</span>
      </h2>
      <ul class="post-list post-list-compact">
        <li v-for="post in group.items" :key="post.url">
          <time v-if="!hideDate" class="post-date" :datetime="post.date">{{ post.date.slice(5) }}</time>
          <a class="post-link" :href="withBase(post.url)">{{ post.title }}</a>
          <span v-if="post.updated !== post.date" class="post-updated">更新 {{ post.updated }}</span>
          <span class="post-tags">
            <a v-for="tag in visibleTags(post)" :key="tag" class="post-tag" :href="tagHref(post, tag)">#{{ tag }}</a>
          </span>
        </li>
      </ul>
    </section>
  </template>

  <ul v-else class="post-list" :class="{ 'post-list-detailed': detailed }">
    <li v-for="post in visible" :key="post.url">
      <a class="post-link" :href="withBase(post.url)">{{ post.title }}</a>
      <p v-if="detailed" class="post-desc">{{ post.description }}</p>
      <p v-if="detailed" class="post-meta-line">
        <time v-if="!hideDate" :datetime="post.date">{{ post.date }}</time>
        <span v-if="post.updated !== post.date">· 更新 {{ post.updated }}</span>
        <span>· {{ post.minutes }} 分钟</span>
        <a v-for="tag in visibleTags(post)" :key="tag" class="post-tag" :href="tagHref(post, tag)">#{{ tag }}</a>
      </p>
    </li>
  </ul>
</template>
