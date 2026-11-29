import { nextTick, ref } from 'vue';
import { describe, expect, it } from 'vitest';
import {
  createFieldValidator,
  parseBirthdayDraft,
  parseBirthdayInput,
  validateBirthdayParts,
} from '@/views/DataManagement/composables/useDataAdminValidation.js';

const birthdayFields = [
  { key: 'birth_month', label: '生日月份', type: 'number', min: 1, max: 12 },
  { key: 'birth_day', label: '生日日期', type: 'number', min: 1, max: 31 },
  { key: 'username', label: '用户名', type: 'text' },
];

const createBirthdayValidator = (birthday, birthdayDraftInvalid = ref(false)) => {
  const editingItemRef = ref({ ...birthday });
  const fieldErrors = {};
  const validateField = createFieldValidator({
    getCurrentFields: () => birthdayFields,
    editingItemRef,
    fieldErrors,
    getCurrentTab: () => 'users',
    getBirthdayDraftInvalid: () => birthdayDraftInvalid.value,
    clearFieldError: (key) => delete fieldErrors[key],
  });
  return { editingItemRef, fieldErrors, validateField };
};

describe('data admin birthday validation', () => {
  it('parses complete MM-DD input without silently accepting impossible dates', () => {
    expect(parseBirthdayInput(' 02 / 30 ')).toEqual({ month: 2, day: 30 });
    expect(parseBirthdayInput('02-29')).toEqual({ month: 2, day: 29 });
    expect(parseBirthdayInput('')).toEqual({ month: null, day: null });
    expect(parseBirthdayInput('02-')).toBeNull();
  });

  it.each([
    [2, 30, false],
    [2, 29, true],
    [4, 31, false],
    [4, 30, true],
    [12, 31, true],
    [13, 1, false],
    [2, null, false],
    [null, null, true],
  ])('validates month %s day %s against a real calendar', (month, day, expected) => {
    expect(validateBirthdayParts(month, day)).toBe(expected);
  });

  it('blocks saving February 30 even though both columns pass their independent ranges', () => {
    const { fieldErrors, validateField } = createBirthdayValidator({
      birth_month: 2,
      birth_day: 30,
    });
    expect(validateField('birth_month')).toBe(false);
    expect(fieldErrors.birth_month).toContain('生日');
    expect(validateField('birth_day')).toBe(false);
  });

  it('allows clearing both birthday columns', () => {
    const { editingItemRef, validateField } = createBirthdayValidator({
      birth_month: null,
      birth_day: null,
    });
    expect(validateField('birth_month')).toBe(true);
    expect(validateField('birth_day')).toBe(true);
    editingItemRef.value.birth_month = 2;
    expect(validateField('birth_month')).toBe(false);
  });

  it('distinguishes a malformed nonempty draft from an intentionally empty birthday', () => {
    expect(parseBirthdayDraft('02-')).toEqual({
      month: null,
      day: null,
      invalid: true,
    });
    expect(parseBirthdayDraft('')).toEqual({ month: null, day: null, invalid: false });
    expect(parseBirthdayDraft('02-29')).toEqual({ month: 2, day: 29, invalid: false });
  });

  it('blocks editing another field while the birthday draft is malformed', async () => {
    const birthdayDraftInvalid = ref(true);
    const { editingItemRef, validateField } = createBirthdayValidator(
      { birth_month: 1, birth_day: 1, username: 'before' },
      birthdayDraftInvalid,
    );
    editingItemRef.value.username = 'after';
    await nextTick();

    expect(
      validateBirthdayParts(editingItemRef.value.birth_month, editingItemRef.value.birth_day),
    ).toBe(true);
    expect(editingItemRef.value).toMatchObject({
      username: 'after',
      birth_month: 1,
      birth_day: 1,
    });
    expect(validateField('username')).toBe(false);

    birthdayDraftInvalid.value = false;
    expect(validateField('username')).toBe(true);
  });
});

describe('data admin legacy select validation', () => {
  const planField = {
    key: 'plan_code',
    label: '订阅内容',
    type: 'select',
    required: true,
    options: [
      { value: 'free', label: 'Standard' },
      { value: 'pro', label: 'Pro' },
    ],
  };

  const createPlanValidator = ({ value, originalValue = value, isEditing = true }) => {
    const editingItemRef = ref({ plan_code: value });
    const originalItemRef = ref({ plan_code: originalValue });
    const fieldErrors = {};
    const validateField = createFieldValidator({
      getCurrentFields: () => [planField],
      editingItemRef,
      originalItemRef,
      fieldErrors,
      getCurrentTab: () => 'subscriptions',
      getIsEditing: () => isEditing,
      clearFieldError: (key) => delete fieldErrors[key],
    });
    return { editingItemRef, fieldErrors, validateField };
  };

  it('allows an unchanged historical Plus value that is no longer sold', () => {
    const { fieldErrors, validateField } = createPlanValidator({ value: 'plus' });
    expect(validateField('plan_code')).toBe(true);
    expect(fieldErrors.plan_code).toBeUndefined();
  });

  it('still rejects a newly entered value outside the current options', () => {
    const { editingItemRef, validateField } = createPlanValidator({ value: 'plus' });
    editingItemRef.value.plan_code = 'retired-plan';
    expect(validateField('plan_code')).toBe(false);
  });

  it('does not grant the legacy exception to new records', () => {
    const { validateField } = createPlanValidator({ value: 'plus', isEditing: false });
    expect(validateField('plan_code')).toBe(false);
  });
});
