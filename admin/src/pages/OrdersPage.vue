<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useAction } from '@web/composables/useAction';
import { api } from '../api';
import OrderTable from '../components/OrderTable.vue';
import Pager from '../components/Pager.vue';
import type { Order } from '../types';
import AppAlert from '@web/components/ui/AppAlert.vue';

const page = ref(0);
const found = ref<{ orders: Order[]; total: number; pageSize: number } | null>(null);
const { error, run } = useAction();
const load = () => run(async () => (found.value = await api.orders(page.value)));
onMounted(load);
watch(page, load);
</script>

<template>
  <header class="page-head"><h1>Orders</h1></header>
  <div class="sheets">
    <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
    <section v-if="found" class="widget">
      <p v-if="!found.total" class="muted">No orders yet.</p>
      <OrderTable v-else :orders="found.orders" users />
      <Pager v-model="page" :total="found.total" :size="found.pageSize" />
    </section>
  </div>
</template>
