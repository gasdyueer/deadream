---
layout: home

hero:
  name: deadream
  text: 梦
  tagline: 睡眠，睡眠，睡眠，然后死于梦中。
  actions:
    - theme: brand
      text: 开始做梦
      link: /posts/
    - theme: alt
      text: 遗
      link: /archive

features:
  - title: 死亡之梦
    details: 一个人将死的梦语。
---

## 最新文章

<PostList :limit="5" />

## 最近日记

<PostList collection="diary" :limit="5" detailed hide-date />

[查看全部日记 →](/diary/)
