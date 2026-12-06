import { defineLoader } from 'vitepress'
import { groupByTag, loadPosts, type Post } from '../lib/posts.mjs'

/** 一个标签及其下的日记 */
export interface DiaryTagGroup {
  tag: string
  posts: Post[]
}

declare const data: DiaryTagGroup[]
export { data }

/**
 * 日记的标签聚合，只给 /diary/tags 用。
 * 和 /tags 分开：日记有 500+ 条，混进文章标签页会把真正的新文章淹掉。
 */
export default defineLoader({
  watch: ['diary/**/*.md'],
  load(): DiaryTagGroup[] {
    // 每篇都带占位标签「日记」（导入脚本写的），聚之前剔掉，否则每个标签组里都多一份全集
    const posts = loadPosts({ collections: ['diary'] }).map((post) => ({
      ...post,
      tags: post.tags.filter((tag) => tag !== '日记'),
    }))
    return groupByTag(posts)
  },
})
