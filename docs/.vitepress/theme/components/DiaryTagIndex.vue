<script setup lang="ts">
import { data as groups } from '../diaryTags.data'
import TagIndex from './TagIndex.vue'
</script>

<template>
  <TagIndex :groups="groups" base="/diary/tags/" unit="篇日记" />
</template>
