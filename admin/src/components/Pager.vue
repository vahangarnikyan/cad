<script setup lang="ts">
const props = defineProps<{ total: number; size: number }>();
const page = defineModel<number>({ required: true });
const last = () => Math.max(0, Math.ceil(props.total / props.size) - 1);
</script>

<template>
  <div v-if="total > size" class="pager">
    {{ page * size + 1 }} to {{ Math.min(total, (page + 1) * size) }} of {{ total }}
    <div class="group" role="group" aria-label="Pages">
      <button type="button" class="btn small" :disabled="page === 0" @click="page--">Previous</button>
      <button type="button" class="btn small" :disabled="page >= last()" @click="page++">Next</button>
    </div>
  </div>
</template>
