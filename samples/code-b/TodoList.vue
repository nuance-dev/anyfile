<script setup lang="ts">
import { computed, ref } from 'vue'

interface Item { id: number; text: string; done: boolean }

const props = defineProps<{ title: string }>()
const emit = defineEmits<{ finished: [] }>()

const draft = ref('')
const items = ref<Item[]>([
  { id: 1, text: 'Buy flour', done: true },
  { id: 2, text: 'Feed the starter', done: false },
])
const left = computed(() => items.value.filter((i) => !i.done).length)

function add() {
  if (!draft.value.trim()) return
  items.value.push({ id: Date.now(), text: draft.value, done: false })
  draft.value = ''
}

function toggle(item: Item) {
  item.done = !item.done
  if (left.value === 0) emit('finished')
}
</script>

<template>
  <section>
    <h2>{{ props.title }} <small>{{ left }} left</small></h2>
    <form @submit.prevent="add">
      <input v-model="draft" placeholder="What else?" />
    </form>
    <TransitionGroup tag="ul" name="list">
      <li v-for="item in items" :key="item.id" :class="{ done: item.done }" @click="toggle(item)">
        {{ item.text }}
      </li>
    </TransitionGroup>
  </section>
</template>

<style scoped>
.done { opacity: 0.45; text-decoration: line-through; }
.list-enter-from { opacity: 0; transform: translateY(-8px); }
.list-enter-active { transition: all 0.2s ease-out; }
</style>
