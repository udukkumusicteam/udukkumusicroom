export function getPortalAuthErrorMessage(code?: string): string {
  switch (code) {
    case 'configuration':
      return 'Secure sign-in is not configured. Please contact the portal administrator.';
    case 'session_missing':
      return 'Sign-in returned to the portal without an active session cookie. The embedded preview may be blocking session storage; try the app from a normal local browser tab.';
    case 'role_lookup':
      return 'You signed in, but portal access could not be verified. The administrator should check the user_roles permission and RLS policy.';
    case 'role_unassigned':
      return 'This account does not have a portal role assigned. Contact the portal administrator.';
    default:
      return '';
  }
}
