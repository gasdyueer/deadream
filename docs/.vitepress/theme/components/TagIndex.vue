<script setup lang="ts">
import { computed } from 'vue'
import { withBase } from 'vitepress'
import { data as postGroups } from '../tags.data'

/** 不传 groups 就用「文章」的标签；/diary/tags 传日记那份进来，走同一套版式 */
const props = withDefaults(
  defineProps<{
    groups?: { tag: string; posts: { title: string; url: string; date: string }[] }[]
    /** 标签锚点所在的页面，日记用 /diary/tags */
    base?: string
    /** 计数单位，日记页显示「篇日记」 */
    unit?: string
  }>(),
  { groups: undefined, base: '/tags', unit: '篇文章' }
)

const list = computed(() => props.groups ?? postGroups)
const total = computed(() => list.value.reduce((sum, group) => sum + group.posts.length, 0))
</script>

<template>
  <p v-if="!list.length" class="post-empty">还没有标签。</p>
  <template v-else>
    <p class="tag-summary">{{ list.length }} 个标签 · {{ total }} {{ unit }}</p>
    <div class="tag-cloud">
      <a v-for="group in list" :key="group.tag" class="post-tag" :href="withBase(`${base}#${encodeURIComponent(group.tag)}`)">
        #{{ group.tag }} <span class="tag-count">{{ group.posts.length }}</span>
      </a>
    </div>
    <section v-for="group in list" :key="group.tag" class="tag-section">
      <h2 :id="group.tag" class="tag-title">#{{ group.tag }}</h2>
      <ul class="post-list post-list-compact">
        <li v-for="post in group.posts" :key="post.url">
          <time class="post-date" :datetime="post.date">{{ post.date }}</time>
          <a class="post-link" :href="withBase(post.url)">{{ post.title }}</a>
        </li>
      </ul>
    </section>
  </template>
</template>
