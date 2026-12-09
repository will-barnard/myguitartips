<script setup>
// SEAM: the real logo is ITC Eras, which can't be served as a web font.
// When Evan sends the logo, export it from his file as outlined SVG
// (Type → Create Outlines), save it as public/logo.svg and set USE_SVG.
const USE_SVG = false;
// Bound, not a literal src, so the build doesn't try to bundle a file that may not exist yet.
const logoUrl = '/logo.svg';
</script>

<template>
  <img v-if="USE_SVG" :src="logoUrl" alt="My Guitar Tips" class="wordmark-img" />
  <span v-else class="wordmark">My Guitar Tips</span>
</template>

<style scoped>
.wordmark {
  font-family: var(--font-head);
  font-weight: 500;
  font-size: clamp(1.4rem, 4vw, 2.1rem);
  letter-spacing: 0.01em;
  /* Eras leans forward; a touch of skew nods to it until the real logo lands. */
  display: inline-block;
  transform: skewX(-6deg);
  text-decoration: underline;
  text-decoration-thickness: 3px;
  text-underline-offset: 5px;
  white-space: nowrap;
}
.wordmark-img { height: 40px; width: auto; }
</style>
