/**
 * 「个人信息」表单（2026-12-10 P6 从 UserSpaceMain 内化到 SettingsPanel）。
 *
 * 原宿主持有表单状态 + 日期工具 + 校验/提交，靠 #inline-edit 插槽塞进面板；
 * 抽到 panel 后宿主只剩「切 URL」（?tab=settings&view=edit-profile），
 * 每次进入该页由 SettingsPanel 调 prepare() 重读 authStore 快照（与旧行为一致）。
 *
 * 校验失败走面板内的 CommonAlertModal（showAlert 由调用方注入），
 * 保存成功仍走宿主的岛提示（notifyStatus），然后 onClose() 把页面退回设置首页。
 */
import { computed, reactive, ref, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { useAuthStore } from '@/stores/auth';
import { logger } from '@/utils/logger.js';

const months = Array.from({ length: 12 }, (_, i) => i + 1);
const currentYear = new Date().getFullYear();
const joinDateYears = Array.from(
  { length: Math.max(1, currentYear - 2014 + 1) },
  (_, i) => currentYear - i,
);

const composeDateValue = (year, month, day) =>
  `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

const hasAnyDatePart = (...parts) => parts.some((part) => String(part || '').trim());
const hasCompleteDateParts = (...parts) => parts.every((part) => String(part || '').trim());

const splitDateValue = (dateValue) => {
  const match = String(dateValue || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!match) {
    return { year: '', month: '', day: '' };
  }
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
};

const getTodayDate = () => {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
    today.getDate(),
  ).padStart(2, '0')}`;
};

export function useEditProfileForm({
  notifyStatus = () => {},
  showAlert = () => {},
  onClose = () => {},
} = {}) {
  const authStore = useAuthStore();
  const { userInfo } = storeToRefs(authStore);

  const form = reactive({
    username: '',
    bio: '',
    joinDate: '',
    joinYear: '',
    joinMonth: '',
    joinDay: '',
    birthMonth: '',
    birthDay: '',
  });
  const isSubmitting = ref(false);

  const userBirthday = computed(() => {
    if (userInfo.value.birthMonth && userInfo.value.birthDay) {
      return { month: userInfo.value.birthMonth, day: userInfo.value.birthDay };
    }
    return null;
  });
  const joinDate = computed(() => userInfo.value.joinDate || '');

  const daysForEditProfile = computed(() => {
    const month = Number(form.birthMonth || 0);
    if (!month) return Array.from({ length: 31 }, (_, i) => i + 1);
    const days = new Date(2024, month, 0).getDate();
    return Array.from({ length: days }, (_, i) => i + 1);
  });

  const daysForEditJoinDate = computed(() => {
    const year = Number(form.joinYear || currentYear);
    const month = Number(form.joinMonth || 0);
    if (!month) return Array.from({ length: 31 }, (_, i) => i + 1);
    const days = new Date(year, month, 0).getDate();
    return Array.from({ length: days }, (_, i) => i + 1);
  });

  const normalizeBirthdayDay = () => {
    if (!form.birthDay) return;
    const maxDay = daysForEditProfile.value.length;
    const safeDay = Number(form.birthDay);
    if (!Number.isFinite(safeDay) || safeDay < 1) {
      form.birthDay = '';
      return;
    }
    if (safeDay > maxDay) {
      form.birthDay = maxDay;
    }
  };

  const normalizeJoinDay = () => {
    if (!form.joinDay) return;
    const maxDay = daysForEditJoinDate.value.length;
    const safeDay = Number(form.joinDay);
    if (!Number.isFinite(safeDay) || safeDay < 1) {
      form.joinDay = '';
      return;
    }
    if (safeDay > maxDay) {
      form.joinDay = maxDay;
    }
  };

  watch(
    () => [form.birthMonth],
    () => normalizeBirthdayDay(),
  );
  watch(
    () => [form.joinYear, form.joinMonth],
    () => normalizeJoinDay(),
  );

  const prepare = () => {
    const parsedJoinDate = splitDateValue(joinDate.value || '');
    form.username = String(userInfo.value.username || '');
    form.bio = String(userInfo.value.bio || '');
    form.joinDate = joinDate.value || '';
    form.joinYear = parsedJoinDate.year;
    form.joinMonth = parsedJoinDate.month;
    form.joinDay = parsedJoinDate.day;
    form.birthMonth = userBirthday.value?.month || '';
    form.birthDay = userBirthday.value?.day || '';
  };

  const submit = async () => {
    normalizeJoinDay();
    normalizeBirthdayDay();

    const newUsername = String(form.username || '').trim();
    if (!newUsername) {
      showAlert('warning', '提示', '昵称不能为空');
      return;
    }
    if (newUsername.length > 20) {
      showAlert('warning', '提示', '昵称最多 20 个字符');
      return;
    }
    const usernamePattern = /^[\u4e00-\u9fa5a-zA-Z0-9_-]+$/;
    if (!usernamePattern.test(newUsername)) {
      showAlert('warning', '提示', '昵称只能包含中文、英文、数字、下划线和减号');
      return;
    }

    const hasAnyJoinDatePart = hasAnyDatePart(form.joinYear, form.joinMonth, form.joinDay);
    const hasCompleteJoinDate = hasCompleteDateParts(form.joinYear, form.joinMonth, form.joinDay);
    if (hasAnyJoinDatePart && !hasCompleteJoinDate) {
      showAlert('warning', '提示', '请完整选择入群时间');
      return;
    }
    const nextJoinDate = hasCompleteJoinDate
      ? composeDateValue(form.joinYear, form.joinMonth, form.joinDay)
      : null;
    if (nextJoinDate && nextJoinDate > getTodayDate()) {
      showAlert('warning', '提示', '入群时间不能晚于今天');
      return;
    }
    const hasAnyBirthdayPart = hasAnyDatePart(form.birthMonth, form.birthDay);
    const hasCompleteBirthday = hasCompleteDateParts(form.birthMonth, form.birthDay);
    if (hasAnyBirthdayPart && !hasCompleteBirthday) {
      showAlert('warning', '提示', '请完整选择生日月份和日期');
      return;
    }

    isSubmitting.value = true;
    try {
      const updates = {
        username: newUsername,
        bio: String(form.bio || '')
          .trim()
          .slice(0, 160),
        join_date: nextJoinDate,
        birth_month: hasCompleteBirthday ? String(form.birthMonth) : null,
        birth_day: hasCompleteBirthday ? String(form.birthDay) : null,
      };
      const result = await authStore.updateUserProfile(updates);
      if (!result.success) {
        throw new Error(result.message || '更新失败');
      }
      notifyStatus({
        title: '个人资料已保存',
        message: '你的资料更新已同步',
        icon: 'success',
        type: 'success',
        actionLabel: '查看',
        actionTab: 'posts',
        durationMs: 4200,
      });
      onClose();
    } catch (error) {
      logger.error('user-space', '编辑资料失败:', error);
      showAlert('error', '保存失败', `错误: ${error.message || '未知错误'}`);
    } finally {
      isSubmitting.value = false;
    }
  };

  return {
    form,
    months,
    joinDateYears,
    daysForEditProfile,
    daysForEditJoinDate,
    isSubmitting,
    prepare,
    submit,
  };
}
