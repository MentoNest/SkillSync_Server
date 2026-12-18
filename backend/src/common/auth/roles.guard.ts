// The auth module owns role checks; re-exported so existing imports keep working.
export { Roles, ROLES_KEY } from '../../auth/decorators/roles.decorator';
export { RolesGuard } from '../../auth/guards/roles.guard';
