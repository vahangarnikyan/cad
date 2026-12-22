<script setup lang="ts">
import type { SwitchRole } from '../lib/switches';
import type { El } from '../types';

defineProps<{ el: El; size: number; color: string; role?: SwitchRole }>();
</script>

<template>
  <g :transform="`translate(${el.x} ${el.y}) rotate(${el.kind === 'light' || el.kind === 'riser' ? 0 : el.rot}) scale(${size})`" class="symbol" :stroke="color">
    <!-- What can be clicked. The stroke adds 3 screen pixels around the symbol. -->
    <rect v-if="el.kind === 'socket'" x="0" y="-0.155" width="0.2" height="0.31" fill="transparent" stroke="transparent" stroke-width="6" />
    <circle v-else-if="el.kind === 'light'" r="0.12" fill="transparent" stroke="transparent" stroke-width="6" />
    <circle v-else-if="el.kind === 'fan'" cx="0.12" r="0.12" fill="transparent" stroke="transparent" stroke-width="6" />
    <rect v-else-if="el.kind === 'switch'" x="0" y="-0.1875" width="0.28" :height="role && role !== 'single' ? 0.375 : 0.2425" fill="transparent" stroke="transparent" stroke-width="6" />
    <rect v-else-if="el.kind === 'local_box'" x="0" y="-0.36" width="0.72" height="0.72" fill="transparent" stroke="transparent" stroke-width="6" />
    <rect v-else-if="el.kind === 'main_box'" x="0" y="-0.8" width="0.6" height="1.6" fill="transparent" stroke="transparent" stroke-width="6" />
    <rect v-else-if="el.kind === 'riser'" x="-0.3" y="-0.3" width="0.6" height="0.6" fill="transparent" stroke="transparent" stroke-width="6" />
    <circle v-else cx="0.5" r="0.5" fill="transparent" stroke="transparent" stroke-width="6" />
    <template v-if="el.kind === 'socket'">
      <path d="M0,-0.125 A0.125,0.125 0 0 1 0,0.125 Z" :fill="color" fill-opacity="0.22" />
      <line x1="0" y1="-0.155" x2="0" y2="0.155" />
      <line x1="0.125" y1="0" x2="0.2" y2="0" />
    </template>
    <template v-else-if="el.kind === 'switch'">
      <!-- Two-way: a lever to each side. Intermediate: the same, with a filled circle. -->
      <circle cx="0.06" cy="0" r="0.055" :fill="role === 'intermediate' ? color : '#fff'" />
      <path v-if="role && role !== 'single'" d="M0.095,0.0425 L0.225,0.1875 L0.28,0.1375" />
      <line x1="0.095" y1="-0.0425" x2="0.225" y2="-0.1875" />
      <line x1="0.225" y1="-0.1875" x2="0.28" y2="-0.1375" />
    </template>
    <template v-else-if="el.kind === 'light'">
      <circle r="0.12" fill="#fffbeb" />
      <line x1="-0.085" y1="-0.085" x2="0.085" y2="0.085" />
      <line x1="-0.085" y1="0.085" x2="0.085" y2="-0.085" />
    </template>
    <template v-else-if="el.kind === 'fan'">
      <circle cx="0.12" r="0.12" fill="#ecfeff" />
      <path v-for="a in [0, 120, 240]" :key="a" d="M0,0 C-0.045,-0.03 -0.045,-0.085 0,-0.095 C0.04,-0.085 0.03,-0.035 0,0 Z" :transform="`translate(0.12 0) rotate(${a})`" :fill="color" stroke="none" />
    </template>
    <template v-else-if="el.kind === 'local_box'">
      <rect x="0" y="-0.36" width="0.72" height="0.72" :fill="color" fill-opacity="0.18" />
      <g :transform="`translate(0.36 0) rotate(${-el.rot})`">
        <text class="glyph" :fill="color" stroke="none" font-size="0.5" text-anchor="middle" dominant-baseline="central">
          {{ el.boxType === 'lighting' ? 'L' : 'S' }}
        </text>
      </g>
    </template>
    <template v-else-if="el.kind === 'main_box'">
      <rect x="0" y="-0.8" width="0.6" height="1.6" fill="#fff" />
      <path d="M0,-0.8 L0.6,-0.8 L0,0.8 Z" :fill="color" stroke="none" />
      <rect x="0" y="-0.8" width="0.6" height="1.6" fill="none" />
    </template>
    <template v-else-if="el.kind === 'riser'">
      <rect x="-0.3" y="-0.3" width="0.6" height="0.6" fill="#ccfbf1" />
      <path d="M0,-0.21 V0.21 M-0.1,-0.11 L0,-0.21 L0.1,-0.11 M-0.1,0.11 L0,0.21 L0.1,0.11" />
    </template>
    <template v-else>
      <circle cx="0.5" cy="0" r="0.5" fill="#fef9c3" />
      <g :transform="`translate(0.5 0) rotate(${-el.rot})`">
        <path d="M0.1,-0.36 L-0.17,0.05 L0.03,0.05 L-0.1,0.36 L0.2,-0.07 L0,-0.07 Z" :fill="color" stroke="none" />
      </g>
    </template>
  </g>
</template>
