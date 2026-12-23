import { AccessError } from '@/lib/api-access';
import { isAdminRole, normalizePermissions, type FeaturePermissions } from '@/lib/permissions';
import { validatePasswordStrength } from '@/lib/admin-lifecycle';

export interface AccountChange {
  username: string;
  role: string;
  password?: string;
  disabled?: boolean;
  permissions?: unknown;
  department?: string;
  ownerManager?: string;
  mustChangePassword?: boolean;
}

interface CurrentAccount {
  id: string;
  role: string;
  disabled: boolean;
  mfaEnabled?: boolean;
}

/** Validates a create/update and returns the permissions to store (none for a Superadmin, who has all). */
export function validateAccountChange(
  input: AccountChange,
  current: CurrentAccount | null,
  activeSuperadmins: number,
  actorId?: string,
): FeaturePermissions {
  if (typeof input.username !== 'string' || !/^[a-zA-Z\d_.-]{3,64}$/.test(input.username)) {
    throw new AccessError(400, 'Tên đăng nhập cần 3–64 ký tự chữ, số, dấu chấm, gạch ngang hoặc gạch dưới.');
  }
  if (!isAdminRole(input.role)) {
    throw new AccessError(400, 'Vai trò không hợp lệ.');
  }
  if (!current || input.password) {
    const pwError = validatePasswordStrength(input.password, {
      username: input.username,
      mfaEnabled: current?.mfaEnabled === true,
    });
    if (pwError) throw new AccessError(400, pwError);
  }
  if (input.disabled !== undefined && typeof input.disabled !== 'boolean') {
    throw new AccessError(400, 'Trạng thái tài khoản không hợp lệ.');
  }
  const permissions = input.role === 'SUPERADMIN' ? {} : normalizePermissions(input.permissions);
  if (input.role !== 'SUPERADMIN' && !Object.keys(permissions).length) {
    throw new AccessError(400, 'Chọn ít nhất một tính năng cho tài khoản.');
  }
  if (current && current.id === actorId && (input.role !== current.role || input.disabled === true)) {
    throw new AccessError(409, 'Không thể tự đổi vai trò hoặc tự vô hiệu hóa tài khoản đang đăng nhập.');
  }
  if (current?.role === 'SUPERADMIN' && !current.disabled && (input.role !== 'SUPERADMIN' || input.disabled === true) && activeSuperadmins <= 1) {
    throw new AccessError(409, 'Không thể vô hiệu hóa hoặc hạ quyền Superadmin cuối cùng.');
  }
  return permissions;
}

export function validateAccountDelete(
  target: { id: string; role: string; disabled: boolean },
  activeSuperadmins: number,
  actorId: string,
) {
  if (target.id === actorId) {
    throw new AccessError(409, 'Không thể xóa tài khoản đang đăng nhập.');
  }
  if (target.role === 'SUPERADMIN' && !target.disabled && activeSuperadmins <= 1) {
    throw new AccessError(409, 'Không thể xóa Superadmin cuối cùng.');
  }
}
