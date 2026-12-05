/**
 * 注册第 ③ 屏的写入守卫（2026-11-26 建，2026-12-05 加固）
 *
 * 契约（迁移 2026112506 + 2026120501 + `completeSignupIdentity` 文件头）：
 *   `profiles.signup_completed_at` 的语义是「BOH ID **与密码**都已设置」。
 *   它同时是「同一邮箱允许继续注册」的开关 —— 为 NULL 放行、非 NULL 挡回登录。
 *
 * 两条独立的要求，各有一组用例：
 *
 *   A. 顺序：标记**必须最后写**。反例（曾经的真实实现）把标记塞进第一次
 *      profiles update ⇒ 密码那步失败而用户关页面，账号变成
 *      「已建完（不允许重新注册）+ 没密码（登不进来）」= 邮箱被永久锁死。
 *
 *   B. 闸门：两次 profiles 写入都必须带 `signup_completed_at is null` 条件，
 *      且必须读回行数判断有没有写进去。
 *      为什么不能只靠 checkSignupState：那道是「一次可失败的读」，三条出口
 *      全部 fail-open（拿不到 userId / 查询报错 / 抛异常都放行）。放行后紧接着
 *      就是 username 覆盖 + `updateUser({password})`，而线上实测
 *      `security_update_password_require_reauthentication=false`（服务端对改密码
 *      没有任何额外要求）、profiles 上又没有 UPDATE 审计触发器 ——
 *      真老账号的 ID 与密码会被无痕改写，用户只会看到「注册成功」。
 *      条件写把判定从「读失败就放行」变成「写不动就拒绝」= fail-closed。
 *
 * mock 的口径（决定反证有效性，别改成"永远返回一行"）：
 *   `update()` 的返回行数**由服务端条件决定** —— 行已建完时，带 `is(null)` 的写
 *   命中 0 行，而**不带条件的写命中 1 行**（等于真的改写成功）。
 *   所以只要有人把 `.is(...)` 摘掉，用例 4 立刻变红，而不是静默通过。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ops = [];

let updateUserError = null;
let markerError = null;
/** 模拟这一行的当前状态：signup_completed_at 非 NULL ⇒ 这是个已建完的老账号 */
let profileRow = { signup_completed_at: null };
/** profiles 行是否压根不存在（建档触发器异常的极少数路径） */
let profileRowExists = true;

const isCompleted = () => profileRow.signup_completed_at !== null;

/**
 * 造一条可链式调用的 update 查询。
 * 与 supabase-js 一致：builder 是 **thenable**，`await` 它才真正执行；
 * 加了 `.select()` 才回数据行。所以「带条件的写有没有读行数」这件事
 * 能被如实记录（源码若漏掉 .select()，identity 就拿不到 rows → 走 0 行分支）。
 */
const makeUpdate = (patch, kind) => {
  const record = { op: 'profiles.update', kind, patch: { ...patch }, eq: [], is: [] };
  const run = () => {
    ops.push(record);
    // 服务端语义：条件不满足 → 0 行（且不报错）
    const guarded = record.is.some(
      ([column, value]) => column === 'signup_completed_at' && value === null,
    );
    const matched = profileRowExists && !(guarded && isCompleted());
    record.rows = matched ? [{ id: 'user-1' }] : [];
    const error = kind === 'marker' ? markerError : null;
    return { data: record.wantsSelect ? record.rows : null, error };
  };
  const chain = {
    then: (onFulfilled) => Promise.resolve().then(run).then(onFulfilled),
    eq: (column, value) => {
      record.eq.push([column, value]);
      return chain;
    },
    is: (column, value) => {
      record.is.push([column, value]);
      return chain;
    },
    select: () => {
      record.wantsSelect = true;
      return chain;
    },
  };
  return chain;
};

const mockFrom = (table) => {
  if (table !== 'profiles') throw new Error(`unexpected table: ${table}`);
  return {
    // isUsernameAvailable 的查重链：select → ilike → limit
    select: (columns) => {
      if (columns === 'signup_completed_at') {
        return {
          eq: () => ({
            maybeSingle: async () => ({
              data: profileRowExists ? { ...profileRow } : null,
              error: null,
            }),
          }),
        };
      }
      return {
        ilike: () => ({ limit: async () => ({ data: [], error: null }) }),
      };
    },
    update: (patch) =>
      makeUpdate(
        patch,
        Object.prototype.hasOwnProperty.call(patch, 'signup_completed_at') ? 'marker' : 'identity',
      ),
  };
};

const mockAuth = {
  getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
  updateUser: async () => {
    ops.push({ op: 'auth.updateUser' });
    return { error: updateUserError };
  },
};

vi.mock('@/utils/supabase-client.js', () => ({
  supabase: { from: mockFrom, auth: mockAuth, rpc: vi.fn() },
}));

const { completeSignupIdentity } = await import('@/utils/api/auth-api.js');

const PAYLOAD = { username: 'ryyik_fan', password: 'Passw0rd!x' };

const opsOf = (op) => ops.filter((entry) => entry.op === op);
const identityOps = () => opsOf('profiles.update').filter((entry) => entry.kind === 'identity');
const markerOps = () => opsOf('profiles.update').filter((entry) => entry.kind === 'marker');

beforeEach(() => {
  ops.length = 0;
  updateUserError = null;
  markerError = null;
  profileRow = { signup_completed_at: null };
  profileRowExists = true;
});

describe('注册第 ③ 屏 A：建完标记必须最后写', () => {
  it('成功路径：ID → 密码 → 建完标记（且第一次 patch 不含标记）', async () => {
    const result = await completeSignupIdentity(PAYLOAD);

    expect(result.ok).toBe(true);
    expect(result.step).toBe('done');

    expect(ops.map((entry) => `${entry.op}:${entry.kind || '-'}`)).toEqual([
      'profiles.update:identity',
      'auth.updateUser:-',
      'profiles.update:marker',
    ]);
    expect(identityOps()[0].patch.username).toBe('ryyik_fan');
    expect(markerOps()).toHaveLength(1);
  });

  it('密码失败：绝不能留下「已建完但没密码」的账号（标记不写）', async () => {
    updateUserError = { message: 'Password is too weak', code: 'weak_password' };

    const result = await completeSignupIdentity(PAYLOAD);

    expect(result.ok).toBe(false);
    expect(result.step).toBe('password');
    expect(markerOps()).toHaveLength(0);
    expect(opsOf('auth.updateUser')).toHaveLength(1);
  });

  it('标记写入失败不阻断注册（账号此时已可用）', async () => {
    markerError = { message: 'network down' };

    const result = await completeSignupIdentity(PAYLOAD);

    expect(result.ok).toBe(true);
    expect(result.step).toBe('done');
    expect(markerOps()).toHaveLength(1);
    expect(ops.map((entry) => entry.op)).toEqual([
      'profiles.update',
      'auth.updateUser',
      'profiles.update',
    ]);
  });
});

describe('注册第 ③ 屏 B：闸门是服务端条件写，不是前端的一次读', () => {
  it('两次 profiles 写入都带 signup_completed_at is null 条件', () => {
    // 用例本身跑一遍成功路径，再检查记录下来的条件
    return completeSignupIdentity(PAYLOAD).then(() => {
      expect(identityOps()).toHaveLength(1);
      expect(markerOps()).toHaveLength(1);
      expect(identityOps()[0].is).toContainEqual(['signup_completed_at', null]);
      expect(markerOps()[0].is).toContainEqual(['signup_completed_at', null]);
    });
  });

  it('已建完的老账号：条件写命中 0 行 ⇒ 判红，且**绝不**去改密码', async () => {
    profileRow = { signup_completed_at: '2025-01-01T00:00:00Z' };
    profileRow.username = 'old_id';

    const result = await completeSignupIdentity(PAYLOAD);

    expect(result.ok).toBe(false);
    expect(result.step).toBe('completed');
    expect(result.error.code).toBe('SIGNUP_ALREADY_COMPLETED');
    // 反证的核心一行：摘掉源码里的 .is(...) 之后，这里会变成 1 行命中 →
    // 流程继续 → updateUser 被调用 → 本断言变红。
    expect(opsOf('auth.updateUser')).toHaveLength(0);
    expect(markerOps()).toHaveLength(0);
  });

  it('profiles 行缺失：既不当老账号挡，也不盲写，退回可重试结论', async () => {
    profileRowExists = false;

    const result = await completeSignupIdentity(PAYLOAD);

    expect(result.ok).toBe(false);
    expect(result.step).toBe('profile-missing');
    expect(result.error.code).toBe('PROFILE_ROW_MISSING');
    expect(opsOf('auth.updateUser')).toHaveLength(0);
  });

  it('生日不由这里写（唯一写者是页面侧 flushBirth，避免两个写者语义不一致）', async () => {
    await completeSignupIdentity({ ...PAYLOAD, birthMonth: '3', birthDay: '14' });

    const written = identityOps()[0].patch;
    expect(Object.keys(written)).toEqual(['username']);
    expect(written).not.toHaveProperty('birth_month');
    expect(written).not.toHaveProperty('birth_day');
  });
});
