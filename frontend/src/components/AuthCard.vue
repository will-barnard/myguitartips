<script setup>
defineProps({ title: { type: String, required: true } });
</script>

<template>
  <div class="wrap auth">
    <div class="card">
      <h1>{{ title }}</h1>
      <slot />
    </div>
    <div class="below"><slot name="below" /></div>
  </div>
</template>

<style scoped>
.auth { max-width: 480px; padding-top: 48px; }
.auth h1 { font-size: 2rem; }
.below { margin-top: 18px; text-align: center; }
</style>
