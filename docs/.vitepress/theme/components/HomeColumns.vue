<script setup lang="ts">
import { withBase } from 'vitepress'
import PostList from './PostList.vue'
</script>

<template>
  <div class="home-columns">
    <section class="home-column">
      <h2>最新文章</h2>
      <PostList :limit="5" />
    </section>
    <section class="home-column">
      <h2>最近日记</h2>
      <PostList collection="diary" :limit="5" detailed hide-date />
      <p class="home-more">
        <a :href="withBase('/diary/')">查看全部日记 →</a>
      </p>
    </section>
  </div>
</template>
