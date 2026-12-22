<script setup>
import { User } from 'lucide-vue-next';

defineEmits(['login']);
</script>

<template>
  <div class="login-prompt">
    <User class="login-prompt-icon" :size="34" :stroke-width="1.7" aria-hidden="true" />
    <h3 class="login-prompt-title">登录以查看我的</h3>
    <p class="login-prompt-desc">登录后可以访问我的空间和更多功能</p>
    <button class="login-prompt-btn" @click="$emit('login')">立即登录</button>
  </div>
</template>
