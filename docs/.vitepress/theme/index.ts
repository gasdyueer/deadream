import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import Layout from './Layout.vue'
import PostList from './components/PostList.vue'
import PostMeta from './components/PostMeta.vue'
import TagIndex from './components/TagIndex.vue'
import DiaryTagIndex from './components/DiaryTagIndex.vue'
import HomeColumns from './components/HomeColumns.vue'
import './style.css'

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ app }) {
    app.component('PostList', PostList)
    app.component('PostMeta', PostMeta)
    app.component('TagIndex', TagIndex)
    app.component('DiaryTagIndex', DiaryTagIndex)
    app.component('HomeColumns', HomeColumns)
  },
} satisfies Theme
