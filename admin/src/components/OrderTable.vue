<script setup lang="ts">
import { money } from '@web/lib/money';
import type { Order } from '../types';

defineProps<{ orders: Order[]; users?: boolean }>();
const TONE = { pending: '', paid: 'success', refunded: 'danger' };
const STATUS = { pending: 'Not paid', paid: 'Paid', refunded: 'Refunded' };
</script>

<template>
  <div class="table-wrap scroll">
    <table class="table roomy">
      <thead><tr><th>Date</th><th v-if="users">User</th><th>For</th><th class="num">Amount</th><th>Status</th><th>Reference</th><th>Note</th></tr></thead>
      <tbody>
        <tr v-for="o in orders" :key="o.id">
          <td>{{ new Date(o.paid_at ?? o.created_at).toLocaleString() }}</td>
          <td v-if="users" class="wrap"><RouterLink v-if="o.user_id" class="link" :to="`/users/${o.user_id}`">{{ o.email }}</RouterLink><template v-else>{{ o.email }} (deleted)</template></td>
          <td>{{ o.kind === 'add' ? `+${o.quantity} projects` : `1 ${o.period} × ${o.quantity}` }}</td>
          <td class="num">{{ money(o.amount, o.currency) }}</td>
          <td><span class="badge" :class="TONE[o.status]">{{ STATUS[o.status] }}</span></td>
          <td class="wrap">{{ o.provider_ref }}</td>
          <td class="wrap">{{ o.note }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
